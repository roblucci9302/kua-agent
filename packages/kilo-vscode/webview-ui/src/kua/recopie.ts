// kua_change: module propre à Kua (M12b-2). Les Réglages montrent la configuration mêlée, projet compris, et Kilo
// renvoie souvent toute une branche pour en changer un point : ce qu'un projet avait écrit devenait alors à
// l'utilisateur, droits compris, pour tous ses projets. Une valeur déjà à l'écran et qui n'est pas la sienne n'est
// donc pas écrite. Le moteur fusionne ce qu'il reçoit : ne pas renvoyer une valeur ne l'efface pas.
import type { Config } from "../types/messages"
import { deepMerge, isRecord } from "../utils/config-utils"

type Branche = Record<string, unknown>

/** Une règle écrite d'un mot (« ask ») vaut pour tout : { "*": "ask" }. */
const branche = (valeur: unknown): Branche => {
  if (isRecord(valeur)) return valeur
  return typeof valeur === "string" ? { "*": valeur } : {}
}

/** Les seuls réglages triés, ceux qui touchent aux droits. Le reste part tel quel, comme chez Kilo. */
const DROITS = new Set(["permission", "agent", "tools", "skills"])

/** Ce que nomment les clés d'une branche ; les outils sont sous `permission`, et chacun a ses motifs. */
type Niveau = "reglages" | "agents" | "outils" | "motifs"

function dessous(niveau: Niveau, cle: string): Niveau {
  if (niveau === "agents") return "reglages"
  if (niveau !== "reglages") return "motifs"
  if (cle === "agent") return "agents"
  return cle === "permission" ? "outils" : "reglages"
}

const liste = (valeur: unknown): unknown[] => (Array.isArray(valeur) ? valeur : [])

/** L'écran peut montrer la liste du projet à la place de la sienne : seuls l'ajout et le retrait la changent. */
function trierListe(change: unknown[], vus: unknown[], siens: unknown[]) {
  const gardes = siens.filter((un) => !vus.includes(un) || change.includes(un))
  const ajoutes = change.filter((un) => !vus.includes(un) && !siens.includes(un))
  return gardes.length === siens.length && ajoutes.length === 0 ? undefined : [...gardes, ...ajoutes]
}

function trier(change: Branche, vue: Branche, sienne: Branche, niveau: Niveau = "reglages"): Branche {
  return Object.fromEntries(
    Object.entries(change).flatMap(([cle, valeur]) => {
      const vu = vue[cle]
      const sien = sienne[cle]
      if (isRecord(valeur)) {
        const reste = trier(valeur, branche(vu), branche(sien), dessous(niveau, cle))
        if (Object.keys(reste).length === 0) return Object.keys(valeur).length === 0 ? [[cle, valeur]] : []
        // Un objet remplace une règle d'un mot : celle de l'utilisateur reste, en premier, car la dernière gagne.
        return [[cle, typeof sien === "string" ? { "*": sien, ...reste } : reste]]
      }
      if (Array.isArray(valeur)) {
        const reste = trierListe(valeur, liste(vu), liste(sien))
        return reste ? [[cle, reste]] : []
      }
      if (valeur === null || valeur === undefined) {
        // L'exception retirée est celle du projet : la sienne, que l'écran cachait, reste.
        if (niveau === "motifs" && cle !== "*" && sien && sien !== vu) return []
      } else if (valeur === vu && valeur !== sien) return []
      // Un mot, ou le retour au défaut, change la règle générale : ses exceptions restent.
      if (niveau === "outils" && isRecord(sien)) return [[cle, { "*": valeur ?? null }]]
      return [[cle, valeur]]
    }),
  )
}

/**
 * Ce qu'une modification écrit chez l'utilisateur, sans ce que l'écran a recopié d'ailleurs.
 * `vue` : ce que l'écran montrait ; `sienne` : ses réglages à lui, modifications en attente comprises.
 */
export function sansRecopie(change: Partial<Config>, vue: Config, sienne: Config): Partial<Config> {
  const droits: Branche = {}
  const reste: Branche = {}
  for (const [cle, valeur] of Object.entries(change)) (DROITS.has(cle) ? droits : reste)[cle] = valeur
  // as : le tri retire des clés, ou rend à une règle ce que l'utilisateur en a écrit ; la forme reste celle de Config.
  return { ...reste, ...trier(droits, vue as Branche, sienne as Branche) } as Partial<Config>
}

/** Ajoute une modification à ce qui attend d'être enregistré. */
export function ajouter(attente: Config, change: Partial<Config>): Config {
  return deepMerge(attente, change)
}
