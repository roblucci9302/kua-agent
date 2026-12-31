import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder" // kilocode_change
import { ConfigPermissionV1 } from "@opencode-ai/core/v1/config/permission"
import * as Config from "@/config/config" // kilocode_change
import { InstanceState } from "@/effect/instance-state"
import { Wildcard } from "@opencode-ai/core/util/wildcard"
import { Deferred, Effect, Layer, Context } from "effect"
import os from "os"
import z from "zod" // kilocode_change
import { zod } from "@opencode-ai/core/effect-zod" // kilocode_change
import { PermissionV1 } from "@opencode-ai/core/v1/permission"
import { PermissionV2 } from "@opencode-ai/core/permission" // kilocode_change - shared file-path case rule
import { Database } from "@opencode-ai/core/database/database" // kilocode_change
import { EventV2Bridge } from "@/event-v2-bridge"
import { SessionID } from "@/session/schema" // kilocode_change - used by AllowEverythingInput
// kilocode_change start
import { ConfigProtection } from "@/kilocode/permission/config-paths"
import { KiloHeadless } from "@/kilocode/permission/headless"
import { drainCovered } from "@/kilocode/permission/drain"
import { ReadPermission } from "@/kilocode/permission/read"
import { AgentManagerPermission } from "@/kilocode/permission/agent-manager" // kilocode_change
import { ExternalDirectoryPermission } from "@/kilocode/permission/external-directory"
import { KuaAccord } from "@/kua/accord-coupe" // kua_change: a stopped turn leaves no open request
import { interditParSonNom, PERMISSION_DES_CARNETS } from "@/kua/carnets-regles" // kua_change: Jupyter notebooks
import { REGLAGES_DE_L_EDITEUR, regleLEditeur } from "@/kua/editeur" // kua_change: M12b-3b
import { estEnLigne } from "@/kua/geste-en-ligne" // kua_change: an action on a public site
import { refus } from "@/kua/reglages-illisibles" // kua_change
import { suffit } from "@/kua/pages" // kua_change: M12c-2
import { KuaRefus } from "@/kua/refus-famille" // kua_change: a click on "reject" stops the whole family
import { pourLeJournal } from "@/kua/recherche" // kua_change: a search is not written to the log
import { ceder, neeDUneRegle, permisSansCarte, sansMarque } from "@/kua/sans-carte" // kua_change: M12c-c
// kilocode_change end

export const Event = PermissionV1.Event
// kilocode_change start - upstream moved these types into PermissionV1; re-export them here so existing
// Kilo callers that import off `Permission.*` keep working without a repo-wide rewrite
export const Rule = PermissionV1.Rule
export type Rule = PermissionV1.Rule
export const Ruleset = PermissionV1.Ruleset
export type Ruleset = PermissionV1.Ruleset
export const Action = PermissionV1.Action
export type Action = PermissionV1.Action
export const Request = PermissionV1.Request
export type Request = PermissionV1.Request
export const Reply = PermissionV1.Reply
export type Reply = PermissionV1.Reply
export const RejectedError = PermissionV1.RejectedError
export type RejectedError = PermissionV1.RejectedError
export const CorrectedError = PermissionV1.CorrectedError
export type CorrectedError = PermissionV1.CorrectedError
export const DeniedError = PermissionV1.DeniedError
export type DeniedError = PermissionV1.DeniedError
export const NotFoundError = PermissionV1.NotFoundError
export type NotFoundError = PermissionV1.NotFoundError
export type Error = PermissionV1.Error
export const ReplyInput = PermissionV1.ReplyInput
export type ReplyInput = PermissionV1.ReplyInput
// Kilo extends upstream's AskInput with an optional hardRuleset (consumed by drain + session/prompt)
export type AskInput = PermissionV1.AskInput & {
  hardRuleset?: PermissionV1.Ruleset
  projet?: ReadonlyArray<PermissionV1.Ruleset> // kua_change: M12b-2, lists that can only ask or deny on top (`Droits`)
  ligne?: string // kua_change: M12c-c, the whole line a command comes from
  regles?: Rule[] // kua_change: filled with each rule that let a pattern through, whatever answers for the others
  signal?: AbortSignal // kua_change: the work that asks; once stopped, it asks nothing and no answer counts
}
// kilocode_change end

