// Une machine de GitHub indexe son disque pendant ses premières minutes (Spotlight) : jusqu'aux trois quarts du processeur,
// pris à l'application mesurée. L'indexation est coupée, puis on attend que la machine soit au repos.

// Après l'arrêt : plus aucun processus de l'application, sinon le lancement suivant serait mesuré à côté du précédent.
export async function attendreSansRestes({ restes, attendre, delaiMs, maintenant = Date.now }) {
  const fin = maintenant() + delaiMs;
  let la = restes();
  while (la.length && maintenant() < fin) {
    await attendre(200);
    la = restes();
  }
  if (la.length) throw new Error(`pas pu vérifier : ${la.length} processus de l'application encore là après ${delaiMs / 1000} s`);
}

// Quitte l'application comme l'utilisateur : la demande va à elle seule. Envoyée à tout son groupe, elle tuerait aussi les
// fenêtres, avant qu'elles aient gardé les onglets ouverts et ce qui n'est pas enregistré.
export async function quitter({ processus, attendre, delaiMs, maintenant = Date.now }) {
  const la = () => processus.exitCode === null && processus.signalCode === null;
  if (la()) processus.kill("SIGTERM");
  const fin = maintenant() + delaiMs;
  while (la() && maintenant() < fin) await attendre(200);
  if (la()) throw new Error(`pas pu vérifier : l'application ne s'est pas fermée en ${delaiMs / 1000} s`);
}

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
