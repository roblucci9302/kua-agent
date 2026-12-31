/**
 * PermissionDock component
 * Displays permission requests from the AI assistant in the dock above the prompt input.
 * Uses kilo-ui's DockPrompt component for proper surface styling.
 *
 * Per-rule toggles allow users to approve/deny individual permission rules for future requests.
 * For bash, the hierarchical rules from metadata.rules are shown.
 * For other tools, the always array is shown so users can configure per-tool permissions.
 * The command buttons (Deny / Run) control the current command.
 *
 * kua_change: Kua (N4, décision 23) refuse en un clic, sans champ de raison : Deny et Échap envoient le refus au
 * premier geste. ChatView rend cette carte dans le fil, sans les règles d'auto-approbation (`showRules`).
 */

import { Component, For, Show, createEffect, createMemo, createSignal, onCleanup } from "solid-js"
import { Button } from "@kilocode/kilo-ui/button"
import { DockPrompt } from "@kilocode/kilo-ui/dock-prompt"
import { Icon } from "@kilocode/kilo-ui/icon"
import { IconButton } from "@kilocode/kilo-ui/icon-button"
import { Tooltip } from "@kilocode/kilo-ui/tooltip"
import { useSession } from "../../context/session"
import { useLanguage } from "../../context/language"
import { useConfig } from "../../context/config"
import {
  describePatterns,
  describeRule,
  displayLines,
  displayText,
  removableRuleIndices,
  savedRuleStates,
  type RuleDecision,
} from "./permission-dock-utils"
import { PermissionCommand } from "./PermissionCommand"
import { PermissionDiff } from "./PermissionDiff"
import { permissionDiffs } from "./permission-diff-utils"
import { normalizeUrls } from "../../../../../opencode/src/kilocode/util/url"
import type { PermissionRequest } from "../../types/messages"
import { detailDeLAccord } from "../../kua/accord-libelles" // kua_change
import { IconeAttend } from "../../kua/attend" // kua_change: pictogramme « Attend » de Kua
import { DescriptionDeLAgent, FinDeCommande, RaisonDeSortie, SitesDemandes } from "../../kua/sortie" // kua_change: M12a
import { lireSortie, texteDeLaCarte } from "../../kua/sortie-lecture" // kua_change: M12a
import { GesteDuCarnet } from "../../kua/carnet" // kua_change: Jupyter notebooks
import { lireCarnet } from "../../kua/carnet-lecture" // kua_change
import { PourquoiLEditeur } from "../../kua/editeur" // kua_change: M12b-3b
import { accepterPageWeb, AdresseDeLaPage, lirePageWeb, titrePageWeb } from "../../kua/page-web" // kua_change: M12c-2

let rulesExpandedPreference = false

