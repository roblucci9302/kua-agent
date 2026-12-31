// kua_change: module de Kua (M12b-1) : les noms qu'un outil de serveur MCP ne prend jamais.
//
// Le moteur nomme un outil MCP `<serveur>_<outil>`, et juge son autorisation sous ce même nom. Un serveur `background`,
// outil `process`, prendrait donc la place de `background_process` et ce que l'utilisateur lui a accordé. La liste est
// fixe, car un outil que le moteur ne propose pas aujourd'hui (selon le modèle ou les réglages) garde ses autorisations.
// Seuls les noms avec `_` sont imitables. Un essai compare la liste aux outils du moteur : à relire à chaque reprise de Kilo.
const RESERVES = new Set([
  // Les outils.
  "agent_manager",
  "agent_manager_models",
  "apply_patch",
  "background_process",
  "board_post",
  "board_read",
  "browser_act",
  "browser_open",
  "cancel_wakeup",
  "cron_create",
  "cron_delete",
  "cron_list",
  "generate_image",
  "get_context_info",
  "goal_report",
  "kilo_local_recall",
  "kilo_memory_recall",
  "kilo_memory_save",
  "link_pr",
  "list_mcp_resource_templates",
  "list_mcp_resources",
  "notebook_edit",
  "notebook_execute",
  "notebook_read",
  "notify_user",
  "open_plan",
  "plan_enter",
  "plan_exit",
  "read_mcp_resource",
  "repo_clone",
  "repo_overview",
  "schedule_wakeup",
  "semantic_search",
  "send_file",
  // Les autorisations sans outil de ce nom.
  "doom_loop",
  "external_directory",
  "markdown_source",
  "sandbox_escalation",
  "workflow_tool_approval",
])

/** Ce nom d'outil est-il celui d'un outil ou d'une autorisation du moteur ? La casse ne compte pas : le moteur la corrige. */
export const reserve = (nom: string) => RESERVES.has(nom.toLowerCase())
