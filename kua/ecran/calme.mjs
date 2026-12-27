// Une machine de GitHub indexe son disque pendant ses premières minutes (Spotlight) : jusqu'aux trois quarts du processeur,
// pris à l'application mesurée. L'indexation est coupée, puis on attend que la machine soit au repos.

export async function calmer({ preparation, occupation, couper, attendre, noter, dire, maintenant = Date.now }) {
  // « indexation » mesure avec Spotlight en marche : attendre son repos effacerait ce qu'on mesure, et son processeur ne
  // dit pas quand la décompression est finie. Une pause, pour elle seule, la laisse retomber.
  if (preparation === "indexation") await attendre(30_000);
  noter("cœurs occupés sans Kua, à l'arrivée", await occupation());
  if (preparation === "indexation") return;
  couper();
  const fin = maintenant() + 120_000;
  let pris = await occupation();
  while (pris > 0.4 && maintenant() < fin) pris = await occupation();
  if (pris > 0.4) dire(`::warning::machine toujours occupée après 120 s (${pris.toFixed(2)} cœur(s)) : mesure à lire avec ce bruit`);
  noter("cœurs occupés sans Kua, indexation coupée", pris);
}
