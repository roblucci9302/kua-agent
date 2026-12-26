// kua_change: module de Kua (M12b-3b, lot C) : les serveurs persistants lancés dans le bac par un moteur d'avant.
//
// Ils survivent à Kua et écrivent encore dans leur bac. Leur fiche (`kilocode/background-process/index.ts`) est lue ici sans
// attendre que le projet de chacun soit rouvert, ni que ce moteur les reprenne : le bac de l'un peut écrire chez l'autre.
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { Option, Schema } from "effect"
import { Global } from "@opencode-ai/core/global"

/** Fiche illisible, ou écrite avant que Kua y note les dossiers : tout est tenu pour écrit. */
const PARTOUT = [path.parse(Global.Path.state).root]

const lireFiche = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      bac: Schema.optional(Schema.Boolean),
      dossiers: Schema.optional(Schema.Array(Schema.String)),
      info: Schema.Struct({ pid: Schema.optional(Schema.Number) }),
    }),
  ),
)

const code = (cause: unknown) => (cause instanceof Error && "code" in cause ? cause.code : undefined)

function lister(dossier: string) {
  try {
    return readdirSync(dossier).map((nom) => path.join(dossier, nom))
  } catch {
    return [] // aucun serveur n'a jamais été lancé
  }
}

function vit(pid: number | undefined) {
  if (!pid) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (cause) {
    return code(cause) === "EPERM"
  }
}

function tenus(fichier: string): readonly string[] {
  try {
    const fiche = Option.getOrUndefined(lireFiche(readFileSync(fichier, "utf8")))
    if (!fiche) return PARTOUT
    return fiche.bac && vit(fiche.info.pid) ? (fiche.dossiers ?? PARTOUT) : []
  } catch (cause) {
    return code(cause) === "ENOENT" ? [] : PARTOUT
  }
}

/** Les dossiers où écrivent les serveurs persistants encore en vie, de tous les projets. */
export const dossiersDesPersistants = () =>
  lister(path.join(Global.Path.state, "background-process"))
    .filter((dossier) => path.basename(dossier).startsWith("scope-"))
    .flatMap(lister)
    .filter((fichier) => fichier.endsWith(".json"))
    .flatMap(tenus)
