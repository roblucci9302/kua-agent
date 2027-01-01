// kua_change: module de Kua, côté page : la conversation à côté (`/side`, `/btw`). Reconnaît la commande, décide ce qui
// part et ce qui reste dans la saisie. Aucun texte tapé n'est perdu : un échec l'ajoute à la suite de la saisie.
// L'extension : src/kua/annexe.ts. Essais : tests/unit/kua/annexe-ecran.test.ts.

const COMMANDE = /^\/(?:side|btw)(?=\s|$)\s*([\s\S]*)$/

/** La question d'un `/side` ou d'un `/btw` (vide pour la commande seule) ; rien pour tout autre texte. */
export const questionACote = (draft: string): string | undefined => COMMANDE.exec(draft)?.[1]

import type { FileAttachment } from "../types/messages/parts"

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
}

/** Ce que la saisie prête à ce module. */
export type Composeur = {
  /** La conversation affichée, si elle existe. */
  conversation: () => string | undefined
  pret: () => boolean
  modele: () => { providerID: string; modelID: string; variant?: string } | undefined
  /** Les images et les « @ » de la question. */
  pieces: (question: string) => Piece[]
  /** « @terminal » et les changements Git ; rien si l'un d'eux n'a pas pu être lu. */
  joindre: (question: string) => Promise<Piece[] | undefined>
  /** Vide le texte et les pièces parties. Les commentaires et les passages de code restent. */
  vider: () => void
  rendre: (conversation: string, texte: string, pieces: Piece[]) => void
  envoyer: (demande: DemandeACote) => void
  dire: (cle: string) => void
}

async function partir(sessionID: string, draft: string, text: string, composeur: Composeur): Promise<void> {
  const pieces = composeur.pieces(text)
  const modele = composeur.modele()
  // Vidé avant d'attendre : ce qui se tape pendant l'attente n'est pas effacé ensuite.
  composeur.vider()
  const jointes = await composeur.joindre(text)
  if (!jointes) {
    composeur.rendre(sessionID, draft, pieces)
    return composeur.dire("kua.annexe.envoi")
  }
  composeur.envoyer({ type: "kuaAnnexe", sessionID, text, draft, files: [...pieces, ...jointes], ...modele })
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
  composeur.rendre(echec.sessionID, echec.text, echec.files)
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
