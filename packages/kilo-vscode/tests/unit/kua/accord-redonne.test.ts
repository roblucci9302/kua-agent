// kua_change: fichier propre à Kua (M12a) : la même demande d'accord, redonnée par l'extension.
// L'extension redonne les demandes en attente à chaque chargement de conversation. La carte est recréée pour tout objet
// nouveau (`ChatView.tsx`, `Show … keyed`) : un clic commencé à cet instant était perdu (vu à l'écran, run 51715953003).
import { describe, expect, it } from "bun:test"
import { upsertPermission } from "../../../webview-ui/src/context/permission-queue"
import type { PermissionRequest } from "../../../webview-ui/src/types/messages"

const demande = (commande: string): PermissionRequest => ({
  id: "accord-1",
  sessionID: "session-1",
  toolName: "bash",
  patterns: [commande],
  always: [],
  args: { command: commande },
  message: "Permission required: bash",
  tool: { messageID: "message-1", callID: "appel-1" },
})

describe("kua accord : la même demande redonnée", () => {
  it("ne change rien : la carte à l'écran reste la même", () => {
    const liste = [demande("ls")]
    expect(upsertPermission(liste, structuredClone(liste[0]!))).toBe(liste)
  })

  it("redonnée avec un autre contenu, remplace la carte : on n'accorde jamais autre chose que ce qui est montré", () => {
    const liste = [demande("ls")]
    const autre = demande("rm -rf .")
    const rendue = upsertPermission(liste, autre)
    expect(rendue).not.toBe(liste)
    expect(rendue).toEqual([autre])
  })
})
