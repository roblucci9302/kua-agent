/** @jsxImportSource solid-js */
import { Show } from "solid-js"
import { Icon } from "@kilocode/kilo-ui/icon"
import type { WorktreeState } from "../../src/types/messages"
import type { PRStatus } from "../../src/types/messages"
import { useLanguage } from "../../src/context/language" // kua_change
import { etatDemande } from "../../src/kua/demande-fusion" // kua_change

export function PROverview(props: { pr: PRStatus; worktree?: WorktreeState }) {
  const { t } = useLanguage() // kua_change
  return (
    // kua_change: les textes de cet écran sont traduits
    <div class="am-pr-panel-section">
      <Show when={props.worktree}>
        {(wt) => (
          <div class="am-pr-panel-row am-pr-row">
            <span class="am-pr-panel-label">{t("kua.fusion.branche")}</span>
            <span class="am-pr-panel-value am-pr-panel-branch am-pr-row">
              <span class="am-pr-branch-name">{wt().branch}</span>
              <Icon name="arrow-right" size="small" class="am-pr-branch-arrow" />
              <span class="am-pr-branch-name">{wt().parentBranch}</span>
            </span>
          </div>
        )}
      </Show>
      <div class="am-pr-panel-row am-pr-row">
        <span class="am-pr-panel-label">{t("kua.fusion.situation")}</span>
        <span class="am-pr-panel-value" data-pr-state={props.pr.state}>
          {t(etatDemande(props.pr.state))}
        </span>
      </div>
    </div>
  )
}
