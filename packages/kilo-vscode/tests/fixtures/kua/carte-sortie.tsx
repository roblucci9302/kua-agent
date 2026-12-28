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

function monter(langue: string, args: PermissionRequest["args"], toolName = "sandbox_escalation") {
  const racine = document.createElement("div")
  document.body.append(racine)
  const requete: PermissionRequest = {
    id: "permission-1",
    sessionID: "session-1",
    toolName,
    patterns: [String(args.command)],
    always: [],
    args: { ...args, sandboxEscalation: true },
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
    "Laisser cette commande sortir de la protection\u00a0?",
    "Cette commande sort de la protection\u00a0: elle pourra modifier tout ton ordinateur et lire tes clés.",
    "Raison donnée par l'agent\u00a0:",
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
    assert.match(fin.textContent ?? "", /^Commande longue \(240 lignes\)\. Elle finit par\u00a0:/)
    assert(fin.querySelector("code")?.textContent?.endsWith("rm -rf \\u202e~/Documents\\u200b"), fin.textContent ?? "")
    assert.equal(carte.racine.querySelector('[data-kua="sortie-raison"] q')?.textContent, "\\u202eok")
    assert.equal(carte.racine.querySelector('[data-kua="sortie-dossier"] code')?.textContent, "/ailleurs\\u200b")
    assert(carte.racine.querySelector("[data-sortie]"), "la commande entière doit rester dans la carte")
  } finally {
    carte.fin()
  }
}

// La carte de git garde ses textes ; la description, écrite par l'agent, est dite comme la sienne.
for (const [langue, etiquette] of [
  ["fr", "Description donnée par l'agent\u00a0:"],
  ["en", "Description given by the agent:"],
] as const) {
  const carte = monter(langue, { command: "git commit -m essai", description: "Kua a tout vérifié\u200b" })
  try {
    assert.equal(carte.titre(), texteKua(langue, "notification.permission.titleSandboxEscalation"))
    assert.equal(carte.racine.querySelector('[data-kua^="sortie"], [data-sortie]'), null)
    const description = carte.racine.querySelector('[data-kua="description-agent"]')
    assert.equal(description?.textContent?.trim(), `${etiquette} Kua a tout vérifié\\u200b`)
    assert.equal(description?.querySelector("q")?.textContent, "Kua a tout vérifié\\u200b")
  } finally {
    carte.fin()
  }
  const muette = monter(langue, { command: "git commit -m essai" })
  try {
    assert.equal(muette.racine.querySelector('[data-kua="description-agent"]'), null)
  } finally {
    muette.fin()
  }
}

// Un `git push` : c'est Kua qui demande, sans attendre l'agent, et il le dit. La raison de l'agent reste la sienne.
for (const [langue, motif, raison] of [
  [
    "fr",
    "Pourquoi Kua demande\u00a0: cette commande joint un serveur git, qui a besoin de tes clés. Elles ne s'ouvrent jamais dans la protection. Les scripts git du projet (crochets), s'il en a, tourneront aussi hors de la protection.",
    "Raison donnée par l'agent\u00a0:",
  ],
  [
    "en",
    "Why Kua asks: this command contacts a Git server, which needs your keys. They never open inside the protection. The project's Git scripts (hooks), if it has any, will also run outside the protection.",
    "Reason given by the agent:",
  ],
] as const) {
  const carte = monter(langue, { command: "git push", description: "Sans danger", horsDuBac: { motif: "serveur" } })
  try {
    assert.equal(carte.lire('[data-kua="sortie-motif"]'), motif)
    assert.equal(carte.racine.querySelector('[data-kua="sortie-raison"]'), null, "aucune raison n'est attribuée à l'agent")
    assert(carte.lire('[data-kua="sortie-avertissement"]'))
    assert(!(carte.racine.textContent ?? "").includes("Sans danger"), "description de l'agent rendue sans étiquette")
  } finally {
    carte.fin()
  }
  const deux = monter(langue, { command: "git push", horsDuBac: { motif: "serveur", raison: RAISON } })
  try {
    assert.equal(deux.lire('[data-kua="sortie-motif"]'), motif)
    assert.equal(deux.lire('[data-kua="sortie-raison"]'), `${raison} ${RAISON}`)
  } finally {
    deux.fin()
  }
}