// kilocode_change start
export const SaveAlwaysRulesInput = z.object({
  requestID: zod(PermissionV1.ID),
  approvedAlways: z.string().array().optional(),
  deniedAlways: z.string().array().optional(),
  // Patterns whose saved rule the user cleared, so their config entry is deleted.
  removedAlways: z.string().array().optional(),
})

export const AllowEverythingInput = z.object({
  enable: z.boolean(),
  requestID: zod(PermissionV1.ID).optional(),
  sessionID: zod(SessionID).optional(),
})
// kilocode_change end

// kilocode_change start - describe why a call was allowed so clients can explain auto-approval
export interface AskOutcome {
  /** true when the user was prompted and replied; false when a rule auto-approved. */
  manual: boolean
  /** The winning rule (carries an optional `source` marker set at ruleset-build time). */
  rule?: Rule
  // kua_change: start - M12c-a
  /** Set only when the reply is a click in the app: `manual` is also true for auto-approval, "always" and drained asks. */
  clic?: true
  /** For external folders only: the rule that let each pattern through, in order. */
  regles?: Rule[]
  /** M12c-c: no rule allowed it, the closed sandbox around an ordinary command did. The launch must still find it there. */
  sansCarte?: true
  // kua_change: end
}
// kilocode_change end

export interface Interface {
  readonly ask: (input: AskInput) => Effect.Effect<AskOutcome, Error> // kilocode_change - was Effect<void>; returns the decision
  readonly reply: (input: ReplyInput) => Effect.Effect<void, NotFoundError>
  readonly list: () => Effect.Effect<ReadonlyArray<Request>>
  // kilocode_change start
  readonly saveAlwaysRules: (input: z.infer<typeof SaveAlwaysRulesInput>) => Effect.Effect<void, NotFoundError>
  readonly allowEverything: (input: z.infer<typeof AllowEverythingInput>) => Effect.Effect<void>
  readonly pending: (id: string) => Effect.Effect<Request | undefined>
  // kilocode_change end
}

interface PendingEntry {
  info: Request
  // kilocode_change start
  ruleset: Ruleset
  hardRuleset?: Ruleset
  projet?: readonly Ruleset[] // kua_change: M12b-2
  ligne?: string // kua_change: M12c-c
  saved?: boolean
  // kilocode_change end
  clic?: true // kua_change: M12c-a, the user clicked on this very card
  deferred: Deferred.Deferred<void, RejectedError | CorrectedError>
}

interface State {
  pending: Map<PermissionV1.ID, PendingEntry>
  approved: Rule[]
  session: Record<string, Ruleset> // kilocode_change
}

export function evaluate(permission: string, pattern: string, ...rulesets: PermissionV1.Ruleset[]): PermissionV1.Rule {
  // kilocode_change start - file-path rules follow the volume's case rules on macOS
  const fold = PermissionV2.ignoresCase(permission)
  return (
    rulesets
      .flat()
      .findLast(
        (rule) => Wildcard.match(permission, rule.permission) && Wildcard.match(pattern, rule.pattern, fold),
      ) ?? {
      action: "ask",
      permission,
      pattern: "*",
    }
  )
  // kilocode_change end
}

// kilocode_change start
// kua_change: start - M12c-c: the same answer, without the mark Kua keeps on its own rules
export function resolve(permission: string, pattern: string, ruleset: Ruleset, ...overrides: Ruleset[]): Rule {
  return sansMarque(resoudre(permission, pattern, ruleset, ...overrides))
}

function resoudre(permission: string, pattern: string, ruleset: Ruleset, ...overrides: Ruleset[]): Rule {
  // kua_change: end
  const evalFn =
    permission === "external_directory"
      ? (permission: string, pattern: string, ...sets: Ruleset[]) =>
          ExternalDirectoryPermission.evaluate(permission, pattern, ...sets)
      : evaluate
  const base = AgentManagerPermission.harden(
    permission,
    pattern,
    ReadPermission.harden(permission, pattern, evalFn(permission, pattern, ruleset)),
  ) // kilocode_change
  const saved = AgentManagerPermission.harden(permission, pattern, evalFn(permission, pattern, ...overrides)) // kilocode_change
  if (base.action === "deny") return base
  if (saved.action === "deny") return saved
  if (base.action === "ask") {
    // kilocode_change - compare saved coverage the way the rules matched this request
    if (saved.action === "allow" && Wildcard.match(saved.pattern, base.pattern, PermissionV2.ignoresCase(permission)))
      return saved
    return base
  }
  if (saved.action === "allow") return saved
  return base
}

