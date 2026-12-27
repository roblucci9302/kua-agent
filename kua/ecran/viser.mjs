// Un clic qui sait s'il a touché son but. Pendant une réponse, le fil défile : le bouton visé peut avoir bougé quand le clic
// arrive. La page note donc qui l'a reçu. Manqué parce que la cible a bougé : on vise de nouveau. Reçu, ou manqué par une
// cible immobile (désactivée, couverte) : jamais refait, c'est au parcours de juger ce que Kua en a fait.

/** Où la page note le dernier clic : `null`, ou `{ touche, temoin }`. */
export const RECU = "(globalThis.__kuaClicRecu ?? null)";

/** Le code qui guette le prochain clic dans `document` ; `trouver` et `temoin` sont des expressions qui lisent `d`. */
export const armer = (document, trouver, temoin = "null") => `(() => { const d = ${document}; globalThis.__kuaClicRecu = null;
  d.addEventListener('click', (e) => { const lu = (${temoin}); const el = (${trouver});
    globalThis.__kuaClicRecu = { touche: !!el && el.contains(e.target), temoin: lu }; }, { capture: true, once: true }); })()`;

export async function viser({ lire, armer: guetter, cliquer, recu, attendreValeur, delaiMs, dire = () => {}, maintenant = Date.now }) {
  const fin = maintenant() + delaiMs;
  for (;;) {
    // Deux lectures au même endroit : un menu qui glisse encore n'est pas cliqué.
    let avant = null;
    const point = await attendreValeur(async () => {
      const lu = await lire();
      const immobile = lu && avant && lu.x === avant.x && lu.y === avant.y;
      avant = lu;
      return immobile ? lu : null;
    });
    if (!point) return null;
    await guetter();
    await cliquer(point);
    // Lue avant le reçu : si c'est le clic qui a déplacé la cible, il est déjà noté.
    const ici = await lire().catch(() => null);
    const note = await recu().catch(() => ({ touche: true, temoin: null })); // la page est partie avec le clic
    if (note?.touche || !ici || (ici.x === point.x && ici.y === point.y)) return { point, recu: note };
    dire(`clic manqué : la cible a bougé de ${Math.ceil(Math.hypot(ici.x - point.x, ici.y - point.y))} px, visée de nouveau`);
    if (maintenant() > fin) throw new Error("pas pu vérifier : la cible bouge sans arrêt, aucun clic ne l'a touchée");
  }
}
