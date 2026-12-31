// kua_change: fichier propre à Kua (« aucun nom technique dans le fil »).
// Une phrase pour chaque outil du moteur qui n'a pas de dessin à lui, puis les textes que Kilo écrivait en anglais.
// Un outil neuf sans phrase fait rougir tests/unit/kua/noms-gestes.test.ts.

/** Par nom d'outil : [français, anglais]. */
export const NOMS_OUTILS: Readonly<Record<string, readonly [string, string]>> = {
  invalid: ["Corriger une action mal formée", "Fix a malformed action"],
  repo_clone: ["Copier un projet en ligne", "Copy an online project"],
  repo_overview: ["Découvrir un projet", "Look over a project"],
  lsp: ["Analyser le code", "Analyze code"],
  get_context_info: ["Mesurer la mémoire de la conversation", "Check conversation memory"],
  compact: ["Résumer la conversation", "Summarize the conversation"],
  plan_exit: ["Terminer le plan", "Finish the plan"],
  suggest: ["Proposer une suite", "Suggest a next step"],
  execute: ["Enchaîner des outils", "Combine tools"],
  semantic_search: ["Chercher dans le code par le sens", "Search code by meaning"],
  kilo_local_recall: ["Relire d'anciennes conversations", "Look up past conversations"],
  kilo_memory_recall: ["Consulter la mémoire du projet", "Check project memory"],
  kilo_memory_save: ["Retenir une information", "Remember something"],
  agent_manager_models: ["Voir les modèles d'IA", "See AI models"],
  agent_manager: ["Piloter d'autres agents", "Manage other agents"],
  browser_open: ["Ouvrir une page dans le navigateur", "Open a page in the browser"],
  browser_act: ["Page du navigateur intégré", "Integrated Browser page"],
  generate_image: ["Créer une image", "Create an image"],
  notify_user: ["Te prévenir", "Notify you"],
  open_plan: ["Ouvrir le plan", "Open the plan"],
  send_file: ["Envoyer un fichier", "Send a file"],
  link_pr: ["Relier une demande de fusion", "Link a pull request"],
  schedule_wakeup: ["Se réveiller plus tard", "Wake up later"],
  cancel_wakeup: ["Annuler un réveil", "Cancel a wake-up"],
  cron_create: ["Programmer une tâche répétée", "Schedule a repeating task"],
  cron_list: ["Voir les tâches programmées", "See scheduled tasks"],
  cron_delete: ["Supprimer une tâche programmée", "Delete a scheduled task"],
  board_read: ["Lire les messages entre agents", "Read messages between agents"],
  board_post: ["Écrire à un autre agent", "Message another agent"],
  goal: ["Gérer l'objectif", "Manage the goal"],
  goal_report: ["Faire le point sur l'objectif", "Report on the goal"],
  notebook_read: ["Lire un carnet de code", "Read a notebook"],
  notebook_edit: ["Modifier un carnet de code", "Edit a notebook"],
  notebook_execute: ["Exécuter un carnet de code", "Run a notebook"],
}

const TEXTES = {
  fr: {
    "kua.contexte.read": "Lire",
    "kua.contexte.grep": "Chercher",
    "kua.contexte.glob": "Trouver",
    "kua.contexte.list": "Lister",
    "ui.tool.grep": "Rechercher",
    "ui.tool.glob": "Trouver des fichiers",
    "kua.mentions.chercherConversation": "Chercher une conversation",
    "kua.mentions.aucunFichier": "Aucun fichier ni dossier trouvé",
    "kua.mentions.terminalIndisponible": "Impossible de lire le terminal",
    "kua.terminal.vide": "Le terminal n'a rien à montrer.",
    "kua.terminal.delai": "La lecture du terminal a pris trop de temps.",
    "kua.terminal.annule": "La lecture du terminal a été annulée.",
    "kua.frise.nom": "Frise de l'activité de la conversation",
    "kua.geste.read": "Lire la page",
    "kua.geste.click": "Cliquer",
    "kua.geste.fill": "Remplir un champ",
    "kua.geste.select": "Choisir dans une liste",
    "kua.geste.press": "Appuyer sur une touche",
  },
  en: {
    "kua.contexte.read": "Read",
    "kua.contexte.grep": "Search",
    "kua.contexte.glob": "Find",
    "kua.contexte.list": "List",
    "ui.tool.grep": "Search",
    "ui.tool.glob": "Find files",
    "kua.mentions.chercherConversation": "Search conversations",
    "kua.mentions.aucunFichier": "No files or folders found",
    "kua.mentions.terminalIndisponible": "Terminal context unavailable",
    "kua.terminal.vide": "The terminal has nothing to show.",
    "kua.terminal.delai": "Reading the terminal took too long.",
    "kua.terminal.annule": "Reading the terminal was cancelled.",
    "kua.frise.nom": "Conversation activity timeline",
    "kua.geste.read": "Read the page",
    "kua.geste.click": "Click",
    "kua.geste.fill": "Fill a field",
    "kua.geste.select": "Choose from a list",
    "kua.geste.press": "Press a key",
  },
}

