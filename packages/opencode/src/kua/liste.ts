// kua_change: module de Kua (M4b-2, « vitesse et panne ») : la liste des modèles donnée au moteur après son démarrage.
//
// Le moteur parti sans aucun modèle (notre serveur était absent) reçoit la liste par `PUT /kua/modeles` (jeton-route.ts),
// au lieu d'être relancé : ses terminaux et ses conversations restent. Elle entre dans KILO_CONFIG_CONTENT, que
// config/config.ts relit à chaque chargement ; seuls les quatre champs que l'extension y met (configurerModeles,
// packages/kilo-vscode/src/kua/modeles.ts) sont changés, et une fois seulement : une liste pleine n'est pas remplacée.
// Ce texte est lu avec toute confiance : le corps est donc comparé champ par champ à celui de l'extension, sans rien
// d'autre, et sans référence à un fichier ou à une variable. L'adresse et le paquet de chaque modèle ne sont pas jugés
// ici : jeton.ts les refuse à chaque appel.
import z from "zod"
import { FOURNISSEUR } from "./jeton"

/** Autant que la liste lue par l'extension (packages/kilo-vscode/src/kua/acces.ts). */
const MAX_OCTETS = 256 * 1024
/** Ce que config/variable.ts remplacerait par le contenu d'un fichier ou d'une variable de l'utilisateur. */
const REFERENCE = /\{(file|env):/

const modele = z.strictObject({
  id: z.string().min(1),
  name: z.string().min(1),
  tool_call: z.boolean(),
  temperature: z.boolean(),
  reasoning: z.boolean(),
  attachment: z.boolean(),
  modalities: z.strictObject({ input: z.array(z.enum(["text", "image"])), output: z.array(z.literal("text")) }),
  interleaved: z.union([z.string(), z.literal(false)]),
  limit: z.strictObject({
    context: z.number().positive(),
    input: z.number().positive(),
    output: z.number().positive(),
  }),
  provider: z.strictObject({ npm: z.string(), api: z.string() }),
  variants: z.record(z.string(), z.record(z.string(), z.unknown())),
})

const liste = z
  .strictObject({
    enabled_providers: z.tuple([z.literal(FOURNISSEUR)]),
    model: z.string(),
    small_model: z.string(),
    provider: z.strictObject({
      [FOURNISSEUR]: z.strictObject({
        name: z.string(),
        env: z.tuple([]),
        whitelist: z.array(z.string()).min(1),
        blacklist: z.tuple([]),
        options: z.strictObject({ apiKey: z.string() }),
        models: z.record(z.string(), modele),
      }),
    }),
  })
  .refine(({ model, small_model, provider }) => {
    const { whitelist, models } = provider[FOURNISSEUR]
    const servis = whitelist.map((cle) => `${FOURNISSEUR}/${cle}`)
    const memes = whitelist.length === Object.keys(models).length && whitelist.every((cle) => Object.hasOwn(models, cle))
    return memes && servis.includes(model) && servis.includes(small_model)
  })
export type Liste = z.infer<typeof liste>

function lireJson(texte: string): unknown {
  try {
    return JSON.parse(texte)
  } catch {
    return undefined
  }
}

/** La liste que porte ce corps, ou `undefined` ; sans dire pourquoi, le corps n'étant jamais répété. */
export function lire(texte: string): Liste | undefined {
  if (Buffer.byteLength(texte) > MAX_OCTETS) return undefined
  const lue = liste.safeParse(lireJson(texte))
  return lue.success && !REFERENCE.test(JSON.stringify(lue.data)) ? lue.data : undefined
}

const sansModele = z.looseObject({
  provider: z.looseObject({ [FOURNISSEUR]: z.looseObject({ whitelist: z.tuple([]) }) }),
})

const avecModeles = z.looseObject({
  provider: z.looseObject({ [FOURNISSEUR]: z.looseObject({ whitelist: z.array(z.string()).min(1) }) }),
})

/** Ce moteur a déjà ses modèles, du lancement ou d'un don dont l'extension n'a pas eu la réponse. */
export const pourvue = () => avecModeles.safeParse(lireJson(process.env.KILO_CONFIG_CONTENT ?? "")).success

/** Met la liste à la place de la liste VIDE du lancement ; faux, sans rien changer, si elle n'y est pas. */
export function poser(recue: Liste): boolean {
  const enPlace = sansModele.safeParse(lireJson(process.env.KILO_CONFIG_CONTENT ?? ""))
  if (!enPlace.success) return false
  process.env.KILO_CONFIG_CONTENT = JSON.stringify({ ...enPlace.data, ...recue })
  return true
}

export * as KuaListe from "./liste"
