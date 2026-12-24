// kua_change: décor propre à Kua (M6a), sans essai : le coffre de secrets d'un Mac, tel que l'éditeur le donne aux extensions.
import { creerCoffre } from "../../../src/kua/compte-coffre"

type Changement = { key: string }

/** Le coffre d'un Mac, commun à ses fenêtres. `panne` : il refuse d'écrire. */
export function coffreDuMac() {
  const donnees = new Map<string, string>()
  const ecouteurs = new Set<(changement: Changement) => void>()
  const scene = { panne: false, lectures: 0 }
  const prevenir = (key: string) => {
    for (const ecouteur of ecouteurs) ecouteur({ key })
  }
  const secrets = {
    keys: async () => [...donnees.keys()],
    get: async (cle: string) => {
      scene.lectures++
      return donnees.get(cle)
    },
    store: async (cle: string, valeur: string) => {
      if (scene.panne) throw new Error(`écriture refusée : ${valeur}`)
      donnees.set(cle, valeur)
      prevenir(cle)
    },
    delete: async (cle: string) => {
      donnees.delete(cle)
      prevenir(cle)
    },
    onDidChange: (ecouteur: (changement: Changement) => void) => {
      ecouteurs.add(ecouteur)
      return { dispose: () => void ecouteurs.delete(ecouteur) }
    },
  }
  return { secrets, scene, contenu: () => [...donnees.values()].join("\n"), cles: () => [...donnees.keys()] }
}
export type CoffreDuMac = ReturnType<typeof coffreDuMac>

/** Un accès déjà rangé, par la fonction de l'application. */
export async function poserAcces(coffre: CoffreDuMac, adresse: string, jeton: string) {
  await creerCoffre(() => coffre.secrets).rangerAcces({ adresse, jeton })
}
