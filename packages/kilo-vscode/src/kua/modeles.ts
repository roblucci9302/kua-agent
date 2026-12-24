// kua_change: module de Kua (M4b-1, « Kua répond par notre serveur ») : de la liste du serveur à la configuration du moteur.
// Forme seule, pour que les essais échouent sur leurs assertions ; le code suit.
type Variante = Record<string, unknown>
const FOURNISSEUR_KUA = "kua"

export function lireAdresse(_valeur: string | undefined): string | undefined {
  return ""
}

export type ModeleMoteur = {
  id: string
  name: string
  tool_call: boolean
  temperature: boolean
  reasoning: boolean
  attachment: boolean
  modalities: { input: ("text" | "image")[]; output: "text"[] }
  interleaved: string | false
  limit: { context: number; input: number; output: number }
  provider: { npm: string; api: string }
  variants: Record<string, Variante>
}

export type ConfigurationModeles = {
  enabled_providers: string[]
  /** `null` : aucun modèle ; efface aussi celui que donnerait un projet. */
  model: string | null
  small_model: string | null
  provider: Record<
    typeof FOURNISSEUR_KUA,
    {
      name: string
      env: string[]
      whitelist: string[]
      blacklist: string[]
      options: { apiKey: string }
      models: Record<string, ModeleMoteur>
    }
  >
}

export function configurerModeles(_adresse: string | undefined, _reponse: unknown): ConfigurationModeles {
  return {
    enabled_providers: [],
    model: null,
    small_model: null,
    provider: {
      [FOURNISSEUR_KUA]: { name: "", env: [], whitelist: [], blacklist: [], options: { apiKey: "" }, models: {} },
    },
  }
}
