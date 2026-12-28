// kua_change: fichier propre à Kua (« reprendre mes réglages »). Lire l'autre éditeur, puis préparer ce que chaque
// fichier de Kua recevrait. Rien n'est écrit ici.
import * as fs from "node:fs"
import * as path from "node:path"
import { lireExtensions } from "./extensions"
import { extraitsAAjouter, raccourcisAAjouter, reglagesAAjouter } from "./fusion"
import { ajouter, estVide, lireJsonc } from "./jsonc"
import { lireFichier } from "./lecture"
import type { Source } from "./sources"
import { trierExtraits, trierRaccourcis, trierReglages } from "./tri"
import { estObjet, type Changement, type Inventaire, type Laisse, type Objet, type Partie, type Themes } from "./types"

type Forme = "{}" | "[]"
const conforme = (forme: Forme, valeur: unknown) => (forme === "{}" ? estObjet(valeur) : Array.isArray(valeur))

interface Ouvert {
  lu: string | null
  valeur: unknown
}

/** `lu` vaut `null` pour un fichier absent ; `undefined` en retour : laissé, et dit. */
function ouvrir(chemin: string, partie: Partie, forme: Forme, laisses: Laisse[]): Ouvert | undefined {
  const nom = path.basename(chemin)
  const lecture = lireFichier(chemin)
  if (lecture.etat === "laisse") {
    laisses.push({ partie, nom, raison: lecture.raison })
    return undefined
  }
  const lu = lecture.etat === "lu" ? lecture.texte : null
  const vide: unknown = forme === "{}" ? {} : []
  if (lu === null || estVide(lu)) return { lu, valeur: vide }
  const valeur = lireJsonc(lu)?.valeur
  if (conforme(forme, valeur)) return { lu, valeur }
  laisses.push({ partie, nom, raison: "abime" })
  return undefined
}

/** Les fichiers d'extraits d'un dossier ; un dossier lié est laissé. */
function fichiersExtraits(dossier: string, laisses: Laisse[]): string[] {
  try {
    if (fs.lstatSync(dossier).isSymbolicLink()) {
      laisses.push({ partie: "extraits", nom: "snippets", raison: "lien" })
      return []
    }
    return fs
      .readdirSync(dossier)
      .filter((nom) => /\.(?:json|code-snippets)$/.test(nom))
      .sort()
  } catch (err) {
    const absent = err instanceof Error && "code" in err && err.code === "ENOENT"
    if (!absent) laisses.push({ partie: "extraits", nom: "snippets", raison: "illisible" })
    return []
  }
}

export function lireSource(source: Source): Inventaire {
  const laisses: Laisse[] = []
  const chez = (nom: string) => path.join(source.utilisateur, nom)
  const objet = (nom: string, partie: Partie) => ouvrir(chez(nom), partie, "{}", laisses)?.valeur as Objet | undefined
  // as : `ouvrir` a vérifié la forme demandée.
  const raccourcis = ouvrir(chez("keybindings.json"), "raccourcis", "[]", laisses)?.valeur as unknown[] | undefined
  return {
    reglages: trierReglages(objet("settings.json", "reglages") ?? {}, laisses),
    raccourcis: trierRaccourcis(raccourcis ?? [], laisses),
    extraits: fichiersExtraits(chez("snippets"), laisses).map((fichier) => ({
      fichier,
      contenu: trierExtraits(objet(path.join("snippets", fichier), "extraits") ?? {}, laisses),
    })),
    extensions: lireExtensions(source.extensions, laisses),
    laisses,
  }
}

export function preparer(inventaire: Inventaire, kua: string, themes: Themes) {
  const laisses: Laisse[] = []
  const fichiers: Changement[] = []
  const completer = (partie: Partie, nom: string, forme: Forme, entrees: (valeur: unknown) => string[]) => {
    const chemin = path.join(kua, nom)
    const ouvert = ouvrir(chemin, partie, forme, laisses)
    if (!ouvert) return
    const neuves = entrees(ouvert.valeur)
    if (!neuves.length) return
    const nouveau = ajouter(ouvert.lu, forme, neuves)
    // Jamais un fichier que l'éditeur ne saurait pas relire.
    if (!lireJsonc(nouveau)) return void laisses.push({ partie, nom: path.basename(nom), raison: "abime" })
    fichiers.push({ partie, chemin, lu: ouvert.lu, nouveau, ajoutes: neuves.length })
  }
  const { reglages, raccourcis, extraits } = inventaire
  // Les `as` de ce qui suit : `ouvrir` a vérifié la forme (`{}` ou `[]`) avant de rendre la valeur.
  if (Object.keys(reglages).length)
    completer("reglages", "settings.json", "{}", (v) => reglagesAAjouter(reglages, v as Objet, themes, laisses))
  if (raccourcis.length)
    completer("raccourcis", "keybindings.json", "[]", (v) => raccourcisAAjouter(raccourcis, v as unknown[], laisses))
  for (const { fichier, contenu } of extraits) {
    if (!Object.keys(contenu).length) continue
    completer("extraits", path.join("snippets", fichier), "{}", (v) => extraitsAAjouter(contenu, v as Objet, laisses))
  }
  return { fichiers, laisses }
}
