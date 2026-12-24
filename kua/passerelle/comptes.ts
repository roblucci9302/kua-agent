// Qui est invité, qui est en train de se connecter, qui est connecté. En mémoire ici ; la base de l'hébergeur (M13)
// suivra la même interface. Chaque opération est atomique et tient en écritures conditionnelles, sans transaction.
// Jetons, codes et secrets de retour n'arrivent ici que par leur empreinte.
import type { Compte } from "./magasin.ts"

export type Invitation = { compte: string; essai: boolean }

/** Combien de liens on peut demander. Un envoi raté compte. */
export type Limites = {
  adresseParQuart: number
  adresseParJour: number
  totalParJour: number
  /** Tentatives qui attendent leur clic au même moment, toutes adresses réunies. */
  ouvertes: number
  /** Par adresse réseau, quand l'hébergeur la donne. */
  sourceParQuart: number
}
export type MotifRefus = "non_invitee" | "limite_adresse" | "limite_totale" | "limite_ouvertes" | "limite_source"

export type NouvelleTentative = {
  tentative: string
  adresse: string
  defi: string
  /** Empreinte du secret de retour. */
  retour: string
  source?: string
  instant: number
  echeance: number
  limites: Limites
}
/** `adresse` est celle de l'invitation : c'est à elle qu'on écrit, jamais à celle reçue. */
export type Ouverture = ({ ouverte: true; adresse: string } & Invitation) | { ouverte: false; motif: MotifRefus }
/** `ouverte` : elle attend encore son clic, et n'est pas échue. */
export type TentativeLue = { tentative: string; adresse: string; ouverte: boolean; etat?: string }
export type Echange = {
  tentative: string
  /** Condensé du vérificateur présenté. */
  defi: string
  /** Empreintes du code présenté, et du jeton à créer. */
  code: string
  jeton: string
  instant: number
  /** Fin du jeton. */
  echeance: number
}

export interface Comptes {
  /**
   * Invite, ou réinvite avec le même identifiant de compte : sinon le plafond du jour repartirait à zéro. La marque
   * « essai » ne change jamais, car elle permet d'entrer sans e-mail : `undefined` si l'adresse porte l'autre.
   */
  inviter(adresse: string, essai: boolean): Promise<Invitation | undefined>
  /** Ferme l'invitation, ses tentatives et ses jetons, ensemble. Rend le compte ; `undefined` si jamais invitée. */
  revoquer(adresse: string): Promise<string | undefined>
  /** Vérifie l'invitation et les limites, et enregistre. N'annule pas les précédentes : un tiers s'en servirait. */
  ouvrirTentative(nouvelle: NouvelleTentative): Promise<Ouverture>
  /**
   * Donne un nouveau secret de retour à la dernière tentative ouverte d'une invitation d'essai, et d'elle seule.
   * Rend l'adresse ; `undefined` sinon.
   */
  remplacerRetour(demande: { adresse: string; retour: string; instant: number }): Promise<string | undefined>
  /** Garde ce que le service de comptes demande de lui rendre au clic. */
  garderEtat(retour: string, etat: string): Promise<void>
  tentativeDuRetour(retour: string, instant: number): Promise<TentativeLue | undefined>
  /** Pose l'empreinte du code, une seule fois, si la tentative est ouverte : elle ne l'est plus après une révocation. */
  poserCode(demande: { retour: string; code: string; instant: number }): Promise<boolean>
  /** Succès : la tentative est servie, le jeton créé, le compte rendu. Échec : un de plus ; le cinquième la ferme. */
  echanger(echange: Echange): Promise<string | undefined>
  /** Rend le compte ; `undefined` si ce jeton n'était pas ouvert. */
  fermerJeton(jeton: string): Promise<string | undefined>
  compteDuJeton(jeton: string, instant: number): Promise<Compte | undefined>
}

type InvitationGardee = Invitation & { adresse: string; valable: boolean }
type Tentative = Omit<NouvelleTentative, "instant" | "limites"> & {
  compte: string
  essai: boolean
  statut: "ouverte" | "confirmee" | "servie" | "fermee"
  creation: number
  echecs: number
  etat?: string
  code?: string
}
type Jeton = { compte: string; echeance: number }

const QUART_MS = 15 * 60 * 1000
const JOUR_MS = 24 * 60 * 60 * 1000
const ECHECS_MAX = 5

