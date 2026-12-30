// kua_change: fichier propre à Kua (mesure de la complétion). Le résumé d'une IA sur les cinquante trous. Module pur.
// Une ligne par trou : { verdict: "juste" | "faux" | "rien" | "pas-verifie", ms, nanodollars }.
// Durées et coût ne portent que sur les trous jugés (tout sauf « pas-verifie ») qui ont le nombre.

export const JUGES_MIN = 45
export const SEUIL_MS = 500

export function resumer(lignes, jugesMin = JUGES_MIN) {
  const compte = (verdict) => lignes.filter((ligne) => ligne.verdict === verdict).length
  const juges = lignes.filter((ligne) => ligne.verdict !== "pas-verifie")
  const durees = juges.map((ligne) => ligne.ms).filter(Number.isFinite).sort((a, b) => a - b)
  const couts = juges.map((ligne) => ligne.nanodollars).filter(Number.isFinite)
  const milieu = durees.length >> 1
  return {
    juste: compte("juste"),
    faux: compte("faux"),
    rien: compte("rien"),
    pasVerifie: compte("pas-verifie"),
    juges: juges.length,
    avis: juges.length < jugesMin ? "pas assez" : "assez",
    medianeMs: durees.length === 0 ? null : durees.length % 2 ? durees[milieu] : (durees[milieu - 1] + durees[milieu]) / 2,
    // Au rang le plus proche : la plus petite durée que neuf demandes sur dix ne dépassent pas.
    neuviemeDecileMs: durees.length === 0 ? null : durees[Math.ceil((durees.length * 9) / 10) - 1],
    sous500: durees.filter((ms) => ms < SEUIL_MS).length,
    coutsConnus: couts.length,
    coutMoyenNanodollars: couts.length === 0 ? null : couts.reduce((somme, cout) => somme + cout, 0) / couts.length,
  }
}
