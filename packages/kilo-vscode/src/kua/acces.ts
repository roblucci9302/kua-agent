// kua_change: module de Kua (M4b-1, « Kua répond par notre serveur ») : ce que l'extension fait pour le moteur à chacun de
// ses démarrages, puis quand notre serveur, absent au démarrage, revient (M4b-2). Appelé par
// services/cli-backend/server-manager.ts, à deux moments :
// - `preparer`, avant le lancement : lit la liste des modèles, traduite par modeles.ts. Ne lève jamais : sans adresse, sans
//   jeton ou sans réponse valable, le moteur démarre sans aucun modèle ;
// - `remettre`, une fois son port connu : donne le jeton au moteur, par sa route `PUT /kua/jeton`. Refusée, elle fait
//   échouer le démarrage.
// Ensuite, `relire`, à la demande d'un panneau (src/kua/connexion.ts) : si le moteur est parti sans modèle, relit la liste et
// la lui donne par sa route `PUT /kua/modeles`, sans le relancer. `etat` dit au panneau ce que le moteur ne sait pas : la
// vitesse de chaque modèle, et pourquoi il n'y en a aucun.
// Le jeton ne passe ni par l'environnement du moteur, que liraient les commandes de l'agent, ni par un journal.
import * as fs from "fs"
import * as http from "http"
import * as https from "https"
import { configurerModeles, FOURNISSEUR_KUA, lireAdresse, vitessesDe, type ConfigurationModeles } from "./modeles"

/** Vide jusqu'à la mise en ligne de notre serveur (M13) : sans `KUA_PASSERELLE_URL`, aucun modèle. */
const ADRESSE_DU_SERVEUR = ""

const LISTE_DELAI_MS = 3_000
const LISTE_MAX_OCTETS = 256 * 1024
/** Le moteur recharge ses projets avant de répondre. Au-delà, le prochain Réessayer redemande. */
const DON_DELAI_MS = 30_000
/** La même borne que le moteur (packages/opencode/src/kua/jeton.ts) et le serveur (kua/passerelle/acces.ts). */
const FORME_DU_JETON = /^[\x21-\x7e]{1,512}$/

/**
 * PROVISOIRE, réservé au banc d'essai, retiré par M6 (la connexion) : le jeton vient d'un fichier, effacé aussitôt lu.
 * Un fichier qu'on ne peut pas effacer n'est pas employé.
 */
function prendreJeton(fichier: string | undefined): string | undefined {
  if (!fichier) return undefined
  try {
    const lu = fs.readFileSync(fichier, "utf8").trim()
    fs.unlinkSync(fichier)
    return FORME_DU_JETON.test(lu) ? lu : undefined
  } catch {
    return undefined // absent : déjà pris au démarrage précédent, ou jamais posé
  }
}

/** Pourquoi il n'y a aucun modèle : le serveur n'a pas répondu ; ou il n'y a pas d'accès, ou une réponse inutilisable. */
export type Panne = "reseau" | "acces"
/** `reponse` absente : rien d'utilisable, et la raison. */
type Lecture = { reponse?: unknown; panne: Panne }

/**
 * Le JSON de `GET /v1/modeles`, ou la panne. Par `https` de Node et non par `fetch`, qui ne sait pas imposer la
 * vérification du certificat : ici elle tient même si `NODE_TLS_REJECT_UNAUTHORIZED=0` l'a coupée. Une redirection n'est
 * pas suivie. Le délai couvre tout, corps compris.
 */
function lireListe(adresse: string, jeton: string): Promise<Lecture> {
  return new Promise((resolve) => {
    const options: https.RequestOptions = { headers: { authorization: `Bearer ${jeton}` }, rejectUnauthorized: true }
    const recevoir = (reponse: http.IncomingMessage) => {
      if (reponse.statusCode !== 200) return finir("acces")
      const morceaux: Buffer[] = []
      let taille = 0
      reponse.on("data", (morceau: Buffer) => {
        taille += morceau.length
        if (taille > LISTE_MAX_OCTETS) return finir("acces")
        morceaux.push(morceau)
      })
      reponse.on("error", () => finir("reseau"))
      reponse.on("end", () => finir("acces", Buffer.concat(morceaux).toString("utf8")))
    }
    const cible = `${adresse}/v1/modeles`
    const demande = cible.startsWith("https:") ? https.get(cible, options, recevoir) : http.get(cible, options, recevoir)
    demande.on("error", () => finir("reseau"))
    const garde = setTimeout(() => finir("reseau"), LISTE_DELAI_MS)

    /** Le premier appel compte : `resolve` ignore les suivants. `panne` : ce qu'est la panne si aucun modèle n'en sort. */
    function finir(panne: Panne, texte?: string) {
      clearTimeout(garde)
      demande.destroy()
      resolve({ panne, reponse: texte === undefined ? undefined : lireJson(texte) })
    }
  })
}

function lireJson(texte: string): unknown {
  try {
    return JSON.parse(texte)
  } catch {
    return undefined
  }
}

export type Acces = {
  /** L'adresse du serveur, contrôlée ; `undefined` : aucun modèle. */
  adresse: string | undefined
  modeles: ConfigurationModeles
  /** Donne le jeton au moteur qui écoute sur ce port ; lève s'il le refuse. Sans adresse ou sans jeton : rien à donner. */
  remettre: (port: number, motDePasse: string) => Promise<void>
}

