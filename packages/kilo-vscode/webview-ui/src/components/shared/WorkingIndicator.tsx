/**
 * WorkingIndicator component
 * Shows a spinner, status text, and elapsed time counter while the agent is active.
 * Matches the v1.0.25 working indicator UX.
 *
 * `SessionDock` decides when this renders (see `showsWorking`). Keeping the
 * decision in one place is what stops the dock from resizing when a turn starts
 * or ends.
 */

import { type Component, Show, createSignal, createEffect, createMemo, onCleanup } from "solid-js"
import { Spinner } from "@kilocode/kilo-ui/spinner"
import { Button } from "@kilocode/kilo-ui/button"
import { useSession } from "../../context/session"
import { useLanguage } from "../../context/language"
import { StatusText } from "./StatusText"
import { tracksElapsed } from "./working-indicator-utils"
import { active as activeTiming, running } from "../../context/session-timing"

interface WorkingIndicatorProps {
  onScrollToBottom?: () => void
}

export const WorkingIndicator: Component<WorkingIndicatorProps> = (props) => {
  const session = useSession()
  const language = useLanguage()
  // kua_change: compte à rebours et bouton rouge d'une nouvelle tentative retirés (N5b), et useVSCode avec eux

  const [elapsed, setElapsed] = createSignal(0)
  const goal = () => running(session.currentSession()?.goal, session.status(), session.closeReason())

  createEffect(() => {
    const timing = session.busyTiming()
    const status = session.status()

    if (!tracksElapsed(status, session.submitting(), timing, goal())) {
      setElapsed(0)
      return
    }

    setElapsed(Math.floor(activeTiming(timing, Date.now()) / 1000))

    // A paused turn (parked on a permission/question) has no running stretch to
    // tick — the counter holds its value until the family is cleared.
    if (timing.since === undefined) return

    const id = setInterval(() => {
      setElapsed(Math.floor(activeTiming(timing, Date.now()) / 1000))
    }, 1000)

    onCleanup(() => clearInterval(id))
  })

  // Memoized so an unchanged label never reaches `StatusText`: the status is
  // recomputed on every streamed part, and each pass through would otherwise
  // replay the swap animation.
  const statusText = createMemo(() => {
    const info = session.statusInfo()
    if (info.type === "retry") return language.t("session.status.retry") // kua_change: « Nouvelle tentative… », jamais le texte brut du fournisseur (N5b)
    if (info.type === "offline") return "" // kua_change: la carte de la panne A le dit dans le fil ; ici, le signe « en cours » seul (N6)
    return session.statusText() ?? language.t("ui.sessionTurn.status.thinking")
  })

  const formatElapsed = () => {
    const s = elapsed()
    if (s < 60) return `${s}s`
    const m = Math.floor(s / 60)
    const rem = s % 60
    return `${m}m ${rem}s`
  }

  // The counter's slot is reserved for exactly as long as the turn is timed, so a
  // state that never counts (a retry with no start time) keeps the row compact.
  const timing = () => tracksElapsed(session.status(), session.submitting(), session.busyTiming(), goal())

  return (
    <div class="working-indicator">
      <Button variant="ghost" size="small" class="working-indicator-scroll" onClick={() => props.onScrollToBottom?.()}>
        <Spinner />
        <StatusText text={statusText()} />
        {/* kua_change: compte à rebours d'une nouvelle tentative retiré (N5b) */}
        {/* Laid out for the whole turn and only faded until the first tick: mounting
            the counter a second in shifted the whole cluster sideways. */}
        <Show when={timing()}>
          <span class="working-elapsed" data-empty={elapsed() > 0 ? undefined : ""}>
            {formatElapsed()}
          </span>
        </Show>
        <span class="sr-only">{language.t("session.messages.scrollToBottom")}</span>
      </Button>
      {/* kua_change: bouton rouge d'annulation d'une nouvelle tentative retiré ; le composeur garde « Arrêter » (N5b) */}
    </div>
  )
}
