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
// Il peut aussi s'en aller (M6b) : `accorder` met le moteur d'accord avec le jeton du moment, présent ou absent. Un moteur
// qui n'oublie pas est arrêté, puis relancé au jeton suivant. `verifierSession` demande à notre serveur si elle est fermée.
import { creerCompte } from "./compte"
import { m0d, m0dCouper, m0dLire } from "./m0d"
import type { Secrets } from "./compte-coffre"
import { configurerModeles, FOURNISSEUR_KUA, lireAdresse, vitessesDe, type ConfigurationModeles } from "./modeles"
import { appelerServeur } from "./reseau"

/** Vide jusqu'à la mise en ligne de notre serveur (M13) : sans `KUA_PASSERELLE_URL`, aucun modèle. */
const ADRESSE_DU_SERVEUR = ""

const LISTE_DELAI_MS = 3_000
const LISTE_MAX_OCTETS = 256 * 1024
/** Le moteur recharge ses projets avant de répondre. Au-delà, le prochain Réessayer redemande. */
const DON_DELAI_MS = 30_000
/** Le moteur arrête ses sessions avant de répondre. Au-delà, il est redemandé, puis arrêté. */
const OUBLI_DELAI_MS = 10_000
const OUBLI_ESSAIS = 2

/** Le refus de notre serveur quand la session de ce jeton est fermée (kua/passerelle/). */
const REFUSE = 401
const SESSION_FERMEE = "kua_session"

/**
 * Pourquoi il n'y a aucun modèle : le serveur n'a pas répondu ; il a refusé, ou sa réponse est inutilisable, ou il n'y a
 * pas de serveur ; ou Kua n'est pas connecté, ou vient de l'être et lit la liste.
 */
export type Panne = "reseau" | "acces" | "connexion"
/** `reponse` absente : rien d'utilisable, et la raison. `fermee` : notre serveur, et personne d'autre, a fermé la session. */
type Lecture = { reponse?: unknown; panne: Panne; fermee?: true }

