// kua_change: fichier propre à Kua : ce que les cartes des commandes en arrière-plan montrent des champs du moteur.
import { texteKua } from "./textes"

// La durée de vie (« lifetime: session ») est un réglage du moteur, pas une information pour l'utilisateur.
export const rangeesArriere = (rangees: [string, string][]) => rangees.filter(([champ]) => champ !== "lifetime")

/**
 * Ce que le moteur dit à l'agent d'un programme fermé : en anglais, en tête de sa réponse (`AIDE_DE_FOND`,
 * opencode/src/kua/bac-clic.ts ; `RESEAU_DE_FOND` et `AIDE_SURVIVANT`, opencode/src/kua/adresses.ts). La carte le dit
 * autrement à l'utilisateur, et montre le reste.
 */
const AIDES = {
  aide: "Without a click from the user, a background process cannot read",
  reseau: "Without a click from the user, a background process only reaches",
  survivant: "Kua was restarted since this process started",
}
type Aide = keyof typeof AIDES
const NOMS: readonly Aide[] = ["aide", "survivant", "reseau"]

interface Separee extends Partial<Record<Aide, boolean>> {
  aide: boolean
  reste: string | undefined
}

export function separerLAide(sortie: string | undefined): Separee {
  const vues: Separee = { aide: false, reste: sortie }
  // Le moteur les écrit une fois chacune, dans cet ordre ; plus loin, le texte est celui du programme.
  for (const nom of NOMS) {
    if (!vues.reste?.startsWith(AIDES[nom])) continue
    const fin = vues.reste.indexOf("\n\n")
    vues[nom] = true
    vues.reste = fin < 0 ? undefined : vues.reste.slice(fin + 2)
  }
  return vues
}

/** Les phrases à montrer sur la carte, dans la langue de l'utilisateur. */
export const phrasesDeLAide = (separee: Separee) =>
  NOMS.filter((nom) => separee[nom]).map((nom) => `kua.arriere.${nom}` as const)

/** La valeur à l'écran : un état du moteur est traduit, le reste est montré tel quel. */
export const valeurArriere = (langue: string, champ: string, valeur: string) =>
  (champ === "Status" ? texteKua(langue, `kua.arriere.etat.${valeur}`) : undefined) ?? valeur

// « Arrêter » sur la carte d'une commande : ce que la carte sait, et ce qu'elle montre.

interface CarteCommande {
  id: string
  tool: string
  state?: object
}

const champ = (objet: object | undefined, nom: string): unknown =>
  objet ? (Object.entries(objet).find(([cle]) => cle === nom)?.[1] as unknown) : undefined // `as` : lu comme inconnu

const objet = (valeur: unknown) => (valeur && typeof valeur === "object" ? valeur : undefined)

/**
 * L'identifiant de la carte la plus récente de cette commande ; les identifiants du moteur croissent avec le temps.
 * Une carte en erreur ne compte pas : le fil la remplace par une carte d'erreur, sans bouton.
 */
export function derniereCarte(cartes: readonly CarteCommande[], processus: string): string | undefined {
  return cartes
    .filter((carte) => {
      if (carte.tool !== "background_process" || champ(carte.state, "status") === "error") return false
      const metadata = objet(champ(carte.state, "metadata"))
      const input = objet(champ(carte.state, "input"))
      return (champ(metadata, "processID") ?? champ(input, "id")) === processus
    })
    .reduce<string | undefined>((dernier, carte) => (dernier && dernier > carte.id ? dernier : carte.id), undefined)
}

export interface SuiviArret {
  etat?: string
  arretable: boolean
  clique: boolean
  attente: boolean
  echec: boolean
}

export const SUIVI_VIDE: SuiviArret = { arretable: false, clique: false, attente: false, echec: false }

const TOURNE = ["starting", "running", "ready", "stopping"]

export const cliquer = (suivi: SuiviArret): SuiviArret => ({ ...suivi, clique: true, attente: true, echec: false })

export function recevoir(
  suivi: SuiviArret,
  reponse: { geste?: string; etat?: string; arretable?: boolean; echec?: boolean },
): SuiviArret {
  const etat = reponse.etat ?? suivi.etat
  const arretable = reponse.arretable ?? suivi.arretable
  if (reponse.geste === "arreter") return { ...suivi, etat, arretable, attente: false, echec: !!reponse.echec }
  if (etat && !TOURNE.includes(etat)) return { ...suivi, etat, arretable, attente: false, echec: false }
  return { ...suivi, etat, arretable }
}

export function ligneArret(suivi: SuiviArret, derniere: boolean): { bouton?: "arreter" | "encours"; note?: string } {
  if (!derniere) return {}
  // Un arrêt raté peut laisser la commande « en arrêt » dans le moteur : l'échec reste dit, et le bouton se reclique.
  if (suivi.attente || (suivi.etat === "stopping" && !suivi.echec)) return { bouton: "encours" }
  const tourne = !!suivi.etat && TOURNE.includes(suivi.etat)
  if (tourne && suivi.arretable) {
    return suivi.echec ? { bouton: "arreter", note: "kua.arriere.arret.echec" } : { bouton: "arreter" }
  }
  if (suivi.echec) return { note: "kua.arriere.arret.echec" }
  return suivi.clique && suivi.etat ? { note: `kua.arriere.etat.${suivi.etat}` } : {}
}

/** La carte la plus récente redemande l'état tant que la commande tourne : elle peut finir seule. */
export const aSurveiller = (suivi: SuiviArret, derniere: boolean) =>
  derniere && (suivi.attente || (!!suivi.etat && TOURNE.includes(suivi.etat)))
