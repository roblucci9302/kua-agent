// kua_change: fichier propre à Kua (« Réglages propres »).
// Les textes des pages de Réglages, lus avant ceux de Kilo (textes.ts). Les clés « kua. » sont à nous.
import { ORIGINES } from "./agents-fournis"

type Langue = "fr" | "en"

const agents = (textes: Record<string, string>) =>
  Object.fromEntries(Object.entries(textes).map(([nom, texte]) => [`kua.agent.${nom}.description`, texte]))
const outils = (textes: Record<string, string>) =>
  Object.fromEntries(Object.entries(textes).map(([id, texte]) => [`kua.outil.${id}`, texte]))

export const REGLAGES: Record<Langue, Record<string, string>> = {
  fr: {
    "kua.exemple": "ex. {{valeur}}",
    "kua.reglages.fichier": "kua-reglages.json",
    "kua.agent.personnalise": "personnalisé",
    ...agents({
      code: "L'agent par défaut. Il utilise les outils selon tes autorisations.",
      plan: "Prépare un plan : il n'écrit que les fichiers de plan et ne modifie rien d'autre.",
      general:
        "Agent polyvalent : il étudie les questions complexes et mène des tâches en plusieurs étapes. Sert à faire avancer plusieurs travaux en parallèle.",
      explore:
        "Agent rapide pour explorer le code : il trouve des fichiers, cherche des mots et répond aux questions sur le projet. Ses commandes de terminal se limitent à la lecture.",
      debug: "Cherche avec méthode la cause d'une panne du logiciel, puis la corrige.",
      ask: "Répond et explique, sans rien modifier dans le code.",
      orchestrator: "Découpe les tâches complexes et les confie en parallèle à des agents spécialisés.",
    }),
    ...outils({
      external_directory: "Dossiers hors du projet",
      bash: "Commandes de terminal",
      read: "Lire des fichiers",
      edit: "Modifier des fichiers",
      glob: "Trouver des fichiers",
      grep: "Chercher dans les fichiers",
      list: "Voir le contenu d'un dossier",
      task: "Sous-agents",
      skill: "Compétences",
      lsp: "Analyse du code",
      todoread_todowrite: "Liste des tâches",
      websearch: "Recherche sur le web",
      webfetch: "Lire une page web",
      browser_open: "Ouvrir dans le navigateur intégré",
      browser_act: "Page du navigateur intégré",
      doom_loop: "Actions répétées",
    }),
    "settings.autoApprove.tool.browser_act":
      "Lire la page d'un site public. Pour y cliquer ou y remplir un champ, Kua te le demande à chaque geste, même avec « Autoriser ». Tes applications locales sont libres d'origine ; si tu changes ce niveau, il vaut pour elles aussi.",
    "settings.permissions.tool.browser_act.description":
      "Lire la page ouverte dans le navigateur intégré et s'en servir. Sur un site public, Kua te demande à chaque geste.",
    "settings.autoApprove.description":
      "Définis comment les outils sont autorisés à s'exécuter. La plupart des outils sont sur « Autoriser » par défaut. « Actions répétées » et « Dossiers hors du projet » sont sur « Demander » par défaut.",
    "settings.aboutKiloCode.cliServer": "Moteur de Kua",
    "settings.aboutKiloCode.resetSettings.description":
      "Seuls les réglages de la fenêtre de Kua reviennent à leur valeur par défaut. Les agents et les règles d'approbation automatique sont rangés dans le fichier de réglages de Kua : ils ne bougent pas.",
    "settings.aboutKiloCode.resetSettings.notificationsButton": "Réafficher les notifications lues",
    "settings.agentBehaviour.mcpEmpty":
      "Aucun serveur MCP pour l'instant. Demande à l'agent d'en ajouter un, ou écris-le dans le fichier de réglages de Kua (bouton « Mes réglages » en haut).",
    "settings.agentBehaviour.workflows.description":
      "Les flux de travail sont des commandes « / » que tu écris toi-même. Tape /nom-de-la-commande dans la saisie pour en lancer une. Elles se rangent dans le fichier de réglages de Kua, à la section « command ».",
    "settings.agentBehaviour.workflows.empty":
      "Aucune commande personnelle pour l'instant. Ajoutes-en dans le fichier de réglages de Kua, à la section « command ».",
    "settings.agentBehaviour.sharedAgentBoard.title": "Tableau partagé entre agents",
    "settings.agentBehaviour.addMcp.command.placeholder": "ex. npx",
    "settings.agentBehaviour.addMcp.args.placeholder": "ex.\n-y\n@modelcontextprotocol/server-filesystem\n/tmp",
    "settings.agentBehaviour.addMcp.url.placeholder": "ex. http://localhost:3000/sse",
    "settings.browser.headless.title": "Navigateur invisible",
    "settings.browser.headless.description": "Le navigateur travaille sans fenêtre visible.",
    "settings.commitMessage.title": "Messages de commit",
    "settings.commitMessage.override.description":
      "Remplace les consignes prévues pour écrire les messages de commit. Quand cette option est activée, ton texte les remplace entièrement.",
    "settings.commitMessage.language.sync": "Comme la langue de Kua",
    "settings.context.memory.storage.title": "Emplacement",
    "settings.context.memory.storage.enable": "Active la mémoire pour créer les fichiers de mémoire du projet.",
    "settings.context.memory.status.enabledTokens": "Activée, environ {{tokens}} jetons gardés",
    // Des mots simples à la place de « config », « prompt » et « tokens ».
    "settings.openLocalConfig": "Réglages de ce projet",
    "settings.openGlobalConfig": "Mes réglages",
    "settings.models.hidePromptTraining.title": "Masquer les modèles qui apprennent de tes demandes",
    "settings.experimental.conversationPromptHistory.title": "Historique de saisie par conversation",
    "settings.experimental.conversationPromptHistory.description":
      "Garde l'historique de ce que tu as tapé (flèches haut et bas) séparé pour chaque conversation, au lieu d'un seul historique pour toutes.",
    "settings.agentBehaviour.createMode.prompt": "Consignes de l'agent",
    "settings.agentBehaviour.editMode.prompt": "Consignes de l'agent",
    "settings.agentBehaviour.editMode.promptOverride": "Tes consignes à la place de celles de cet agent fourni",
    "settings.agentBehaviour.rules.description":
      "Les règles sont des fichiers d'instructions qui guident le comportement de l'agent. Elles sont ajoutées aux consignes de chaque conversation. Ajoute des chemins de fichiers ci-dessous pour inclure des règles supplémentaires.",
    "settings.commitMessage.override.title": "Utiliser tes propres consignes",
    "settings.commitMessage.prompt.title": "Tes consignes",
    "settings.commitMessage.prompt.description":
      "Les consignes envoyées à l'IA pour écrire les messages de commit. Elles remplacent entièrement les consignes prévues.",
    "settings.display.shiftTabCycle.description":
      "Appuie sur Shift+Tab dans la zone de saisie pour passer au niveau d'effort de raisonnement suivant. Désactive cette option pour garder Shift+Tab pour la navigation au clavier.",
    "settings.display.shortcutHints.description":
      "Affiche dans la zone de saisie vide le raccourci clavier adapté à ce que tu fais, par exemple pour ajouter le code sélectionné ou revenir à la saisie.",
    "settings.display.tokenThroughput.title": "Afficher la vitesse d'écriture",
    "settings.display.tokenThroughput.description":
      "Affiche à quelle vitesse le texte s'écrit (en jetons par seconde) dans le dernier message de l'agent et en haut de la tâche. Affichée par défaut ; désactive ce réglage pour la masquer.",
    "settings.providers.smallModel.description":
      "Modèle léger pour écrire les titres et les messages de commit, améliorer tes demandes et faire d'autres tâches rapides",
    "settings.saveBar.unconfirmedWrite": "Kua n'a pas confirmé la modification de « {{name}} ».",
    "settings.saveBar.unconfirmedSave": "Kua n'a pas confirmé l'enregistrement. Réessaie.",
  },
  en: {
    "kua.exemple": "e.g. {{valeur}}",
    "kua.reglages.fichier": "kua-settings.json",
    "kua.agent.personnalise": "custom",
    ...agents(ORIGINES),
    ...outils({
      external_directory: "External Directory",
      bash: "Bash",
      read: "Read",
      edit: "Edit",
      glob: "Glob",
      grep: "Grep",
      list: "List",
      task: "Task",
      skill: "Skill",
      lsp: "Lsp",
      todoread_todowrite: "Todoread / Todowrite",
      websearch: "Websearch",
      webfetch: "Webfetch",
      browser_open: "Browser Open",
      browser_act: "Integrated Browser page",
      doom_loop: "Doom Loop",
    }),
    "settings.autoApprove.tool.browser_act":
      "Read the page of a public site. To click or fill in a field there, Kua asks you each time, even with Allow. Your local applications are free by default; if you change this level, it applies to them too.",
    "settings.permissions.tool.browser_act.description":
      "Read and use the page open in the Integrated Browser. On a public site, Kua asks you each time it acts.",
    "settings.autoApprove.description":
      "Set how tools are allowed to run. Most tools default to Allow. Doom Loop and External Directory default to Ask.",
    "settings.aboutKiloCode.cliServer": "Kua engine",
    "settings.aboutKiloCode.resetSettings.description":
      "Only the settings of the Kua window go back to their default values. Agents and auto-approve rules are stored in Kua's settings file: they are not changed.",
    "settings.agentBehaviour.mcpEmpty":
      "No MCP servers yet. Ask the agent to add one, or write it in Kua's settings file (\"Global Config\" button at the top).",
    "settings.agentBehaviour.workflows.description":
      "Workflows are slash commands that you write yourself. Type /command-name in the chat to run one. They are stored in Kua's settings file, in the 'command' section.",
    "settings.agentBehaviour.workflows.empty":
      "No custom commands yet. Add some to Kua's settings file, in the 'command' section.",
    "settings.agentBehaviour.sharedAgentBoard.title": "Shared agent board",
    "settings.saveBar.unconfirmedWrite": 'Kua did not confirm the change to "{{name}}".',
    "settings.saveBar.unconfirmedSave": "Kua did not confirm the save. Try again.",
  },
}

// Lus par les vues hors du `t` de Kilo, dont l'essai des clés (i18n-keys.test.ts) ne connaît que ses dictionnaires.
export const texteReglages = (langue: string, cle: string) => REGLAGES[langue === "fr" ? "fr" : "en"][cle] ?? cle

/** « ex. ./skills » : l'exemple montré dans un champ vide. */
export const exemple = (langue: string, valeur: string) => texteReglages(langue, "kua.exemple").replace("{{valeur}}", valeur)

/** Un mot par chose : la page s'appelle « Réglages », aucun texte français ne dit « paramètre ». */
export function motReglages(texte: string): string {
  return texte.replace(/([Pp])aramètre(s?)(?![\p{L}])/gu, (_, initiale: string, pluriel: string) =>
    `${initiale === "P" ? "R" : "r"}églage${pluriel}`,
  )
}
