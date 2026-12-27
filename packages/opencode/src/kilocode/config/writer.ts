import { applyEdits, findNodeAtLocation, modify, parseTree } from "jsonc-parser"
import { mkdir, stat } from "fs/promises"
import path from "path"
import { ConfigErrorV1 } from "@opencode-ai/core/v1/config/error"
import { Config } from "@/config/config"
import { ConfigParse } from "@/config/parse"
import { ConfigV2Compat } from "@/config/v2-compat"
import { aCompleter, exigerSain, exigerSienSain } from "@/kua/reglages-ecriture" // kua_change
import { sousServers } from "@/kua/siens" // kua_change: M12b-2
import { Filesystem } from "@/util/filesystem"
import { isRecord } from "@/util/record"
import { KilocodeConfigOverlay } from "./overlay"
import { Excess } from "./excess"

export namespace KilocodeConfigWriter {
  export type Conflict = {
    ok: false
    code: "target-changed" | "revision-conflict" | "target-not-writable"
    message: string
    target: KilocodeConfigOverlay.Target
  }

  export type Result =
    | {
        ok: true
        target: KilocodeConfigOverlay.Target
        changed: boolean
        sandboxChanged: boolean
      }
    | Conflict

  export async function write(input: {
    directory: string
    worktree?: string
    scope: KilocodeConfigOverlay.Scope
    expected?: { path: string; revision: string }
    set?: Record<string, unknown>
    unset?: string[][]
    write?: typeof Filesystem.write
    beforeWrite?: () => Promise<void>
  }): Promise<Result> {
    const target = await KilocodeConfigOverlay.target(input)
    const expected = input.expected
    if (expected && target.path !== expected.path) {
      return { ok: false, code: "target-changed", message: "The authoritative config target changed.", target }
    }
    if (expected && target.revision !== expected.revision) {
      return { ok: false, code: "revision-conflict", message: "The config file changed since it was read.", target }
    }
    if (!target.writable) {
      return {
        ok: false,
        code: "target-not-writable",
        message: "The config target is outside its allowed root or is not writable.",
        target,
      }
    }

    const keys = Excess.keys(Config.Info, input.set)
    if (keys.length) {
      throw new ConfigErrorV1.InvalidError({
        path: target.path,
        issues: [{ message: Excess.issue(keys), path: [] }],
      })
    }
    const patch = KilocodeConfigOverlay.patch({ scope: input.scope, set: input.set, unset: input.unset })
    if (Object.keys(patch).length === 0) return { ok: true, target, changed: false, sandboxChanged: false }
    await mkdir(path.dirname(target.path), { recursive: true })
    await input.beforeWrite?.()
    const checked = await KilocodeConfigOverlay.target(input)
    if ((expected && checked.path !== expected.path) || !checked.writable) {
      return {
        ok: false,
        code: "target-not-writable",
        message: "The config target changed or escaped its allowed root.",
        target: checked,
      }
    }
    const before = checked.exists ? await Bun.file(checked.path).text() : "{}"
    if (
      expected &&
      KilocodeConfigOverlay.revision(checked.path, checked.exists, checked.exists ? before : "") !== expected.revision
    ) {
      return {
        ok: false,
        code: "revision-conflict",
        message: "The config file changed since it was read.",
        target: checked,
      }
    }
    // kua_change: start - M12b-2: these errors quote the file, with its references resolved; say only which file and why
    const sansLeCiter = async <T>(lire: () => T | Promise<T>) => {
      try {
        return await lire()
      } catch {
        const cause = "could not be read back: its JSON is invalid, or a {env:…} or {file:…} reference in it cannot be used."
        throw new ConfigErrorV1.InvalidError({ path: checked.path, message: `Not saved: ${checked.path} ${cause}` })
      }
    }
    const sien = checked.scope === "global"
    // Under its own name: a link has another path, and its last correct version is kept under the first one.
    if (sien) await sansLeCiter(() => exigerSain(KilocodeConfigOverlay.globalTarget()))
    // Same for a project: the resolved path no longer tells that a link led there. This refusal quotes nothing.
    else await exigerSienSain(await KilocodeConfigOverlay.projectTarget(input))
    const depart = sien ? aCompleter(before) : before
    await sansLeCiter(() => ConfigParse.jsonc(depart, checked.path))
    const updated = patchJsonc(depart, sousServers(patch, checked.raw))
    const relu = await sansLeCiter(() => ConfigParse.jsonc(updated, checked.path))
    // kua_change: end
    // Validate the runtime representation, but write the original patched JSONC below.
    const lowered = ConfigV2Compat.lower(relu, checked.path) // kua_change
    ConfigParse.schema(Config.Info, lowered.value, checked.path)
    // kua_change: M12b-2, a file that the loader would then skip, with every setting in it, is not written
    const root = input.worktree && input.worktree !== "/" ? input.worktree : input.directory // kua_change
    const borne = checked.scope === "project" ? { root, source: checked.path } : undefined // kua_change
    if (updated !== before) await sansLeCiter(() => KilocodeConfigOverlay.loadUnsafe(checked.path, borne, updated)) // kua_change
    const mode = checked.exists
      ? await stat(checked.path).then((info) => info.mode & 0o777)
      : checked.scope === "global"
        ? 0o600
        : undefined
    if (updated !== before) await (input.write ?? Filesystem.write)(checked.path, updated, mode)
    return {
      ok: true,
      target: await KilocodeConfigOverlay.target(input),
      changed: updated !== before,
      sandboxChanged: updated !== before && Object.hasOwn(patch, "sandbox"),
    }
  }

  function patchJsonc(input: string, patch: unknown, parts: string[] = []): string {
    if (!isRecord(patch)) {
      if (patch === null) {
        // jsonc-parser cannot delete a nested path when its parent is absent.
        const tree = parseTree(input)
        if (!tree || !findNodeAtLocation(tree, parts)) return input
      }
      return applyEdits(
        input,
        modify(input, parts, patch === null ? undefined : patch, {
          formattingOptions: { insertSpaces: true, tabSize: 2 },
        }),
      )
    }
    if (parts.length > 0) {
      const tree = parseTree(input)
      const node = tree && findNodeAtLocation(tree, parts)
      if (node && node.type !== "object") {
        const promotion = parts[0] === "permission" && parts.length === 2
        // The promoted object holds the wildcard default plus the valued entries of the patch.
        const kept = promotion
          ? Object.entries({ "*": node.value, ...patch }).filter(([, value]) => value !== null && value !== undefined)
          : []
        const replacement = promotion ? Object.fromEntries(kept) : patch
        // A promotion with nothing to carry removes the key instead of an empty object.
        const cleared = promotion && kept.length === 0
        const edits = modify(input, parts, cleared ? undefined : replacement, {
          formattingOptions: { insertSpaces: true, tabSize: 2 },
        })
        return applyEdits(input, edits)
      }
    }
    return Object.entries(patch).reduce((text, [key, value]) => patchJsonc(text, value, [...parts, key]), input)
  }
}
