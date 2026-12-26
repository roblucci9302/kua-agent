// kua_change: fichier propre à Kua : ce que les cartes des commandes en arrière-plan montrent des champs du moteur.
import { texteKua } from "./textes"

// La durée de vie (« lifetime: session ») est un réglage du moteur, pas une information pour l'utilisateur.
export const rangeesArriere = (rangees: [string, string][]) => rangees.filter(([champ]) => champ !== "lifetime")

/** La valeur à l'écran : un état du moteur est traduit, le reste est montré tel quel. */
export const valeurArriere = (langue: string, champ: string, valeur: string) =>
  (champ === "Status" ? texteKua(langue, `kua.arriere.etat.${valeur}`) : undefined) ?? valeur

export const SUIVI_VIDE = {}
export const derniereCarte = (_cartes: object[], _processus: string) => undefined as string | undefined
export const recevoir = (suivi: object, _reponse: object) => suivi
export const cliquer = (suivi: object) => suivi
export const ligneArret = (_suivi: object, _derniere: boolean) => ({})
export const aSurveiller = (_suivi: object, _derniere: boolean) => false
