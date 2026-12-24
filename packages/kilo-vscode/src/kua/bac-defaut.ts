// kua_change: module de Kua (M12a, « le bac à sable ») : sur Mac, le moteur allume le bac tant que l'utilisateur ne l'a
// pas éteint. L'extension et le moteur tournent sur la même machine : elle le sait sans le lui demander.

export function bacParDefaut(plateforme: NodeJS.Platform = process.platform) {
  return plateforme === "darwin"
}
