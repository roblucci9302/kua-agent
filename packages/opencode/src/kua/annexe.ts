// kua_change: module de Kua : la conversation annexe, une question posée à côté d'une conversation principale.
//
// Elle lit et cherche, rien d'autre, et jamais plus que sa principale. Une règle de droits la marque et nomme la principale :
// sa présence suffit, quelle que soit son action, et la première compte. Les droits de la principale sont relus à chaque
// demande. Une principale qu'on ne peut plus lire ferme tout. Essais : `test/kua/annexe.test.ts`.
import { realpath } from "node:fs/promises"
import path from "node:path"
import { Effect } from "effect"
import type { GrepMatch } from "@opencode-ai/core/kilocode/ripgrep-grep"
import type { Ripgrep } from "@opencode-ai/core/ripgrep"
import type { Permission } from "@/permission"
import { SessionID } from "@/session/schema"
import type { Session } from "@/session/session"

const MARQUEUR = "kua_annexe"
const PERMIS: ReadonlySet<string> = new Set(["read", "grep", "glob"])

const marque = (regles?: Permission.Ruleset) => regles?.find((regle) => regle.permission === MARQUEUR)

/** Les règles d'une conversation disent-elles qu'elle est une annexe ? */
export const estAnnexe = (regles?: Permission.Ruleset) => marque(regles) !== undefined

/** Le nom de sa principale ; rien pour une conversation ordinaire. */
export const principaleDe = (regles?: Permission.Ruleset) => marque(regles)?.pattern

// --- Les règles de l'annexe -------------------------------------------------------------------------------------------

/** Les règles qu'une conversation reçoit : une annexe garde sa marque, la même, quoi qu'on lui écrive. */
export function garderLaMarque(avant?: Permission.Ruleset, apres?: Permission.Ruleset): Permission.Rule[] | undefined {
  const sienne = marque(avant)
  if (!sienne) return apres && [...apres]
  return [sienne, ...(apres ?? []).filter((regle) => regle.permission !== MARQUEUR)]
}

/** Une annexe ne reçoit aucun droit de ses propres règles : seuls ses refus et ses « demander » comptent. */
export function sansAccords<S extends { permission?: Permission.Rule[] }>(session: S): S {
  if (!estAnnexe(session.permission)) return session
  const permission = session.permission?.filter((regle) => regle.action !== "allow" || regle.permission === MARQUEUR)
  return { ...session, permission }
}

/** Ce que la copie d'une conversation reprend de ses règles : rien, sauf pour une annexe, qui en reste une. */
export const reglesDeLaCopie = (regles?: Permission.Ruleset) =>
  estAnnexe(regles) ? sansAccords({ permission: [...(regles ?? [])] }).permission : undefined

/** Les outils fermés à une annexe : tous sauf trois, y compris ceux qu'on ne connaît pas. */
export const fermesALAnnexe = (outils: readonly string[], regles?: Permission.Ruleset) =>
  estAnnexe(regles) ? outils.filter((nom) => !PERMIS.has(nom)) : []

// --- Les droits de la principale --------------------------------------------------------------------------------------

export type Listes = readonly Permission.Ruleset[]
/** La principale ne se lit plus : tout est refusé. */
const FERMEE: Listes = [[{ permission: "*", pattern: "*", action: "deny" }]]
export const estFermee = (listes: Listes) => listes === FERMEE

/**
 * Ce que la principale refuse ou soumet à accord en ce moment, en listes lues chacune seule, qui ne peuvent rien permettre.
 * Rien pour une conversation ordinaire. `regles` : les règles d'une conversation, ou rien si son mode n'existe plus.
 */
export const refusDeLaPrincipale = Effect.fn("KuaAnnexe.refusDeLaPrincipale")(function* (
  annexe: Session.Info,
  sessions: Pick<Session.Interface, "get">,
  regles: (principale: Session.Info) => Effect.Effect<Listes | undefined>,
) {
  const id = principaleDe(annexe.permission)
  if (id === undefined) return []
  const principale = yield* Effect.suspend(() => sessions.get(SessionID.make(id))).pipe(
    Effect.catchCause(() => Effect.succeed(undefined)),
  )
  // Jamais de chaîne : une annexe n'est la principale de personne.
  if (!principale || principale.projectID !== annexe.projectID || estAnnexe(principale.permission)) return FERMEE
  return (yield* regles(principale)) ?? FERMEE
})

/**
 * Dit au modèle d'une annexe ce qu'il peut faire, ou pourquoi il n'a plus d'outil, pour qu'il le dise à l'utilisateur.
 * `recue` : la principale accompagne la question (`annexe-contexte.ts`).
 */
