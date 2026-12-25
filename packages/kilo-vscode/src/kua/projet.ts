// kua_change: fichier propre à Kua (M12b-1). Ce que le moteur dit des programmes fournis par un projet, dans la langue de
// l'utilisateur. Le moteur écrit une phrase en anglais et, dans `detail`, ce qu'elle raconte
// (`opencode/src/kua/projet-textes.ts`) : seul ce détail est lu ici. Ces avertissements passent avant les autres.
import type { ConfigWarningsResponse } from "@kilocode/sdk/v2/client"

type Avertissement = ConfigWarningsResponse[number]
type Traduire = (cle: string, valeurs?: Record<string, string | number>) => string

const MARQUE = "kua:projet "
/** Un projet peut fournir des centaines de fichiers : la phrase en nomme quelques-uns. */
const NOMS_MAX = 5

function lire(detail: string | undefined): Record<string, unknown> | undefined {
  if (!detail?.startsWith(MARQUE)) return undefined
  try {
    const lu: unknown = JSON.parse(detail.slice(MARQUE.length))
    return typeof lu === "object" && lu !== null ? { ...lu } : undefined
  } catch {
    return undefined
  }
}

function nommer(valeur: unknown) {
  const noms = Array.isArray(valeur) ? valeur.filter((nom) => typeof nom === "string") : []
  const reste = noms.length - NOMS_MAX
  return noms.slice(0, NOMS_MAX).join(", ") + (reste > 0 ? ` (+${reste})` : "")
}

function phrase(avis: Record<string, unknown>, t: Traduire): string | undefined {
  if (avis.sorte === "memeNom" || avis.sorte === "dossier")
    return t(`kua.projet.${avis.sorte}`, { serveurs: nommer(avis.serveurs) })
  if (avis.sorte !== "programmes") return undefined
  const liste = [
    ["greffons", nommer(avis.greffons)],
    ["outils", nommer(avis.outils)],
    ["shell", nommer([avis.shell])],
  ].flatMap(([sorte, noms]) => (noms ? [t(`kua.projet.${sorte}`, { noms })] : []))
  return t("kua.projet.programmes", { reglages: String(avis.reglages), liste: liste.join(" ; ") })
}

/** Les avertissements à montrer, ceux de Kua d'abord ; un détail illisible laisse la phrase du moteur. */
export function traduireAvertissements(liste: readonly Avertissement[], t: Traduire): Avertissement[] {
  const deKua = liste.filter(({ detail }) => detail?.startsWith(MARQUE))
  const autres = liste.filter((un) => !deKua.includes(un))
  return [
    ...deKua.map(({ path, message, detail }) => {
      const avis = lire(detail)
      return { path, message: (avis && phrase(avis, t)) ?? message }
    }),
    ...autres,
  ]
}
