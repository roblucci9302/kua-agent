// kua_change: module de Kua (M6a, « se connecter à Kua ») : où en est la connexion de cette fenêtre, et ce qui la fait
// avancer : un geste du panneau (compte-panneau.ts), un lien `kua://` (compte-lien.ts), une autre fenêtre (compte-coffre.ts)
// ou un quart d'heure passé. Le lien peut arriver dans une autre fenêtre que celle qui l'a demandé : les attentes sont donc
// communes, relues avant chaque opération. Les opérations passent une par une.
// Se déconnecter (M6b) : `retirer`, seul endroit d'où l'accès s'en va, quelle qu'en soit la raison.
import { creerCoffre, type AccesGarde, type Attente, type Demandes, type Secrets } from "./compte-coffre"
import type { EtatConnexion } from "./compte-etat"
import { demanderLien, echangerCode, fermerSession } from "./compte-serveur"

/** Compté ici depuis la réponse, sans croire la date du serveur : l'heure de cette machine peut être fausse. */
const DUREE_LIEN_MS = 15 * 60_000
const ATTENTES_MAX = 3
/** Comme le serveur, qui se tait au-delà : par adresse, le temps que dure un lien. */
const ENVOIS_MAX = 3
/** La forme que le serveur accepte (kua/passerelle/connexion.ts). */
const FORME_ADRESSE = /^[\w.!#$%&'*+/=?^`{|}~-]+@[A-Za-z\d-]+(\.[A-Za-z\d-]+)*$/
const ADRESSE_MAX = 254

const bienEcrite = (adresse: string) => adresse.length <= ADRESSE_MAX && FORME_ADRESSE.test(adresse)

/** Encore à venir, et pas au-delà d'une durée : l'horloge a pu reculer. */
const court = (fin: number) => fin > Date.now() && fin <= Date.now() + DUREE_LIEN_MS

const sansLesEchues = ({ attentes, envois }: Demandes): Demandes => ({
  attentes: attentes.filter(({ echeance }) => court(echeance)),
  envois: envois.filter(({ fin }) => court(fin)),
})

/** Quand un nouveau lien pourra partir à cette adresse ; `undefined` : tout de suite. */
function prochainRenvoi({ envois }: Demandes, adresse: string): number | undefined {
  const fins = envois.filter((envoi) => envoi.adresse === adresse.toLowerCase()).map(({ fin }) => fin)
  return fins.sort((a, b) => a - b).at(-ENVOIS_MAX)
}

/** L'utilisateur se déconnecte ; notre serveur a fermé la session ; une autre fenêtre s'est déconnectée. */
type Motif = "geste" | "fermee" | "ailleurs"

type LienRecu = { tentative: string; /** Absent : le serveur dit que le lien ne vaut plus rien. */ code?: string }

/** `serveur` absent (aucune adresse de serveur) : jamais d'écran, et le trousseau n'est pas touché. */
export function creerCompte(serveur: string | undefined, secrets: () => Secrets) {
  const coffre = creerCoffre(secrets)
  let etat: EtatConnexion = { etape: serveur === undefined ? "connecte" : "inconnue" }
  let jeton: string | undefined
  /** Jamais repris du coffre, même si le trousseau a refusé de les effacer. */
  const retires = new Set<string>()
  /** L'attente que montre l'écran. */
  let suivie: Attente | undefined
  /** Le lien dont l'échange a échoué faute de réseau : en mémoire seulement. */
  let aRejouer: { attente: Attente; code: string } | undefined
  let echeance: ReturnType<typeof setTimeout> | undefined
  let occupe = false
  const abonnes = { etat: new Set<() => void>(), jeton: new Set<() => void>() }
  const pret = serveur === undefined ? Promise.resolve() : sansEchec(ouvrir)
  let file = pret
  if (serveur !== undefined)
    coffre.ecouter({ acces: () => void enFile(relireAcces), demandes: () => void enFile(verifierSuivie) })

  // --- L'ordre des opérations -------------------------------------------------------------------

  async function sansEchec(operation: () => Promise<void>): Promise<void> {
    try {
      await operation()
    } catch (erreur) {
      // Son nom seulement : le texte pourrait citer un secret.
      console.warn("[Kua] connexion : échec inattendu :", erreur instanceof Error ? erreur.name : typeof erreur)
      if (etat.etape === "inconnue") return montrer({ etape: "adresse", adresse: "" })
      if (etat.etape !== "connecte") montrer({ ...etat, occupe: undefined, erreur: "serveur" })
    }
  }

  function enFile(operation: () => Promise<void>): Promise<void> {
    file = file.then(() => sansEchec(operation))
    return file
  }

  /** Un geste de l'utilisateur ; perdu si un autre est en cours, comme un clic sur un bouton bloqué. */
  async function geste(operation: () => Promise<void>): Promise<void> {
    if (occupe || etat.etape === "inconnue" || etat.etape === "connecte") return
    occupe = true
    await enFile(operation)
    occupe = false
  }

  // --- Ce que montre l'écran --------------------------------------------------------------------

  function montrer(suivant: EtatConnexion) {
    etat = suivant
    if (etat.etape !== "lien") suivie = aRejouer = undefined
    clearTimeout(echeance)
    if (suivie) {
      echeance = setTimeout(() => void enFile(verifierSuivie), suivie.echeance - Date.now())
      echeance.unref?.()
    }
    for (const prevenir of abonnes.etat) prevenir()
  }

  async function montrerLien(attente: Attente, ecart: { occupe?: true; erreur?: "serveur"; reessayer?: true } = {}) {
    const renvoiLe = prochainRenvoi(sansLesEchues(await coffre.lireDemandes()), attente.adresse)
    suivie = attente
    montrer({ etape: "lien", adresse: attente.adresse, renvoiLe, ...ecart })
  }

  async function montrerExpire(adresse: string) {
    const renvoiLe = prochainRenvoi(sansLesEchues(await coffre.lireDemandes()), adresse)
    montrer({ etape: "expire", adresse, renvoiLe })
  }

  // --- Ce que dit le coffre ---------------------------------------------------------------------

  async function ouvrir(): Promise<void> {
    await relireAcces()
    if (jeton !== undefined) return
    const derniere = (await attentes()).at(-1)
    if (derniere) return montrerLien(derniere)
    montrer({ etape: "adresse", adresse: "" })
  }

  /** Les attentes encore valables, de ce serveur seulement. */
  async function attentes(): Promise<Attente[]> {
    const demandes = sansLesEchues(await coffre.lireDemandes())
    return demandes.attentes.filter((attente) => attente.serveur === serveur)
  }

  /** Un jeton d'un autre serveur ne compte pas. Absent, celui qu'on a s'en va ; illisible, il reste. */
  async function relireAcces(): Promise<void> {
    const lu = await coffre.lireAcces()
    if (lu === "illisible") return
    if (lu === "absent") return jeton === undefined ? undefined : retirer(jeton, "ailleurs")
    if (lu.adresse === serveur && lu.jeton !== jeton && !retires.has(lu.jeton)) prendre(lu)
  }

  function prendre(acces: AccesGarde) {
    jeton = acces.jeton
    montrer({ etape: "connecte", session: true, courriel: acces.courriel })
    for (const prevenir of abonnes.jeton) prevenir()
  }

  /**
   * Retire l'accès : le moteur, l'écran et le coffre tout de suite ; notre serveur en parallèle, sans l'attendre. Rien si le
   * jeton du moment n'est plus celui qu'on retire : on s'est reconnecté entre-temps.
   */
  async function retirer(vise: string, motif: Motif): Promise<void> {
    if (serveur === undefined || vise !== jeton) return
    retires.add(vise)
    if (motif !== "fermee") void fermerSession(serveur, vise)
    jeton = undefined
    for (const prevenir of abonnes.jeton) prevenir()
    montrer({ etape: "adresse", adresse: "", raison: motif === "fermee" ? "fermee" : undefined })
    await coffre.oublierAcces(vise, motif === "geste")
    // La fenêtre qui suit n'efface pas le lien que l'autre a pu redemander depuis.
    if (motif !== "ailleurs") await oublierAttentes()
  }

  /** Les liens envoyés comptent toujours : le serveur les compte aussi. */
  async function oublierAttentes(): Promise<void> {
    const { envois } = sansLesEchues(await coffre.lireDemandes())
    await coffre.rangerDemandes({ attentes: [], envois })
  }

  /** L'attente à l'écran est échue, ou une autre fenêtre l'a effacée : son lien n'ouvrirait plus rien. */
  async function verifierSuivie(): Promise<void> {
    if (!suivie) return
    const { tentative, adresse } = suivie
    if ((await attentes()).every((attente) => attente.tentative !== tentative)) await montrerExpire(adresse)
  }

  // --- Demander un lien -------------------------------------------------------------------------

  async function demander(adresse: string): Promise<void> {
    if (serveur === undefined || etat.etape === "inconnue" || etat.etape === "connecte") return
    if (prochainRenvoi(sansLesEchues(await coffre.lireDemandes()), adresse) !== undefined) {
      const memeAdresse = (attente: Attente) => attente.adresse.toLowerCase() === adresse.toLowerCase()
      const derniere = (await attentes()).filter(memeAdresse).at(-1)
      return derniere ? montrerLien(derniere) : montrerExpire(adresse)
    }
    const avant = { ...etat, adresse, erreur: undefined }
    montrer({ ...avant, occupe: true })
    const lien = await demanderLien(serveur, adresse)
    if (typeof lien === "string") return montrer({ ...avant, erreur: lien })
    const fin = Date.now() + DUREE_LIEN_MS
    const attente = { ...lien, serveur, adresse, echeance: fin }
    const demandes = sansLesEchues(await coffre.lireDemandes())
    await coffre.rangerDemandes({
      attentes: [...demandes.attentes, attente].slice(-ATTENTES_MAX),
      envois: [...demandes.envois, { adresse: adresse.toLowerCase(), fin }],
    })
    aRejouer = undefined
    await montrerLien(attente)
  }

  async function envoyer(saisie: string): Promise<void> {
    if (etat.etape !== "adresse") return
    const adresse = saisie.trim()
    if (!bienEcrite(adresse)) return montrer({ etape: "adresse", adresse, erreur: "adresse" })
    await demander(adresse)
  }

  // --- Recevoir le lien -------------------------------------------------------------------------

  async function recevoir({ tentative, code }: LienRecu, connue: () => void): Promise<void> {
    const attente = (await attentes()).find((garde) => garde.tentative === tentative)
    if (!attente) return verifierSuivie() // après une veille, sa minuterie peut être en retard
    connue()
    // Une autre fenêtre a connecté Kua entre-temps : le chat est là, rien à échanger.
    if (etat.etape === "connecte") return
    await (code === undefined ? refuser(attente) : echanger(attente, code))
  }

  async function echanger(attente: Attente, code: string): Promise<void> {
    await montrerLien(attente, { occupe: true })
    const rendu = await echangerCode(attente.serveur, { ...attente, code })
    if (rendu === "refus") return refuser(attente)
    if (rendu === "panne") {
      aRejouer = { attente, code }
      return montrerLien(attente, { erreur: "serveur", reessayer: true })
    }
    const acces = { adresse: attente.serveur, jeton: rendu.jeton, courriel: attente.adresse }
    await coffre.rangerAcces(acces)
    prendre(acces)
    await oublierAttentes()
  }

  async function refuser({ tentative, adresse }: Attente): Promise<void> {
    const demandes = sansLesEchues(await coffre.lireDemandes())
    const restantes = demandes.attentes.filter((attente) => attente.tentative !== tentative)
    await coffre.rangerDemandes({ ...demandes, attentes: restantes })
    await montrerExpire(adresse)
  }

  const abonner = (ensemble: Set<() => void>, prevenir: () => void) => {
    ensemble.add(prevenir)
    return () => void ensemble.delete(prevenir)
  }

  return {
    etat: () => etat,
    /** Le jeton du moment. */
    jeton: () => jeton,
    /** Le jeton, une fois le coffre lu. */
    jetonLu: async () => {
      await pret
      return jeton
    },
    surEtat: (prevenir: () => void) => abonner(abonnes.etat, prevenir),
    surJeton: (prevenir: () => void) => abonner(abonnes.jeton, prevenir),
    envoyer: (saisie: string) => geste(() => envoyer(saisie)),
    renvoyer: () =>
      geste(async () => {
        if (etat.etape === "lien" || etat.etape === "expire") await demander(etat.adresse)
      }),
    changer: () =>
      geste(async () => {
        if (etat.etape === "lien" || etat.etape === "expire") montrer({ etape: "adresse", adresse: etat.adresse })
      }),
    reessayer: () =>
      geste(async () => {
        if (aRejouer) await echanger(aRejouer.attente, aRejouer.code)
      }),
    /** L'utilisateur retire l'accès de Kua : partout, dans toutes ses fenêtres. */
    deconnecter: async () => {
      const vise = jeton
      if (vise !== undefined) await enFile(() => retirer(vise, "geste"))
    },
    /** Notre serveur a dit que la session de ce jeton est fermée. */
    fermee: (vise: string) => enFile(() => retirer(vise, "fermee")),
    /** Un lien arrivé par l'éditeur. `connue` est appelé s'il répond à une attente ; sinon, rien ne se passe. */
    recevoir: async (lien: LienRecu, connue: () => void) => {
      if (serveur !== undefined) await enFile(() => recevoir(lien, connue))
    },
  }
}
export type Compte = ReturnType<typeof creerCompte>
