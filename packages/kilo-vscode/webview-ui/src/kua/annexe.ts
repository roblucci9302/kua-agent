// kua_change: module de Kua, côté page : la conversation à côté (`/side`, `/btw`). Reconnaît la commande, décide ce qui
// part et ce qui reste dans la saisie. Aucun texte tapé n'est perdu : un échec l'ajoute à la suite de la saisie.
// L'extension : src/kua/annexe.ts. Essais : tests/unit/kua/annexe-ecran.test.ts.

const COMMANDE = /^\/(?:side|btw)(?=\s|$)\s*([\s\S]*)$/

/** La question d'un `/side` ou d'un `/btw` (vide pour la commande seule) ; rien pour tout autre texte. */
export const questionACote = (draft: string): string | undefined => COMMANDE.exec(draft)?.[1]

import type { FileAttachment } from "../types/messages/parts"
import type {
  AppendChatBoxMessage,
  AppendChatContextMessage,
  AppendReviewCommentsMessage,
  ExtensionMessage,
} from "../types/messages/extension-messages"
import { texteKua } from "./textes"

export type Ajout = AppendChatBoxMessage | AppendChatContextMessage | AppendReviewCommentsMessage

export type RenvoiACote = { type: "kuaAnnexeRenvoyer"; sessionID: string; ajout: Ajout }

export const demandeDeRenvoi = (principale: string, ajout: Ajout): RenvoiACote => ({
  type: "kuaAnnexeRenvoyer",
  sessionID: principale,
  ajout: { ...ajout, sessionID: principale },
})

/** Ce qu'un message ajoute à une saisie. Rien n'est envoyé : une tâche du terminal s'écrit, des notes restent. */
function ajoutDe(message: ExtensionMessage): Ajout | undefined {
  if (message.type === "appendChatBoxMessage" || message.type === "triggerTask")
    return { type: "appendChatBoxMessage", text: message.text }
  if (message.type === "appendChatContext") return { type: message.type, context: message.context }
  if (message.type === "appendReviewComments")
    return { type: message.type, comments: message.comments, autoSend: false }
  return undefined
}

/**
 * La règle de tout ajout : celui qui vise une annexe (la sienne, ou celle que la vue montre) va à sa principale. Rien si
 * le message n'ajoute rien ou vise une conversation ordinaire : il reste là où il arrive.
 */
export function versLaPrincipale(
  message: ExtensionMessage,
  sessions: readonly { id: string; annexeDe?: string }[],
  affichee: string | undefined,
): RenvoiACote | undefined {
  const ajout = ajoutDe(message)
  // « Citer » est un geste fait dans l'annexe pour y poser la suite : il reste dans sa saisie.
  if (!ajout || ("ici" in message && message.ici)) return undefined
  const vise = "sessionID" in message && typeof message.sessionID === "string" ? message.sessionID : affichee
  const principale = annexeAffichee(sessions, vise)
  return principale ? demandeDeRenvoi(principale, ajout) : undefined
}

/** Ce que l'annexe dit après un ajout ; sans titre, il n'a pas eu lieu, et `absente` dit pourquoi. */
export function ajoutDit(langue: string, titre: string | undefined, absente?: boolean): string {
  if (titre === undefined) return texteKua(langue, `kua.annexe.${absente ? "ajoutRate" : "ajoutPanne"}`) ?? ""
  return (texteKua(langue, "kua.annexe.ajoute") ?? "").replace("{{titre}}", () => titre)
}

/** Le texte d'une réponse finie, celle qui porte le bouton de copie ; rien pendant qu'elle s'écrit. */
export function texteDeLaReponse(
  parts: readonly { id: string; type: string; text?: string }[],
  copie: string | undefined,
): string | undefined {
  return parts.find((part) => part.id === copie && part.type === "text")?.text?.trim()
}

/** Le signe d'une annexe dans l'historique ; `principale` seulement si elle est dans la liste. */
export function signeACote<S extends { id: string }>(
  langue: string,
  sessions: readonly S[],
  annexeDe: string,
  nommer: (session: S) => string,
): { texte: string; principale?: string } {
  const trouvee = sessions.find((session) => session.id === annexeDe)
  if (!trouvee) return { texte: texteKua(langue, "kua.annexe.signe.autre") ?? "" }
  const nom = nommer(trouvee)
  return { texte: (texteKua(langue, "kua.annexe.signe") ?? "").replace("{{titre}}", () => nom), principale: annexeDe }
}

