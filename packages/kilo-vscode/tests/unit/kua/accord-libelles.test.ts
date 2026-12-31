// La carte d'accord dit en clair ce que l'agent demande, jamais le nom technique de l'outil.
import { describe, expect, it } from "bun:test"
import { describePatterns } from "../../../webview-ui/src/components/chat/permission-dock-utils"
import { texteKua } from "../../../webview-ui/src/kua/textes"

const dire = (langue: "fr" | "en") => (cle: string) => texteKua(langue, cle) ?? cle

describe("kua accord, libellés", () => {
  for (const [langue, tache, conversation] of [
    ["fr", "Programmer une tâche répétée (chaque départ consomme ta limite) 0 9 * * *", "Lire une conversation d'un autre dossier /projet/copie"],
    ["en", "Schedule a repeating task (each run uses your limit) 0 9 * * *", "Read a conversation from another folder /projet/copie"],
  ] as const)
    it(`une tâche répétée et une ancienne conversation (${langue})`, () => {
      expect(describePatterns("cron_create", ["0 9 * * *"], dire(langue))).toEqual({ kind: "single", text: tache })
      expect(describePatterns("recall", ["/projet/copie"], dire(langue))).toEqual({ kind: "single", text: conversation })
    })
})
