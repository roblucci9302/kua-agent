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
// Le jeton vient de la connexion (M6a, compte.ts) ; il peut arriver à tout moment, et le moteur le reçoit alors même s'il a
// déjà ses modèles. Il ne passe ni par l'environnement du moteur, que liraient les commandes de l'agent, ni par un journal.
import { creerCompte } from "./compte"
import type { Secrets } from "./compte-coffre"
import { configurerModeles, FOURNISSEUR_KUA, lireAdresse, vitessesDe, type ConfigurationModeles } from "./modeles"
import { appelerServeur } from "./reseau"

/** Vide jusqu'à la mise en ligne de notre serveur (M13) : sans `KUA_PASSERELLE_URL`, aucun modèle. */
const ADRESSE_DU_SERVEUR = ""

const LISTE_DELAI_MS = 3_000
const LISTE_MAX_OCTETS = 256 * 1024
/** Le moteur recharge ses projets avant de répondre. Au-delà, le prochain Réessayer redemande. */
const DON_DELAI_MS = 30_000

/**
 * Pourquoi il n'y a aucun modèle : le serveur n'a pas répondu ; il a refusé, ou sa réponse est inutilisable, ou il n'y a
 * pas de serveur ; ou Kua n'est pas connecté, ou vient de l'être et lit la liste.
 */
export type Panne = "reseau" | "acces" | "connexion"
/** `reponse` absente : rien d'utilisable, et la raison. */
type Lecture = { reponse?: unknown; panne: Panne }

async function lireListe(adresse: string, jeton: string): Promise<Lecture> {
  const cible = `${adresse}/v1/modeles`
  const reponse = await appelerServeur(cible, { jeton, delaiMs: LISTE_DELAI_MS, maxOctets: LISTE_MAX_OCTETS })
  return reponse ? { panne: "acces", reponse: reponse.corps } : { panne: "reseau" }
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
  /** Il a des modèles. */
  pleine: boolean
  /** Le jeton qu'il a reçu. */
  jetonRemis?: string
  moteur?: { port: number; motDePasse: string }
}

const sansModele = (modeles: ConfigurationModeles) => modeles.provider[FOURNISSEUR_KUA].whitelist.length === 0

/** `secrets` : ceux de l'éditeur, demandés seulement s'il y a une adresse de serveur. */
export function creerAcces(secrets: () => Secrets, env: NodeJS.ProcessEnv = process.env) {
  const adresse = lireAdresse(env.KUA_PASSERELLE_URL || ADRESSE_DU_SERVEUR)
  const compte = creerCompte(adresse, secrets)
  let courant: Demarrage | undefined
  let relecture: Promise<void> | undefined
  let etat: EtatAcces = { vitesses: {} }
  const abonnes = new Set<() => void>()
  compte.surJeton(() => void suivreJeton())

  /** Relit la liste avec le jeton du moment ; rend la configuration, vide si rien n'en sort, et ce qu'en dit l'état. */
  async function consulter() {
    const pris = await compte.jetonLu()
    const lecture = await lireAvec(pris)
    return {
      pris,
      modeles: configurerModeles(adresse, lecture.reponse),
      panne: lecture.panne,
      vitesses: vitessesDe(lecture.reponse),
    }
  }

  async function lireAvec(pris: string | undefined): Promise<Lecture> {
    if (adresse === undefined) return { panne: "acces" }
    if (pris === undefined) return { panne: "connexion" }
    return lireListe(adresse, pris).catch((): Lecture => ({ panne: "acces" }))
  }

  async function preparer(): Promise<Acces> {
    const { pris, modeles, panne, vitesses } = await consulter()
    const demarrage: Demarrage = { pleine: !sansModele(modeles) }
    courant = demarrage
    etat = demarrage.pleine ? { vitesses } : { vitesses, kuaPanne: panne }
    return {
      adresse,
      modeles,
      remettre: async (port, motDePasse) => {
        const jeton = compte.jeton()
        if (jeton !== undefined) await remettreJeton(jeton, port, motDePasse)
        demarrage.jetonRemis = jeton
        demarrage.moteur = { port, motDePasse }
        // Connecté pendant que le moteur démarrait : la liste reste à lire, et ce jeton-ci a pu changer encore.
        if (compte.jeton() !== pris) void suivreJeton()
      },
    }
  }

  /** Donne au moteur le jeton du moment, s'il ne l'a pas. */
  async function remettreAuMoteur(demarrage: Demarrage, jeton: string | undefined): Promise<void> {
    if (!demarrage.moteur || jeton === undefined || demarrage.jetonRemis === jeton) return
    await remettreJeton(jeton, demarrage.moteur.port, demarrage.moteur.motDePasse)
    demarrage.jetonRemis = jeton
  }

  async function relireEtDonner(): Promise<void> {
    const demarrage = courant
    if (!demarrage?.moteur) return
    if (demarrage.pleine) return remettreAuMoteur(demarrage, compte.jeton())
    const { port, motDePasse } = demarrage.moteur
    const { pris, modeles, panne, vitesses } = await consulter()
    if (courant !== demarrage) return // relancé entre-temps : `preparer` a lu la liste, et dit l'état
    if (pris === undefined || sansModele(modeles)) {
      etat = { vitesses, kuaPanne: panne }
      return
    }
    // Avant l'envoi : le moteur annonce sa nouvelle liste aux panneaux avant de répondre ici.
    etat = { ...etat, vitesses }
    await remettreAuMoteur(demarrage, pris)
    await donnerModeles(modeles, port, motDePasse)
    demarrage.pleine = true
    if (courant === demarrage) etat = { vitesses }
  }

  /** Relit la liste et la donne au moteur parti sans modèle ; pourvu, il n'a que le jeton s'il a changé. Ne lève jamais. */
  function relire(): Promise<void> {
    relecture ??= relireEtDonner()
      .catch((erreur: unknown) => console.warn("[Kua] modèles : le moteur n'a pas pris la liste :", String(erreur)))
      .finally(() => {
        relecture = undefined
      })
    return relecture
  }

  /** Un jeton vient d'arriver : le moteur en marche le reçoit, puis les panneaux savent ce que cela donne. */
  async function suivreJeton(): Promise<void> {
    await relecture // elle a pu partir avec le jeton d'avant
    await relire()
    // Connecté, mais le moteur n'a pas pris la liste : une panne comme une autre, avec sa carte.
    if (courant?.moteur && etat.kuaPanne === "connexion") etat = { ...etat, kuaPanne: "acces" }
    for (const prevenir of abonnes) prevenir()
  }

  return {
    preparer,
    relire,
    etat: () => etat,
    pleine: () => courant?.pleine === true,
    compte,
    /** Après une connexion, quand la raison de la panne a pu changer. */
    surPanne: (prevenir: () => void) => {
      abonnes.add(prevenir)
      return () => void abonnes.delete(prevenir)
    },
  }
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
