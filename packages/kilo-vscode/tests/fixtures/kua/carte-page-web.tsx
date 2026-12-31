// kua_change: fichier propre à Kua (M12c-2, partie c, « un site inconnu se demande une fois par conversation »).
// La carte réelle (PermissionDock) quand l'agent veut lire une page d'un site inconnu, sous happy-dom, avec les textes de
// Kua : le site dans le titre, l'adresse entière dessous, lisible jusqu'au bout. Acceptée, puis refusée.
import assert from "node:assert/strict"
import { Window } from "happy-dom"
import { resolveTemplate } from "../../../webview-ui/src/context/language-utils"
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

const vide = () => ({ permission: {} })
const config = {
  config: vide,
  globalConfig: vide,
  mergedGlobalConfig: vide,
  workspaceConfig: vide,
  homeDir: () => "/home/me",
}

function monter(
  langue: string,
  url: string,
  marque: Record<string, unknown> = { siteInconnu: true, sandboxEscalation: true },
  outil = { toolName: "webfetch", patterns: [url] },
) {
  const racine = document.createElement("div")
  document.body.append(racine)
  const reponses: string[] = []
  const requete: PermissionRequest = {
    id: "permission-1",
    sessionID: "session-1",
    ...outil,
    always: [],
    args: { url, ...marque },
  }
  const language = {
    locale: () => langue,
    t: (cle: string, valeurs?: Record<string, string>) => resolveTemplate(texteKua(langue, cle) ?? cle, valeurs),
  }
  const dispose = render(
    () => (
      // as never : la carte ne lit que ces quelques valeurs de chaque contexte.
      <SessionContext.Provider value={{ currentSessionID: () => requete.sessionID } as never}>
        <LanguageContext.Provider value={language as never}>
          <ConfigContext.Provider value={config as never}>
            <PermissionDock
              request={requete}
              responding={false}
              showRules={false}
              onDecide={(_id, reponse) => reponses.push(reponse)}
            />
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
    reponses,
    titre: () => lire('[data-slot="permission-header-title"]'),
    boutons: () => [...racine.querySelectorAll<HTMLButtonElement>('[data-slot="permission-actions"] button')],
    fin: () => {
      dispose()
      racine.remove()
    },
  }
}

const COURTE = "https://exemple.com:8443/guide?a=b"
const LONGUE = `https://exemple.com/${"dossier/".repeat(40)}?fin=visible`

for (const [langue, titre, suite, bouton] of [
  ["fr", "Laisser Kua lire une page de exemple.com:8443\u00a0?", /conversation/, "Autoriser ce site"],
  ["en", "Let Kua read a page from exemple.com:8443?", /conversation/, "Allow this site"],
] as const) {
  const carte = monter(langue, COURTE)
  try {
    assert.equal(carte.titre(), titre)
    assert.equal(carte.lire('[data-kua="page-adresse"]'), COURTE)
    assert.equal(carte.racine.querySelector('[data-kua="page-entiere"]'), null, "une adresse courte se lit d'un coup")
    assert.match(carte.lire('[data-kua="page-suite"]') ?? "", suite)
    const tout = carte.racine.textContent ?? ""
    assert.equal(tout.split(COURTE).length, 2, "l'adresse ne se répète pas")
    assert.doesNotMatch(tout, /Kilo|VS ?Code|VSCodium|webfetch/i)
    const [accepter, refuser] = carte.boutons()
    assert.equal(accepter?.textContent?.trim(), bouton, "l'accord vaut pour le site, pas pour une fois")
    accepter?.click()
    refuser?.click()
    assert.deepEqual(carte.reponses, ["once", "reject"])
  } finally {
    carte.fin()
  }
}

// Une longue adresse se coupe au milieu : son début et sa fin se voient, et elle se lit en entier.
{
  const carte = monter("fr", LONGUE)
  try {
    const coupee = carte.lire('[data-kua="page-adresse"]') ?? ""
    assert(coupee.length < LONGUE.length && coupee.includes("…"), coupee)
    assert(coupee.startsWith("https://exemple.com/dossier/") && coupee.endsWith("?fin=visible"), coupee)
    assert.equal(carte.lire('[data-kua="page-entiere"] code'), LONGUE)
  } finally {
    carte.fin()
  }
}

// Un site connu garde la carte d'avant ; une demande mal formée aussi, avec son motif.
for (const [url, marque] of [
  [COURTE, {}],
  ["pas une adresse", { siteInconnu: true }],
] as const) {
  const carte = monter("fr", url, marque)
  try {
    assert.equal(carte.racine.querySelector('[data-kua="page-adresse"]'), null)
    assert((carte.racine.textContent ?? "").includes(url))
    assert.equal(carte.boutons()[0]?.textContent?.trim(), "Autoriser une fois")
  } finally {
    carte.fin()
  }
}

// Avec l'argument « navigateur » : un geste de l'agent sur un site public (tests/unit/kua/accord-libelles.test.ts).
if (process.argv.includes("navigateur")) {
  const site = "https://exemple.com"
  const geste = { operation: "fill", element: "Nom", role: "textbox", texte: "Awa", gesteEnLigne: true }
  const carte = monter("fr", site, geste, { toolName: "browser_act", patterns: [`act:${site}`] })
  try {
    assert.equal(carte.lire('[data-slot="permission-patterns-title"]'), "Écrire « Awa » dans « Nom »")
    assert.equal(carte.lire('[data-slot="permission-pattern"]'), site)
    assert.equal(carte.racine.querySelector('[data-slot="permission-rules-section"]'), null)
    assert.deepEqual(carte.boutons().map((bouton) => bouton.textContent?.trim()), ["Autoriser une fois", "Refuser"])
    for (const bouton of carte.boutons()) bouton.click()
    assert.deepEqual(carte.reponses, ["once", "reject"])
  } finally {
    carte.fin()
  }
}

// Avec l'argument « carnet » : l'agent modifie une cellule d'un carnet Jupyter (tests/unit/kua/carnets.test.ts).
if (process.argv.includes("carnet")) {
  const source = `import pandas\n${"ligne = 1\n".repeat(300)}fin = "vue\u200b"`
  const carnet = { outil: "notebook_edit", path: "analyse.ipynb", action: "insert", cell: 2, kind: "code", language: "python", source }
  for (const [langue, phrase] of [
    ["fr", "Ajouter une cellule de code (python) à la place 2 du carnet analyse.ipynb"],
    ["en", "Add a code cell (python) at position 2 of the notebook analyse.ipynb"],
  ] as const) {
    const args = { filepath: "/projet/analyse.ipynb", carnet }
    const carte = monter(langue, "", args, { toolName: "edit", patterns: ["analyse.ipynb"] })
    try {
      assert.equal(carte.lire('[data-kua="carnet-geste"]'), phrase)
      const texte = carte.lire('[data-kua="carnet-texte"] code') ?? ""
      assert.equal(texte, source.replace("\u200b", "\\u200b"), "le texte entier, signes cachés visibles")
      assert.equal(carte.lire('[data-kua="carnet-vide"]'), undefined)
      assert.doesNotMatch(carte.racine.textContent ?? "", /Kilo|VS ?Code|VSCodium|notebook_/)
      for (const bouton of carte.boutons()) bouton.click()
      assert.deepEqual(carte.reponses, ["once", "reject"])
    } finally {
      carte.fin()
    }
  }
  // Une cellule vidée se dit : rien d'autre, sur la carte, ne montrerait que son texte part.
  for (const [langue, phrase] of [
    ["fr", "La cellule sera vide"],
    ["en", "The cell will be empty"],
  ] as const) {
    for (const action of ["insert", "replace"]) {
      const args = { filepath: "/projet/analyse.ipynb", carnet: { ...carnet, action, source: "" } }
      const carte = monter(langue, "", args, { toolName: "edit", patterns: ["analyse.ipynb"] })
      try {
        assert.equal(carte.lire('[data-kua="carnet-vide"]'), phrase)
        assert.equal(carte.lire('[data-kua="carnet-texte"]'), undefined)
      } finally {
        carte.fin()
      }
    }
  }
}

// Avec l'argument « executer » : l'agent exécute une cellule d'un carnet (tests/unit/kua/carnets-executer.test.ts).
if (process.argv.includes("executer")) {
  const code = { outil: "notebook_execute", path: "analyse.ipynb", action: "execute", cell: 2, kind: "code", language: "python" }
  const long = `${"ligne = 1\n".repeat(99)}fin = "vue"`
  for (const [langue, source, phrase, lignes, avertissement] of [
    [
      "fr",
      long,
      "Exécuter la cellule 2 du carnet analyse.ipynb (python)",
      "Code à exécuter : 100 lignes",
      "S'exécute sur ton ordinateur, hors de la protection de Kua.",
    ],
    [
      "en",
      long,
      "Run cell 2 of the notebook analyse.ipynb (python)",
      "Code to run: 100 lines",
      "Runs on your computer, outside Kua's protection.",
    ],
    [
      "fr",
      "print(1)",
      "Exécuter la cellule 2 du carnet analyse.ipynb (python)",
      "Code à exécuter : 1 ligne",
      "S'exécute sur ton ordinateur, hors de la protection de Kua.",
    ],
  ] as const) {
    const args = { gesteEnLigne: true, carnet: { ...code, source } }
    const carte = monter(langue, "", args, { toolName: "notebook_execute", patterns: ["analyse.ipynb"] })
    try {
      assert.equal(carte.lire('[data-kua="carnet-geste"]'), phrase)
      assert.equal(carte.lire('[data-kua="carnet-avertissement"]'), avertissement)
      assert.equal(carte.lire('[data-kua="carnet-lignes"]'), lignes)
      assert.equal(carte.lire('[data-kua="carnet-texte"] code'), source, "le code entier")
      assert.doesNotMatch(carte.racine.textContent ?? "", /Kilo|VS ?Code|VSCodium|notebook_/)
      const boutons = carte.boutons()
      if (langue === "fr")
        assert.deepEqual(
          boutons.map((bouton) => bouton.textContent?.trim()),
          ["Autoriser une fois", "Refuser"],
        )
      for (const bouton of boutons) bouton.click()
      assert.deepEqual(carte.reponses, ["once", "reject"])
    } finally {
      carte.fin()
    }
  }
}

await window.happyDOM.close()
