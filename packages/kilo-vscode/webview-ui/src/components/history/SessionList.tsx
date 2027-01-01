/**
 * SessionList component
 * Displays all sessions grouped by date, with context menu for rename/delete.
 * Uses kilo-ui List component for keyboard navigation and accessibility.
 * Header/back button are owned by the parent HistoryView.
 */

import { Component, Show, createMemo, createSignal, onCleanup, onMount, type Accessor, type JSX } from "solid-js"
import { List } from "@kilocode/kilo-ui/list"
import { ContextMenu } from "@kilocode/kilo-ui/context-menu"
import { Dialog } from "@kilocode/kilo-ui/dialog"
import { Button } from "@kilocode/kilo-ui/button"
import { IconButton } from "@kilocode/kilo-ui/icon-button"
import { useDialog } from "@kilocode/kilo-ui/context/dialog"
import { useSession } from "../../context/session"
import { useLanguage } from "../../context/language"
import { useVSCode } from "../../context/vscode" // kua_change: la recherche dans le contenu
import { titreSession } from "../../kua/titre" // kua_change: titre par défaut traduit
import { chercherParTitre } from "../../kua/recherche" // kua_change: recherche sur le titre affiché
// kua_change: start - la recherche dans le contenu des conversations
import { SANS_CONTENU, ajouterContenu, creerRecherche, type Ligne } from "../../kua/recherche-contenu"
import { texteKua } from "../../kua/textes"
// kua_change: end
import { signeACote } from "../../kua/annexe" // kua_change
import { showToast } from "@kilocode/kilo-ui/toast" // kua_change
import { formatRelativeDate } from "../../utils/date"
import type { SessionInfo } from "../../types/messages"
import { SessionRenameEditor } from "../shared/SessionRenameEditor"

const DATE_GROUP_KEYS = ["time.today", "time.yesterday", "time.thisWeek", "time.thisMonth", "time.older"] as const

function dateGroupKey(iso: string): (typeof DATE_GROUP_KEYS)[number] {
  const now = new Date()
  const then = new Date(iso)

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const yesterday = new Date(today.getTime() - 86400000)
  const weekAgo = new Date(today.getTime() - 7 * 86400000)
  const monthAgo = new Date(today.getTime() - 30 * 86400000)

  if (then >= today) return DATE_GROUP_KEYS[0]
  if (then >= yesterday) return DATE_GROUP_KEYS[1]
  if (then >= weekAgo) return DATE_GROUP_KEYS[2]
  if (then >= monthAgo) return DATE_GROUP_KEYS[3]
  return DATE_GROUP_KEYS[4]
}

interface SessionListProps {
  onSelectSession: (id: string) => void
  sessionIds?: Accessor<ReadonlySet<string> | undefined>
  /** Extra per-row actions rendered after rename/delete (e.g. Agent Manager menus). */
  rowActions?: (session: SessionInfo) => JSX.Element
}

