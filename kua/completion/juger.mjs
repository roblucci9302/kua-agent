// kua_change: fichier propre à Kua (mesure de la complétion). Juge VOLONTAIREMENT FAUX : il croit toute réponse sur
// parole, pour voir les essais rougir avant d'écrire le vrai.
export async function juger(reponses, { trous }) {
  return trous.map((trou) => {
    const reponse = reponses.find((autre) => autre.id === trou.id)
    return { id: trou.id, verdict: reponse?.texte ? "juste" : "rien" }
  })
}
