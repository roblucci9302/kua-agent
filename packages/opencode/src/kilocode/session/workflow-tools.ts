// kilocode_change - new file
import { PermissionV1 } from "@opencode-ai/core/v1/permission"
import { Wildcard } from "@/util/wildcard"
import { Permission } from "@/permission"

export namespace KiloWorkflowTools {
  /**
   * Applies the session permission ruleset to a GitLab workflow tool call.
   * `preapproved` lists the tools the workflow may run without asking; `refuse`
   * answers a call the session must not run, so a distinct reason keeps the
   * provider from substituting its own implementation.
   */
  // kua_change: start - M12b-2, `projet`: the project's rules refuse or ask on top, they never preapprove
  export function gate(input: {
    tools: Record<string, { execute?: unknown }>
    ruleset: PermissionV1.Ruleset
    projet?: ReadonlyArray<PermissionV1.Ruleset>
  }) {
    const names = Object.keys(input.tools)
    const sets = [input.ruleset, ...(input.projet ?? [])]
    const refused = (name: string) => sets.some((set) => Permission.disabled([name], set).has(name))
    // kua_change: end

    return {
      preapproved: names.filter((name) => {
        if (refused(name)) return false // kua_change: M12b-2
        const permission = Permission.permissionFor(name)
        // kua_change: start - M12b-2
        return sets.every((set) => {
        const rule = set.findLast((rule) => Wildcard.match(permission, rule.permission))
        // kua_change: end
        // Only a catch-all rule speaks for the whole tool. A path-scoped rule leaves
        // the concrete call to the tool's own per-argument check, so it must not turn
        // off preapproval for the calls that rule allows.
        return !rule || rule.pattern !== "*" || rule.action === "allow"
        }) // kua_change: M12b-2
      }),
      refuse(name: string): string | undefined {
        if (refused(name)) return `Permission denied for tool: ${name}` // kua_change: M12b-2
        if (!input.tools[name]?.execute) return `Tool not available: ${name}`
        return undefined
      },
    }
  }
}