// kua_change: start - M12b-2: the one decision, for `ask`, `covered` and `drainCovered`
/** Rien : un projet qui se tait, ou qui permet, laisse la réponse de l'utilisateur telle quelle. */
const RIEN: Rule = { permission: "*", pattern: "*", action: "allow" }

/** Ce que chaque liste à part demande ou refuse, lue seule : rien quand elle se tait ou permet. */
export function avis(permission: string, pattern: string, projet: readonly Ruleset[] = []): Rule[] {
  const chercher = permission === "external_directory" ? ExternalDirectoryPermission.evaluate : evaluate
  return projet.map((liste) => chercher(permission, pattern, [RIEN], liste)).filter((rule) => rule.action !== "allow")
}

/** La réponse vient-elle d'un accord posé sur cette conversation ? `KiloSessionPrompt.askPermission` marque ces règles. */
const accordee = (rule: Rule) => "source" in rule && (rule.source === "session" || rule.source === "yolo")

/** M12c-c : la réponse, puis ce qu'une règle écrite en fait quand elle nomme la ligne entière (`ligne`) d'où vient la commande. */
export function decider(
  permission: string,
  pattern: string,
  regles: { ruleset: Ruleset; projet?: readonly Ruleset[]; ligne?: string },
  ...overrides: Ruleset[]
): Rule {
  const reponse = repondre(permission, pattern, regles, ...overrides)
  const { ruleset, projet = [], ligne } = regles
  // Le projet se lit après l'utilisateur, dont une permission de base ne le lève pas ; un accord de la conversation, si.
  const ecrites = accordee(reponse) ? [...projet, ruleset] : [ruleset, ...projet]
  return ceder(reponse, ligne, [...ecrites, ...overrides].flat())
}

/**
 * La réponse de l'utilisateur, calculée sans le projet, puis l'avis de chaque liste à part : un `deny` est définitif, un `ask`
 * s'ajoute et se lève comme un `ask` de l'utilisateur (`overrides` : « toujours », approbation automatique).
 */
function repondre(
  permission: string,
  pattern: string,
  regles: { ruleset: Ruleset; projet?: readonly Ruleset[] },
  ...overrides: Ruleset[]
): Rule {
  const sienne = resoudre(permission, pattern, regles.ruleset, ...overrides)
  const autres = avis(permission, pattern, regles.projet)
  if (!autres.length || sienne.action === "deny") return sienne
  const refus = autres.find((autre) => autre.action === "deny")
  if (refus) return refus
  if (sienne.action === "ask") return sienne
  const base = resoudre(permission, pattern, regles.ruleset)
  if (base.action === "allow" && accordee(base)) return base
  const levees = autres.map((autre) => resoudre(permission, pattern, [autre], ...overrides))
  return levees.find((rule) => rule.action !== "allow") ?? levees[0] ?? sienne
}
// kua_change: end

function veto(permission: string, pattern: string, ruleset?: Ruleset) {
  if (!ruleset) return false
  return ExternalDirectoryPermission.evaluate(permission, pattern, ruleset).action === "deny"
}

function subset(permission: string, ruleset: Ruleset) {
  return ruleset.filter((rule) => Wildcard.match(permission, rule.permission))
}

function covered(entry: PendingEntry, approved: Ruleset, local: Ruleset) {
  if (ConfigProtection.isRequest(entry.info)) return false
  if (entry.info.metadata?.["skillShell"] === true) return false // kilocode_change - skill batch needs an explicit reply
  if (entry.info.metadata?.["sandboxEscalation"] === true) return false // kilocode_change - host access needs an explicit reply
  if (estEnLigne(entry.info)) return false // kua_change: only a click answers for an action on a public site
  return entry.info.patterns.every((pattern) => {
    if (veto(entry.info.permission, pattern, entry.hardRuleset)) return false
    return decider(entry.info.permission, pattern, entry, approved, local).action === "allow" // kua_change: M12b-2
  })
}
// kilocode_change end

