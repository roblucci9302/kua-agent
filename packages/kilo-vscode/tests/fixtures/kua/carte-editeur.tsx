// kua_change: fichier propre à Kua (M12b-3b, lot A).
// La carte réelle (PermissionDock) quand l'agent veut changer les réglages de l'éditeur, sous happy-dom, avec les textes de
// Kua : elle nomme le fichier et dit pourquoi Kua demande. La carte d'un fichier ordinaire ne le dit pas.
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

const config = {
  config: () => ({ permission: {} }),
  globalConfig: () => ({ permission: {} }),
  mergedGlobalConfig: () => ({ permission: {} }),
  workspaceConfig: () => ({ permission: {} }),
  homeDir: () => "/home/me",
}

function lire(langue: string, args: PermissionRequest["args"]) {
  const racine = document.createElement("div")
  document.body.append(racine)
  const requete: PermissionRequest = {
    id: "permission-1",
    sessionID: "session-1",
    toolName: "edit",
    patterns: [".vscode/settings.json"],
    always: ["*"],
    args,
  }
  const language = { locale: () => langue, t: (cle: string) => texteKua(langue, cle) ?? cle }
  const dispose = render(
    () => (
      // as never : la carte ne lit que ces quelques valeurs de chaque contexte.
      <SessionContext.Provider value={{ currentSessionID: () => requete.sessionID } as never}>
        <LanguageContext.Provider value={language as never}>
          <ConfigContext.Provider value={config as never}>
            <PermissionDock request={requete} responding={false} showRules={false} onDecide={() => {}} />
          </ConfigContext.Provider>
        </LanguageContext.Provider>
      </SessionContext.Provider>
    ),
    racine,
  )
  const vu = {
    pourquoi: racine.querySelector('[data-kua="editeur"]')?.textContent?.trim(),
    tout: racine.textContent ?? "",
    boutons: racine.querySelectorAll('[data-slot="permission-actions"] button').length,
  }
  dispose()
  racine.remove()
  return vu
}

for (const [langue, pourquoi] of [
  [
    "fr",
    "Ces fichiers règlent l'éditeur, qui peut s'en servir pour lancer des programmes hors de la protection. Relis ce changement\u00a0: Kua te demande à chaque fois.",
  ],
  [
    "en",
    "These files configure the editor, which can use them to start programs outside the protection. Check this change: Kua asks you every time.",
  ],
] as const) {
  const carte = lire(langue, { editorSettings: true })
  assert.equal(carte.pourquoi, pourquoi)
  assert(carte.tout.includes(".vscode/settings.json"), carte.tout)
  assert.equal(carte.boutons, 2, "autoriser une fois, ou refuser : rien d'autre")
  assert.equal(lire(langue, {}).pourquoi, undefined)
}

await window.happyDOM.close()