const outils = (rang: 0 | 1) =>
  Object.fromEntries(Object.entries(NOMS_OUTILS).map(([nom, phrases]) => [`kua.outil.${nom}`, phrases[rang]]))

/** Un carnet Jupyter : dans le fil (`geste`, lu par kilo-ui), puis sur la carte d'accord (carnet-lecture.ts, carnet.tsx). */
const CARNET = {
  fr: {
    "kua.carnet.geste.insert": "Ajouter une cellule",
    "kua.carnet.geste.replace": "Remplacer une cellule",
    "kua.carnet.geste.delete": "Supprimer une cellule",
    "kua.carnet.geste.create": "Créer un carnet",
    "kua.carnet.carte.insert": "Ajouter une {{sorte}} à la place {{cellule}} du carnet {{chemin}}",
    "kua.carnet.carte.replace": "Remplacer la cellule {{cellule}} du carnet {{chemin}} par une {{sorte}}",
    "kua.carnet.carte.delete": "Supprimer la cellule {{cellule}} du carnet {{chemin}}",
    "kua.carnet.carte.create": "Créer le carnet vide {{chemin}}",
    "kua.carnet.sorte.code": "cellule de code",
    "kua.carnet.sorte.markdown": "cellule de texte",
    "kua.carnet.vrai": "Ce chemin mène au fichier {{vrai}}",
    "kua.carnet.texte": "Contenu de la cellule",
    "kua.carnet.vide": "La cellule sera vide",
    "kua.carnet.geste.execute": "Exécuter une cellule",
    "kua.carnet.carte.execute": "Exécuter la cellule {{cellule}} du carnet {{chemin}}{{langue}}",
    "kua.carnet.avertissement": "S'exécute sur ton ordinateur, hors de la protection de Kua.",
    "kua.carnet.ligne": "Code à exécuter : 1 ligne",
    "kua.carnet.lignes": "Code à exécuter : {{lignes}} lignes",
  },
  en: {
    "kua.carnet.geste.insert": "Add a cell",
    "kua.carnet.geste.replace": "Replace a cell",
    "kua.carnet.geste.delete": "Delete a cell",
    "kua.carnet.geste.create": "Create a notebook",
    "kua.carnet.carte.insert": "Add a {{sorte}} at position {{cellule}} of the notebook {{chemin}}",
    "kua.carnet.carte.replace": "Replace cell {{cellule}} of the notebook {{chemin}} with a {{sorte}}",
    "kua.carnet.carte.delete": "Delete cell {{cellule}} of the notebook {{chemin}}",
    "kua.carnet.carte.create": "Create the empty notebook {{chemin}}",
    "kua.carnet.sorte.code": "code cell",
    "kua.carnet.sorte.markdown": "text cell",
    "kua.carnet.vrai": "This path leads to the file {{vrai}}",
    "kua.carnet.texte": "Cell content",
    "kua.carnet.vide": "The cell will be empty",
    "kua.carnet.geste.execute": "Run a cell",
    "kua.carnet.carte.execute": "Run cell {{cellule}} of the notebook {{chemin}}{{langue}}",
    "kua.carnet.avertissement": "Runs on your computer, outside Kua's protection.",
    "kua.carnet.ligne": "Code to run: 1 line",
    "kua.carnet.lignes": "Code to run: {{lignes}} lines",
  },
}

export const GESTES: Record<"fr" | "en", Record<string, string>> = {
  fr: { ...TEXTES.fr, ...CARNET.fr, ...outils(0) },
  en: { ...TEXTES.en, ...CARNET.en, ...outils(1) },
}

// Les pannes que hooks/useTerminalContext.ts écrit en anglais.
const PANNES: Readonly<Record<string, string>> = {
  "No terminal content available": "kua.terminal.vide",
  "Timed out while reading terminal output": "kua.terminal.delai",
  "Terminal context request cancelled": "kua.terminal.annule",
}

/** La clé de la panne ; une panne inconnue n'a pas de texte, son message s'affiche tel quel. */
export const cleTerminal = (message: string) => PANNES[message] ?? "kua.terminal.autre"