export class Service extends Context.Service<Service, Interface>()("@opencode/Permission") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const events = yield* EventV2Bridge.Service
    const config = yield* Config.Service // kilocode_change
    const database = yield* Database.Service // kilocode_change
    const state = yield* InstanceState.make<State>(
      Effect.fn("Permission.state")(function* (ctx) {
        void ctx
        const state = {
          pending: new Map<PermissionV1.ID, PendingEntry>(),
          approved: [] as Rule[], // kilocode_change - upstream dropped DB-seeded approvals; Kilo persists via config.updateGlobal
          session: {} as Record<string, Ruleset>, // kilocode_change
        }

        yield* Effect.addFinalizer(() =>
          Effect.gen(function* () {
            for (const item of state.pending.values()) {
              yield* Deferred.fail(item.deferred, new PermissionV1.RejectedError())
            }
            state.pending.clear()
          }),
        )

        return state
      }),
    )

    const ask = Effect.fn("Permission.ask")(function* (input: AskInput) {
      const { approved, pending } = yield* InstanceState.get(state)
      // kilocode_change start
      const { ruleset, hardRuleset, projet, ligne, regles = [], signal, ...request } = input // kua_change: M12b-2, `projet`; M12c-a, `regles`; M12c-c, `ligne`
      yield* KuaAccord.siArrete(signal) // kua_change
      const s = yield* InstanceState.get(state)
      const local = s.session[request.sessionID] ?? []
      // kilocode_change end
      // kua_change: start - des interdictions de l'utilisateur sont inconnues : refuser, sans carte
      const interdit = refus(request, (yield* config.get()).reglages_perdus)
      if (interdit) return yield* interdit
      // kua_change: end
      let needsAsk = false
      let approvedRule: Rule | undefined // kilocode_change - remember the rule that auto-approved
      let sansCarte = false // kua_change: M12c-c
      let gardable = true // kua_change: M12c-c, may "always" be offered

      // kilocode_change start - protect config access while honoring explicit global skill trust
      const isProtected = ConfigProtection.isRequest(request)
      const skill = ConfigProtection.globalSkillPattern(request)
      const trusted = skill
        ? (() => {
            const rule = ExternalDirectoryPermission.evaluate(request.permission, skill, approved)
            return rule.action === "allow" && rule.pattern === skill
          })() ||
          (yield* config.getGlobal().pipe(
            Effect.map((global) => fromConfig(global.permission ?? {})),
            Effect.map((rules) => {
              const rule = ExternalDirectoryPermission.evaluate(request.permission, skill, rules)
              return rule.action === "allow" && rule.pattern === skill
            }),
            Effect.catch(() => Effect.succeed(false)),
          ))
        : false
      // kilocode_change end

      const forceAsk =
        request.metadata?.["skillShell"] === true ||
        request.metadata?.["sandboxEscalation"] === true || // kilocode_change
        estEnLigne(request) // kua_change: an action on a public site asks every time
      for (const pattern of request.patterns) {
        const rule = decider(request.permission, pattern, { ruleset, projet, ligne }, approved, local) // kilocode_change — include session-scoped rules // kua_change: M12b-2
        // kua_change: a search is not written to the log
        yield* Effect.logInfo("evaluated", { permission: request.permission, pattern: pourLeJournal(request.permission, pattern), action: rule })
        // kilocode_change start — saved/session approvals cannot override hard Ask/Plan denials
        if (veto(request.permission, pattern, hardRuleset)) {
          return yield* new DeniedError({ ruleset: subset(request.permission, hardRuleset ?? []) })
        }
        // kilocode_change end
        if (rule.action === "deny") {
          // kilocode_change - carry the deciding rule (not just the permission subset) for provenance
          return yield* new DeniedError({ ruleset: rule })
        }
        // kilocode_change start - skill shell forces a prompt instead of honoring an allow/auto-approve rule
        if (forceAsk) {
          // kua_change: M12c-2, a rule that names the very site answers for it; a broad one does not
          // The rule written, without "always" nor "allow everything": a broad approval does not hide it.
          const ecrite = rule.action === "allow" ? decider(request.permission, pattern, { ruleset, projet, ligne }) : rule
          const precise = [rule, ecrite].find((une) => suffit(request, pattern, une))
          if (precise) approvedRule = precise
          else needsAsk = true
          continue
        }
        // kilocode_change end
        // kilocode_change start - override "allow" to "ask" for protected config paths
        if (rule.action === "allow" && (!isProtected || trusted)) {
          approvedRule = rule // remember the winning rule so callers can explain the auto-approval
          regles.push(rule) // kua_change: M12c-a
          continue
        }
        // kilocode_change end
        // kua_change: start - M12c-c: our own "ask for any command", an ordinary command, and nobody else who asks
        const toutes = [...ruleset, ...(projet ?? []).flat(), ...approved, ...local]
        if (!isProtected && permisSansCarte(rule, request, pattern, toutes)) {
          sansCarte = true
          continue
        }
        if (neeDUneRegle(rule, ligne, toutes)) gardable = false
        // kua_change: end
        needsAsk = true
      }

      // kua_change: start - M12c-a: one rule per folder, only where a folder may open on its own
      if (!needsAsk && request.permission === "external_directory") return { manual: false, rule: approvedRule, regles }
      // kua_change: end
      if (!needsAsk && sansCarte) return { manual: false, sansCarte: true as const } // kua_change: M12c-c
      if (!needsAsk) return { manual: false, rule: approvedRule } // kilocode_change - report auto-approval

      // kilocode_change start - headless subagent asks fail instead of queuing for a reply that never comes (#11903)
      if (yield* KiloHeadless.denies(request.sessionID).pipe(Effect.provideService(Database.Service, database))) {
        return yield* new DeniedError({ ruleset: subset(request.permission, ruleset) })
      }
      // kilocode_change end

      const id = request.id ?? PermissionV1.ID.ascending()
      const info: PermissionV1.Request = {
        id,
        sessionID: request.sessionID,
        permission: request.permission,
        patterns: request.patterns,
        // kilocode_change start - disable persistence for protected config paths outside one exact global skill
        metadata: {
          ...request.metadata,
          ...(skill ? { rules: [skill] } : {}),
          ...(isProtected && skill === undefined
            ? { [ConfigProtection.DISABLE_ALWAYS_KEY]: true, [ConfigProtection.CONFIG_PROTECTED_KEY]: true }
            : {}),
          ...(regleLEditeur(request) ? { [REGLAGES_DE_L_EDITEUR]: true } : {}), // kua_change: M12b-3b
        },
        // kilocode_change end
        always: skill ? [skill] : gardable ? request.always : [], // kilocode_change - persist only the exact global skill subtree // kua_change: M12c-c, `gardable`
        tool: request.tool,
      }
      // kua_change: a search is not written to the log
      yield* Effect.logInfo("asking", { id, permission: info.permission, patterns: info.patterns.map((un) => pourLeJournal(info.permission, un)) })

      const deferred = yield* Deferred.make<void, RejectedError | CorrectedError>()
      const attente: PendingEntry = { info, ruleset, hardRuleset, projet, ligne, deferred } // kua_change: M12c-a, read back below
      pending.set(id, attente) // kilocode_change // kua_change: M12b-2, `projet`
      yield* events.publish(Event.Asked, info) // kilocode_change - was bus.publish
      // kilocode_change start - was `return yield* Effect.ensuring(...)`; report the manual decision to callers
      yield* Effect.ensuring(
        // kua_change: start - a stopped turn closes its request, and the screen is told; an answer already did both
        KuaAccord.attendre(
          Deferred.await(deferred),
          Effect.suspend(() =>
            pending.delete(id)
              ? events.publish(Event.Replied, { sessionID: info.sessionID, requestID: id, reply: "reject" }).pipe(Effect.asVoid)
              : Effect.void,
          ),
          signal,
        ),
        // kua_change: end
        Effect.sync(() => {
          pending.delete(id)
        }),
      )
      return { manual: true, ...(attente.clic ? { clic: attente.clic } : {}) } // the user was prompted and replied // kua_change: M12c-a, `clic`
      // kilocode_change end
    })

    const reply = Effect.fn("Permission.reply")(function* (input: PermissionV1.ReplyInput) {
      const { approved, pending } = yield* InstanceState.get(state)
      const existing = pending.get(input.requestID)
      if (!existing) return yield* new PermissionV1.NotFoundError({ requestID: input.requestID })

      // kilocode_change start - skill-shell batches must be answered by a human; ignore machine approvals
      // (auto-approve/YOLO clients omit `interactive`) so the prompt stays pending for a real decision.
      // Log rather than fail silently: a genuine human client sets `interactive`, so a refused reply here
      // means an auto-approver tried to answer — the request intentionally stays pending for a human.
      if (
        (existing.info.metadata?.["skillShell"] === true ||
          existing.info.metadata?.["sandboxEscalation"] === true ||
          estEnLigne(existing.info) || // kua_change
          existing.info.metadata?.[REGLAGES_DE_L_EDITEUR] === true) && // kua_change: M12b-3b, only a click answers
        input.reply !== "reject" &&
        input.interactive !== true
      ) {
        yield* Effect.logWarning("sensitive permission approval refused: requires an interactive human reply", {
          id: input.requestID,
        })
        return
      }
      // kilocode_change end

      pending.delete(input.requestID)
      // kua_change: `arret` marks a refusal that stops the whole family; its listener is done before the agent learns of it
      const arret = KuaRefus.noter(input, existing.info, pending.values())
      yield* events.publish(
        Event.Replied,
        {
          sessionID: existing.info.sessionID,
          requestID: existing.info.id,
          reply: input.reply,
        },
        arret,
      )

      if (input.reply === "reject") {
        yield* Deferred.fail(
          existing.deferred,
          input.message
            ? new PermissionV1.CorrectedError({ feedback: input.message })
            : new PermissionV1.RejectedError(),
        )

        for (const [id, item] of pending.entries()) {
          if (item.info.sessionID !== existing.info.sessionID) continue
          pending.delete(id)
          yield* events.publish(Event.Replied, {
            sessionID: item.info.sessionID,
            requestID: item.info.id,
            reply: "reject",
          })
          yield* Deferred.fail(item.deferred, new PermissionV1.RejectedError())
        }
        return
      }

      if (input.interactive === true) existing.clic = true // kua_change: M12c-a, no other path sets it
      yield* Deferred.succeed(existing.deferred, undefined)
      if (input.reply === "once") return

      // kilocode_change start - downgrade "always" to "once" for protected config paths
      if (ConfigProtection.isRequest(existing.info) && !ConfigProtection.isGlobalSkillRequest(existing.info)) return
      // kilocode_change end

      for (const pattern of existing.info.always) {
        // kilocode_change start — saveAlwaysRules may have already persisted selected always-rules
        if (!existing.saved) {
          approved.push({
            permission: existing.info.permission,
            pattern,
            action: "allow",
          })
        }
      }

      yield* drainCovered(pending as unknown as Map<string, PendingEntry>, approved, (data) =>
        Effect.asVoid(events.publish(Event.Replied, data)),
      ) // kilocode_change - drain publishes replies through the same EventV2Bridge channel

      if (!existing.saved) {
        const alwaysRules: Ruleset = existing.info.always.map((pattern) => ({
          permission: existing.info.permission,
          pattern,
          action: "allow" as const,
        }))
        if (alwaysRules.length > 0) {
          yield* config.updateGlobal({ permission: toConfig(alwaysRules) }, { dispose: false })
        }
      }
      // kilocode_change end
    })

    const list = Effect.fn("Permission.list")(function* () {
      const pending = (yield* InstanceState.get(state)).pending
      return Array.from(pending.values(), (item) => item.info)
    })

    // kilocode_change start
    const saveAlwaysRules = Effect.fn("Permission.saveAlwaysRules")(function* (
      input: z.infer<typeof SaveAlwaysRulesInput>,
    ) {
      const s = yield* InstanceState.get(state)
      const existing = s.pending.get(input.requestID)
      if (!existing) return yield* new NotFoundError({ requestID: input.requestID })

      if (ConfigProtection.isRequest(existing.info) && !ConfigProtection.isGlobalSkillRequest(existing.info)) return

      const skill = ConfigProtection.globalSkillPattern(existing.info)
      const validRules = new Set(
        skill ? [skill] : [...((existing.info.metadata?.rules as string[] | undefined) ?? []), ...existing.info.always],
      )
      const permission = existing.info.permission

      const approvedSet = new Set(input.approvedAlways ?? [])
      const deniedSet = new Set(input.deniedAlways ?? [])
      const removedSet = new Set(input.removedAlways ?? [])
      const newRules: Rule[] = []
      for (const pattern of validRules) {
        if (approvedSet.has(pattern)) newRules.push({ permission, pattern, action: "allow" })
        if (deniedSet.has(pattern)) newRules.push({ permission, pattern, action: "deny" })
      }
      // A cleared pattern deletes its config entry. An explicit approval or denial
      // for the same pattern in this response always wins over the deletion.
      const removed = [...removedSet].filter(
        (pattern) =>
          validRules.has(pattern) &&
          !approvedSet.has(pattern) &&
          !deniedSet.has(pattern) &&
          (!SCALAR_ONLY_PERMISSIONS.has(permission) || pattern === "*"),
      )
      if (newRules.length > 0 || removed.length > 0) {
        // Start from what the additions can express, so a rule `toConfig` leaves out (a
        // scalar-only permission with a concrete pattern) writes no entry, as before.
        // Removals then add their delete sentinels.
        const patch = toConfig(newRules)
        if (removed.length > 0) {
          if (SCALAR_ONLY_PERMISSIONS.has(permission)) patch[permission] = null
          else {
            const current = patch[permission]
            const base: Record<string, ConfigPermissionV1.Action> =
              current === undefined ? {} : typeof current === "string" ? { "*": current } : { ...current }
            for (const pattern of removed) base[pattern] = null
            // The patch only names the rows this prompt can change. Leaving the tool
            // entry in place keeps every other saved pattern, and an entry that ends
            // up holding only sentinels is inert: rule resolution ignores them.
            patch[permission] = base
          }
        }
        if (Object.keys(patch).length > 0) {
          yield* config.updateGlobal({ permission: patch }, { dispose: false })
        }
      }

      // kua_change: start - moved after the save: a rule that could not be saved is not in force either
      s.approved.push(...newRules)
      existing.saved = true

      if (removed.length > 0) {
        // The running instance resolves against its in-memory approvals as well as
        // config, so drop the removed rules here and the next matching call is
        // evaluated against the new state.
        const drop = new Set(removed)
        s.approved.splice(
          0,
          s.approved.length,
          ...s.approved.filter((rule) => !(rule.permission === permission && drop.has(rule.pattern))),
        )
      }
      // kua_change: end

      // kilocode_change - drain publishes replies through the same EventV2Bridge channel (was DeniedError)
      yield* drainCovered(
        s.pending as unknown as Map<string, PendingEntry>,
        s.approved,
        (data) => Effect.asVoid(events.publish(Event.Replied, data)),
        input.requestID as unknown as string,
      )
    })

    const allowEverything = Effect.fn("Permission.allowEverything")(function* (
      input: z.infer<typeof AllowEverythingInput>,
    ) {
      const s = yield* InstanceState.get(state)

      if (!input.enable) {
        if (input.sessionID) {
          delete s.session[input.sessionID]
          return
        }
        const idx = s.approved.findLastIndex((r) => r.permission === "*" && r.pattern === "*" && r.action === "allow")
        if (idx >= 0) s.approved.splice(idx, 1)
        return
      }

      const rule = { permission: "*", pattern: "*", action: "allow" } as const
      if (input.sessionID) s.session[input.sessionID] = [rule]
      else s.approved.push(rule)

      if (input.requestID) {
        const entry = s.pending.get(input.requestID)
        const ok = entry ? covered(entry, s.approved, s.session[entry.info.sessionID] ?? []) : false
        if (entry && ok && (!input.sessionID || entry.info.sessionID === input.sessionID)) {
          s.pending.delete(input.requestID)
          yield* events.publish(Event.Replied, {
            sessionID: entry.info.sessionID,
            requestID: entry.info.id,
            reply: "once",
          })
          yield* Deferred.succeed(entry.deferred, undefined)
        }
      }

      for (const [id, entry] of s.pending) {
        if (input.sessionID && entry.info.sessionID !== input.sessionID) continue
        if (!covered(entry, s.approved, s.session[entry.info.sessionID] ?? [])) continue
        s.pending.delete(id)
        yield* events.publish(Event.Replied, {
          sessionID: entry.info.sessionID,
          requestID: entry.info.id,
          reply: "once",
        })
        yield* Deferred.succeed(entry.deferred, undefined)
      }
    })

    const pending = Effect.fn("Permission.pending")(function* (id: string) {
      const s = yield* InstanceState.get(state)
      return s.pending.get(PermissionV1.ID.make(id))?.info
    })
    // kilocode_change end

    return Service.of({ ask, reply, list, saveAlwaysRules, allowEverything, pending }) // kilocode_change
  }),
)