/** Ce que le panneau montre, et que le moteur ne sait pas ; joint au message des fournisseurs (KiloProvider.ts). */
export type EtatAcces = {
  /** Par clé de modèle, à quelle vitesse il consomme la limite : 1 pour le plus léger. */
  vitesses: Record<string, number>
  /** Présente quand le moteur n'a aucun modèle. */
  kuaPanne?: Panne
}

/** Un démarrage du moteur : ce qu'il sait déjà. */
type Demarrage = {
  adresse: string | undefined
  /** Il a des modèles. */
  pleine: boolean
  /** Le jeton qu'il a reçu. */
  jetonRemis?: string
  moteur?: { port: number; motDePasse: string }
}

const sansModele = (modeles: ConfigurationModeles) => modeles.provider[FOURNISSEUR_KUA].whitelist.length === 0

/** Garde le jeton en mémoire d'un démarrage du moteur à l'autre. */
export function creerAcces(env: NodeJS.ProcessEnv = process.env) {
  let jeton: string | undefined
  let courant: Demarrage | undefined
  let relecture: Promise<void> | undefined
  let etat: EtatAcces = { vitesses: {} }

  /** Relit la liste avec le jeton du moment ; rend la configuration, vide si rien n'en sort, et ce qu'en dit l'état. */
  async function consulter(adresse: string | undefined) {
    jeton = prendreJeton(env.KUA_JETON_FICHIER) ?? jeton
    const pris = adresse === undefined ? undefined : jeton
    const lecture: Lecture =
      adresse && pris
        ? await lireListe(adresse, pris).catch((): Lecture => ({ panne: "acces" }))
        : { panne: "acces" }
    const modeles = configurerModeles(adresse, lecture.reponse)
    return { pris, modeles, panne: lecture.panne, vitesses: vitessesDe(lecture.reponse) }
  }

  async function preparer(): Promise<Acces> {
    const adresse = lireAdresse(env.KUA_PASSERELLE_URL || ADRESSE_DU_SERVEUR)
    const { pris, modeles, panne, vitesses } = await consulter(adresse)
    const demarrage: Demarrage = { adresse, pleine: !sansModele(modeles) }
    courant = demarrage
    etat = demarrage.pleine ? { vitesses } : { vitesses, kuaPanne: panne }
    return {
      adresse,
      modeles,
      remettre: async (port, motDePasse) => {
        if (pris !== undefined) await remettreJeton(pris, port, motDePasse)
        demarrage.jetonRemis = pris
        demarrage.moteur = { port, motDePasse }
      },
    }
  }

  async function relireEtDonner(): Promise<void> {
    const demarrage = courant
    if (!demarrage?.moteur || demarrage.pleine) return
    const { port, motDePasse } = demarrage.moteur
    const { pris, modeles, panne, vitesses } = await consulter(demarrage.adresse)
    if (courant !== demarrage) return // relancé entre-temps : `preparer` a lu la liste, et dit l'état
    if (pris === undefined || sansModele(modeles)) {
      etat = { vitesses, kuaPanne: panne }
      return
    }
    // Avant l'envoi : le moteur annonce sa nouvelle liste aux panneaux avant de répondre ici.
    etat = { ...etat, vitesses }
    if (demarrage.jetonRemis !== pris) await remettreJeton(pris, port, motDePasse)
    demarrage.jetonRemis = pris
    await donnerModeles(modeles, port, motDePasse)
    demarrage.pleine = true
    if (courant === demarrage) etat = { vitesses }
  }

  /** Relit la liste et la donne au moteur parti sans modèle ; sinon, ne fait rien. Ne lève jamais. */
  function relire(): Promise<void> {
    relecture ??= relireEtDonner()
      .catch((erreur: unknown) => console.warn("[Kua] modèles : le moteur n'a pas pris la liste :", String(erreur)))
      .finally(() => {
        relecture = undefined
      })
    return relecture
  }

  return { preparer, relire, etat: () => etat, pleine: () => courant?.pleine === true }
}
/** Ce dont les panneaux se servent. */
export type AccesDesPanneaux = Omit<ReturnType<typeof creerAcces>, "preparer">

async function remettreJeton(jeton: string, port: number, motDePasse: string): Promise<void> {
  const statut = await envoyer("/kua/jeton", { jeton }, port, motDePasse)
  if (statut !== 200) throw new Error(`le moteur a refusé le jeton (${statut})`)
}

async function donnerModeles(modeles: ConfigurationModeles, port: number, motDePasse: string): Promise<void> {
  const statut = await envoyer("/kua/modeles", modeles, port, motDePasse, AbortSignal.timeout(DON_DELAI_MS))
  if (statut !== 200) throw new Error(`le moteur a refusé la liste des modèles (${statut})`)
}

/** `PUT` au moteur, avec son mot de passe ; rend le statut. */
async function envoyer(chemin: string, corps: object, port: number, motDePasse: string, signal?: AbortSignal) {
  const reponse = await fetch(`http://127.0.0.1:${port}${chemin}`, {
    method: "PUT",
    headers: {
      authorization: `Basic ${Buffer.from(`kilo:${motDePasse}`).toString("base64")}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(corps),
    redirect: "error",
    signal,
  })
  return reponse.status
}
