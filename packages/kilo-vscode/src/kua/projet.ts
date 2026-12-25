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

/** Les mêmes que dans le moteur : un nom du projet ne s'affiche que court et sans rien qui fasse un lien ou une phrase. */
const SUR = /^[\p{L}\p{M}\p{N}@._~^/+-]{1,100}$/u
const SUR_AVEC_ESPACE = /^[\p{L}\p{M}\p{N}@._~^/+ -]{1,100}$/u

/** Aussi pour la question sur le script de préparation (script-preparation.ts). */
export function nommer(valeur: unknown, inhabituel: string, forme = SUR) {
  const noms = Array.isArray(valeur) ? valeur.filter((nom) => typeof nom === "string") : []
  const surs = noms.filter((nom) => forme.test(nom))
  const reste = surs.length - NOMS_MAX
  const dits = [...surs.slice(0, NOMS_MAX), ...(surs.length < noms.length ? [inhabituel] : [])]
  return dits.join(", ") + (reste > 0 ? ` (+${reste})` : "")
}

function phrase(avis: Record<string, unknown>, t: Traduire): string | undefined {
  const [programme, serveur] = [t("kua.projet.nomDeProgramme"), t("kua.projet.nomDeServeur")]
  // L'utilisateur a lui-même écrit ces noms-là.
  if (avis.sorte === "memeNom" || avis.sorte === "dossier")
    return t(`kua.projet.${avis.sorte}`, { serveurs: nommer(avis.serveurs, serveur, SUR_AVEC_ESPACE) })
  if (avis.sorte === "confusion") return t("kua.projet.confusion", { serveurs: nommer(avis.serveurs, serveur) })
  if (avis.sorte === "reference") {
    const nom = nommer([avis.nom], t("kua.projet.nomDeValeur"))
    return t("kua.projet.reference", { nom, reglages: String(avis.reglages) })
  }
  if (avis.sorte !== "programmes") return undefined
  const liste = [
    ["greffons", nommer(avis.greffons, programme)],
    ["outils", nommer(avis.outils, programme)],
    ["shell", nommer([avis.shell], programme)],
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
