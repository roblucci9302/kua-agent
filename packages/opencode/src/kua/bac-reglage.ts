// kua_change: module de Kua (M12b-3b, lot C) : l'utilisateur éteint le bac à la page « Protection » des Réglages.
import { readFile } from "node:fs/promises"
import path from "node:path"
import { parse, type ParseError } from "jsonc-parser"
import { Global } from "@opencode-ai/core/global"
import type { Info } from "@/config/config"
import { KilocodeConfig } from "@/kilocode/config/config"
import { isRecord } from "@/util/record"

/** Ce que ce fichier dit du bac ; `illisible` : vide ou mal écrit, comme un fichier surpris pendant qu'on le réécrit. */
async function dit(fichier: string): Promise<boolean | "rien" | "illisible"> {
  const texte = await readFile(fichier, "utf8").catch((cause: unknown) =>
    cause instanceof Error && "code" in cause && cause.code === "ENOENT" ? undefined : "",
  )
  if (texte === undefined) return "rien"
  const erreurs: ParseError[] = []
  const lu: unknown = parse(texte, erreurs, { allowTrailingComma: true })
  if (erreurs.length > 0 || !isRecord(lu)) return "illisible"
  const enabled = isRecord(lu.sandbox) ? lu.sandbox.enabled : undefined
  return typeof enabled === "boolean" ? enabled : "rien"
}

/**
 * Cet enregistrement fait-il passer d'allumé à éteint le bac de l'utilisateur ? À demander avant d'écrire. Dans le doute, non :
 * rien n'est relâché. Sans un mot dans ses réglages, le bac est allumé.
 */
export async function eteintLeBac(portee: "global" | "project", changement: Info) {
  if (portee !== "global" || changement.sandbox?.enabled !== false) return false
  const dits = await Promise.all(KilocodeConfig.GLOBAL_CONFIG_FILES.map((nom) => dit(path.join(Global.Path.config, nom))))
  if (dits.includes("illisible")) return false
  return dits.findLast((un) => un !== "rien") !== false
}
