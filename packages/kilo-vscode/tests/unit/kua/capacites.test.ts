// kua_change: essais de Kua (capacités face à Cursor, deuxième série) : la jauge du contexte et les cartes des
// commandes en arrière-plan, que Kilo écrivait en dur en anglais, parlent la langue de Kua.
import { describe, expect, it } from "bun:test"
import * as fs from "node:fs"
import * as path from "node:path"
import { texteKua } from "../../../webview-ui/src/kua/textes"

const racine = path.resolve(import.meta.dir, "../../..")
const lire = (fichier: string) => fs.readFileSync(path.join(racine, "webview-ui/src/components/chat", fichier), "utf8")

const CLES = [
  "kua.contexte.utilises",
  "kua.contexte.reserves",
  "kua.contexte.libres",
  "kua.contexte.part",
  "kua.contexte.jetons",
  "kua.contexte.frise",
  ...["start", "list", "status", "logs", "stop", "restart", "autre"].map((action) => `kua.arriere.${action}`),
  ...["Command", "Description", "Process id", "Status", "Cwd", "Workdir", "Ports", "Last output", "PID"].map(
    (champ) => `kua.arriere.champ.${champ}`,
  ),
]

const source = (fichier: string) => fs.readFileSync(path.join(racine, "webview-ui/src", fichier), "utf8")

describe("kua jauge et compactage à l'écran", () => {
  it("le déclencheur de l'info-bulle prend la place de la barre, qui sinon a une largeur nulle", () => {
    expect(source("styles/task-header.css")).toMatch(
      /\.context-progress > \[data-component="tooltip-trigger"\] \{[^}]*flex: 1;/,
    )
  })

  it("le message de compactage montre le repère « Conversation compactée »", () => {
    expect(source("components/chat/VscodeUserMessage.tsx")).toContain('createMemo(() => props.parts.find((part) => part.type === "compaction"))')
    expect(texteKua("fr", "ui.messagePart.compaction")).toBe("Conversation compactée")
  })
})

describe("kua textes du contexte et de l'arrière-plan", () => {
  it("chaque texte existe en français et en anglais", () => {
    expect(CLES.filter((cle) => !texteKua("fr", cle) || !texteKua("en", cle))).toEqual([])
    expect(texteKua("fr", "kua.contexte.utilises")).toBe("{{used}} jetons utilisés sur {{limit}}")
    expect(texteKua("fr", "kua.arriere.logs")).toBe("Sortie de la commande en arrière-plan")
    expect(texteKua("en", "kua.arriere.logs")).toBe("View background logs")
  })

  it("la jauge n'écrit plus d'anglais en dur", () => {
    for (const fichier of ["ContextProgress.tsx", "TaskHeader.tsx"]) {
      expect(lire(fichier)).not.toMatch(/tokens used|reserved for output|\} available`|of context\)|"Toggle timeline"/)
    }
  })

  it("les cartes d'arrière-plan n'écrivent plus leurs titres en dur", () => {
    expect(lire("VscodeToolOverrides.tsx")).not.toMatch(/"(Start|List|Check|View|Stop|Restart) (background|process)/)
    expect(lire("VscodeToolOverrides.tsx")).toContain("kua.arriere.")
  })
})
