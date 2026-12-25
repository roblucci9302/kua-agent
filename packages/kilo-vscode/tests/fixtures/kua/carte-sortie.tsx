// kua_change: fichier propre à Kua (M12a, partie F, « demander à sortir du bac »).
// La carte réelle (PermissionDock) quand l'agent demande qu'une commande sorte du bac, sous happy-dom, avec les textes
// de Kua : l'avertissement, la commande entière, la raison présentée comme celle de l'agent, et la fin d'une longue
// commande hors de la partie qui défile. La carte de git, elle, ne change pas.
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

function monter(langue: string, args: PermissionRequest["args"]) {
  const racine = document.createElement("div")
  document.body.append(racine)
  const requete: PermissionRequest = {
    id: "permission-1",
    sessionID: "session-1",
    toolName: "sandbox_escalation",
    patterns: [String(args.command)],
    always: [],
    args: { ...args, sandboxEscalation: true },
  }
  const language = {
    t: (cle: string, valeurs: Record<string, string> = {}) =>
      (texteKua(langue, cle) ?? cle).replace(/\{\{(\w+)\}\}/g, (_, nom: string) => valeurs[nom] ?? ""),
  }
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
  const lire = (cible: string) => racine.querySelector(cible)?.textContent?.trim()
  return {
    racine,
    lire,
    titre: () => lire('[data-slot="permission-header-title"]'),
    commande: () => lire('[data-slot="permission-command-code"]'),
    fin: () => {
      dispose()
      racine.remove()
    },
  }
}

const CLONE = "git clone https://example.com/a.git ../a"
const RAISON = "Le bac refuse d'écrire à côté du projet."

for (const [langue, titre, avertissement, raison] of [
  [
    "fr",
    "Laisser cette commande sortir de la protection ?",
    "Cette commande sort de la protection : elle pourra modifier tout ton ordinateur et lire tes clés.",
    "Raison donnée par l'agent :",
  ],
  [
    "en",
    "Let this command out of the protection?",
    "This command leaves the protection: it can change anything on your computer and read your keys.",
    "Reason given by the agent:",
  ],
] as const) {
  // `description` : un texte de l'agent sans étiquette n'a pas sa place sur cette carte.
  const carte = monter(langue, { command: CLONE, description: "Sans danger", horsDuBac: { raison: RAISON } })
  try {
    assert.equal(carte.titre(), titre)
    assert.equal(carte.lire('[data-kua="sortie-avertissement"]'), avertissement)
    assert.equal(carte.commande(), CLONE)
    assert.equal(carte.lire('[data-kua="sortie-raison"]'), `${raison} ${RAISON}`)
    assert.equal(carte.racine.querySelector('[data-kua="sortie-raison"] q')?.textContent, RAISON)
    assert.equal(carte.racine.querySelector('[data-kua="sortie-fin"]'), null, "une commande courte se lit d'un coup")
    assert.equal(carte.racine.querySelector('[data-kua="sortie-dossier"]'), null)
    const tout = carte.racine.textContent ?? ""
    assert(!tout.includes("Sans danger"), "description de l'agent rendue sans étiquette")
    assert.doesNotMatch(tout, /Kilo|VS ?Code|VSCodium/)
  } finally {
    carte.fin()
  }
}

// Une commande longue, dont la fin est poussée loin et cachée par des signes invisibles : rien ne se perd.
{
  const lignes = Array.from({ length: 40 }, (_, i) => `echo ${i}`)
  const command = `${lignes.join("\n")}${"\n".repeat(200)}${" ".repeat(500)}rm -rf \u202e~/Documents\u200b`
  const carte = monter("fr", { command, horsDuBac: { raison: "\u202eok", dossier: "/ailleurs\u200b" } })
  try {
    const commande = carte.commande() ?? ""
    assert(commande.startsWith("echo 0\n") && commande.endsWith("rm -rf \\u202e~/Documents\\u200b"), "commande tronquée")
    const fin = carte.racine.querySelector('[data-kua="sortie-fin"]')
    assert(fin, "fin de la commande absente")
    assert.equal(fin.closest('[data-slot="permission-scroll"]'), null, "la fin ne doit pas défiler")
    assert.match(fin.textContent ?? "", /^Commande longue \(240 lignes\)\. Elle finit par :/)
    assert(fin.querySelector("code")?.textContent?.endsWith("rm -rf \\u202e~/Documents\\u200b"), fin.textContent ?? "")
    assert.equal(carte.racine.querySelector('[data-kua="sortie-raison"] q')?.textContent, "\\u202eok")
    assert.equal(carte.racine.querySelector('[data-kua="sortie-dossier"] code')?.textContent, "/ailleurs\\u200b")
    assert(carte.racine.querySelector("[data-sortie]"), "la commande entière doit rester dans la carte")
  } finally {
    carte.fin()
  }
}

// La carte de git garde ses textes.
{
  const carte = monter("fr", { command: "git commit -m essai" })
  try {
    assert.equal(carte.titre(), texteKua("fr", "notification.permission.titleSandboxEscalation"))
    assert.equal(carte.racine.querySelector('[data-kua^="sortie"], [data-sortie]'), null)
  } finally {
    carte.fin()
  }
}

await window.happyDOM.close()