async function lireListe(adresse: string, jeton: string): Promise<Lecture> {
  const cible = `${adresse}/v1/modeles`
  const reponse = await appelerServeur(cible, { jeton, delaiMs: LISTE_DELAI_MS, maxOctets: LISTE_MAX_OCTETS })
  if (!reponse) return { panne: "reseau" }
  if (reponse.statut === REFUSE && reponse.erreur === SESSION_FERMEE) return { panne: "connexion", fermee: true }
  return { panne: "acces", reponse: reponse.corps }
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

type Moteur = { port: number; motDePasse: string }

/** Un envoi sur le jeton est parti, sans réussite connue : le moteur a peut-être un jeton. */
const INCERTAIN = Symbol("incertain")

/** Un démarrage du moteur : ce qu'il sait déjà. */
type Demarrage = {
  /** Il a des modèles. */
  pleine: boolean
  /** Le jeton qu'il a ; absent : aucun. */
  jetonRemis?: string | typeof INCERTAIN
  /** Connu une fois le moteur prêt. */
  moteur?: Moteur
}

/** Ce que sait faire le service qui tient le moteur (connection-service.ts). */
export type PriseSurMoteur = {
  arreter: () => void
  /** Relance le moteur s'il est arrêté. */
  relancer: () => Promise<void>
}

const sansModele = (modeles: ConfigurationModeles) => modeles.provider[FOURNISSEUR_KUA].whitelist.length === 0

/** `secrets` : ceux de l'éditeur, demandés seulement s'il y a une adresse de serveur. */
export function creerAcces(secrets: () => Secrets, env: NodeJS.ProcessEnv = process.env, prise?: PriseSurMoteur) {
  const adresse = lireAdresse(env.KUA_PASSERELLE_URL || ADRESSE_DU_SERVEUR)
  const compte = creerCompte(adresse, secrets)
  let courant: Demarrage | undefined
  /** Le moteur n'a pas voulu oublier l'accès : arrêté, et pas encore relancé. */
  let arrete = false
  /** Une opération à la fois sur le jeton du moteur. */
  let file: Promise<void> = Promise.resolve()
  let relecture: Promise<void> | undefined
  let verification: Promise<void> | undefined
  let etat: EtatAcces = { vitesses: {} }
  const abonnes = new Set<() => void>()
  compte.surJeton(() => {
    m0d(`jeton du compte : ${compte.jeton() ? "présent" : "absent"} ; moteur ${courant?.moteur ? "prêt" : courant ? "en démarrage" : "absent"}`)
    void suivreJeton()
  })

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
    const lecture = await lireListe(adresse, pris).catch((): Lecture => ({ panne: "acces" }))
    if (lecture.fermee) await compte.fermee(pris)
    return lecture
  }

  /** Un tour a fini sur un refus d'accès : seul notre serveur sait si la session est fermée. Une question à la fois. */
  function verifierSession(): Promise<void> {
    verification ??= lireAvec(compte.jeton())
      .then(() => {})
      .finally(() => {
        verification = undefined
      })
    return verification
  }

  // --- Le jeton du moteur ------------------------------------------------------------------------

  /** Met ce moteur d'accord avec le jeton du moment. `neuf` : il vient de démarrer, et n'est prêt qu'ensuite. */
  function accorder(demarrage: Demarrage, neuf?: Moteur): Promise<void> {
    const operation = file.then(() => mettreDAccord(demarrage, neuf ?? demarrage.moteur))
    file = operation.catch(() => {})
    return operation
  }

  /** Le jeton peut encore changer pendant un envoi : on ne finit que sur celui du moment. */
  async function mettreDAccord(demarrage: Demarrage, moteur: Moteur | undefined): Promise<void> {
    if (!moteur) return
    while (demarrage.jetonRemis !== compte.jeton()) {
      const voulu = compte.jeton()
      demarrage.jetonRemis = INCERTAIN
      try {
        if (voulu === undefined) await faireOublier(moteur)
        else await remettreJeton(voulu, moteur, demarrage.moteur && AbortSignal.timeout(DON_DELAI_MS))
        demarrage.jetonRemis = voulu
      } catch (erreur) {
        if (compte.jeton() !== voulu) continue
        if (voulu === undefined) abandonner(demarrage)
        throw erreur
      }
    }
    // Sans attente depuis la dernière comparaison : un changement ultérieur passera par la file.
    demarrage.moteur = moteur
  }

  /**
   * Ce moteur garde l'accès malgré nous : il est arrêté. Encore en démarrage, c'est l'échec de `remettre` qui l'arrête
   * (server-manager.ts), et le service en relance un sans accès.
   */
  function abandonner(demarrage: Demarrage) {
    if (courant !== demarrage) return // un autre moteur a pris sa place : celui-là est déjà mort
    courant = undefined
    arrete = true
    if (demarrage.moteur) prise?.arreter()
  }

  async function preparer(): Promise<Acces> {
    const { pris, modeles, panne, vitesses } = await consulter()
    const demarrage: Demarrage = { pleine: !sansModele(modeles) }
    courant = demarrage
    m0d(`---- moteur préparé : jeton ${pris ? "présent" : "absent"}, pleine=${demarrage.pleine}`)
    arrete = false
    etat = demarrage.pleine ? { vitesses } : { vitesses, kuaPanne: panne }
    return {
      adresse,
      modeles,
      remettre: async (port, motDePasse) => {
        m0d("port connu, accord")
        await accorder(demarrage, { port, motDePasse })
        m0d("moteur prêt")
        // Connecté ou déconnecté pendant que le moteur démarrait : la liste reste à lire, et l'état à dire.
        if (compte.jeton() !== pris) void suivreJeton()
      },
    }
  }

  async function relireEtDonner(): Promise<void> {
    const demarrage = courant
    if (!demarrage?.moteur) return
    if (demarrage.pleine) return accorder(demarrage)
    const { moteur } = demarrage
    const { pris, modeles, panne, vitesses } = await consulter()
    if (courant !== demarrage) return // relancé entre-temps : `preparer` a lu la liste, et dit l'état
    if (pris === undefined || sansModele(modeles)) {
      etat = { vitesses, kuaPanne: panne }
      return
    }
    await accorder(demarrage)
    if (compte.jeton() !== pris) return // cette liste n'est plus celle du jeton du moment
    // Avant l'envoi : le moteur annonce sa nouvelle liste aux panneaux avant de répondre ici.
    etat = { ...etat, vitesses }
    m0dCouper()
    await m0dLire("DON de la liste", () => donnerModeles(modeles, moteur))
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

  /** Un jeton vient d'arriver ou de s'en aller : le moteur en marche suit, puis les panneaux savent ce que cela donne. */
  async function suivreJeton(): Promise<void> {
    try {
      // Un retrait n'attend pas la relecture en cours.
      if (compte.jeton() === undefined && courant) await accorder(courant)
      if (compte.jeton() !== undefined && arrete) await prise?.relancer()
    } catch (erreur) {
      console.warn("[Kua] accès :", String(erreur))
    }
    await relecture // elle a pu partir avec le jeton d'avant
    await relire()
    // Connecté, mais le moteur n'a pas pris la liste : une panne comme une autre, avec sa carte.
    if (compte.jeton() !== undefined && courant?.moteur && etat.kuaPanne === "connexion")
      etat = { ...etat, kuaPanne: "acces" }
    m0d(`suite du jeton finie : pleine=${courant?.pleine} panne=${etat.kuaPanne} abonnés=${abonnes.size}`)
    for (const prevenir of abonnes) prevenir()
  }

  return {
    preparer,
    relire,
    etat: () => etat,
    pleine: () => courant?.pleine === true,
    compte,
    verifierSession,
    /** Arrêté faute d'avoir oublié l'accès, et pas encore relancé. */
    moteurArrete: () => arrete,
    /** Après une connexion ou un retrait, quand la raison de la panne a pu changer. */
    surPanne: (prevenir: () => void) => {
      abonnes.add(prevenir)
      return () => void abonnes.delete(prevenir)
    },
  }
}
/** Ce dont les panneaux se servent. */
export type AccesDesPanneaux = Omit<ReturnType<typeof creerAcces>, "preparer">

async function remettreJeton(jeton: string, moteur: Moteur, signal?: AbortSignal): Promise<void> {
  const statut = await envoyer(moteur, "PUT", "/kua/jeton", { corps: { jeton }, signal })
  if (statut !== 200) throw new Error(`le moteur a refusé le jeton (${statut})`)
}

/** Le moteur oublie le jeton et arrête ses sessions. Rejouable sans risque ; lève s'il ne le confirme pas. */
async function faireOublier(moteur: Moteur): Promise<void> {
  for (let essai = 1; essai <= OUBLI_ESSAIS; essai++) {
    const signal = AbortSignal.timeout(OUBLI_DELAI_MS)
    const statut = await envoyer(moteur, "DELETE", "/kua/jeton", { signal }).catch(() => undefined)
    if (statut === 200) return
  }
  throw new Error("le moteur n'a pas oublié le jeton : il est arrêté")
}

async function donnerModeles(modeles: ConfigurationModeles, moteur: Moteur): Promise<void> {
  const signal = AbortSignal.timeout(DON_DELAI_MS)
  const statut = await envoyer(moteur, "PUT", "/kua/modeles", { corps: modeles, signal })
  if (statut !== 200) throw new Error(`le moteur a refusé la liste des modèles (${statut})`)
}

/** Une demande au moteur, avec son mot de passe ; rend le statut. */
async function envoyer(
  { port, motDePasse }: Moteur,
  methode: "PUT" | "DELETE",
  chemin: string,
  { corps, signal }: { corps?: object; signal?: AbortSignal },
) {
  const reponse = await fetch(`http://127.0.0.1:${port}${chemin}`, {
    method: methode,
    headers: {
      authorization: `Basic ${Buffer.from(`kilo:${motDePasse}`).toString("base64")}`,
      ...(corps === undefined ? {} : { "content-type": "application/json" }),
    },
    body: corps === undefined ? undefined : JSON.stringify(corps),
    redirect: "error",
    signal,
  })
  return reponse.status
}
