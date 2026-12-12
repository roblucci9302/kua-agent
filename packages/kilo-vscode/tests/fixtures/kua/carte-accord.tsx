// kua_change: fichier propre à Kua (N4, « la carte d'accord »).
// La carte d'accord réelle (PermissionDock) telle que ChatView la rend chez Kua (règles d'auto-approbation non
// rendues), sous happy-dom, avec les textes de Kua (texteKua). Règles (décision 23) : « Refuser » et Échap
// envoient `reject` sans raison au premier geste, sans champ de raison ; « Autoriser une fois » ne se donne que
// par le bouton (clic, ou Entrée quand il a le focus) : la carte vit dans le fil défilant et peut être hors de
// vue, une Entrée tapée ailleurs n'autorise rien ; une carte qui attend déjà la réponse du moteur n'envoie
// rien ; Échap dans une fenêtre de dialogue ne refuse pas.
import assert from "node:assert/strict"
import { Window } from "happy-dom"
import type { PermissionRequest } from "../../../webview-ui/src/types/messages"

const window = new Window()
Object.assign(globalThis, {
  window,
  document: window.document,
  Node: window.Node,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  SVGElement: window.SVGElement,
  customElements: window.customElements,
  Event: window.Event,
  MutationObserver: window.MutationObserver,
  getComputedStyle: window.getComputedStyle.bind(window),
  requestAnimationFrame: window.requestAnimationFrame.bind(window),
  cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
})

// Les modules de la vue lisent `window` à l'import : ils se chargent après l'installation de happy-dom.
const { render } = await import("solid-js/web")
const { SessionContext } = await import("../../../webview-ui/src/context/session")
const { LanguageContext } = await import("../../../webview-ui/src/context/language")
const { ConfigContext } = await import("../../../webview-ui/src/context/config")
const { PermissionDock } = await import("../../../webview-ui/src/components/chat/PermissionDock")
const { texteKua } = await import("../../../webview-ui/src/kua/textes")

type Appel = { reponse: string; approuvees: string[]; refusees: string[]; retirees: string[]; raison?: string }

const COMMANDE = "printf 'kua' > commande-lancee.txt"
const requete: PermissionRequest = {
  id: "permission-1",
  sessionID: "session-1",
  toolName: "bash",
  patterns: [COMMANDE],
  always: ["printf *"],
  args: { command: COMMANDE, rules: ["printf *"] },
}
const config = {
  config: () => ({ permission: {} }),
  globalConfig: () => ({ permission: {} }),
  mergedGlobalConfig: () => ({ permission: {} }),
  workspaceConfig: () => ({ permission: {} }),
  homeDir: () => "/home/me",
}
Object.defineProperty(document, "hasFocus", { value: () => true })

const REFUS: Appel = { reponse: "reject", approuvees: [], refusees: [], retirees: [], raison: undefined }
const UNE_FOIS: Appel = { reponse: "once", approuvees: [], refusees: [], retirees: [], raison: undefined }

function monter(langue: string, repondEnCours = false) {
  const racine = document.createElement("div")
  document.body.append(racine)
  const appels: Appel[] = []
  const language = { t: (cle: string) => texteKua(langue, cle) ?? cle }
  const session = { currentSessionID: () => requete.sessionID }
  const dispose = render(
    () => (
      <SessionContext.Provider value={session as never}>
        <LanguageContext.Provider value={language as never}>
          <ConfigContext.Provider value={config as never}>
            <PermissionDock
              request={requete}
              responding={repondEnCours}
              showRules={false}
              onDecide={(_id, reponse, approuvees, refusees, retirees, raison) => {
                appels.push({ reponse, approuvees, refusees, retirees, raison })
              }}
            />
          </ConfigContext.Provider>
        </LanguageContext.Provider>
      </SessionContext.Provider>
    ),
    racine,
  )
  const carte = racine.querySelector('[data-component="permission-shortcuts"]')
  assert(carte, "carte d'accord absente")
  // happy-dom n'a pas de mise en page : la carte montée est visible pour son écoute du clavier.
  Object.defineProperty(carte, "getClientRects", { value: () => [{ width: 800, height: 400 }] })
  const boutons = () => [...racine.querySelectorAll<HTMLButtonElement>('[data-slot="permission-actions"] button')]
  const champDeRaison = () =>
    racine.querySelector('textarea, [data-slot="permission-feedback"], [data-slot="permission-feedback-input"]')
  return {
    racine,
    appels,
    boutons,
    champDeRaison,
    fin: () => {
      dispose()
      racine.remove()
    },
  }
}

const touche = (cle: string, cible: EventTarget = document.body) =>
  cible.dispatchEvent(new window.KeyboardEvent("keydown", { key: cle, bubbles: true, cancelable: true }))