const SessionList: Component<SessionListProps> = (props) => {
  const session = useSession()
  const language = useLanguage()
  const dialog = useDialog()

  const [renamingId, setRenamingId] = createSignal<string | null>(null)
  const [pendingRenameId, setPendingRenameId] = createSignal<string | null>(null)
  const [notice, setNotice] = createSignal("")
  let seq = 0

  // kua_change: start - sous les titres, les conversations trouvées par leur contenu
  const vscode = useVSCode()
  const [contenu, setContenu] = createSignal(SANS_CONTENU)
  const recherche = creerRecherche(
    (message) => vscode.postMessage(message),
    setContenu,
    (id) => props.onSelectSession(id),
  )
  onCleanup(vscode.onMessage(recherche.recevoir))
  onCleanup(recherche.fermer)
  const rubrique = () =>
    texteKua(language.locale(), contenu().partiel ? "kua.recherche.contenu.partiel" : "kua.recherche.contenu") ?? ""
  const chargee = (id: string) => session.sessions().some((item) => item.id === id)
  // kua_change: end

  // kua_change: start - une conversation à côté porte le nom de sa principale et sait l'ouvrir
  const signe = (principale: string) => signeACote(language.locale(), session.sessions(), principale, name)
  onCleanup(
    vscode.onMessage((message) => {
      if (message.type !== "kuaAnnexeAbsente") return
      showToast({ variant: "error", title: texteKua(language.locale(), "kua.annexe.absente") ?? "" })
    }),
  )
  // kua_change: end

  const items = createMemo(() => {
    const ids = props.sessionIds?.()
    if (!ids) return session.sessions()
    return session.sessions().filter((item) => ids.has(item.id))
  })

  onMount(() => {
    console.log("[Kilo New] SessionList mounted, loading sessions")
    session.loadSessions()
  })

  const currentSession = (): SessionInfo | undefined => {
    const id = session.currentSessionID()
    return items().find((s) => s.id === id)
  }

  function startRename(s: SessionInfo) {
    setRenamingId(s.id)
  }

  function saveRename(title: string) {
    const id = renamingId()
    if (!id) return
    const existing = session.sessions().find((s) => s.id === id)
    if (!existing || title !== (existing.title || "")) session.renameSession(id, title)
    setRenamingId(null)
  }

  function cancelRename() {
    setRenamingId(null)
  }

  function name(s: SessionInfo) {
    return titreSession(s.title, language.t("command.session.new")) || language.t("session.untitled") // kua_change
  }

  function label(action: string, s: SessionInfo) {
    return `${action}: ${name(s)}`
  }

  function announce(s: SessionInfo | undefined) {
    const id = ++seq
    setNotice("")
    if (!s) return
    queueMicrotask(() => {
      if (id !== seq) return
      const current = session.currentSessionID() === s.id ? `. ${language.t("session.current")}` : ""
      setNotice(`${name(s)}${current}`)
    })
  }

  function confirmDelete(s: SessionInfo, restore?: HTMLElement) {
    dialog.show(
      () => (
        <Dialog title={language.t("session.delete.title")} fit>
          <div class="dialog-confirm-body">
            <span>{language.t("session.delete.confirm", { name: name(s) })}</span>
            <div class="dialog-confirm-actions">
              <Button variant="ghost" size="large" onClick={() => dialog.close()}>
                {language.t("common.cancel")}
              </Button>
              <Button
                variant="primary"
                size="large"
                onClick={() => {
                  session.deleteSession(s.id)
                  dialog.close()
                }}
              >
                {language.t("session.delete.button")}
              </Button>
            </div>
          </div>
        </Dialog>
      ),
      () => {
        queueMicrotask(() => {
          if (restore?.isConnected) restore.focus()
        })
      },
    )
  }

  function wrapItem(item: Ligne, node: JSX.Element): JSX.Element {
    // kua_change: une conversation pas encore chargée ne se renomme ni ne se supprime ; `onSelect` la charge pour l'ouvrir
    if (item.extrait !== undefined && !chargee(item.id)) return <div class="session-row">{node}</div>
    return (
      <ContextMenu>
        <ContextMenu.Trigger as="div" class="session-row">
          <Show
            when={renamingId() === item.id}
            fallback={
              <>
                {node}
                <IconButton
                  data-slot="session-row-action"
                  icon="edit"
                  size="small"
                  variant="ghost"
                  aria-label={label(language.t("common.rename"), item)}
                  onClick={() => startRename(item)}
                />
                <IconButton
                  data-slot="session-row-action"
                  icon="trash"
                  size="small"
                  variant="ghost"
                  aria-label={label(language.t("session.delete.title"), item)}
                  onClick={(event) => confirmDelete(item, event.currentTarget)}
                />
                <Show when={props.rowActions}>{props.rowActions?.(item)}</Show>
              </>
            }
          >
            <div data-slot="session-row-editor">
              <SessionRenameEditor title={item.title || ""} fill onSave={saveRename} onCancel={cancelRename} />
            </div>
          </Show>
        </ContextMenu.Trigger>
        <ContextMenu.Portal>
          <ContextMenu.Content
            class="session-list-menu"
            onCloseAutoFocus={(event) => {
              if (pendingRenameId() !== item.id) return
              event.preventDefault()
              setPendingRenameId(null)
              startRename(item)
            }}
          >
            <ContextMenu.Item onSelect={() => setPendingRenameId(item.id)}>
              <ContextMenu.ItemLabel>{language.t("common.rename")}</ContextMenu.ItemLabel>
            </ContextMenu.Item>
            <ContextMenu.Item onSelect={() => session.exportSessionTranscript(item.id)}>
              <ContextMenu.ItemLabel>{language.t("command.session.export")}</ContextMenu.ItemLabel>
            </ContextMenu.Item>
            {/* kua_change: absent si la principale n'est pas dans la liste */}
            <Show when={item.annexeDe && signe(item.annexeDe).principale}>
              {(principale) => (
                <ContextMenu.Item
                  onSelect={() => vscode.postMessage({ type: "kuaAnnexePrincipale", sessionID: principale() })}
                >
                  <ContextMenu.ItemLabel>{texteKua(language.locale(), "kua.annexe.principale")}</ContextMenu.ItemLabel>
                </ContextMenu.Item>
              )}
            </Show>
            <ContextMenu.Separator />
            <ContextMenu.Item onSelect={() => confirmDelete(item)}>
              <ContextMenu.ItemLabel>{language.t("common.delete")}</ContextMenu.ItemLabel>
            </ContextMenu.Item>
          </ContextMenu.Content>
        </ContextMenu.Portal>
      </ContextMenu>
    )
  }

  return (
    <div class="session-list">
      <List<Ligne>
        // kua_change: la recherche porte sur le titre affiché, puis sur le contenu ; la liste filtre donc elle-même
        items={(query) =>
          ajouterContenu(
            chercherParTitre(items(), query, name),
            contenu().resultats,
            session.sessions(),
            props.sessionIds?.(),
          )
        }
        onFilter={recherche.chercher} // kua_change
        skipFilter={() => true}
        key={(s) => s.id}
        current={currentSession()}
        onMove={announce}
        onSelect={(s) => {
          if (s && renamingId() !== s.id) {
            // kua_change: le gestionnaire d'agents n'ouvre qu'une conversation chargée
            if (s.extrait !== undefined && !chargee(s.id)) return recherche.ouvrir(s.id)
            props.onSelectSession(s.id)
          }
        }}
        search={{ placeholder: language.t("session.search.placeholder"), autofocus: true }}
        keepActive // kua_change: les résultats qui arrivent ne déplacent pas la ligne choisie
        // kua_change: « aucune conversation » attend la fin de la recherche dans le contenu
        emptyMessage={
          contenu().cherche ? texteKua(language.locale(), "kua.recherche.encours") : language.t("session.empty")
        }
        // kua_change: les conversations trouvées par leur contenu ont leur rubrique, la dernière
        groupBy={(s) => (s.extrait === undefined ? language.t(dateGroupKey(s.updatedAt)) : rubrique())}
        sortGroupsBy={(a, b) => {
          const rank = Object.fromEntries(DATE_GROUP_KEYS.map((k, i) => [language.t(k), i]))
          rank[rubrique()] = DATE_GROUP_KEYS.length // kua_change
          return (rank[a.category] ?? 99) - (rank[b.category] ?? 99)
        }}
        itemWrapper={wrapItem}
      >
        {(s) => (
          <>
            <span data-slot="list-item-title" dir="auto">
              {name(s)}
            </span>
            {/* kua_change: l'extrait, rendu comme du texte, à la place de la date */}
            <Show
              when={s.extrait}
              fallback={
                <Show when={s.updatedAt}>
                  <span data-slot="list-item-description">{formatRelativeDate(s.updatedAt)}</span>
                </Show>
              }
            >
              <span data-slot="session-row-excerpt" dir="auto">
                {s.extrait}
              </span>
            </Show>
            {/* kua_change: le signe d'une conversation à côté */}
            <Show when={s.annexeDe}>
              {(principale) => (
                <span data-slot="list-item-description" data-kua-annexe-de={principale()} dir="auto">
                  {signe(principale()).texte}
                </span>
              )}
            </Show>
            <Show when={session.currentSessionID() === s.id}>
              <span class="sr-only">{language.t("session.current")}</span>
            </Show>
          </>
        )}
      </List>
      <Show when={props.sessionIds?.() === undefined && session.sessionsHasMore()}>
        <div class="session-list-load-more">
          <Button
            variant="ghost"
            size="small"
            disabled={session.sessionsLoadingMore()}
            onClick={() => session.loadMoreSessions()}
          >
            {language.t("common.loadMore") ?? "Load more"}
          </Button>
        </div>
      </Show>
      <div data-slot="session-list-status" class="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {notice()}
      </div>
    </div>
  )
}

export default SessionList
