// kua_change: fichier propre à Kua. « Refuser ce morceau », dans la page des différences : posé par la place d'annotation du
// composant de différences, sous la dernière ligne changée du morceau. L'extension reçoit le texte exact du morceau
// (src/kua/refuser.ts), jamais son rang : la page peut avoir un temps de retard.
import type { DiffLineAnnotation } from "@pierre/diffs"
import { lireCorrectif } from "../../../src/kua/morceaux"
import type { WorktreeFileDiff } from "../types/messages"
import { texteKua } from "./textes"

export interface MorceauMeta {
  type: "morceau"
  file: string
  texte: string
  lignes: [number, number]
  /** Un refus est en cours sur ce fichier. */
  attente: boolean
}

/** Un fichier créé ou supprimé n'a qu'un morceau, lui-même : son bouton est celui du fichier. */
export function annotationsMorceaux(diff: WorktreeFileDiff, attente: boolean): DiffLineAnnotation<MorceauMeta>[] {
  if (diff.status !== "modified" || diff.kind || !diff.patch) return []
  return (lireCorrectif(diff.patch)?.morceaux ?? []).map(({ texte, apres, fin }): DiffLineAnnotation<MorceauMeta> => {
    const debut = apres.debut + 1
    const lignes: [number, number] = [debut, Math.max(debut, apres.debut + apres.lignes.length)]
    return { side: fin.cote, lineNumber: fin.ligne, metadata: { type: "morceau", file: diff.file, texte, lignes, attente } }
  })
}

export function boutonMorceau(meta: MorceauMeta, langue: string, refuser: (file: string, texte: string) => void): HTMLElement {
  const hote = document.createElement("div")
  hote.style.cssText = "display:flex;justify-content:flex-end;padding:2px 8px"
  const bouton = document.createElement("button")
  bouton.type = "button"
  // L'allure du bouton de Kilo « Rétablir le fichier » : petit, sans fond, rouge au survol.
  bouton.className = "am-diff-revert-btn kua-refuser-morceau"
  bouton.dataset.component = "button"
  bouton.dataset.size = "small"
  bouton.dataset.variant = "ghost"
  bouton.disabled = meta.attente
  const texte = texteKua(langue, "kua.refuser.morceau") ?? ""
  const [debut, fin] = meta.lignes
  const valeurs: Record<string, string> = { debut: `${debut}`, fin: `${fin}`, nom: meta.file.split("/").at(-1) ?? "" }
  const nom = texteKua(langue, "kua.refuser.morceau.nom") ?? ""
  bouton.textContent = texte
  bouton.setAttribute("aria-label", nom.replace(/{{(\w+)}}/g, (_, cle: string) => valeurs[cle] ?? ""))
  bouton.addEventListener("click", (event) => {
    event.stopPropagation()
    if (bouton.disabled) return
    bouton.disabled = true
    refuser(meta.file, meta.texte)
  })
  hote.append(bouton)
  return hote
}
