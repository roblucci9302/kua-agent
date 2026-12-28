// kua_change: fichier propre à Kua (« reprendre mes réglages »). Les extensions de l'autre éditeur : seuls leurs
// identifiants et leurs noms de thèmes sont lus, aucun dossier n'est copié.
import * as fs from "node:fs"
import * as path from "node:path"
import { lireJsonc } from "./jsonc"
import { lireFichier } from "./lecture"
import { estObjet, type Extension, type Laisse, type Objet, type Raison, type Themes } from "./types"

const ECARTEES: ReadonlyArray<readonly [RegExp, Raison]> = [
  [/^github\.copilot(?:-|$)/, "copilot"],
  [/^anysphere\./, "cursor"],
  // Leur licence les réserve aux produits de Microsoft.
  [/^ms-vscode-remote\.|^ms-vscode\.remote-|^ms-vsliveshare\./, "microsoft"],
  [/^ms-python\.vscode-pylance$|^ms-dotnettools\.csdevkit$|^ms-vscode\.cpptools(?:-extension-pack)?$/, "microsoft"],
  // L'agent est déjà dans Kua.
  [/^(?:kilocode|kua)\./, "agent"],
]

/** La forme d'un identifiant du magasin : rien d'autre ne lui est demandé. */
const IDENTIFIANT = /^[\w-]+\.[\w-][\w.-]*$/

function lireObjet(chemin: string): Objet | undefined {
  const lecture = lireFichier(chemin)
  const valeur = lecture.etat === "lu" ? lireJsonc(lecture.texte)?.valeur : undefined
  return estObjet(valeur) ? valeur : undefined
}

/** Les noms de thèmes d'un `contributes`, sous la forme que le réglage attend : `id`, sinon le nom affiché. */
export function themesDe(contributes: unknown, traductions: Objet = {}): Themes {
  const noms = (cle: string) => {
    const liste = estObjet(contributes) ? contributes[cle] : undefined
    if (!Array.isArray(liste)) return []
    return liste.flatMap((theme) => {
      const nom: unknown = estObjet(theme) ? (theme.id ?? theme.label) : undefined
      if (typeof nom !== "string") return []
      const traduit = /^%(.+)%$/.exec(nom)?.[1]
      const lu = traduit ? traductions[traduit] : nom
      return typeof lu === "string" ? [lu] : []
    })
  }
  return { couleurs: noms("themes"), icones: noms("iconThemes"), produit: noms("productIconThemes") }
}

export function reunirThemes(liste: Themes[]): Themes {
  return {
    couleurs: liste.flatMap((t) => t.couleurs),
    icones: liste.flatMap((t) => t.icones),
    produit: liste.flatMap((t) => t.produit),
  }
}

function lireUne(dossier: string): Extension | undefined {
  const manifeste = lireObjet(path.join(dossier, "package.json"))
  if (!manifeste) return undefined
  const id = `${manifeste.publisher}.${manifeste.name}`
  if (typeof manifeste.publisher !== "string" || typeof manifeste.name !== "string") return undefined
  if (!IDENTIFIANT.test(id)) return undefined
  return { id, themes: themesDe(manifeste.contributes, lireObjet(path.join(dossier, "package.nls.json"))) }
}

function dossiers(racine: string, laisses: Laisse[]): string[] {
  try {
    const retirees = lireObjet(path.join(racine, ".obsolete")) ?? {}
    return fs
      .readdirSync(racine, { withFileTypes: true })
      .filter((entree) => !Object.hasOwn(retirees, entree.name))
      .flatMap((entree) => {
        if (entree.isSymbolicLink()) laisses.push({ partie: "extensions", nom: entree.name, raison: "lien" })
        return entree.isDirectory() ? [entree.name] : []
      })
      .sort()
  } catch (err) {
    const absent = err instanceof Error && "code" in err && err.code === "ENOENT"
    if (!absent) laisses.push({ partie: "extensions", nom: path.basename(racine), raison: "illisible" })
    return []
  }
}

export function lireExtensions(racine: string, laisses: Laisse[]): Extension[] {
  const trouvees = new Map<string, Extension>()
  for (const nom of dossiers(racine, laisses)) {
    const extension = lireUne(path.join(racine, nom))
    if (!extension) {
      laisses.push({ partie: "extensions", nom, raison: "abime" })
      continue
    }
    const petit = extension.id.toLowerCase()
    const raison = ECARTEES.find(([motif]) => motif.test(petit))?.[1]
    if (raison) laisses.push({ partie: "extensions", nom: extension.id, raison })
    else trouvees.set(petit, extension)
  }
  return [...trouvees.values()]
}
