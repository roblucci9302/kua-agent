// kua_change: la seule table utile (celle de gpt-4), et non les cinq : 4,5 Mo de moins à lire à l'activation
import { Tiktoken } from "js-tiktoken/lite"
import type { MessageContent } from "../index.js"

interface Encoding {
  encode: Tiktoken["encode"]
  decode: Tiktoken["decode"]
}

// kua_change: start - les deux dictionnaires sont dans des fichiers voisins (script/kua-comptage.js), lus au premier
// comptage. Un fichier absent ou abîmé : une estimation les remplace, dite une fois, et la complétion continue.
/** Caractères par jeton estimé : moins que la moyenne réelle, pour couper trop plutôt que pas assez. */
const PAR_JETON = 3
const UNITE = 0x10000

/** Chaque « jeton » range ses caractères dans un nombre (48 bits, exact), pour que `decode` rende le texte. */
const estimation: Encoding = {
  encode(text: string): number[] {
    return Array.from({ length: Math.ceil(text.length / PAR_JETON) }, (_, jeton) => {
      let valeur = 0
      for (let i = PAR_JETON - 1; i >= 0; i--) valeur = valeur * UNITE + (text.charCodeAt(jeton * PAR_JETON + i) || 0)
      return valeur
    })
  },
  decode(tokens: number[]): string {
    return tokens
      .flatMap((valeur) => Array.from({ length: PAR_JETON }, (_, i) => Math.floor(valeur / UNITE ** i) % UNITE))
      .filter((unite) => unite !== 0)
      .map((unite) => String.fromCharCode(unite))
      .join("")
  },
}

/** Le dictionnaire, essayé une fois : un fichier abîmé se voit ici, pas au milieu d'une frappe suivante. */
function charger(nom: string, lire: () => Encoding): Encoding {
  try {
    const lu = lire()
    lu.decode(lu.encode("a", "all", []))
    return lu
  } catch (err) {
    console.warn(`[Kua] dictionnaire de comptage ${nom} illisible, jetons estimés`, err)
    return estimation
  }
}

function lireGpt(): Encoding {
  const table: typeof import("./kua-cl100k.js") = require("./kua-cl100k.js")
  return new Tiktoken(table.cl100k)
}

function lireLlama(): Encoding {
  const module: typeof import("./llamaTokenizer.js") = require("./llamaTokenizer.js")
  return {
    encode: (text: string) => module.llamaTokenizer.encode(text),
    decode: (tokens: number[]) => module.llamaTokenizer.decode(tokens),
  }
}

let gptEncoding: Encoding | null = null
let llamaEncoding: Encoding | null = null
// kua_change: end

function modelUsesGptTokenizer(modelName: string): boolean {
  const name = (modelName || "").toLowerCase()
  const patterns: (RegExp | string)[] = [
    /^gpt/,
    /^o3/,
    /^o4/,
    "command-r",
    "aya",
    "chat-bison",
    "pplx",
    "gemini",
    "grok",
    "moonshot",
    "claude",
    "codestral",
    "nova",
  ]
  return patterns.some((p) => (typeof p === "string" ? name.includes(p) : p.test(name)))
}

export function encodingForModel(modelName: string): Encoding {
  // kua_change: start
  if (!modelUsesGptTokenizer(modelName)) return (llamaEncoding ??= charger("llama", lireLlama))
  return (gptEncoding ??= charger("cl100k", lireGpt))
  // kua_change: end
}

export function countTokens(
  content: MessageContent,
  // defaults to llama2 because the tokenizer tends to produce more tokens
  modelName = "llama2",
): number {
  const encoding = encodingForModel(modelName)
  if (Array.isArray(content)) {
    return content.reduce((acc, part) => {
      return acc + encoding.encode(part.text ?? "", "all", []).length
    }, 0)
  }
  return encoding.encode(content ?? "", "all", []).length
}

export function pruneLinesFromTop(prompt: string, maxTokens: number, modelName: string): string {
  const lines = prompt.split("\n")
  const lineTokens = lines.map((line) => countTokens(line, modelName))
  let totalTokens = lineTokens.reduce((sum, tokens) => sum + tokens, 0)
  let start = 0
  const currentLines = lines.length

  totalTokens += Math.max(0, currentLines - 1)

  while (totalTokens > maxTokens && start < currentLines) {
    totalTokens -= lineTokens[start] ?? 0
    if (currentLines - start > 1) {
      totalTokens--
    }
    start++
  }

  return lines.slice(start).join("\n")
}

export function pruneLinesFromBottom(prompt: string, maxTokens: number, modelName: string): string {
  const lines = prompt.split("\n")
  const lineTokens = lines.map((line) => countTokens(line, modelName))
  let totalTokens = lineTokens.reduce((sum, tokens) => sum + tokens, 0)
  let end = lines.length

  totalTokens += Math.max(0, end - 1)

  while (totalTokens > maxTokens && end > 0) {
    end--
    totalTokens -= lineTokens[end] ?? 0
    if (end > 0) {
      totalTokens--
    }
  }

  return lines.slice(0, end).join("\n")
}

export function pruneStringFromBottom(modelName: string, maxTokens: number, prompt: string): string {
  const encoding = encodingForModel(modelName)
  const tokens = encoding.encode(prompt, "all", [])
  if (tokens.length <= maxTokens) {
    return prompt
  }
  return encoding.decode(tokens.slice(0, maxTokens))
}