// Nominal : un clic sur « Refuser » envoie le refus sans raison, au premier clic, sans champ de raison.
{
  const carte = monter("fr")
  try {
    const refuser = carte.boutons()[1]
    assert(refuser, "bouton Refuser absent")
    refuser.click()
    assert.deepEqual(carte.appels, [REFUS], "un clic sur Refuser doit envoyer le refus, sans raison")
    assert.equal(carte.champDeRaison(), null, "aucun champ de raison après le clic sur Refuser")
  } finally {
    carte.fin()
  }
}

// Nominal : Échap refuse au premier appui, sans champ de raison.
{
  const carte = monter("fr")
  try {
    touche("Escape")
    assert.deepEqual(carte.appels, [REFUS], "Échap doit envoyer le refus, sans raison")
    assert.equal(carte.champDeRaison(), null, "aucun champ de raison après Échap")
  } finally {
    carte.fin()
  }
}

// Entrée sur un bouton qui a le focus : le navigateur l'active (clic natif) si keydown n'est pas annulé.
// happy-dom ne le fait pas toujours ; on rejoue ce clic natif une seule fois, sans le doubler.
function entreeSurBouton(bouton: HTMLButtonElement) {
  let clics = 0
  const compter = () => clics++
  bouton.addEventListener("click", compter)
  bouton.focus()
  const nonAnnule = touche("Enter", bouton)
  if (nonAnnule && clics === 0) bouton.click()
  bouton.removeEventListener("click", compter)
}

// Nominal : un clic sur « Autoriser une fois » autorise une fois.
{
  const carte = monter("fr")
  try {
    carte.boutons()[0]?.click()
    assert.deepEqual(carte.appels, [UNE_FOIS], "un clic sur Autoriser une fois doit autoriser une fois")
  } finally {
    carte.fin()
  }
}

// Nominal : Entrée avec le focus sur « Autoriser une fois » autorise une fois, une seule.
{
  const carte = monter("fr")
  try {
    const autoriser = carte.boutons()[0]
    assert(autoriser, "bouton Autoriser une fois absent")
    entreeSurBouton(autoriser)
    assert.deepEqual(carte.appels, [UNE_FOIS], "Entrée sur le bouton doit autoriser une fois")
  } finally {
    carte.fin()
  }
}

// Échec : Entrée envoyée au document, focus hors de la carte (corps de page) : la carte peut être hors de vue
// dans le fil, rien n'est autorisé.
{
  const carte = monter("fr")
  try {
    touche("Enter")
    assert.deepEqual(carte.appels, [], "Entrée hors de la carte ne doit rien autoriser")
  } finally {
    carte.fin()
  }
}

// Échec : Entrée dans le composeur vide, focus hors de la carte : rien n'est autorisé.
{
  const carte = monter("fr")
  const composeur = document.createElement("textarea")
  composeur.className = "prompt-input"
  document.body.append(composeur)
  try {
    composeur.focus()
    touche("Enter", composeur)
    assert.deepEqual(carte.appels, [], "Entrée dans le composeur vide ne doit rien autoriser")
  } finally {
    composeur.remove()
    carte.fin()
  }
}

// Forme et textes : titre, deux boutons dans l'ordre, aucune règle d'auto-approbation, en français et en anglais.
for (const [langue, titre, libelles] of [
  ["fr", "Attend ton accord", ["Autoriser une fois", "Refuser"]],
  ["en", "Waiting for your approval", ["Allow once", "Deny"]],
] as const) {
  const carte = monter(langue)
  try {
    const lu = carte.racine.querySelector('[data-slot="permission-header-title"]')?.textContent?.trim()
    assert.equal(lu, titre, `titre de la carte (« ${langue} »)`)
    assert.deepEqual(
      carte.boutons().map((b) => b.textContent?.trim()),
      [...libelles],
      `boutons de la carte (« ${langue} »)`,
    )
    assert.equal(
      carte.racine.querySelector('[data-slot="permission-rules-section"], [data-slot="permission-rules-header"]'),
      null,
      `règles d'auto-approbation rendues (« ${langue} »)`,
    )
    assert.equal(carte.appels.length, 0, "monter la carte n'envoie rien")
  } finally {
    carte.fin()
  }
}

// Limite : la carte attend déjà la réponse du moteur ; ni le clic ni Échap n'envoient un second refus.
{
  const carte = monter("fr", true)
  try {
    carte.boutons()[1]?.click()
    touche("Escape")
    assert.deepEqual(carte.appels, [], "une carte en attente du moteur n'envoie rien")
    assert.equal(carte.champDeRaison(), null, "aucun champ de raison sur une carte en attente")
  } finally {
    carte.fin()
  }
}

// Échec : Échap dans une fenêtre de dialogue ouverte par-dessus ne refuse pas la commande.
{
  const carte = monter("fr")
  const dialogue = document.createElement("div")
  dialogue.setAttribute("data-component", "dialog")
  const bouton = document.createElement("button")
  dialogue.append(bouton)
  document.body.append(dialogue)
  try {
    touche("Escape", bouton)
    assert.deepEqual(carte.appels, [], "Échap dans un dialogue ne doit pas refuser")
  } finally {
    dialogue.remove()
    carte.fin()
  }
}

await window.happyDOM.close()