function expand(pattern: string): string {
  if (pattern.startsWith("~/")) return os.homedir() + pattern.slice(1)
  if (pattern === "~") return os.homedir()
  if (pattern.startsWith("$HOME/")) return os.homedir() + pattern.slice(5)
  if (pattern.startsWith("$HOME")) return os.homedir() + pattern.slice(5)
  return pattern
}

export function fromConfig(permission: ConfigPermissionV1.Info) {
  const ruleset: PermissionV1.Rule[] = []
  for (const [key, value] of Object.entries(permission)) {
    if (typeof value === "string") {
      ruleset.push({ permission: key, action: value, pattern: "*" })
      continue
    }
    if (value === null) continue // kilocode_change — null is a delete sentinel
    ruleset.push(
      // kilocode_change start — filter out null entries (delete sentinels)
      ...Object.entries(value)
        .filter(([, action]) => action !== null)
        .map(([pattern, action]) => ({
          permission: key,
          pattern: expand(pattern),
          action: action as Action,
        })),
      // kilocode_change end
    )
  }
  return ruleset
}

export function merge(...rulesets: PermissionV1.Ruleset[]): PermissionV1.Rule[] {
  return rulesets.flat()
}

// kilocode_change start - the one map from a tool name to the permission that governs it
// A Map keeps the lookup to entries this file defines, so a name inherited from
// Object.prototype resolves to itself instead of to a built-in member.
const ALIASES = new Map<string, string>([
  ["edit", "edit"],
  ["write", "edit"],
  ["apply_patch", "edit"],
  ["list_mcp_resources", "read"],
  ["list_mcp_resource_templates", "read"],
  ["read_mcp_resource", "read"],
  ...PERMISSION_DES_CARNETS, // kua_change: a notebook follows the rules of the files
])

