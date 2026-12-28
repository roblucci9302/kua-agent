/**
 * VS Code-specific tool registry overrides.
 * Wraps upstream tool renderers to inject VS Code sidebar preferences
 * (e.g. expanded by default) without duplicating render logic.
 *
 * Call registerVscodeToolOverrides() once at app startup, after the
 * upstream tool registrations have run (i.e. after importing message-part).
 */

import { createMemo, For, Show } from "solid-js"
import { Dynamic } from "solid-js/web"
import { BasicTool } from "@kilocode/kilo-ui/basic-tool"
import { ToolRegistry, type ToolProps } from "@kilocode/kilo-ui/message-part"
import { useLanguage } from "../../context/language" // kua_change
import { texteKua } from "../../kua/textes" // kua_change
import { phrasesDeLAide, rangeesArriere, separerLAide, valeurArriere } from "../../kua/arriere" // kua_change
import { ArretArriere, suivreArriere } from "../../kua/arriere-arret" // kua_change

/** Tools that should be open by default in the VS Code sidebar. */
const DEFAULT_OPEN_TOOLS = ["bash"]
const registered = new Set<string>()

const ACTIONS = new Set(["start", "list", "status", "logs", "stop", "restart"]) // kua_change: titres traduits
const STRUCTURED_ACTIONS = new Set(["start", "status", "stop", "restart"])
const STRUCTURED_KEYS = new Set(["id", "status", "pid", "cwd", "command", "last_output", "lifetime"]) // kua_change: `lifetime`
const LABEL: Record<string, string> = {
  command: "Command",
  id: "Process id",
  last_output: "Last output",
  pid: "PID",
  status: "Status",
  cwd: "Cwd",
}

function text(value: unknown) {
  if (typeof value === "string" && value.trim()) return value.trim()
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return undefined
}

function action(input: Record<string, unknown>) {
  const value = text(input.action)
  if (!value) return "status"
  return value
}

function ready(input: Record<string, unknown>) {
  const value = input.ready
  if (!value || typeof value !== "object") return []
  const data = value as Record<string, unknown>
  return [text(data.port) ? ["Ports", text(data.port)!] : undefined].filter((item): item is [string, string] => !!item)
}

function structured(raw: string | undefined, enabled: boolean) {
  if (!enabled) return { rows: [], output: output(raw) }

  const lines = raw?.trimEnd().split("\n") ?? []
  const rows = lines.flatMap((line): [string, string][] => {
    const match = line.match(/^([a-z_]+):\s*(.*)$/)
    if (!match || !STRUCTURED_KEYS.has(match[1])) return []
    const text = match[2].trim()
    if (!text) return []
    return [[match[1], text]]
  })
  const rest = lines.filter((line) => {
    const match = line.match(/^([a-z_]+):\s*(.*)$/)
    return !match || !STRUCTURED_KEYS.has(match[1])
  })

  return {
    rows: rangeesArriere(rows).map((row): [string, string] => [LABEL[row[0]] ?? row[0], row[1]]), // kua_change
    output: output(rest.join("\n")),
  }
}

function find(rows: [string, string][], label: string) {
  return rows.find((row) => row[0] === label)?.[1]
}

function output(text?: string) {
  const value = text?.trimEnd()
  if (!value?.trim()) return undefined
  return value
}

function expanded(status?: string, open?: boolean) {
  if (open !== undefined) return open
  return status === "pending" || status === "running" || status === "completed"
}

function BackgroundProcessTool(props: ToolProps) {
  const act = createMemo(() => action(props.input))
  // kua_change: start - titres et champs dans la langue de Kua
  const language = useLanguage()
  const title = createMemo(
    () => texteKua(language.locale(), `kua.arriere.${ACTIONS.has(act()) ? act() : "autre"}`) ?? "",
  )
  const champ = (nom: string) => texteKua(language.locale(), `kua.arriere.champ.${nom}`) ?? nom
  // kua_change: end
  const separe = createMemo(() => separerLAide(props.output)) // kua_change: M12c-b1
  const data = createMemo(() => structured(separe().reste, props.status === "completed" && STRUCTURED_ACTIONS.has(act())))
  const id = createMemo(() => find(data().rows, "Process id") ?? text(props.metadata.processID) ?? text(props.input.id))
  // kua_change: start - l'état lu au moteur passe avant celui écrit dans la carte, qui a pu changer depuis
  const suivi = suivreArriere(props, () => id())
  const status = createMemo(() => suivi.etat() ?? find(data().rows, "Status") ?? text(props.metadata.status))
  // kua_change: end
  const command = createMemo(() => find(data().rows, "Command") ?? text(props.input.command))
  const cwd = createMemo(() => find(data().rows, "Cwd") ?? text(props.input.cwd))
  const rows = createMemo(() =>
    [
      command() ? ["Command", command()!] : undefined,
      text(props.input.description) ? ["Description", text(props.input.description)!] : undefined,
      id() ? ["Process id", id()!] : undefined,
      status() ? ["Status", status()!] : undefined,
      cwd() ? ["Cwd", cwd()!] : undefined,
      !cwd() && text(props.input.workdir) ? ["Workdir", text(props.input.workdir)!] : undefined,
      ...ready(props.input),
      ...data().rows.filter((row) => !["Command", "Process id", "Status", "Cwd"].includes(row[0])),
    ].filter((item): item is [string, string] => !!item),
  )

  return (
    // kua_change: deux éléments, la carte puis sa ligne d'arrêt
    <>
    <BasicTool
      {...props}
      icon="terminal"
      trigger={{
        title: title(),
        subtitle: command() ?? text(props.input.description) ?? id(),
        args: [],
      }}
      defaultOpen={expanded(props.status, props.defaultOpen)}
      allowPendingToggle
    >
      <Show when={rows().length > 0 || data().output}>
        <div data-component="background-process-details">
          {/* kua_change: M12c-b1, M12c-2, what the engine tells the agent in English, in the user's language */}
          <For each={phrasesDeLAide(separe())}>
            {(cle) => (
              <div data-component="background-process-fields" data-kua="arriere-aide">
                <div data-slot="background-process-label">{texteKua(language.locale(), cle)}</div>
              </div>
            )}
          </For>
          <Show when={rows().length > 0}>
            <div data-component="background-process-fields">
              <For each={rows()}>
                {(row) => (
                  <div data-slot="background-process-field">
                    {/* kua_change */}
                    <span data-slot="background-process-label">{champ(row[0])}</span>
                    <span data-slot="background-process-value">{valeurArriere(language.locale(), row[0], row[1])}</span>
                  </div>
                )}
              </For>
            </div>
          </Show>
          <Show when={data().output}>
            {(value) => (
              <div data-component="tool-output" data-variant="preview" data-scrollable>
                <pre data-slot="background-process-output">{value()}</pre>
              </div>
            )}
          </Show>
        </div>
      </Show>
    </BasicTool>
    {/* kua_change: start - « Arrêter », visible même carte fermée */}
    <ArretArriere suivi={suivi} commande={command()} />
    </>
    // kua_change: end
  )
}

export function registerVscodeToolOverrides() {
  if (!registered.has("background_process")) {
    ToolRegistry.register({
      name: "background_process",
      render: BackgroundProcessTool,
    })
    registered.add("background_process")
  }

  for (const name of DEFAULT_OPEN_TOOLS) {
    if (registered.has(name)) continue
    const upstream = ToolRegistry.render(name)
    if (!upstream) continue

    ToolRegistry.register({
      name,
      render: (props) => <Dynamic component={upstream} {...props} defaultOpen={props.defaultOpen ?? true} />,
    })
    registered.add(name)
  }
}
