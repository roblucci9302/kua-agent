// kua_change: module de Kua (M12b-2). La configuration que le moteur donne à l'application mêle l'utilisateur et le projet.
// Quand un projet écrit des autorisations, celles de l'utilisateur seul y sont jointes, dans `siens`. Elles partent avec la
// configuration elle-même : chaque lecteur les reçoit, sans rien demander de plus.
import { ConfigV1 } from "@opencode-ai/core/v1/config/config"
import { Schema } from "effect"
import type { Info } from "@/config/config"
import { isRecord } from "@/util/record"
import { origine } from "./autorisations-reglages"

export const AvecSiens = Schema.Struct({ ...ConfigV1.Info.fields, siens: Schema.optional(ConfigV1.Info) })

export function avecSiens(config: Info): Info & { siens?: ConfigV1.Info } {
  return config.autorisations ? { ...config, siens: config.autorisations.utilisateur } : config
}

/** Ce qu'un projet écrit sans jamais l'emporter : l'utilisateur seul en décide, ou les deux listes s'ajoutent. */
const SANS_EFFET = new Set(["retention", "permission", "instructions"])

/** Ce qui, dans ce fichier de réglages, l'emporte sur un réglage de l'utilisateur, et empêche donc de l'enregistrer. */
export function quiPrime(source: string, lu: unknown): unknown {
  if (!isRecord(lu) || origine(source) !== "projet") return lu
  return Object.fromEntries(Object.entries(lu).filter(([cle]) => !SANS_EFFET.has(cle)))
}