export function permissionFor(tool: string): string {
  return ALIASES.get(tool) ?? tool
}
// kilocode_change end

export function disabled(tools: string[], ruleset: PermissionV1.Ruleset): Set<string> {
  return new Set(
    tools.filter((tool) => {
      // kua_change: whoever forbids the browser (a migrated mode, a config) forbids acting in it too
      if (tool === "browser_act" && disabled(["browser_open"], ruleset).size > 0) return true
      if (interditParSonNom(tool, ruleset)) return true // kua_change: a rule on the notebook tool itself still hides it
      const permission = permissionFor(tool) // kilocode_change - shared tool-to-permission map
      const rule = ruleset.findLast((rule) => Wildcard.match(permission, rule.permission))
      return rule?.pattern === "*" && rule.action === "deny"
    }),
  )
}

export const defaultLayer: Layer.Layer<Service> = Layer.suspend(() => AppNodeBuilder.build(node)) // kilocode_change - build from the LayerNode graph

// kilocode_change start — inverse of fromConfig: convert rules back to config format
const SCALAR_ONLY_PERMISSIONS = new Set(["todowrite", "todoread", "question", "webfetch", "websearch", "doom_loop"])

export function toConfig(rules: Ruleset): ConfigPermissionV1.Info {
  const result: ConfigPermissionV1.Info = {}
  for (const rule of rules) {
    const existing = result[rule.permission]

    if (SCALAR_ONLY_PERMISSIONS.has(rule.permission)) {
      if (rule.pattern === "*") result[rule.permission] = rule.action
      continue
    }

    if (existing === undefined || existing === null) {
      result[rule.permission] = { [rule.pattern]: rule.action }
      continue
    }
    if (typeof existing === "string") {
      result[rule.permission] = { "*": existing, [rule.pattern]: rule.action }
      continue
    }
    result[rule.permission] = { ...existing, [rule.pattern]: rule.action }
  }
  return result
}
// kilocode_change end

export function visibleTools<T>(tools: Record<string, T>, ruleset: PermissionV1.Ruleset): Record<string, T> {
  const hidden = disabled(Object.keys(tools), ruleset)
  return Object.fromEntries(Object.entries(tools).filter(([name]) => !hidden.has(name)))
}

export const node = LayerNode.make({
  service: Service,
  layer,
  deps: [EventV2Bridge.node, Config.node, Database.node], // kilocode_change
})

export * as Permission from "."
