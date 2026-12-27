// kua_change: module de Kua : la première demande pèse moins. La description des outils lourds, et au besoin les textes de
// leurs champs, partent en version courte. Deux appels : `tool/registry.ts`, et
// `session/prompt.ts` pour les consignes du tableau partagé.
//
// Seuls les textes changent : les champs, leurs types, leurs valeurs et les champs obligatoires restent ceux de Kilo. Une
// version courte garde ce que le modèle ne peut pas deviner, et les textes de sécurité mot pour mot.
//
// Les fichiers de Kilo ne sont pas réécrits. Un texte entier ou un champ se reconnaît à son empreinte, un passage à sa
// lettre : si Kilo le change, son texte part en entier et test/kua/demande-legere.test.ts rougit en le nommant.
//
// Une famille d'outils par fichier de `courts/` : en retirer une, c'est annuler son commit.
import { Flag } from "@opencode-ai/core/flag/flag"
import { CLIENT_DE_KUA } from "@opencode-ai/core/kua/client"
import type { JSONSchema7 } from "@ai-sdk/provider"
import type { Schema } from "effect"
import { createHash } from "node:crypto"
import { ToolJsonSchema } from "@/tool/json-schema"
import { AGENT_MANAGER } from "./courts/agent-manager"
import { ARRIERE_PLAN } from "./courts/arriere-plan"
import { FICHIERS } from "./courts/fichiers"
import { MEMOIRE } from "./courts/memoire"
import { PROGRAMMATION } from "./courts/programmation"
import { SHELL } from "./courts/shell"
import { SOUS_AGENTS } from "./courts/sous-agents"
import { SUIVI } from "./courts/suivi"
import { CONSIGNE_DU_TABLEAU, TABLEAU } from "./courts/tableau"

export interface Court {
  /** La description entière : [empreinte du texte de Kilo, version courte]. */
  readonly entier?: readonly [empreinte: string, court: string]
  /** Des passages de la description, quand le reste change d'une machine à l'autre : [de, par]. */
  readonly passages?: readonly (readonly [de: string, par: string])[]
  /** Les textes des champs : empreinte du texte de Kilo, version courte. */
  readonly champs?: Readonly<Record<string, string>>
}
export type Courts = Readonly<Record<string, Court>>

export const COURTS: Courts = {
  ...AGENT_MANAGER,
  ...ARRIERE_PLAN,
  ...FICHIERS,
  ...MEMOIRE,
  ...PROGRAMMATION,
  ...SHELL,
  ...SOUS_AGENTS,
  ...SUIVI,
  ...TABLEAU,
}

export const empreinte = (texte: string) => createHash("sha256").update(texte).digest("hex").slice(0, 12)

/** Les consignes du bac (`bac-consignes.ts`) suivent le texte de Kilo sous ce titre : elles ne sont jamais touchées. */
const BAC = "\n\nSandbox:\n"

function description(texte: string, { entier, passages = [] }: Court) {
  const debut = texte.indexOf(BAC)
  const tete = debut < 0 ? texte : texte.slice(0, debut)
  const suite = debut < 0 ? "" : texte.slice(debut)
  const corps = entier && empreinte(tete) === entier[0] ? entier[1] : tete
  return passages.reduce((reste, [de, par]) => reste.replace(de, () => par), corps) + suite
}

function champs(schema: JSONSchema7, courts: Readonly<Record<string, string>>): JSONSchema7 {
  // Une copie : le schéma d'un outil est gardé par le moteur et resservi.
  return JSON.parse(
    JSON.stringify(schema, (cle, valeur: unknown) =>
      cle === "description" && typeof valeur === "string" ? (courts[empreinte(valeur)] ?? valeur) : valeur,
    ),
  )
}

/** Un outil tel que Kua l'envoie. Sans version courte, ou hors de Kua, il passe tel quel. */
export function alleger(
  outil: string,
  entier: { description: string; jsonSchema: JSONSchema7 | undefined; parameters: Schema.Top },
  client = Flag.KILO_CLIENT,
) {
  const court = client === CLIENT_DE_KUA && Object.hasOwn(COURTS, outil) ? COURTS[outil] : undefined
  if (!court) return { description: entier.description, jsonSchema: entier.jsonSchema }
  return {
    description: description(entier.description, court),
    jsonSchema: court.champs
      ? champs(entier.jsonSchema ?? ToolJsonSchema.fromSchema(entier.parameters), court.champs)
      : entier.jsonSchema,
  }
}

/** Les consignes du tableau partagé, telles que Kua les envoie (`session/prompt.ts`). */
export function consigneDuTableau(texte: string, client = Flag.KILO_CLIENT) {
  const [connue, court] = CONSIGNE_DU_TABLEAU
  return client === CLIENT_DE_KUA && empreinte(texte) === connue ? court : texte
}
