// kua_change: module de Kua. Un fichier de réglages de l'utilisateur mal écrit, refusé ou illisible n'emporte que lui :
// les autres gardent leurs réglages et leurs interdictions. Tant qu'il en reste un, ses interdictions sont perdues : les
// commandes de l'agent demandent, quoi que permettent les autres fichiers et les valeurs d'origine.
import { accessSync, constants } from "node:fs"
import { ConfigErrorV1 } from "@opencode-ai/core/v1/config/error"
import { Effect } from "effect"
import { type ParseError, parse } from "jsonc-parser"
import type { Info, Warning } from "@/config/config"
import { isRecord } from "@/util/record"

/** Ce que l'application reconnaît dans le détail d'un avis (`kilo-vscode/src/kua/projet.ts`). */
const MARQUE = "kua:reglages"
const ABSENT = new Set<unknown>(["ENOENT", "ENOTDIR"])
const ecartes = new Set<string>()

export const commandesADemander = () => ecartes.size > 0

export function bienEcrit(texte: string) {
  const erreurs: ParseError[] = []
  parse(texte, erreurs, { allowTrailingComma: true })
  return erreurs.length === 0
}

/** Le moteur prend un fichier sans droit de lecture pour un fichier absent : on le demande au système. */
function verrou(fichier: string) {
  try {
    accessSync(fichier, constants.R_OK)
    return undefined
  } catch (err) {
    return isRecord(err) && ABSENT.has(err.code) ? undefined : err
  }
}

/** La phrase de l'avis : jamais le contenu du fichier, ni la valeur refusée. */
function phrase(fichier: string, cause: unknown) {
  if (ConfigErrorV1.JsonError.isInstance(cause)) return `Config file at ${fichier} is not valid JSON(C)`
  if (ConfigErrorV1.InvalidError.isInstance(cause)) return `Configuration is invalid at ${fichier}`
  return `Config file at ${fichier} cannot be read`
}

/** Lit un fichier de l'utilisateur ; s'il ne peut pas l'être, il est écarté, lui seul, et c'est dit. */
export function lire<E, R>(fichier: string, charger: Effect.Effect<Info, E, R>, avis?: Warning[]) {
  const vide: Info = {}
  const ecarter = (cause: unknown) => {
    ecartes.add(fichier)
    avis?.push({ path: fichier, message: phrase(fichier, cause), detail: MARQUE })
    return Effect.as(Effect.logWarning("kua: settings file skipped", { path: fichier }), vide)
  }
  return Effect.suspend(() => {
    const refus = verrou(fichier)
    if (refus) return ecarter(refus)
    return charger.pipe(
      Effect.tap(() => Effect.sync(() => ecartes.delete(fichier))),
      Effect.catch(ecarter),
      Effect.catchDefect(ecarter),
    )
  })
}
