// kua_change: module propre à Kua (M12b-2). Les Réglages montrent la configuration mêlée, projet compris, et Kilo
// renvoie souvent toute une branche pour en changer un point : ce qu'un projet avait écrit devenait alors à
// l'utilisateur, droits compris, pour tous ses projets. Une valeur déjà à l'écran et qui n'est pas la sienne n'est
// donc pas écrite. Le moteur fusionne ce qu'il reçoit : ne pas renvoyer une valeur ne l'efface pas.
import type { Config } from "../types/messages"
import { isRecord } from "../utils/config-utils"

type Branche = Record<string, unknown>

/** Une règle écrite d'un mot (« ask ») vaut pour tout : { "*": "ask" }. */
const branche = (valeur: unknown): Branche => {
  if (isRecord(valeur)) return valeur
  return typeof valeur === "string" ? { "*": valeur } : {}
}

function trier(change: Branche, vue: Branche, sienne: Branche): Branche {
  return Object.fromEntries(
    Object.entries(change).flatMap(([cle, valeur]) => {
      const vu = vue[cle]
      const sien = sienne[cle]
      if (isRecord(valeur)) {
        const reste = trier(valeur, branche(vu), branche(sien))
        if (Object.keys(reste).length === 0) return Object.keys(valeur).length === 0 ? [[cle, valeur]] : []
        // Un objet remplace une règle d'un mot : celle de l'utilisateur reste, en premier, car la dernière gagne.
        return [[cle, typeof sien === "string" ? { "*": sien, ...reste } : reste]]
      }
      if (Array.isArray(valeur)) {
        const vus: unknown[] = Array.isArray(vu) ? vu : []
        const siens: unknown[] = Array.isArray(sien) ? sien : []
        const reste = valeur.filter((un) => !vus.includes(un) || siens.includes(un))
        return reste.length === 0 && valeur.length > 0 && siens.length === 0 ? [] : [[cle, reste]]
      }
      return valeur !== null && valeur !== undefined && valeur === vu && valeur !== sien ? [] : [[cle, valeur]]
    }),
  )
}

/**
 * Ce qu'une modification écrit chez l'utilisateur, sans ce que l'écran a recopié d'ailleurs.
 * `vue` : ce que l'écran montrait ; `sienne` : ses réglages à lui, modifications en attente comprises.
 */
export function sansRecopie(change: Partial<Config>, vue: Config, sienne: Config): Partial<Config> {
  // Le tri ne fait que retirer des clés, ou rendre à une règle celle de l'utilisateur : la forme reste celle de Config.
  return trier(change as Branche, vue as Branche, sienne as Branche) as Partial<Config>
}
