// Un réglage de scénario qui n'aurait aucun effet sur ce que le parcours juge : refusé avant tout lancement. La règle
// vit ici seulement ; le banc (mesurer-coque.mjs) et le contrôle des scénarios (verifier-ecran.mjs, lu par
// verifier-sur-github.sh) l'appliquent.

// « langue » écrit la langue de la vue de l'agent, jamais celle de la coque : elle ne sert qu'aux parcours qui regardent
// l'agent. « agent-extension » lit la liste des extensions, dans la langue de l'éditeur.
const regardeLAgent = (mode) => mode === "agent" || mode === "police-agent" || (mode.startsWith("agent-") && mode !== "agent-extension");

// Le mode « langue » ouvre ses profils sans ce réglage ; les autres imposent leur thème en préparant leur profil.
const THEME_SANS_EFFET = ["langue", "agent-diagrammes", "agent-diagrammes-temoin", "agent-citer", "agent-citer-temoin",
  "agent-reprise-reglages", "agent-reprise-reglages-annuler", "agent-reprise-reglages-temoin",
  "agent-reprise-raccourcis-extensions", "agent-reprise-raccourcis-extensions-temoin"];

/** La phrase du refus, ou null si chaque réglage donné agit sur ce parcours. */
export function reglageSansEffet({ mode, theme, langue }) {
  if (langue && !regardeLAgent(mode)) {
    return `le réglage « langue » n’aurait aucun effet sur le parcours « ${mode} » : il ne règle que la vue de l’agent, pas l’éditeur autour. Retirez-le.`;
  }
  if (theme && THEME_SANS_EFFET.includes(mode)) {
    return `le réglage « theme » n’aurait aucun effet sur le parcours « ${mode} » : ce parcours choisit lui-même son thème. Retirez-le.`;
  }
  return null;
}
