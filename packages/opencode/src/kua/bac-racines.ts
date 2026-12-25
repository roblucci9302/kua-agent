// kua_change: module de Kua (M12a, « le bac à sable ») : où menait chaque dossier ouvert, la première fois.
//
// Un dossier ouvert est résolu une fois pour toutes : relu à chaque commande, il suffirait à l'une de le remplacer par un
// lien pour que la suivante écrive ailleurs. La réponse est gardée dans l'état du moteur, que le bac ne peut pas écrire :
// un redémarrage ne l'oublie pas. `run` (kilo-sandbox) refuse tout quand un dossier ne mène plus au même endroit.
import { createHash, randomUUID } from "node:crypto"
import { linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Effect, Schema } from "effect"
import { Global } from "@opencode-ai/core/global"
import { canonicalize, type Racine } from "@kilocode/sandbox"

const lire = Schema.decodeUnknownSync(Schema.Struct({ ecrit: Schema.String, reel: Schema.String }))

/** Ce que ce moteur a déjà lu ou écrit. */
const connues = new Map<string, string>()
/** Vrais dossiers atteints par un chemin qui menait ailleurs avant : où il menait. */
const detournes = new Map<string, string>()

const code = (cause: unknown) => (cause instanceof Error && "code" in cause ? cause.code : undefined)

/** Le vrai chemin d'aujourd'hui. */
function mener(ecrit: string) {
  return Effect.runSync(canonicalize(ecrit).pipe(Effect.orElseSucceed(() => path.resolve(ecrit))))
}

/** Garde `reel` pour ce chemin, ou rend ce qui était déjà gardé. Un état illisible lève : la commande ne tourne pas. */
function garder(ecrit: string, reel: string): string {
  const dossier = path.join(Global.Path.state, "bac-racines")
  const fichier = path.join(dossier, `${createHash("sha256").update(ecrit).digest("hex")}.json`)
  const deja = () => lire(JSON.parse(readFileSync(fichier, "utf8"))).reel
  try {
    return deja()
  } catch (cause) {
    if (code(cause) !== "ENOENT") throw cause
  }
  mkdirSync(dossier, { recursive: true, mode: 0o700 })
  const essai = path.join(dossier, `.${randomUUID()}.tmp`)
  writeFileSync(essai, JSON.stringify({ ecrit, reel }), { flag: "wx", mode: 0o600 })
  try {
    linkSync(essai, fichier) // en une fois, et jamais par-dessus la réponse d'un autre moteur
    return reel
  } catch (cause) {
    if (code(cause) !== "EEXIST") throw cause
    return deja()
  } finally {
    rmSync(essai, { force: true })
  }
}

/** Ce dossier, et l'endroit où il menait la première fois. */
export function figer(chemin: string): Racine {
  const ecrit = path.resolve(chemin)
  const reel = connues.get(ecrit) ?? garder(ecrit, mener(ecrit))
  connues.set(ecrit, reel)
  return { ecrit, reel }
}

/**
 * Un projet s'ouvre par le chemin que donne l'application, et le moteur ne garde ensuite que le vrai. C'est donc ici, à
 * l'ouverture, qu'un lien posé à la place du dossier se voit. Le moteur s'ouvre quand même : seules ses commandes et ses
 * écritures sont refusées (`detours`).
 */
export function noterOuverture(chemin: string) {
  const vrai = mener(chemin)
  const reel = avant(chemin)
  if (vrai !== reel) detournes.set(vrai, reel)
}

/** Où menait ce chemin ; état illisible : à lui-même, donc un lien est refusé et un vrai dossier s'ouvre. */
function avant(chemin: string) {
  try {
    return figer(chemin).reel
  } catch {
    return path.resolve(chemin)
  }
}

/** Les projets atteints par un détour, dits comme des dossiers qui ne mènent plus au même endroit. */
export function detours(projets: ReadonlyArray<Racine>): Racine[] {
  return projets.flatMap((projet) => {
    const avant = detournes.get(mener(projet.ecrit))
    return avant === undefined ? [] : [{ ecrit: projet.ecrit, reel: avant }]
  })
}
