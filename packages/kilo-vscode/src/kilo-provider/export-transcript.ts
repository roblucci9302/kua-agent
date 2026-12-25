import * as path from "path"
import * as vscode from "vscode"
import type { KiloClient, Message, Part, Session } from "@kilocode/sdk/v2/client"
import { fetchMessagePage } from "./message-page"
import { selectedLocale, t, translate } from "../services/i18n" // kua_change: l'export suit la langue de Kua

type Item = {
  info: Message
  parts: Part[]
}

export async function exportTranscript(
  client: KiloClient,
  input: {
    sessionID: string
    dir: string
  },
) {
  const [{ data: session }, page] = await Promise.all([
    client.session.get({ sessionID: input.sessionID, directory: input.dir }, { throwOnError: true }),
    fetchMessagePage(client, { sessionID: input.sessionID, workspaceDir: input.dir, limit: 0 }),
  ])
  const text = formatTranscript(session, page.items, selectedLocale(vscode)) // kua_change
  const uri = await vscode.window.showSaveDialog({
    defaultUri: vscode.Uri.file(path.join(input.dir, `session-${session.id.slice(0, 8)}.md`)),
    filters: { Markdown: ["md", "markdown"] },
    saveLabel: t("kua.export.bouton"), // kua_change
  })
  if (!uri) return false
  await vscode.workspace.fs.writeFile(uri, Buffer.from(text, "utf8"))
  return true
}

// kua_change: start - titres et dates du fichier dans la langue de Kua ; le format Markdown ne change pas
type Dire = (cle: string) => string

export function formatTranscript(session: Session, items: Item[], langue = "en"): string {
  const dire: Dire = (cle) => translate(langue, cle)
  // Kua parle français ou anglais : les dates suivent ses phrases, pas la langue du système.
  const date = (instant: number) => new Date(instant).toLocaleString(langue === "fr" ? "fr" : "en")
  // kua_change: end
  const head = [
    `# ${session.title}`,
    "",
    `**${dire("kua.export.identifiant")}** ${session.id}`, // kua_change
    `**${dire("kua.export.creee")}** ${date(session.time.created)}`, // kua_change
    `**${dire("kua.export.modifiee")}** ${date(session.time.updated)}`, // kua_change
    "",
    "---",
    "",
    "",
  ].join("\n")
  const body = items.map((item) => formatMessage(item, dire)) /* kua_change */.join("---\n\n")
  return `${head}${body}${items.length > 0 ? "---\n\n" : ""}`
}

// kua_change: start
function formatMessage(item: Item, dire: Dire): string {
  const head = `## ${dire(item.info.role === "user" ? "kua.export.utilisateur" : "kua.export.assistant")}\n\n`
  return `${head}${item.parts.map((part) => formatPart(part, dire)).join("")}`
  // kua_change: end
}

function formatPart(part: Part, dire: Dire): string {
  if (part.type === "text" && !part.synthetic) return `${part.text}\n\n`
  if (part.type === "tool") return `**${dire("kua.export.outil")} ${part.tool}**\n\n` // kua_change
  return ""
}
