// kua_change: module de Kua (M6a, « se connecter à Kua ») : ce que Kua garde de la connexion, dans les secrets de l'éditeur
// (le trousseau du système) et nulle part ailleurs. Commun à toutes les fenêtres. Relu et contrôlé à chaque lecture.
import type * as vscode from "vscode"
import { z } from "zod"

/** La même borne que le moteur (packages/opencode/src/kua/jeton.ts) et le serveur (kua/passerelle/acces.ts). */
const FORME_DU_JETON = /^[\x21-\x7e]{1,512}$/
/** 32 octets tirés au hasard, en base64url : tentative, vérificateur et code. */
const FORME_DU_SECRET = /^[\w-]{43}$/

export const Jeton = z.string().regex(FORME_DU_JETON)
export const Secret = z.string().regex(FORME_DU_SECRET)

/** Le jeton, avec le serveur qui l'a délivré : il n'est jamais envoyé à un autre. */
const Acces = z.object({
  adresse: z.string(),
  jeton: Jeton,
  /** L'adresse e-mail connectée ; absente d'un accès rangé avant M6b. */
  courriel: z.string().optional(),
})
export type AccesGarde = z.infer<typeof Acces>

/** Un lien demandé, dont on attend le clic. */
const Attente = z.object({
  tentative: Secret,
  verificateur: Secret,
  /** Le serveur à qui le lien a été demandé, et seul à qui l'échanger. */
  serveur: z.string(),
  adresse: z.string(),
  echeance: z.number(),
})
export type Attente = z.infer<typeof Attente>

const Demandes = z.object({
  attentes: z.array(Attente),
  /** Les liens demandés, par adresse en minuscules ; `fin` : quand chacun cesse de compter. */
  envois: z.array(z.object({ adresse: z.string(), fin: z.number() })),
})
export type Demandes = z.infer<typeof Demandes>

const CLE_ACCES = "kua.acces"
const CLE_DEMANDES = "kua.connexion"
/** Rangé à la place d'un accès que le trousseau refuse d'effacer ; se lit comme « absent ». */
const VIDE = "null"

export type Secrets = Pick<vscode.SecretStorage, "get" | "store" | "delete" | "onDidChange">

/** `illisible` ne dit pas « absent » : un trousseau muet un instant ne déconnecte personne. */
type Lecture<T> = T | "absent" | "illisible"

function analyser<T>(texte: string, forme: z.ZodType<T>): Lecture<T> {
  try {
    const valeur: unknown = JSON.parse(texte)
    if (valeur === null) return "absent"
    const lu = forme.safeParse(valeur)
    return lu.success ? lu.data : "illisible"
  } catch {
    return "illisible"
  }
}

/** Les secrets sont demandés au premier besoin : sans adresse de serveur, Kua n'y touche jamais. */
export function creerCoffre(secrets: () => Secrets) {
  // Ce que le trousseau a refusé d'écrire : gardé le temps de cette fenêtre, pour que la connexion serve quand même.
  const secours = new Map<string, string>()

  async function lire<T>(cle: string, forme: z.ZodType<T>): Promise<Lecture<T>> {
    try {
      const texte = await secrets().get(cle)
      const lu = texte === undefined ? "absent" : analyser(texte, forme)
      if (lu === "illisible") console.warn(`[Kua] connexion : « ${cle} » est illisible dans le trousseau.`)
      return lu
    } catch {
      console.warn(`[Kua] connexion : le trousseau ne rend pas « ${cle} ».`)
      return "illisible"
    }
  }

  function lireSecours<T>(cle: string, forme: z.ZodType<T>): Lecture<T> {
    const texte = secours.get(cle)
    return texte === undefined ? "absent" : analyser(texte, forme)
  }

  /** Le trousseau d'abord : vide, une fenêtre s'est déconnectée, et celle qui vit sur un secours doit suivre. */
  async function lireAcces(): Promise<Lecture<AccesGarde>> {
    const lu = await lire(CLE_ACCES, Acces)
    if (lu === "absent") return lu
    const garde = lireSecours(CLE_ACCES, Acces)
    return typeof garde === "object" ? garde : lu
  }

  async function lireDemandes(): Promise<Demandes> {
    const garde = lireSecours(CLE_DEMANDES, Demandes)
    const lu = typeof garde === "object" ? garde : await lire(CLE_DEMANDES, Demandes)
    return typeof lu === "object" ? lu : { attentes: [], envois: [] }
  }

  /**
   * Efface ce jeton du secours et du trousseau, chacun pour soi ; un autre, rangé depuis par une autre fenêtre, reste.
   * `partout` (l'utilisateur se déconnecte) : si cette fenêtre vivait sur un secours, le trousseau portait un jeton plus
   * ancien, qui la reconnecterait à la prochaine ouverture : il est effacé aussi.
   */
  async function oublierAcces(jeton: string, partout: boolean): Promise<void> {
    const garde = lireSecours(CLE_ACCES, Acces)
    const surSecours = typeof garde === "object" && garde.jeton === jeton
    if (surSecours) secours.delete(CLE_ACCES)
    const lu = await lire(CLE_ACCES, Acces)
    if (lu === "absent") return
    const autre = typeof lu === "object" && lu.jeton !== jeton
    if (!autre || (surSecours && partout)) await effacer(CLE_ACCES)
  }

  async function effacer(cle: string): Promise<void> {
    try {
      await secrets().delete(cle)
    } catch {
      await secrets()
        .store(cle, VIDE)
        .then(undefined, () => console.warn(`[Kua] connexion : le trousseau refuse d'effacer « ${cle} ».`))
    }
  }

  async function ranger(cle: string, valeur: object): Promise<void> {
    const texte = JSON.stringify(valeur)
    try {
      await secrets().store(cle, texte)
      secours.delete(cle)
    } catch {
      secours.set(cle, texte)
      // Sans l'erreur : elle pourrait citer ce qu'on rangeait.
      console.warn(`[Kua] connexion : le trousseau a refusé « ${cle} », gardé jusqu'à la fermeture de la fenêtre.`)
    }
  }

  return {
    lireAcces,
    rangerAcces: (acces: AccesGarde) => ranger(CLE_ACCES, acces),
    oublierAcces,
    lireDemandes,
    rangerDemandes: (demandes: Demandes) => ranger(CLE_DEMANDES, demandes),
    /** Une fenêtre, celle-ci comprise, a changé l'accès ou les demandes. */
    ecouter: (suite: { acces: () => void; demandes: () => void }) =>
      secrets().onDidChange(({ key }) => {
        if (key === CLE_ACCES) suite.acces()
        if (key === CLE_DEMANDES) suite.demandes()
      }),
  }
}
