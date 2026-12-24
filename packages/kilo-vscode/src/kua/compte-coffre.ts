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
const Acces = z.object({ adresse: z.string(), jeton: Jeton })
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

export type Secrets = Pick<vscode.SecretStorage, "get" | "store" | "onDidChange">

/** Les secrets sont demandés au premier besoin : sans adresse de serveur, Kua n'y touche jamais. */
export function creerCoffre(secrets: () => Secrets) {
  // Ce que le trousseau a refusé d'écrire : gardé le temps de cette fenêtre, pour que la connexion serve quand même.
  const secours = new Map<string, string>()

  async function lire<T>(cle: string, forme: z.ZodType<T>): Promise<T | undefined> {
    try {
      const texte = secours.get(cle) ?? (await secrets().get(cle))
      return texte === undefined ? undefined : forme.safeParse(JSON.parse(texte)).data
    } catch {
      console.warn(`[Kua] connexion : « ${cle} » est illisible dans le trousseau.`)
      return undefined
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
    lireAcces: () => lire(CLE_ACCES, Acces),
    rangerAcces: (acces: AccesGarde) => ranger(CLE_ACCES, acces),
    lireDemandes: async (): Promise<Demandes> => (await lire(CLE_DEMANDES, Demandes)) ?? { attentes: [], envois: [] },
    rangerDemandes: (demandes: Demandes) => ranger(CLE_DEMANDES, demandes),
    /** Une fenêtre, celle-ci comprise, a changé l'accès ou les demandes. */
    ecouter: (suite: { acces: () => void; demandes: () => void }) =>
      secrets().onDidChange(({ key }) => {
        if (key === CLE_ACCES) suite.acces()
        if (key === CLE_DEMANDES) suite.demandes()
      }),
  }
}