export const PermissionDock: Component<{
  request: PermissionRequest
  responding: boolean
  onDecide: (
    permissionID: string,
    response: "once" | "reject",
    approvedAlways: string[],
    deniedAlways: string[],
    removedAlways: string[],
    feedback?: string,
  ) => void
  showRules?: boolean // kua_change: false chez Kua (ChatView) : règles d'auto-approbation non rendues
}> = (props) => {
  const session = useSession()
  const language = useLanguage()
  const { config, globalConfig, mergedGlobalConfig, workspaceConfig, homeDir } = useConfig()

  const fromChild = () => props.request.sessionID !== session.currentSessionID()
  // Skill shell batches are never persisted, so they show no auto-approve rules. The command
  // list is only shown for the bash ask; the sibling external_directory ask (same skillShell
  // metadata) keeps its normal directory rendering.
  const skillShell = () => props.request.args?.skillShell === true
  const skillShellCommands = () =>
    skillShell() && props.request.toolName === "bash" ? (props.request.args?.commands ?? []) : []
  // Bash sends fine-grained rules via metadata.rules; other tools use the always array.
  const rules = () => props.request.args?.rules ?? props.request.always ?? []
  // Rules like "git *" or "git log *" — strip the trailing wildcard for display.
  // A bare "*" (global wildcard) becomes empty so only the tool name shows.
  // The rule text is model-supplied, so escape it before it reaches the card.
  const label = (rule: string) => (rule === "*" ? "" : displayText(rule.replace(/ \*$/, "")))
  // The command the request carries. Each command surface normalizes its IDN hosts and escapes
  // controls for display; the copy button returns exactly these bytes.
  const command = () => {
    const cmd = props.request.args?.command
    return typeof cmd === "string" ? cmd : undefined
  }
  const text = (rule: string) => (command() ? label(rule) : describeRule(props.request.toolName, rule, language.t))
  const external = () => props.request.toolName === "external_directory"
  const sandboxEscalation = () => props.request.toolName === "sandbox_escalation"
  const sortie = () => lireSortie(props.request) // kua_change: M12a, la commande demande à sortir du bac
  const page = createMemo(() => lirePageWeb(props.request)) // kua_change: M12c-2, une page d'un site inconnu
  const carnet = createMemo(() => lireCarnet(props.request)) // kua_change: une cellule d'un carnet Jupyter
  const cmdDescription = () => {
    if (sortie()) return undefined // kua_change: M12a, un texte de l'agent n'y paraît que comme sa raison
    const val = detailDeLAccord(props.request.toolName, props.request.args) // kua_change: the memory card shows its text
    return val ? displayText(val) : undefined
  }
  const description = createMemo(() =>
    command() || page() || carnet() // kua_change: `page`, `carnet`
      ? null
      : describePatterns(props.request.toolName, props.request.patterns, language.t, props.request.args), // kua_change: `args`
  )

  // Dynamic MCP tools send their resolved input as metadata.mcpInput so the full
  // request, including nested objects and arrays, is inspectable before approval.
  const input = () => {
    const value = props.request.args?.mcpInput
    if (!value || typeof value !== "object") return undefined
    if (Object.keys(value).length === 0) return undefined
    return JSON.stringify(value, null, 2)
  }

  const diffs = createMemo(() => permissionDiffs(props.request))

  // Pre-populate toggle states from existing config rules so previously
  // approved/denied patterns show their saved state immediately. Both this and the
  // removal gate read the config accessors, so they are memos: a prompt that mounts
  // before the first config payload corrects its rows when the payload arrives, and a
  // config change while the prompt is open refreshes them.
  const saved = createMemo(() => config().permission?.[props.request.toolName])
  const loadState = createMemo(() => savedRuleStates(rules(), saved()))
  // A row carries its removal control when the merged global scope supplies the saved
  // action and no other scope or broader entry decides the pattern. A named pattern is
  // removed from every global file that holds it; a wildcard row also requires the
  // primary global file to hold its own entry. Rows from the workspace scope show a
  // state indicator because this write changes global files only. `homeDir` resolves a
  // `~` or `$HOME` prefix on those entries, as the backend does before it matches.
  const revocable = createMemo(() =>
    removableRuleIndices({
      rules: rules(),
      global: mergedGlobalConfig().permission?.[props.request.toolName],
      target: globalConfig().permission?.[props.request.toolName],
      workspace: workspaceConfig().permission?.[props.request.toolName],
      effective: loadState(),
      home: homeDir(),
    }),
  )
  const [decisions, setDecisions] = createSignal<Record<number, RuleDecision>>({})
  const [expanded, setExpanded] = createSignal(rulesExpandedPreference)
  // kua_change: le refus en deux temps (Deny, champ de raison, puis Reject) est retiré : refus en un clic.

  let root!: HTMLDivElement

  const hasRules = () => rules().length > 0 && !skillShell() && props.showRules !== false // kua_change

  const toggleExpanded = () => {
    const next = !expanded()
    rulesExpandedPreference = next
    setExpanded(next)
  }

  const collectRules = () => {
    const all = rules()
    const states = loadState()
    const removable = revocable()
    const approved: string[] = []
    const denied: string[] = []
    const removed: string[] = []
    for (const [i, d] of Object.entries(decisions())) {
      const index = Number(i)
      const rule = all[index]
      if (!rule) continue
      if (d === "approved") approved.push(rule)
      else if (d === "denied") denied.push(rule)
      // Switching off a saved rule asks the host to delete it. A slot that was
      // never saved has nothing to delete, so it stays a plain cancel.
      else if (removable.has(index) && states[index]) removed.push(rule)
    }
    return { approved, denied, removed }
  }

  const toggleRule = (index: number, decision: RuleDecision) => {
    const states = loadState()
    const current = decisions()[index] ?? states[index] ?? "pending"
    // Activating the active control undoes the row. Switching off the state the config
    // saves keeps a "pending" slot, which `collectRules` reads as a deletion request;
    // undoing a local change drops the slot so the row falls back to the saved state.
    if (current !== decision) {
      setDecisions({ ...decisions(), [index]: decision })
      return
    }
    const updated = { ...decisions() }
    if (states[index] === current) updated[index] = "pending"
    else delete updated[index]
    setDecisions(updated)
  }

  const decision = (index: number): RuleDecision => decisions()[index] ?? loadState()[index] ?? "pending"

  const approveTooltip = (index: number) =>
    decision(index) === "approved"
      ? language.t("ui.permission.rule.removeFromAllowed")
      : language.t("ui.permission.rule.addToAllowed")

  const denyTooltip = (index: number) =>
    decision(index) === "denied"
      ? language.t("ui.permission.rule.removeFromDenied")
      : language.t("ui.permission.rule.addToDenied")

  const toolDescription = () => {
    const key = `settings.permissions.tool.${props.request.toolName}.description`
    const value = language.t(key as Parameters<typeof language.t>[0])
    if (value === key) return ""
    return value
  }

  const title = () => {
    const kua = sortie() // kua_change: M12a
    if (kua) return texteDeLaCarte(language.locale(), "titre", kua) // kua_change: M12a, M12c-a, M12c-2
    const web = page() // kua_change: M12c-2
    if (web) return titrePageWeb(language.locale(), web) // kua_change: M12c-2
    if (sandboxEscalation()) return language.t("notification.permission.titleSandboxEscalation")
    const skill = props.request.args?.skill
    if (skillShell() && typeof skill === "string" && skill.length > 0)
      // Escape the skill name so the header shows exactly the characters the request carries.
      return language.t("notification.permission.titleSkillShell", { skill: displayText(skill) })
    return fromChild()
      ? language.t("notification.permission.titleSubagent")
      : language.t("notification.permission.title")
  }

  const focusPrompt = () => requestAnimationFrame(() => window.dispatchEvent(new Event("focusPrompt")))

  const submit = (response: "once" | "reject") => {
    if (props.responding) return
    const { approved, denied, removed } = collectRules()
    props.onDecide(props.request.id, response, approved, denied, removed) // kua_change: refus sans raison
    focusPrompt()
  }

  const element = (e: KeyboardEvent) => (e.target instanceof Element ? e.target : undefined)

  const control = (target: Element | undefined) =>
    !!target?.closest(
      "button, input, select, textarea, a[href], [contenteditable='true'], [role='button'], [role='menu'], [role='menuitem'], [role='listbox'], [role='option'], [role='combobox'], [role='textbox']",
    )

  const skip = (e: KeyboardEvent, target: Element | undefined) => {
    const local = !!target?.closest("[data-component='permission-shortcuts']")
    const prompt = !!target?.closest("textarea.prompt-input")
    const modal = !!target?.closest("[data-component='dialog'], [data-component='dropdown-menu-content']")
    if (local) return e.key === "Enter"
    if (modal) return true
    if (prompt) return false
    return control(target)
  }

  const handle = (e: KeyboardEvent, response: "once" | "reject") => {
    e.preventDefault()
    e.stopPropagation()
    submit(response)
  }

  // kua_change: Échap refuse au premier appui, sans raison.
  const escape = (e: KeyboardEvent) => handle(e, "reject")

  const onRoot = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      escape(e)
      return
    }
  }

  const onKey = (e: KeyboardEvent) => {
    if (!document.hasFocus()) return
    if (e.defaultPrevented) return
    if (root.getClientRects().length === 0) return

    const target = element(e)

    // Preserve normal Enter behavior for controls inside the permission card,
    // while allowing the shortcut when the prompt input still has focus.
    if (skip(e, target)) return

    if (e.key === "Escape") {
      escape(e)
      return
    }
    // kua_change: Entrée n'autorise plus depuis le document (raccourci `plain` et import `isEnterKeyCommitNotIme`
    // retirés) : la carte vit dans le fil défilant et peut être hors de vue. « Autoriser une fois » se donne au
    // clic, ou par Entrée/Espace quand le bouton a le focus (comportement natif, `skip` laisse passer).
  }

  // Listen only while this permission is rendered. This keeps shortcuts working
  // when the prompt input owns focus without forcing focus onto the dock.
  createEffect(() => {
    void props.request.id
    document.addEventListener("keydown", onKey, true)
    onCleanup(() => document.removeEventListener("keydown", onKey, true))
  })

  return (
    // kua_change: M12a, `data-sortie` laisse la commande entière dans la partie qui défile
    <div ref={root} data-component="permission-shortcuts" data-sortie={sortie() ? "" : undefined} onKeyDown={onRoot}>
      <DockPrompt
        kind="permission"
        header={
          <div data-slot="permission-row" data-variant="header">
            <span data-slot="permission-icon">
              {/* kua_change: pictogramme « Attend » au lieu de l'avertissement */}
              <IconeAttend />
            </span>
            <div data-slot="permission-header-title">{title()}</div>
          </div>
        }
        footer={
          <Show when={hasRules()}>
            <div data-slot="permission-rules-section">
              <button
                type="button"
                data-slot="permission-rules-header"
                data-open={expanded() ? "" : undefined}
                onClick={toggleExpanded}
                aria-expanded={expanded()}
              >
                <span data-slot="permission-rules-header-chevron" data-open={expanded() ? "" : undefined}>
                  <Icon name="chevron-down" size="small" />
                </span>
                <span data-slot="permission-rules-header-title">{language.t("ui.permission.manageAutoApprove")}</span>
              </button>

              <div data-slot="permission-rules-collapse" data-open={expanded() ? "" : undefined}>
                <div data-slot="permission-rules-collapse-inner">
                  <div data-slot="permission-rules">
                    <For each={rules()}>
                      {(rule, index) => (
                        <div
                          data-slot="permission-rule-row"
                          data-decision={decision(index())}
                          data-source={!revocable().has(index()) && loadState()[index()] ? "config" : undefined}
                        >
                          <div data-slot="permission-rule-actions">
                            <Show
                              when={revocable().has(index()) || !loadState()[index()]}
                              fallback={
                                <Tooltip value={language.t("ui.permission.rule.fromConfig")} placement="top">
                                  <span
                                    data-slot="permission-rule-source"
                                    role="img"
                                    aria-label={`${language.t(
                                      loadState()[index()] === "approved"
                                        ? "settings.autoApprove.level.allow"
                                        : "settings.autoApprove.level.deny",
                                    )} — ${language.t("ui.permission.rule.fromConfig")}`}
                                  >
                                    <Icon
                                      name={loadState()[index()] === "approved" ? "check-small" : "close-small"}
                                      size="small"
                                    />
                                  </span>
                                </Tooltip>
                              }
                            >
                              <Tooltip value={approveTooltip(index())} placement="top">
                                <IconButton
                                  icon="check-small"
                                  variant="ghost"
                                  size="small"
                                  data-slot="permission-rule-toggle"
                                  tone="success"
                                  data-active={decision(index()) === "approved" ? "" : undefined}
                                  aria-pressed={decision(index()) === "approved"}
                                  disabled={props.responding}
                                  onClick={() => toggleRule(index(), "approved")}
                                  aria-label={approveTooltip(index())}
                                />
                              </Tooltip>
                              <Tooltip value={denyTooltip(index())} placement="top">
                                <IconButton
                                  icon="close-small"
                                  variant="ghost"
                                  size="small"
                                  data-slot="permission-rule-toggle"
                                  tone="danger"
                                  data-active={decision(index()) === "denied" ? "" : undefined}
                                  aria-pressed={decision(index()) === "denied"}
                                  disabled={props.responding}
                                  onClick={() => toggleRule(index(), "denied")}
                                  aria-label={denyTooltip(index())}
                                />
                              </Tooltip>
                            </Show>
                          </div>
                          <code data-slot="permission-rule" data-wrap={external() ? "" : undefined} title={text(rule)}>
                            <Show when={external() && rule !== "*"} fallback={text(rule)}>
                              <span data-slot="permission-rule-label">
                                {language.t("ui.permission.toolLabel.externalDirectory")}{" "}
                              </span>
                              <span data-slot="permission-rule-path">{displayText(rule)}</span>
                            </Show>
                          </code>
                        </div>
                      )}
                    </For>
                  </div>
                </div>
              </div>
            </div>
          </Show>
        }
      >
        {/* Everything above the buttons scrolls: a long command or a large diff must never
            push Allow/Deny out of the clipped chat view. */}
        <div data-slot="permission-scroll">
          {/* Pierre's virtualizer uses the scroll root's first child as its content
              container, so keep all variable-height permission content in one wrapper. */}
          <div data-slot="permission-scroll-content">
            <Show
              when={skillShellCommands().length > 0}
              fallback={
                <>
                  <Show when={cmdDescription()}>
                    {(desc) => (
                      // kua_change: M12a, sur la carte de git, un texte de l'agent est dit comme le sien
                      <Show when={!sandboxEscalation()} fallback={<DescriptionDeLAgent texte={desc()} />}>
                        <div data-slot="permission-hint" data-wrap>
                          {desc()}
                        </div>
                      </Show>
                    )}
                  </Show>
                  {/* kua_change: M12c-a, lire les fichiers personnels a son avertissement aussi */}
                  <Show when={sandboxEscalation() || sortie()}>
                    {/* kua_change: M12a, M12c-2, l'avertissement de Kua, et les sites, remplacent la phrase de git */}
                    <Show
                      when={sortie()}
                      fallback={
                        <div data-slot="permission-hint">
                          {language.t("notification.permission.descriptionSandboxEscalation")}
                        </div>
                      }
                    >
                      {(demande) => (
                        <>
                          <div data-slot="permission-hint" data-wrap data-kua="sortie-avertissement">
                            {texteDeLaCarte(language.locale(), "avertissement", demande())}
                          </div>
                          <SitesDemandes sortie={demande()} />
                        </>
                      )}
                    </Show>
                  </Show>
                  <Show when={command()}>
                    {(cmd) => (
                      <PermissionCommand
                        command={displayLines(normalizeUrls(cmd()))}
                        raw={cmd()}
                        plain={props.request.args.heredoc === true}
                      />
                    )}
                  </Show>
                  {/* kua_change: M12a */}
                  <Show when={sortie()}>{(demande) => <RaisonDeSortie sortie={demande()} />}</Show>
                  {/* kua_change: M12c-2 */}
                  <Show when={page()}>{(web) => <AdresseDeLaPage page={web()} />}</Show>
                  {/* kua_change: Jupyter notebooks */}
                  <Show when={carnet()}>{(geste) => <GesteDuCarnet carnet={geste()} />}</Show>

                  {(() => {
                    const desc = description()
                    if (!desc)
                      return !command() && !page() && !carnet() && toolDescription() ? ( // kua_change: M12c-2, `page` ; `carnet`
                        <div data-slot="permission-hint">{toolDescription()}</div>
                      ) : null
                    if (desc.kind === "single")
                      return (
                        <div
                          data-slot="permission-hint"
                          data-wrap={external() ? "" : undefined}
                          title={external() ? desc.text : undefined}
                        >
                          {desc.text}
                        </div>
                      )
                    return (
                      <div data-slot="permission-patterns">
                        <span data-slot="permission-patterns-title">{desc.title}</span>
                        <For each={desc.paths}>{(path) => <code data-slot="permission-pattern">{path}</code>}</For>
                      </div>
                    )
                  })()}
                  <PourquoiLEditeur demande={props.request} /> {/* kua_change: M12b-3b */}
                </>
              }
            >
              {/* Verbatim commands (args.commands): Unicode hosts are normalized to punycode like the
                  ordinary command, then escaped for display; copying returns the original bytes. */}
              <For each={skillShellCommands()}>
                {(cmd) => <PermissionCommand command={displayText(normalizeUrls(cmd))} raw={cmd} />}
              </For>
            </Show>

            <Show when={input()}>
              {(json) => (
                <div data-slot="permission-input">
                  <div data-slot="permission-input-label">{language.t("ui.messagePart.mcp.input")}</div>
                  <div data-slot="permission-input-code">
                    <code>{displayLines(json())}</code>
                  </div>
                </div>
              )}
            </Show>

            <Show when={diffs().length > 0}>
              <div data-slot="permission-diffs" data-count={diffs().length}>
                <For each={diffs()}>{(diff) => <PermissionDiff filediff={diff} />}</For>
              </div>
            </Show>
          </div>
        </div>

        {/* kua_change: M12a, hors de la partie qui défile */}
        <Show when={sortie() && command()}>{(cmd) => <FinDeCommande commande={cmd()} />}</Show>
        {/* kua_change: start — refus en un clic : plus de champ de raison ni de bouton Reject de confirmation */}
        <div data-slot="permission-actions">
          <Button variant="primary" size="small" onClick={() => submit("once")} disabled={props.responding}>
            {page() ? accepterPageWeb(language.locale()) : language.t("ui.permission.allowOnce")}
          </Button>
          <Button variant="ghost" size="small" onClick={() => submit("reject")} disabled={props.responding}>
            {language.t("ui.permission.deny")}
          </Button>
        </div>
        {/* kua_change: end */}
      </DockPrompt>
    </div>
  )
}
