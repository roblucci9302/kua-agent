// kua_change: fichier de Kua. Une modification ou un fichier affiché avant que le coloriseur soit prêt ne doit pas
// rester vide : Pierre, hors de ses ouvriers (la première vue), n'écrit rien tant qu'il n'a pas la grammaire, qui est
// dans le second fichier de la page (lente à venir, ou jamais). On prépare alors le coloriseur sans grammaire et on
// redemande un rendu : le texte paraît sans couleur, puis Pierre le colore quand la grammaire arrive.
// La bibliothèque n'est pas modifiée : seules ses deux méthodes de rendu sont entourées.

import { DiffHunksRenderer, FileRenderer, getHighlighterOptions, getSharedHighlighter } from "@pierre/diffs"

type Rendu = {
  options: Parameters<typeof getHighlighterOptions>[1]
  highlighter?: unknown
  workerManager?: { isWorkingPool: () => boolean }
  renderCache?: { result?: unknown }
  onRenderUpdate?: () => void
}
type Methode = (this: Rendu, ...tout: unknown[]) => unknown

function lisible(prototype: object, nom: "renderDiff" | "renderFile") {
  const methodes = prototype as Record<string, Methode>
  const origine = methodes[nom]!
  methodes[nom] = function (...tout) {
    const rendu = origine.apply(this, tout)
    if (rendu !== undefined || this.workerManager?.isWorkingPool() === true) return rendu
    void getSharedHighlighter(getHighlighterOptions("text", this.options))
      .then((highlighter) => {
        this.highlighter = highlighter
        // Rien à redemander si la couleur est arrivée entre-temps, ou si la vue est partie.
        if (this.renderCache && this.renderCache.result === undefined) this.onRenderUpdate?.()
      })
      .catch((err: unknown) => console.error("[Kua] texte sans coloriseur", err))
    return rendu
  }
}

lisible(DiffHunksRenderer.prototype, "renderDiff")
lisible(FileRenderer.prototype, "renderFile")
