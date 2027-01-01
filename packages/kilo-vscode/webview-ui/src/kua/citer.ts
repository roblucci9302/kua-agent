// kua_change: fichier propre à Kua (« citer un passage »).
// Un passage sélectionné dans une demande ou dans une réponse du fil se cite dans le composeur : un bouton paraît près de
// la sélection, et son clic ajoute le passage en lignes « > » au brouillon, sans rien envoyer. L'ajout passe par le chemin
// de Kilo pour du texte venu de l'éditeur (`appendChatBoxMessage`, PromptInput.tsx).

// Les seuls blocs citables : le texte d'une demande et le texte d'une réponse. Une carte d'outil (un sous-agent y compris)
// ne l'est pas. Toute partie d'une réponse est enveloppée (AssistantMessage.tsx) : c'est son type qui dit l'outil.
const BLOCS = '[data-slot="user-message-text"], [data-component="text-part"] [data-slot="text-part-body"]'
const EXCLUS = '[data-component="tool-part-wrapper"][data-part-type="tool"]'
const MARGE = 8 // entre le bouton et les bords de la fenêtre
const ECART = 6 // entre le bouton et le passage

interface Cible {
  top: number
  bottom: number
  right: number
}
interface Taille {
  width: number
  height: number
}

/** Le passage en citation Markdown, chaque ligne comprise, sans rien couper ; vide s'il ne porte que du blanc. */
export function mettreEnCitation(passage: string): string {
  const lignes = passage.replace(/\r\n?/g, "\n").split("\n")
  const pleine = (ligne: string) => ligne.trim() !== ""
  const debut = lignes.findIndex(pleine)
  if (debut < 0) return ""
  const fin = lignes.findLastIndex(pleine)
  return lignes
    .slice(debut, fin + 1)
    .map((ligne) => (pleine(ligne) ? `> ${ligne}` : ">"))
    .join("\n")
}

/** Sous la fin du passage ; au-dessus de son début s'il n'y a pas la place ; toujours dans la fenêtre. */
export function placer(premier: Cible, dernier: Cible, bouton: Taille, fenetre: Taille) {
  const borner = (valeur: number, max: number) => Math.max(MARGE, Math.min(valeur, max - MARGE))
  const dessous = dernier.bottom + ECART
  const tient = dessous + bouton.height <= fenetre.height - MARGE
  return {
    left: borner(dernier.right - bouton.width, fenetre.width - bouton.width),
    top: borner(tient ? dessous : premier.top - ECART - bouton.height, fenetre.height - bouton.height),
  }
}

/**
 * La sélection, si elle tient dans un seul bloc citable de ce panneau. Qui déborde sur un autre message n'est pas citée :
 * on ne coupe jamais un passage sans le dire. Un triple clic finit au début du bloc suivant sans rien y prendre : admis.
 */
function lireSelection(vue: HTMLElement) {
  const doc = vue.ownerDocument
  const selection = doc.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return
  const range = selection.getRangeAt(0)
  const depart = range.startContainer
  const element = depart.nodeType === depart.ELEMENT_NODE ? (depart as Element) : depart.parentElement // nodeType le dit
  const bloc = element?.closest(BLOCS)
  if (!bloc || !vue.contains(bloc) || bloc.closest(EXCLUS)) return
  if (!bloc.contains(range.endContainer)) {
    const reste = doc.createRange()
    reste.setStart(bloc, bloc.childNodes.length)
    reste.setEnd(range.endContainer, range.endOffset)
    if (reste.toString().trim()) return
  }
  const citation = mettreEnCitation(selection.toString())
  if (!citation) return
  return { citation, range }
}

const versComposeur = (texte: string) =>
  // `ici` : geste fait dans cette vue, qui reste dans sa saisie même à côté (kua/annexe.ts)
  window.postMessage({ type: "appendChatBoxMessage", text: texte, ici: true }, window.origin)

/** Pose le bouton « Citer » d'un panneau (`vue`) ; rend de quoi le retirer avec toutes ses écoutes. */
export function installerCiter(
  vue: HTMLElement,
  textes: () => { texte: string; nom: string },
  envoyer: (texte: string) => void = versComposeur,
): () => void {
  const doc = vue.ownerDocument
  const fenetre = doc.defaultView
  const bouton = doc.createElement("button")
  bouton.type = "button"
  bouton.dataset.kua = "citer"
  bouton.hidden = true
  doc.body.appendChild(bouton)
  const etat = { citation: "", souris: false }

  const cacher = () => {
    bouton.hidden = true
  }
  const montrer = () => {
    const lue = lireSelection(vue)
    if (!lue) return cacher()
    etat.citation = lue.citation
    const libelles = textes()
    bouton.textContent = libelles.texte
    bouton.setAttribute("aria-label", libelles.nom)
    bouton.hidden = false
    // happy-dom ne mesure rien : sans rectangle, le bouton se place au coin.
    const rects = Array.from(lue.range.getClientRects?.() ?? []).filter((r) => r.width > 0 && r.height > 0)
    const entier = lue.range.getBoundingClientRect?.() ?? { top: 0, bottom: 0, right: 0 }
    const place = placer(
      rects[0] ?? entier,
      rects.at(-1) ?? entier,
      { width: bouton.offsetWidth, height: bouton.offsetHeight },
      { width: fenetre?.innerWidth ?? 0, height: fenetre?.innerHeight ?? 0 },
    )
    bouton.style.left = `${place.left}px`
    bouton.style.top = `${place.top}px`
  }

  const surSelection = () => {
    // Le bouton atteint au clavier reste, quoi que devienne la sélection.
    if (doc.activeElement === bouton) return
    if (!etat.souris) return montrer()
    cacher()
  }
  const surAppui = (event: Event) => {
    // Sans cela, l'appui sur le bouton viderait la sélection avant le clic.
    if (event.target === bouton) return event.preventDefault()
    etat.souris = true
    cacher()
  }
  const surRelache = (event: Event) => {
    etat.souris = false
    // La sélection n'est arrêtée qu'après l'événement (un clic dans une sélection la vide).
    if (event.target !== bouton) setTimeout(montrer)
  }
  const surTouche = (event: KeyboardEvent) => {
    if (bouton.hidden) return
    if (event.key === "Escape") {
      // Pris avant ChatView, dont Échap interrompt l'agent.
      event.preventDefault()
      event.stopPropagation()
      return cacher()
    }
    if (event.key !== "Tab" || event.shiftKey || doc.activeElement === bouton) return
    event.preventDefault()
    bouton.focus()
  }
  bouton.addEventListener("click", () => {
    const citation = etat.citation
    cacher()
    bouton.blur()
    // La ligne vide qui suit : le curseur arrive après la citation, hors d'elle.
    envoyer(`${citation}\n\n`)
  })
  bouton.addEventListener("blur", cacher)

  const ecoutes: [EventTarget | null, string, (event: never) => void][] = [
    [doc, "selectionchange", surSelection],
    [doc, "mousedown", surAppui],
    [doc, "mouseup", surRelache],
    [doc, "scroll", cacher],
    [doc, "keydown", surTouche],
    [fenetre, "resize", cacher],
  ]
  for (const [cible, type, ecoute] of ecoutes) cible?.addEventListener(type, ecoute as EventListener, true) // même signature
  return () => {
    for (const [cible, type, ecoute] of ecoutes) cible?.removeEventListener(type, ecoute as EventListener, true) // idem
    bouton.remove()
  }
}
