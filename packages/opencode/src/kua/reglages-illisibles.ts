// kua_change: module de Kua. Un fichier de réglages de l'utilisateur mal écrit, refusé ou illisible n'emporte que lui : sa
// dernière version correcte, gardée à part, reste en vigueur, interdictions comprises. Sans elle, ce qu'il interdisait est
// inconnu : l'agent ne peut que lire, sans carte, donc sans accord possible. Un fichier supprimé ou réduit à des commentaires
// est un choix : sa version gardée part avec lui ; un vrai `{}` la remplace, comme toute version correcte. À 0 octet, ou rien
// que des espaces, c'est une écriture interrompue : la version gardée sert. Réécrire un fichier : `reglages-ecriture.ts`.
import { createHash, randomUUID } from "node:crypto"
import { accessSync, constants, lstatSync } from "node:fs"
import fs from "node:fs/promises"
import path from "node:path"
import { Global } from "@opencode-ai/core/global"
import { ConfigErrorV1 } from "@opencode-ai/core/v1/config/error"
import { PermissionV1 } from "@opencode-ai/core/v1/permission"
import { Effect } from "effect"
import { parse, stripComments, type ParseError } from "jsonc-parser"
import type { Info, Warning } from "@/config/config"
import { SandboxPreference } from "@/kilocode/sandbox/preference"
import { isRecord } from "@/util/record"

/** Ce que l'application reconnaît dans le détail d'un avis (`kilo-vscode/src/kua/projet.ts`). */
const COPIE = "kua:reglages:copie"
const PERDU = "kua:reglages:perdu"
const VIDE = "kua:reglages:vide"
/** Suivi du fichier visé, sauf si son chemin vient d'une variable. */
const REFERENCE = "kua:reglages:reference:"
const ABSENT = new Set<unknown>(["ENOENT", "ENOTDIR"])

/**
 * Les dernières versions correctes, clés comprises. Ici parce que les deux bacs interdisent déjà d'y écrire, et hors du
 * dossier des réglages : rien ne les y relit, et qui range ce dossier dans un dépôt ne les emporte pas.
 */
export const coffre = path.join(SandboxPreference.root, "reglages-corrects")

const garde = (fichier: string) => path.join(coffre, createHash("sha256").update(fichier).digest("hex") + ".json")

/** Le moteur prend un fichier sans droit de lecture, ou un lien rompu, pour un fichier absent : on le demande au système. */
export function etat(fichier: string): "absent" | "ferme" | "lisible" {
  try {
    accessSync(fichier, constants.R_OK)
    return "lisible"
  } catch {
    // fermé, ou absent : la suite le dit
  }
  try {
    lstatSync(fichier)
    return "ferme"
  } catch (err) {
    return isRecord(err) && ABSENT.has(err.code) ? "absent" : "ferme"
  }
}

export const absent = (fichier: string) => etat(fichier) === "absent"

export const refuse = (fichier: string, message: string) => new ConfigErrorV1.InvalidError({ path: fichier, message })
const refusDuSysteme = (fichier: string) => refuse(fichier, "this file cannot be read")

/** 0 octet, ou rien que des espaces. */
export const blanc = (texte: string) => texte.trim() === ""
/** Des commentaires et rien d'autre : l'utilisateur a tout retiré. */
export const queDesCommentaires = (texte: string) => !blanc(texte) && blanc(stripComments(texte))

/** Aucune version gardée, ou un vrai `{}`, qui ne disait rien : un fichier vidé ne perd rien. */
export function rienAPerdre(copie: string | undefined) {
  if (copie === undefined) return true
  const fautes: ParseError[] = []
  const lu: unknown = parse(copie, fautes)
  return fautes.length === 0 && isRecord(lu) && Object.keys(lu).length === 0
}

/** L'avis d'une référence `{file:…}` qui ne mène à rien. `cible` : jamais une valeur, seulement ce que le fichier écrit. */
export const introuvable = (fichier: string, cible?: string): Warning => ({
  path: fichier,
  message: `A {file:...} reference in ${fichier} cannot be found${cible ? `: ${cible}` : ""}`,
  detail: REFERENCE + (cible ?? ""),
})

/** La phrase de l'avis : jamais le contenu du fichier, ni la valeur refusée. */
function phrase(fichier: string, cause: unknown) {
  if (ConfigErrorV1.JsonError.isInstance(cause)) return `Config file at ${fichier} is not valid JSON(C)`
  if (ConfigErrorV1.InvalidError.isInstance(cause)) return `Configuration is invalid at ${fichier}`
  return `Config file at ${fichier} cannot be read`
}

/** Écrite à côté puis renommée : jamais à moitié. Une copie impossible à garder n'arrête pas la lecture des réglages. */
const garder = (fichier: string, texte: string) =>
  Effect.tryPromise(async () => {
    const cible = garde(fichier)
    if ((await fs.readFile(cible, "utf8").catch(() => undefined)) === texte) return
    const provisoire = path.join(coffre, `.${randomUUID()}.tmp`)
    await fs.mkdir(coffre, { recursive: true, mode: 0o700 })
    try {
      await fs.writeFile(provisoire, texte, { encoding: "utf8", flag: "wx", mode: 0o600 })
      await fs.rename(provisoire, cible)
    } finally {
      await fs.rm(provisoire, { force: true })
    }
  }).pipe(Effect.catch(() => Effect.logWarning("kua: settings copy not kept", { path: fichier })))