/** La limite atteinte, ou `undefined`. Les tentatives d'un jour servent de compte, quel que soit leur sort. */
function limiteAtteinte(tentatives: Tentative[], nouvelle: NouvelleTentative): MotifRefus | undefined {
  const { adresse, source, instant, limites } = nouvelle
  const depuis = (duree: number) => tentatives.filter(({ creation }) => creation > instant - duree)
  const duQuart = depuis(QUART_MS)
  const duJour = depuis(JOUR_MS)
  const pour = (liste: Tentative[]) => liste.filter((tentative) => tentative.adresse === adresse).length
  if (pour(duQuart) >= limites.adresseParQuart || pour(duJour) >= limites.adresseParJour) return "limite_adresse"
  if (duJour.length >= limites.totalParJour) return "limite_totale"
  const parSource = duQuart.filter((tentative) => source !== undefined && tentative.source === source)
  if (parSource.length >= limites.sourceParQuart) return "limite_source"
  const ouvertes = tentatives.filter(({ statut, echeance }) => statut === "ouverte" && echeance > instant)
  return ouvertes.length >= limites.ouvertes ? "limite_ouvertes" : undefined
}

/** Atomique parce que rien n'attend entre une lecture et l'écriture qui en dépend. */
export function creerComptesMemoire(): Comptes {
  const invitations = new Map<string, InvitationGardee>()
  const tentatives = new Map<string, Tentative>()
  const jetons = new Map<string, Jeton>()

  const duRetour = (retour: string) => [...tentatives.values()].find((tentative) => tentative.retour === retour)
  const attendClic = ({ statut, echeance }: Tentative, instant: number) => statut === "ouverte" && echeance > instant
  /** Une tentative échue sert encore aux limites : elle est gardée un jour. */
  const purger = (instant: number) => {
    for (const [cle, { creation }] of tentatives) if (creation <= instant - JOUR_MS) tentatives.delete(cle)
    for (const [cle, { echeance }] of jetons) if (echeance <= instant) jetons.delete(cle)
  }

  return {
    inviter: async (adresse, essai) => {
      const connue = invitations.get(adresse)
      if (connue && connue.essai !== essai) return undefined
      const compte = connue?.compte ?? crypto.randomUUID()
      invitations.set(adresse, { adresse, compte, essai, valable: true })
      return { compte, essai }
    },
    revoquer: async (adresse) => {
      const invitation = invitations.get(adresse)
      if (!invitation) return undefined
      invitation.valable = false
      for (const tentative of tentatives.values()) if (tentative.adresse === adresse) tentative.statut = "fermee"
      for (const [cle, { compte }] of jetons) if (compte === invitation.compte) jetons.delete(cle)
      return invitation.compte
    },
    ouvrirTentative: async (nouvelle) => {
      purger(nouvelle.instant)
      const invitation = invitations.get(nouvelle.adresse)
      if (!invitation?.valable) return { ouverte: false, motif: "non_invitee" }
      const motif = limiteAtteinte([...tentatives.values()], nouvelle)
      if (motif) return { ouverte: false, motif }
      const { adresse, compte, essai } = invitation
      const { instant, limites: _limites, ...recue } = nouvelle
      tentatives.set(nouvelle.tentative, { ...recue, compte, essai, statut: "ouverte", creation: instant, echecs: 0 })
      return { ouverte: true, adresse, compte, essai }
    },
    remplacerRetour: async ({ adresse, retour, instant }) => {
      const convient = (tentative: Tentative) =>
        tentative.essai && tentative.adresse === adresse && attendClic(tentative, instant)
      const derniere = [...tentatives.values()].findLast(convient)
      if (!derniere) return undefined
      derniere.retour = retour
      return derniere.adresse
    },
    garderEtat: async (retour, etat) => {
      const tentative = duRetour(retour)
      if (tentative) tentative.etat = etat
    },
    tentativeDuRetour: async (retour, instant) => {
      const trouvee = duRetour(retour)
      if (!trouvee) return undefined
      const { tentative, adresse, etat } = trouvee
      return { tentative, adresse, ouverte: attendClic(trouvee, instant), ...(etat === undefined ? {} : { etat }) }
    },
    poserCode: async ({ retour, code, instant }) => {
      const tentative = duRetour(retour)
      if (!tentative || !attendClic(tentative, instant)) return false
      tentative.statut = "confirmee"
      tentative.code = code
      return true
    },
    echanger: async ({ tentative, defi, code, jeton, instant, echeance }) => {
      const visee = tentatives.get(tentative)
      if (!visee) return undefined
      const valable = visee.statut === "confirmee" && visee.echeance > instant
      if (!valable || visee.defi !== defi || visee.code !== code) {
        visee.echecs += 1
        if (visee.echecs >= ECHECS_MAX) visee.statut = "fermee"
        return undefined
      }
      visee.statut = "servie"
      jetons.set(jeton, { compte: visee.compte, echeance })
      return visee.compte
    },
    fermerJeton: async (jeton) => {
      const compte = jetons.get(jeton)?.compte
      jetons.delete(jeton)
      return compte
    },
    compteDuJeton: async (jeton, instant) => {
      const garde = jetons.get(jeton)
      return garde && garde.echeance > instant ? { id: garde.compte, revoque: false } : undefined
    },
  }
}