export type Piece = FileAttachment

/** La principale nommée par la conversation affichée ; rien si elle n'est pas une annexe. */
export const annexeAffichee = (sessions: readonly { id: string; annexeDe?: string }[], id: string | undefined) =>
  sessions.find((session) => session.id === id)?.annexeDe

export type DemandeACote = {
  type: "kuaAnnexe"
  sessionID: string
  text: string
  /** Ce qui avait été tapé, commande comprise : rendu tel quel si rien n'est créé. */
  draft: string
  /** La clé du brouillon de départ, prise à l'envoi. */
  cle: string
  files: Piece[]
  providerID?: string
  modelID?: string
  variant?: string
}

export type EchecACote = {
  type: "kuaAnnexeEchec"
  sessionID: string
  raison: "ressource" | "creation" | "envoi"
  text: string
  files: Piece[]
  cle?: string
}

/** Ce que la saisie prête à ce module. */
export type Composeur = {
  /** La conversation affichée, si elle existe. */
  conversation: () => string | undefined
  /** La clé du brouillon affiché. */
  cle: () => string
  pret: () => boolean
  modele: () => { providerID: string; modelID: string; variant?: string } | undefined
  /** Les images et les « @ » de la question. */
  pieces: (question: string) => Piece[]
  /** « @terminal » et les changements Git ; rien si l'un d'eux n'a pas pu être lu. */
  joindre: (question: string) => Promise<Piece[] | undefined>
  /** Vide le texte et les pièces parties. Les commentaires et les passages de code restent. */
  vider: () => void
  rendre: (conversation: string, texte: string, pieces: Piece[], cle?: string) => void
  envoyer: (demande: DemandeACote) => void
  dire: (cle: string) => void
}

async function partir(sessionID: string, draft: string, text: string, composeur: Composeur): Promise<void> {
  const pieces = composeur.pieces(text)
  const modele = composeur.modele()
  // Pris avant d'attendre : la fenêtre « Agents » peut changer de copie entre-temps.
  const cle = composeur.cle()
  // Vidé avant d'attendre : ce qui se tape pendant l'attente n'est pas effacé ensuite.
  composeur.vider()
  const jointes = await composeur.joindre(text)
  if (!jointes) {
    composeur.rendre(sessionID, draft, pieces, cle)
    return composeur.dire("kua.annexe.envoi")
  }
  composeur.envoyer({ type: "kuaAnnexe", sessionID, text, draft, cle, files: [...pieces, ...jointes], ...modele })
}

/** Prend `/side` en charge. Rien si le texte n'en est pas un : l'envoi ordinaire continue. */
export function aCote(draft: string, composeur: Composeur): Promise<void> | undefined {
  const question = questionACote(draft)
  if (question === undefined) return undefined
  const sessionID = composeur.conversation()
  if (!sessionID) {
    composeur.dire("kua.annexe.sansConversation")
    return Promise.resolve()
  }
  if (!composeur.pret()) return Promise.resolve()
  return partir(sessionID, draft, question, composeur)
}

export function echecRecu(echec: EchecACote, composeur: Pick<Composeur, "rendre" | "dire">): void {
  composeur.rendre(echec.sessionID, echec.text, echec.files, echec.cle)
  composeur.dire(`kua.annexe.${echec.raison}`)
}

/** La principale d'une conversation : la sienne si c'est une annexe, sinon elle-même. */
export const principaleAffichee = (sessions: readonly { id: string; annexeDe?: string }[], id: string): string =>
  sessions.find((session) => session.id === id)?.annexeDe ?? id

/** Les onglets d'un panneau neuf sans son onglet vide ; rien s'il n'y a rien à retirer. */
export function sansOngletVide(
  etat: { ids: string[]; active?: string },
  vide: (id: string) => boolean,
): { ids: string[]; active: string } | undefined {
  const ids = etat.ids.filter((id) => !vide(id))
  if (ids.length === 0 || ids.length === etat.ids.length) return undefined
  return { ids, active: etat.active && ids.includes(etat.active) ? etat.active : ids[0]! }
}
