// kua_change: module de Kua (« les secrets d'un projet, masqués ») : le texte d'une conversation remis à une autre, qu'elle la
// cite avec « @ » (`kilocode/session/transcript.ts`) ou en soit l'annexe (`annexe-contexte.ts`).
//
// Une valeur que l'utilisateur a laissé voir une fois reste écrite dans la conversation où il l'a permis ; elle ne vaut pas
// pour une autre. L'ordre compte : chaque texte est masqué entier, puis mis en forme et coupé, puis rendu inerte. Une valeur
// coupée, ou dont un signe est protégé, ne se reconnaît plus. Essais : `test/kua/secrets-projet.test.ts`, `annexe.test.ts`.
import { Effect } from "effect"
import type { SessionV1 } from "@opencode-ai/core/v1/session"
import { RecallSearch } from "@/kilocode/session/recall-search"
import type { Session } from "@/session/session"
import { porteDeLImport } from "./secrets-projet"

/** Un outil sans ses arguments ni ses pièces jointes : ils ne se montrent pas, et une image serait longue à relire. */
function sansDetails(state: SessionV1.ToolState): SessionV1.ToolState {
  if (state.status === "pending") return { ...state, input: {}, raw: "" }
  if (state.status === "completed") return { ...state, input: {}, metadata: {}, attachments: undefined }
  return { ...state, input: {}, metadata: {} }
}

/** `dossiers` : ceux dont les secrets sont masqués. Le texte ne s'obtient que masqué : `rendre` le met en forme et le coupe. */
export const conversationMasquee = Effect.fn("KuaSecrets.conversationMasquee")(function* (
  dossiers: readonly string[],
  session: Session.Info,
  messages: readonly SessionV1.WithParts[],
) {
  const portes = yield* Effect.forEach([...new Set(dossiers)], porteDeLImport)
  const masquer = <P extends object>(une: P) => portes.reduce<P>((reste, porte) => porte(reste), une)
  const partie = (une: SessionV1.Part): SessionV1.Part[] => {
    if (une.type === "text") return [{ ...une, ...masquer({ text: une.text }) }]
    if (une.type === "tool") return [{ ...une, state: masquer(sansDetails(une.state)) }]
    return []
  }
  const masquee: Session.Info = { ...session, ...masquer({ title: session.title, directory: session.directory }) }
  const masques = messages.map((message) => ({ ...message, parts: message.parts.flatMap(partie) }))
  return {
    titre: masquee.title,
    texte: (rendre: (session: Session.Info, messages: SessionV1.WithParts[]) => string) =>
      RecallSearch.inert(rendre(masquee, masques)),
  }
})
