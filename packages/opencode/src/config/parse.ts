export * as ConfigParse from "./parse"

import { type ParseError as JsoncParseError, parse as parseJsoncImpl, printParseErrorCode } from "jsonc-parser"
import { Cause, Exit, Schema as EffectSchema, SchemaIssue } from "effect"
import type { DeepMutable } from "@opencode-ai/core/schema"
import { InvalidError, JsonError } from "@opencode-ai/core/v1/config/error"

export function jsonc(text: string, filepath: string): unknown {
  const errors: JsoncParseError[] = []
  const data = parseJsoncImpl(text, errors, { allowTrailingComma: true })
  if (errors.length) {
    const issues = errors
      .map((e) => {
        const beforeOffset = text.substring(0, e.offset).split("\n")
        const line = beforeOffset.length
        const column = beforeOffset[beforeOffset.length - 1].length + 1
        // kua_change: ni le fichier ni sa ligne : ils portent des clés, et cette erreur part à l'écran et dans les journaux
        return `${printParseErrorCode(e.error)} at line ${line}, column ${column}`
      })
      .join("\n")
    throw new JsonError({ path: filepath, message: `\n--- Errors ---\n${issues}\n--- End ---` }) // kua_change
  }

  return data
}

export function schema<S extends EffectSchema.Decoder<unknown, never>>(
  schema: S,
  data: unknown,
  source: string,
): DeepMutable<S["Type"]> {
  const decoded = EffectSchema.decodeUnknownExit(schema)(data, {
    errors: "all",
    onExcessProperty: "ignore",
    propertyOrder: "original",
  })
  if (Exit.isSuccess(decoded)) return decoded.value as DeepMutable<S["Type"]>
  const error = Cause.squash(decoded.cause)

  throw new InvalidError(
    {
      path: source,
      issues: EffectSchema.isSchemaError(error)
        ? SchemaIssue.makeFormatterStandardSchemaV1()(error.issue).issues.map((issue) => ({
            ...issue,
            message: sansValeur(issue.message), // kua_change
            path: issue.path?.map(String) ?? [],
          }))
        : [{ message: sansValeur(String(error)), path: [] }], // kua_change
    }, // kua_change: sans `cause`, qui porte la valeur refusée
  )
}

// kua_change: start - « Expected string, got … » recopie la valeur, qui peut être une clé
function sansValeur(message: string) {
  return message.replace(/,? got [\s\S]*$/, "")
}
// kua_change: end