export function consignes(regles: Permission.Ruleset | undefined, listes: Listes, recue: boolean) {
  if (!estAnnexe(regles)) return []
  const outils = estFermee(listes)
    ? "This is a side conversation. Its main conversation can no longer be read (deleted, or its mode no longer exists), so you can no longer read or search files here. If the user asks for something that needs a file, say so."
    : "This is a side conversation: you answer questions while the main one goes on. You can only read and search files here, not change them, run commands or go online: if the user asks for that, tell them to ask in the main conversation. Some files may not be read here: listing a folder can show their names, never their content, and a search leaves them out without saying so."
  if (recue) return [outils]
  return [outils, "The main conversation does not come with this question: you do not know what was said in it. If the question depends on it, say so."]
}

// --- La recherche -----------------------------------------------------------------------------------------------------

/** Remis à l'outil de recherche d'une annexe : dit quels fichiers se lisent sans accord. */
export class Lecteur {
  constructor(readonly juge: Effect.Effect<(motifs: readonly string[]) => boolean>) {}
}

/** Les noms de fichiers d'une même commande, en signes : au-delà, un système peut la refuser. */
const NOMS_MAX = 20_000

function enLots(noms: readonly string[]) {
  const lots: string[][] = []
  let taille = 0
  for (const nom of noms) {
    const lot = lots.at(-1)
    taille += nom.length + 1
    if (lot && taille <= NOMS_MAX) {
      lot.push(nom)
      continue
    }
    lots.push([nom])
    taille = nom.length + 1
  }
  return lots
}

/**
 * La recherche d'une annexe rend ce qu'elle rendrait si les fichiers qu'elle ne peut pas lire n'existaient pas : seuls les
 * noms des fichiers qui répondent sont demandés d'abord, puis les lignes des seuls fichiers lisibles, dans un ordre fixe.
 * Trier les lignes après coup laisserait la limite, ou une erreur, dépendre des autres. Une conversation ordinaire cherche
 * comme avant. `racine` : celle des règles ; `demandee` : le fichier ou le dossier demandé, avant de suivre un lien.
 */
export const chercher = Effect.fn("KuaAnnexe.chercher")(function* (
  lecteur: unknown,
  ripgrep: Pick<Ripgrep.Interface, "find" | "grep">,
  demande: Ripgrep.GrepInput,
  { racine, demandee }: { readonly racine: string; readonly demandee: string },
) {
  if (!(lecteur instanceof Lecteur)) return yield* ripgrep.grep(demande)
  const lisible = yield* lecteur.juge
  const seLit = Effect.fnUntraced(function* (fichier: string) {
    const vrai = yield* Effect.promise(() => realpath(fichier).catch(() => undefined))
    // Les motifs mêmes de l'outil de lecture.
    return vrai !== undefined && lisible([fichier, vrai].map((un) => path.relative(racine, un)))
  })
  const items: GrepMatch[] = []
  if (demande.file !== undefined)
    return (yield* seLit(demandee)) ? yield* ripgrep.grep(demande) : { items, truncated: false, partial: false }

  const { cwd, include, limit, signal } = demande
  const trouves = yield* ripgrep.find({
    cwd,
    pattern: include || "*",
    hidden: true,
    limit: Number.MAX_SAFE_INTEGER,
    signal,
    contient: demande,
  })
  const lus: string[] = []
  for (const nom of trouves.map((un): string => un.path).sort()) {
    // Chacun porte au moins une ligne : un de plus que la limite suffit à savoir qu'il en reste.
    if (lus.length > limit) break
    if (yield* seLit(path.resolve(demandee, nom))) lus.push(nom)
  }
  let partial = false
  for (const files of enLots(lus)) {
    const reste = limit - items.filter((ligne) => !ligne.context).length
    const suite = yield* ripgrep.grep({ ...demande, include: undefined, files, limit: reste })
    items.push(...suite.items)
    partial ||= suite.partial
    if (suite.truncated) return { items, truncated: true, partial }
  }
  return { items, truncated: false, partial }
})

// --- Ce qui ne passe pas par les outils -------------------------------------------------------------------------------

const REFUS = {
  commande: "it cannot run a command. Run it in the main conversation.",
  ressource: "it cannot use a resource of an MCP server. Attach it in the main conversation.",
  sousTache: "it cannot start another agent. Ask in the main conversation.",
}
export type Geste = keyof typeof REFUS

export const messageDeRefus = (geste: Geste) => `A side conversation only reads and searches: ${REFUS[geste]}`

const refusDits = new WeakSet<object>()

/** Un refus déjà publié à l'écran : il ne se republie pas, et le serveur répond 400, que l'éditeur ne retente pas. */
export function refusDit<E extends object>(erreur: E): E {
  refusDits.add(erreur)
  return erreur
}
export const estRefusDit = (erreur: unknown) => typeof erreur === "object" && erreur !== null && refusDits.has(erreur)

/** Le geste qu'une question porte en plus de son texte, et qu'une annexe refuse. */
export function gesteDe(parties: readonly { type: string; source?: object }[]): Geste | undefined {
  if (parties.some(({ type }) => type === "subtask")) return "sousTache"
  if (parties.some(({ source }) => source && "type" in source && source.type === "resource")) return "ressource"
  return undefined
}
