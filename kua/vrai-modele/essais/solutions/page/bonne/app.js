import { euros, prixLocation } from "./prix.js"

const champ = (id) => document.getElementById(id)

function afficher() {
  try {
    champ("total").textContent = euros(prixLocation({ type: champ("type").value, heures: Number(champ("heures").value), gilet: champ("gilet").checked }))
    champ("erreur").textContent = ""
  } catch (erreur) {
    champ("total").textContent = ""
    champ("erreur").textContent = erreur.message
  }
}

for (const id of ["type", "heures", "gilet"]) champ(id).addEventListener("input", afficher)
afficher()
