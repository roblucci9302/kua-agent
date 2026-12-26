// kua_change: fichier propre à Kua (« Réglages propres »).
// Ce que les Réglages montrent des agents fournis par le moteur. Seul l'affichage change : noms et descriptions envoyés
// au moteur ne bougent pas.

/** La description que le moteur donne à chaque agent fourni (essai tests/unit/kua/reglages-pages.test.ts). */
export const ORIGINES: Record<string, string> = {
  code: "The default agent. Executes tools based on configured permissions.",
  plan: "Plan mode. Can only edit plan files; all other filesystem mutations are denied.",
  general:
    "General-purpose agent for researching complex questions and executing multi-step tasks. Use this agent to execute multiple units of work in parallel.",
  explore:
    'Fast agent specialized for exploring codebases. Use this when you need to quickly find files by patterns (eg. "src/components/**/*.tsx"), search code for keywords (eg. "API endpoints"), or answer questions about the codebase (eg. "how do API endpoints work?"). When calling this agent, specify the desired thoroughness level: "quick" for basic searches, "medium" for moderate exploration, or "very thorough" for comprehensive analysis across multiple locations and naming conventions. Bash is limited to an allowlist of read-only commands. For required scripts, tests, or binary-analysis commands outside that allowlist, select an available agent whose permissions allow them while preserving the requested no-change scope.',
  debug: "Diagnose and fix software issues with systematic debugging methodology.",
  ask: "Get answers and explanations without making changes to the codebase.",
  orchestrator: "Coordinate complex tasks by delegating to specialized agents in parallel.",
}

type Agent = { name: string; native?: boolean; description?: string; deprecated?: boolean }

/** La phrase à afficher. Une description écrite par l'utilisateur ou par un projet s'affiche telle quelle. */
export function descriptionAgent(t: (cle: string) => string, agent: Agent): string | undefined {
  const fournie = !!agent.native && Object.hasOwn(ORIGINES, agent.name) && ORIGINES[agent.name] === agent.description
  return fournie ? t(`kua.agent.${agent.name}.description`) : agent.description
}

/** L'agent retiré « orchestrator » n'est montré qu'à qui l'a choisi : comme agent par défaut, ou en le réglant. */
export function agentMasque(
  nom: string,
  agent: Agent | undefined,
  config: { default_agent?: string | null; agent?: Record<string, unknown> },
): boolean {
  if (nom !== "orchestrator" || !agent?.deprecated) return false
  return config.default_agent !== nom && !config.agent?.[nom]
}

/** La valeur du choix « Défaut » : une valeur vide s'affiche comme un choix absent. */
export const SANS_CHOIX = "__kua_defaut__"

/** L'agent que le moteur emploie quand l'utilisateur n'en choisit pas : celui qu'un projet impose, sinon « code ». */
export function agentEmploye(impose: string | null | undefined, visibles: string[]): string {
  if (impose && visibles.includes(impose)) return impose
  return visibles.includes("code") ? "code" : (visibles[0] ?? "code")
}
