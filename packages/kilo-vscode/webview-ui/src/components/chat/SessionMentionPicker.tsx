/** @jsxImportSource solid-js */

import { onMount } from "solid-js"
import { Icon } from "@kilocode/kilo-ui/icon"
import { List } from "@kilocode/kilo-ui/list"
import { filterSessions } from "../../hooks/file-mention-utils"
import type { SessionSearchItem } from "../../types/messages"
import { formatRelativeDate } from "../../utils/date"
import { useLanguage } from "../../context/language" // kua_change
import { texteKua } from "../../kua/textes" // kua_change
import { titreSession } from "../../kua/titre" // kua_change: titre par défaut traduit

interface Props {
  sessions: SessionSearchItem[]
  onSelect: (session: SessionSearchItem) => void
  onClose: () => void
}

/**
 * Inline past-chat picker for @-mentions, mirroring the Agent Manager sidebar
 * search: a search field over a directory-scoped session list, fuzzy-filtered
 * client-side by the kilo-ui List component (same mechanism).
 */
export function SessionMentionPicker(props: Props) {
  const language = useLanguage() // kua_change
  let root: HTMLDivElement | undefined

  onMount(() => {
    // The List's own autofocus does not reliably win against the textarea
    // keeping focus in the webview; focus the search field explicitly, same
    // as the Agent Manager sidebar search does.
    queueMicrotask(() => root?.querySelector("input")?.focus({ preventScroll: true }))
  })

  return (
    <div
      ref={root}
      class="session-mention-picker"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault()
          e.stopPropagation()
          props.onClose()
        }
      }}
    >
      <List<SessionSearchItem>
        items={(query) => filterSessions(props.sessions, query, language.t("command.session.new"))} // kua_change
        key={(item) => item.id}
        skipFilter={() => true}
        search={{ placeholder: texteKua(language.locale(), "kua.mentions.chercherConversation"), autofocus: true }} // kua_change
        onSelect={(item) => {
          if (item) props.onSelect(item)
        }}
      >
        {(item) => (
          <span class="session-mention-item">
            <Icon name="history" class="file-mention-icon" />
            {/* kua_change: titre par défaut traduit */}
            <span class="session-mention-title">{titreSession(item.title, language.t("command.session.new"))}</span>
            {item.worktreeName && <span class="session-mention-worktree">{item.worktreeName}</span>}
            <span class="session-mention-time">{formatRelativeDate(new Date(item.updated).toISOString())}</span>
          </span>
        )}
      </List>
    </div>
  )
}
