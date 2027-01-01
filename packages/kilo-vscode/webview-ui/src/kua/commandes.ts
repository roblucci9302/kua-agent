// kua_change: fichier propre à Kua (« les finitions du panneau »).
// Le menu « / » et l'en-tête d'un message envoyé par une commande, dans la langue de Kua. Seuls les textes que Kilo ou
// le moteur écrivent eux-mêmes sont traduits, reconnus à leur anglais exact : une commande écrite par l'utilisateur ou
// par un projet, même de même nom, garde sa description.

/** nom : [anglais d'origine, français, anglais de Kua s'il change]. */
const DESCRIPTIONS: Record<string, readonly [string, string, string?]> = {
  new: ["Start a new session", "Commencer une nouvelle conversation", "Start a new conversation"],
  side: ["Ask a question on the side", "Poser une question à côté, sans interrompre l'agent"],
  btw: ["Ask a question on the side", "Poser une question à côté, sans interrompre l'agent"],
  sessions: ["Switch to another session", "Passer à une autre conversation", "Switch to another conversation"],
  models: ["Switch the AI model", "Changer de modèle"],
  agents: ["Switch the agent mode", "Changer de mode de l'agent"],
  variant: ["Switch the reasoning effort", "Changer l'effort de réflexion"],
  compact: ["Summarize and compact the session", "Résumer la conversation pour l'alléger", "Summarize and compact the conversation"],
  memory: ["Manage project memory", "Gérer la mémoire du projet"],
  "memory status": ["Show project memory status", "Voir l'état de la mémoire du projet"],
  "memory show": ["Show stored project memory", "Voir ce que la mémoire du projet retient"],
  "memory on": ["Enable project memory", "Activer la mémoire du projet"],
  "memory off": ["Disable project memory", "Désactiver la mémoire du projet"],
  "memory inspect": ["Reveal the project memory folder", "Montrer le dossier de la mémoire du projet"],
  "memory rebuild": ["Rebuild the memory index", "Reconstruire l'index de la mémoire"],
  "memory remember": ["Save a project memory note", "Noter quelque chose dans la mémoire du projet"],
  "memory correct": ["Save a correction to project memory", "Corriger la mémoire du projet"],
  "memory forget": ["Remove matching project memory", "Oublier ce qui correspond dans la mémoire du projet"],
  "memory auto on": ["Enable automatic memory saves", "Activer l'enregistrement automatique en mémoire"],
  "memory auto off": ["Disable automatic memory saves", "Désactiver l'enregistrement automatique en mémoire"],
  "memory purge confirm": ["Delete all project memory files", "Supprimer tous les fichiers de la mémoire du projet"],
  review: [
    "Review code changes [uncommitted, staged, unpushed, branch, commit, pr]",
    "Relire les changements du code [uncommitted, staged, unpushed, branch, commit, pr]",
  ],
  "review worktree": [
    "Review committed and uncommitted worktree changes against its base",
    "Relire les changements de la copie isolée par rapport à sa base",
    "Review committed and uncommitted changes of the isolated copy against its base",
  ],
  "review uncommitted": [
    "Review uncommitted changes (staged, unstaged, untracked)",
    "Relire les changements pas encore enregistrés dans Git",
  ],
  "review staged": ["Review staged changes only", "Relire seulement les changements préparés"],
  "review unpushed": ["Review local commits ahead of upstream", "Relire les commits pas encore envoyés"],
  "review branch": ["Review current branch against base branch", "Relire la branche courante par rapport à sa base"],
  "review quick": ["Fast single-pass review with minimal token usage", "Relecture rapide, en une passe et à moindre coût"],
  export: [
    "Export the current session transcript as Markdown",
    "Exporter la conversation en Markdown",
    "Export the current conversation as Markdown",
  ],
  settings: ["Open settings", "Ouvrir les réglages"],
  sandbox: ["Toggle sandbox", "Activer ou couper la protection", "Turn protection on or off"],
  reload: [
    "Reload config, skills, agents, and commands from disk",
    "Recharger les réglages, compétences, agents et commandes depuis le disque",
  ],
  "update-from-base": [
    "Ask the worktree agent to fetch and merge its saved base branch",
    "Demander à l'agent de reprendre la branche de base",
    "Ask the agent to fetch and merge its base branch",
  ],
  // Écrites par le moteur (packages/opencode).
  init: ["guided AGENTS.md setup", "Préparer le fichier AGENTS.md, pas à pas"],
  "resume-claude": ["import a Claude Code session transcript", "Reprendre une conversation de Claude Code"],
  "resume-codex": ["import an OpenAI Codex session transcript", "Reprendre une conversation d'OpenAI Codex"],
}

// La relecture que le moteur annonce, quand le menu n'a pas la sienne.
const RELECTURE_MOTEUR = ["review changes [uncommitted|staged|unpushed|branch|commit|pr]", "Relire les changements du code [uncommitted|staged|unpushed|branch|commit|pr]"] as const

// Le guide intégré au moteur (packages/opencode/src/kilocode/skills/builtin.ts) porte le nom de Kilo : le menu ne le
// propose pas. Tapé en entier, il marche ; l'agent le lit toujours de lui-même.
const guide = (c: Commande) => c.source === "skill" && c.name === "kilo-config" && !!c.description?.startsWith("Guide for ")

type Commande = { name: string; description?: string; source?: string }

function traduite(commande: Commande, langue: string): string | undefined {
  const fr = langue === "fr"
  if (commande.source === "mcp" || commande.source === "skill") return undefined
  if (commande.name === "review" && commande.description === RELECTURE_MOTEUR[0])
    return fr ? RELECTURE_MOTEUR[1] : undefined
  const texte = Object.hasOwn(DESCRIPTIONS, commande.name) ? DESCRIPTIONS[commande.name] : undefined
  if (!texte || commande.description !== texte[0]) return undefined
  return fr ? texte[1] : texte[2]
}

/** Vrai pour ce que le menu montre. */
export const proposee = (commande: Commande) => !guide(commande)

/** Les commandes, décrites dans la langue de Kua. */
export function commandesKua<T extends Commande>(liste: T[], langue: string): T[] {
  return liste.map((c) => {
    const description = traduite(c, langue)
    return description === undefined ? c : { ...c, description }
  })
}

// En-têtes écrits par src/shared/injected-prompt.ts. Le titre d'une commande, lui, reste tel quel.
const ENTETES: Record<string, string> = {
  "Sent by Kua · Fix pull request feedback": "Envoyé par Kua · Corriger les retours sur la pull request",
  "Kua added: push fixes to the pull request": "Ajouté par Kua : envoyer les corrections sur la pull request",
  "Scheduled cron task": "Tâche programmée",
  "Scheduled wakeup": "Réveil programmé",
}

/** L'en-tête d'un message que Kua a écrit ou complété. */
export function libelleInjecte(langue: string, libelle: string): string {
  if (langue !== "fr") return libelle
  return Object.hasOwn(ENTETES, libelle) ? ENTETES[libelle]! : libelle.replace(/^Sent by Kua/, "Envoyé par Kua")
}
