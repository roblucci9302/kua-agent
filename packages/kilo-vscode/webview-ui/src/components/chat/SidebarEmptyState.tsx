import { type Component, Show } from "solid-js"
import { Spinner } from "@kilocode/kilo-ui/spinner"
import { useWorkStyle } from "../../context/work-style"
import { useLanguage } from "../../context/language"
import { WorkStylePicker } from "../shared/WorkStylePicker"
import { KiloLogo, WelcomeEmptyState } from "./WelcomeEmptyState"
import { accueil } from "../../kua/accueil" // kua_change
import { WorkspaceScopeHint } from "./WorkspaceScopeHint"

interface SidebarEmptyStateProps {
  onSelectSession?: (id: string) => void
  onShowHistory?: () => void
}

export const SidebarEmptyState: Component<SidebarEmptyStateProps> = (props) => {
  const work = useWorkStyle()
  const language = useLanguage()
  // kua_change: l'accueil n'attend pas le moteur, seul le choix du style l'attend (« lancement rapide »)
  const vue = () =>
    accueil({ loading: work.loading(), pending: work.pending?.() ?? false, onboarding: work.shouldShowOnboarding() })

  return (
    <Show
      when={vue() !== "attente"} // kua_change
      fallback={
        <div class="message-list-loading" role="status">
          <Spinner />
          <span>{language.t("session.messages.initializing")}</span>
        </div>
      }
    >
      <Show
        when={vue() !== "accueil"} // kua_change
        fallback={<WelcomeEmptyState onSelectSession={props.onSelectSession} onShowHistory={props.onShowHistory} />}
      >
        <div class="message-list-empty work-style-empty">
          <KiloLogo />
          <h1 class="work-style-welcome">{language.t("workStyle.onboarding.welcome")}</h1>
          <WorkspaceScopeHint />
          {/* kua_change: jamais le choix avant de savoir s'il est dû */}
          <Show when={vue() === "choix"}>
            <WorkStylePicker />
          </Show>
        </div>
      </Show>
    </Show>
  )
}
