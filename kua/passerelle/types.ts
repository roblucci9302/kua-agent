// Vocabulaire commun de la passerelle.

/** Les cinq du service, et `openrouter`, au banc d'essai seulement. */
export type NomFournisseur = "anthropic" | "openai" | "google" | "deepseek" | "qwen" | "openrouter"
export type NomFormat = "anthropic" | "openai" | "google" | "chat"
export type Objet = Record<string, unknown>
export const estObjet = (valeur: unknown): valeur is Objet =>
  typeof valeur === "object" && valeur !== null && !Array.isArray(valeur)

/** Jetons facturés, sans recouvrement : `entree` exclut ce qui est lu ou écrit dans le cache. */
export type Usage = {
  entree: number
  cacheLecture: number
  cacheEcriture: number
  cacheEcritureLongue: number
  sortie: number
}

export const USAGE_NUL: Usage = { entree: 0, cacheLecture: 0, cacheEcriture: 0, cacheEcritureLongue: 0, sortie: 0 }

/** Codes stables, rendus dans l'en-tête `x-kua-erreur` et dans le corps. */
export type CodeErreur =
  | "kua_session"
  | "kua_connexion"
  | "kua_demande"
  | "kua_route"
  | "kua_contexte"
  | "kua_plafond"
  | "kua_fournisseur"
  | "kua_passager"

/** À quoi sert une demande : le travail de l'agent, ou la complétion pendant la frappe. Chacun a sa limite et ses places. */
export type Emploi = "agent" | "completion"
/** Ce qu'un compte peut dépenser par jour, en nanodollars, et ses demandes en cours au plus, pour un emploi. */
export type Enveloppe = { plafond: number; simultanees: number }

export type Reglages = {
  /** Clé du serveur et adresse de chaque fournisseur ; une clé absente rend 424 à la demande. */
  fournisseurs: Record<NomFournisseur, { cle?: string; adresse: string }>
  /** En nanodollars ; `compte` est la limite de l'agent. */
  plafonds: Plafonds
  /** Demandes de l'agent en cours au plus, par compte. */
  simultanees: number
  /** À part de l'agent, en plus de sa limite et de ses places ; l'ensemble compte les deux. */
  completion: Enveloppe
}

export type Plafonds = { global: number; compte: number }

/** Gestes de connexion et d'administration ; `envoi` est le travail qui suit la réponse à `lien`. */
export type ActionCompte =
  | "lien"
  | "envoi"
  | "retour"
  | "jeton"
  | "deconnexion"
  | "inviter"
  | "revoquer"
  | "lien-essai"

/**
 * Une ligne de journal : jamais de texte, de clé, ni d'adresse demandée ; ni adresse e-mail, jeton, code,
 * vérificateur, tentative ou secret.
 */
export type EntreeJournal = {
  evenement: "refus" | "fin" | "panne"
  action?: ActionCompte
  fournisseur?: NomFournisseur
  modele?: string
  compte?: string
  emploi?: Emploi
  statut?: number
  code?: CodeErreur
  champsRetires?: number
  /** Champs connus, traduits ou retirés parce que le modèle les refuserait. */
  champsAdaptes?: number
  usage?: Usage
  /** Engagés avant l'appel, sur l'ensemble puis sur le compte : comparés à l'usage, ils donnent les octets par jeton. */
  maximumNanodollars?: number
  estimationNanodollars?: number
  /** Ce qui compte dans le plafond : le prix de la table, ou celui du fournisseur s'il est plus haut. */
  coutNanodollars?: number
  /** Le coût que le fournisseur a lui-même écrit dans sa réponse, s'il l'écrit. */
  coutFournisseurNanodollars?: number
  /** Il a compté plus que notre table : un prix y est faux, ou l'hébergeur choisi est plus cher que permis. */
  coutAnormal?: boolean
  interrompue?: boolean
  /** Le client avait coupé sa connexion : la coupure ne vient ni du fournisseur ni de nous. */
  clientParti?: boolean
  dureeMs?: number
  cause?: string
}
export type Journal = (entree: EntreeJournal) => void
/** Ce qu'on sait de la demande en cours ; `noter` écrit son unique ligne de journal. */
export type Suivi = { connu: Partial<EntreeJournal>; noter: (fin: EntreeJournal) => void }