const oublier = (fichier: string) =>
  Effect.tryPromise(() => fs.rm(garde(fichier), { force: true })).pipe(
    Effect.catch(() => Effect.logWarning("kua: settings copy not removed", { path: fichier })),
  )

/** La dernière version correcte de ce fichier, s'il y en a une. À vérifier comme le fichier avant de s'en servir. */
export const gardee = (fichier: string) => fs.readFile(garde(fichier), "utf8").catch(() => undefined)

interface Lecteur<E, R> {
  /** Le texte du fichier ; rien s'il est absent. */
  readonly texte: Effect.Effect<string | undefined, E, R>
  /** Ce texte, vérifié en entier : syntaxe, types, références. */
  readonly charger: (texte: string, avis: Warning[]) => Effect.Effect<Info, E, R>
}

/** Lit un fichier de l'utilisateur ; abîmé, il laisse la place à sa dernière version correcte, et c'est dit. */
export function lire<E, R>(fichier: string, lecteur: Lecteur<E, R>, avis: Warning[] = []): Effect.Effect<Info, never, R> {
  const vide: Info = {}
  const essayer = (source: Effect.Effect<string | undefined, E, R>) =>
    Effect.gen(function* () {
      const notes: Warning[] = []
      const texte = (yield* source) ?? ""
      const info = blanc(texte) || queDesCommentaires(texte) ? vide : yield* lecteur.charger(texte, notes)
      return { texte, notes, info }
    }).pipe(
      Effect.catch((cause) => Effect.succeed({ cause })),
      Effect.catchDefect((cause) => Effect.succeed({ cause })),
    )

  return Effect.gen(function* () {
    const ou = etat(fichier)
    if (ou === "absent") {
      yield* oublier(fichier)
      return vide
    }
    const lu = ou === "ferme" ? { cause: refusDuSysteme(fichier) } : yield* essayer(lecteur.texte)
    if ("info" in lu && !blanc(lu.texte)) {
      // Des commentaires seuls ressemblent à un fichier coupé après son en-tête : ce n'est pas une version à garder.
      yield* queDesCommentaires(lu.texte) ? oublier(fichier) : garder(fichier, lu.texte)
      avis.push(...lu.notes)
      return lu.info
    }
    const ancien = yield* Effect.promise(() => gardee(fichier))
    if ("info" in lu && rienAPerdre(ancien)) return vide
    yield* Effect.logWarning("kua: damaged settings file", { path: fichier })
    const copie = yield* essayer(Effect.succeed(ancien))
    const sert = "info" in copie && !blanc(copie.texte) ? copie : undefined
    const suite = sert ? "its last correct version is used" : "the agent can only read until it is fixed"
    const dit = "info" in lu ? `Config file at ${fichier} is empty` : phrase(fichier, lu.cause)
    avis.push({ path: fichier, message: `${dit}: ${suite}`, detail: !sert ? PERDU : "info" in lu ? VIDE : COPIE })
    avis.push(...(sert?.notes ?? []).filter((un) => un.detail?.startsWith(REFERENCE)))
    return sert?.info ?? vide
  })
}

/** Les fichiers dont les interdictions sont inconnues. */
export function perdus(avis: readonly Warning[]) {
  const liste = avis.filter((un) => un.detail === PERDU).map((un) => un.path)
  return liste.length > 0 ? liste : undefined
}

/** Ce qui lit, cherche, ou ne touche qu'à la conversation. Tout le reste, outils MCP compris, modifie, exécute ou sort. */
const SANS_EFFET = new Set([
  "board_read",
  "doom_loop",
  "glob",
  "goal",
  "goal_report",
  "grep",
  "list",
  "lsp",
  "notebook_read",
  "plan_enter",
  "plan_exit",
  "question",
  "read",
  "recall",
  "repo_overview",
  "semantic_search",
  "skill",
  "suggest",
  "task",
  "todoread",
  "todowrite",
])

/** « ~/ » dans le dossier personnel, sinon en entier : ce texte va au modèle et à l'écran. */
function court(fichier: string) {
  const dedans = path.relative(Global.Path.home, fichier)
  const dehors = dedans === "" || dedans.split(path.sep)[0] === ".." || path.isAbsolute(dedans)
  return dehors ? fichier : `~/${dedans.replaceAll(path.sep, "/")}`
}

/**
 * Le refus d'une demande tant que des interdictions sont inconnues. Un refus, pas une question : rien ne peut l'accepter à
 * la place de l'utilisateur. Hors du projet, seuls les outils de fichiers (`filepath`) passent : ceux qui écrivent demandent
 * ensuite `edit`.
 */
export function refus(
  demande: Pick<PermissionV1.Request, "permission" | "patterns"> & { readonly metadata?: Readonly<Record<string, unknown>> },
  fichiers: readonly string[] | undefined,
) {
  const [premier] = fichiers ?? []
  if (premier === undefined) return undefined
  // Une ressource MCP se demande comme une lecture (`session/tools.ts`), mais c'est le serveur qui répond.
  const mcp = demande.patterns.some((motif) => motif.startsWith("mcp:"))
  if (!mcp && SANS_EFFET.has(demande.permission)) return undefined
  if (demande.permission === "external_directory" && typeof demande.metadata?.filepath === "string") return undefined
  const raison =
    `The settings file ${JSON.stringify(court(premier))} is damaged and Kua has no correct version of it: until it is fixed, ` +
    `you can only read, list and search. Do not try another way. Ask the user to fix this file, then to click "Reload" at the top of Settings.`
  return new PermissionV1.DeniedError({ ruleset: [], raison })
}
