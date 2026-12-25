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

const RANG: Readonly<Record<string, number>> = { allow: 0, ask: 1, deny: 2 }
const rang = (valeur: unknown) => RANG[String(valeur)] ?? 1

/** Une règle générale neuve, et ses exceptions. L'écran en cachait une : elle ne reste que si elle n'est pas moins stricte. */
function general(valeur: unknown, vue: Branche, sienne: Branche): Branche {
  const exceptions = Object.entries(sienne).filter(([motif, une]) => motif !== "*" && une)
  const reste = exceptions.map(([motif, une]) => [motif, une === vue[motif] || rang(une) >= rang(valeur) ? une : null])
  return { "*": valeur ?? null, ...Object.fromEntries(reste) }
}

/** L'écran montrait-il cette règle telle que l'utilisateur l'a écrite ? */
function montree(vue: Branche, sienne: Branche) {
  const siens = Object.entries(sienne).filter(([, une]) => une)
  return siens.length === Object.values(vue).filter(Boolean).length && siens.every(([motif, une]) => vue[motif] === une)
}

/** Une branche, triée ; rien s'il n'en reste rien. */
function trierBranche(change: Branche, vu: unknown, sien: unknown, niveau: Niveau): Branche | undefined {
  const reste = trier(change, branche(vu), branche(sien), niveau)
  if (Object.keys(reste).length === 0) return Object.keys(change).length === 0 ? change : undefined
  // Un objet remplace une règle d'un mot : celle de l'utilisateur reste, en premier, car la dernière gagne.
  if (typeof sien === "string") return { "*": sien, ...reste }
  if (niveau !== "motifs" || !("*" in reste) || reste["*"] === branche(sien)["*"]) return reste
  return { ...general(reste["*"], branche(vu), branche(sien)), ...reste }
}

function trier(change: Branche, vue: Branche, sienne: Branche, niveau: Niveau = "reglages"): Branche {
  return Object.fromEntries(
    Object.entries(change).flatMap(([cle, valeur]) => {
      const vu = vue[cle]
      const sien = sienne[cle]
      if (isRecord(valeur)) {
        const reste = trierBranche(valeur, vu, sien, dessous(niveau, cle))
        return reste ? [[cle, reste]] : []
      }
      if (Array.isArray(valeur)) {
        const reste = trierListe(valeur, liste(vu), liste(sien))
        return reste ? [[cle, reste]] : []
      }
      if (valeur === null || valeur === undefined) {
        // L'exception retirée est celle du projet : la sienne, que l'écran cachait, reste.
        if (niveau === "motifs" && cle !== "*" && sien && sien !== vu) return []
      } else if (valeur === vu && valeur !== sien) return []
      // Un mot, ou le retour au défaut, remplace toute la règle, sauf si l'écran montrait autre chose que la sienne.
      if (niveau === "outils" && isRecord(sien) && !montree(branche(vu), sien))
        return [[cle, general(valeur, branche(vu), sien)]]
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

/** Une règle générale que la modification met en tête y reste : la dernière règle qui convient gagne. */
function ranger(somme: Branche, change: Branche, niveau: Niveau = "reglages"): Branche {
  return Object.fromEntries(
    Object.entries(somme).map(([cle, valeur]) => {
      const neuve = change[cle]
      if (!isRecord(valeur) || !isRecord(neuve)) return [cle, valeur]
      if (niveau !== "outils") return [cle, ranger(valeur, neuve, dessous(niveau, cle))]
      return [cle, Object.keys(neuve)[0] === "*" ? { "*": valeur["*"], ...valeur } : valeur]
    }),
  )
}

/** Ajoute une modification à ce qui attend d'être enregistré. */
export function ajouter(attente: Config, change: Partial<Config>): Config {
  // as : seul l'ordre des clés change.
  return ranger(deepMerge(attente, change) as Branche, change as Branche) as Config
}