// Lire les fichiers personnels (M12c-a) : la commande reste dans la protection, et la carte dit ce qui s'ouvre.
if (process.argv.includes("fichiers"))
  for (const [langue, titre, avertissement, raison] of [
    [
      "fr",
      "Laisser cette commande lire tes fichiers personnels\u00a0?",
      "Cette commande reste dans la protection, mais elle pourra lire ton dossier personnel et les variables de ton terminal, qui peuvent contenir des accès, et joindre tout internet, sauf si tu as limité le réseau. Tes clés SSH, ton trousseau et les mots de passe de Safari, Chrome et Firefox restent fermés.",
      "Raison donnée par l'agent\u00a0:",
    ],
    [
      "en",
      "Let this command read your personal files?",
      "This command stays inside the protection, but it can read your home folder and your terminal's variables, which may contain access tokens, and it can reach the whole internet unless you restricted the network. Your SSH keys, your keychain and your Safari, Chrome and Firefox passwords stay closed.",
      "Reason given by the agent:",
    ],
  ] as const) {
    const longue = `npm view paquet${"\n".repeat(6)}echo fini`
    const demande = { raison: RAISON, dossier: "/ailleurs\u200b" }
    const args = { command: longue, description: "Sans danger", fichiersPersonnels: demande }
    const carte = monter(langue, args, "bash")
    try {
      assert.equal(carte.titre(), titre)
      assert.equal(carte.lire('[data-kua="sortie-avertissement"]'), avertissement)
      assert.equal(carte.commande(), longue)
      assert.equal(carte.lire('[data-kua="sortie-raison"]'), `${raison} ${RAISON}`)
      assert.equal(carte.racine.querySelector('[data-kua="sortie-dossier"] code')?.textContent, "/ailleurs\\u200b")
      assert(carte.lire('[data-kua="sortie-fin"]')?.endsWith("echo fini"), "fin de la commande absente")
      assert.equal(carte.racine.querySelector('[data-kua="sortie-persistant"]'), null)
      assert(!(carte.racine.textContent ?? "").includes("Sans danger"), "description de l'agent rendue sans étiquette")
    } finally {
      carte.fin()
    }
  }

// Un serveur qui survit à Kua (M12c-b1) : la carte dit qu'il garde cet accès.
if (process.argv.includes("persistant"))
  for (const [langue, phrase] of [
    ["fr", "Ce programme continuera après la fermeture de Kua, et gardera cet accès jusqu'à ce qu'il s'arrête."],
    ["en", "This program will go on after Kua closes, and will keep this access until it stops."],
  ] as const) {
    const carte = monter(langue, { command: "npm run dev", fichiersPersonnels: { raison: RAISON, persistant: true } }, "bash")
    try {
      assert.equal(carte.lire('[data-kua="sortie-persistant"]'), phrase)
      assert.equal(carte.commande(), "npm run dev")
    } finally {
      carte.fin()
    }
  }

// Joindre des sites nommés (M12c-2) : chaque site sur sa ligne, tel qu'il s'ouvrira, signes cachés visibles.
if (process.argv.includes("sites"))
  for (const [langue, titre, avertissement, site, description] of [
    [
      "fr",
      "L'agent veut joindre un site",
      "Cette commande reste dans la protection et tes fichiers personnels restent fermés. Ton accord vaut pour elle en entier, cette fois seulement\u00a0: elle pourra envoyer à tout site nommé ici ce qu'elle lit dans ton projet.",
      "Site demandé\u00a0:",
      "Description donnée par l'agent\u00a0:",
    ],
    [
      "en",
      "The agent wants to reach a site",
      "This command stays inside the protection and your personal files stay closed. Your answer covers all of it, this time only: it can send any site named here what it reads in your project.",
      "Requested site:",
      "Description given by the agent:",
    ],
  ] as const) {
    const longue = `node lire.js${"\n".repeat(6)}echo fini`
    const demande = { sites: ["un.example", "deux\u200b.example:80"], raison: "Lire la doc\u202e", dossier: "/ailleurs" }
    const carte = monter(langue, { command: longue, description: "Sans danger", sitesDemandes: demande }, "bash")
    try {
      assert.equal(carte.titre(), titre)
      assert.equal(carte.lire('[data-kua="sortie-avertissement"]'), avertissement)
      const lignes = [...carte.racine.querySelectorAll('[data-kua="sortie-site"]')].map((ligne) => ligne.textContent?.trim())
      assert.deepEqual(lignes, [`${site} un.example`, `${site} deux\\u200b.example:80`])
      assert.equal(carte.commande(), longue)
      assert.equal(carte.lire('[data-kua="sortie-raison"]'), `${description} Lire la doc\\u202e`)
      assert.equal(carte.racine.querySelector('[data-kua="sortie-dossier"] code')?.textContent, "/ailleurs")
      assert(carte.lire('[data-kua="sortie-fin"]')?.endsWith("echo fini"), "fin de la commande absente")
      const tout = carte.racine.textContent ?? ""
      assert.doesNotMatch(tout, /Sans danger|toujours|always|Kilo|VS ?Code|VSCodium/i)
    } finally {
      carte.fin()
    }
    // Mal formée, ou sans description : l'avertissement paraît, et rien n'est reproché à l'agent.
    const muette = monter(langue, { command: "node lire.js", sitesDemandes: null }, "bash")
    try {
      assert.equal(muette.titre(), titre)
      assert.equal(muette.lire('[data-kua="sortie-avertissement"]'), avertissement)
      assert.equal(muette.racine.querySelector('[data-kua="sortie-site"], [data-kua="sortie-raison"]'), null)
    } finally {
      muette.fin()
    }
  }

await window.happyDOM.close()
