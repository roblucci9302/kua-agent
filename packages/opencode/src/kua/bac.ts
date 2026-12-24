// kua_change: module de Kua (M12a, « le bac à sable »). Rouge d'abord : les noms que les essais emploient, sans effet.
import path from "node:path"
import { Context, Effect } from "effect"
import { Global } from "@opencode-ai/core/global"
import type { Profile } from "@kilocode/sandbox"
import type { AccordGit } from "./bac-git"

export interface Lieux {
  readonly plateforme: NodeJS.Platform
  readonly client: string
  readonly maisons: readonly string[]
  readonly agentSsh: string | undefined
}

export const LieuxCourants = Context.Reference<Lieux>("@kua/bac/Lieux", {
  defaultValue: () => ({ plateforme: process.platform, client: "", maisons: [], agentSsh: undefined }),
})

export function dossierDesCaches() {
  return path.join(path.dirname(Global.Path.cache), "kua-bac-caches")
}

export function elargirPourGit(bac: Profile, _accord: AccordGit, _lieux: Lieux): Profile {
  return bac
}

export const refuserLecture = (_cible: string): Effect.Effect<void, Error> => Effect.void
export const estSecret = (_cible: string) => Effect.succeed(false)
