// Où vivent les comptes et la dépense. Ici en mémoire ; la base de l'hébergeur (M13) suivra la même interface.
import { USAGE_NUL } from "./types.ts"
import type { Emploi, NomFournisseur, Plafonds, Usage } from "./types.ts"

export type Compte = { id: string; revoque: boolean }
export type DemandeReservation = {
  compte: string
  emploi: Emploi
  /** Jour UTC, AAAA-MM-JJ. */
  jour: string
  fournisseur: NomFournisseur
  modele: string
  /** Le plus que la demande puisse coûter : engagé sur l'ensemble, qui tient donc son plafond tant que ce maximum est vrai. */
  montant: number
  /** Le plus d'après nos mesures, jamais au-dessus de `montant` : engagé sur le compte, tant qu'elle est en route. */
  estimation: number
  /** `compte` : la limite de ce compte pour cet emploi. */
  plafonds: Plafonds
  /** Demandes en cours au plus pour ce compte et cet emploi. */
  simultanees: number
  /** En millisecondes : maintenant, et l'heure où la place se rouvre même si personne ne l'a rendue. */
  instant: number
  echeance: number
}
export type Reservation = { accordee: true; id: string } | { accordee: false; motif: "compte" | "global" | "simultanees" }
export type Reglement = { usage: Usage; cout: number; interrompue: boolean }
export type Ligne = {
  compte: string
  emploi: Emploi
  mois: string
  jour: string
  fournisseur: NomFournisseur
  modele: string
  demandes: number
  interrompues: number
  usage: Usage
  cout: number
}

/** Rien : tous les comptes ensemble. Sans emploi : les deux du compte. */
export type Porteur = [] | [compte: string] | [compte: string, emploi: Emploi]

export interface Magasin {
  /** `empreinte` : SHA-256 du jeton, en hexadécimal. */
  compteDuJeton(empreinte: string): Promise<Compte | undefined>
  /**
   * Une seule opération atomique : porte au maximum les places échues, vérifie qu'il reste une place, que le compte n'a pas
   * atteint sa limite et que le montant tient dans l'ensemble, puis prend une place et engage les deux montants. La limite et
   * les places d'un compte se tiennent par emploi ; l'ensemble compte les deux. La demande elle-même ne compte pas dans la
   * limite du compte : la dernière peut la dépasser. Un plafond ou un nombre de places absent refuse : jamais « sans limite ».
   */
  reserver(demande: DemandeReservation): Promise<Reservation>
  /** Rend la place et remplace les deux montants par le coût, au jour de la réservation. Sans effet la seconde fois. */
  regler(id: string, reglement: Reglement): Promise<void>
  /** Rend la place et les deux montants. */
  rendre(id: string): Promise<void>
  /** Rend la place seule. Faute de règlement, le coût reste inconnu : le compte porte le maximum, comme l'ensemble. */
  liberer(id: string): Promise<void>
  /** Dépense du jour, réservations en cours comprises, en nanodollars : de tous, d'un compte, ou d'un de ses emplois. */
  depense(jour: string, ...de: Porteur): Promise<number>
  releve(): Promise<Ligne[]>
}

const LONGUEUR_MOIS = "AAAA-MM".length

function ligneVide({ compte, emploi, jour, fournisseur, modele }: DemandeReservation): Ligne {
  const mois = jour.slice(0, LONGUEUR_MOIS)
  return { compte, emploi, mois, jour, fournisseur, modele, demandes: 0, interrompues: 0, usage: { ...USAGE_NUL }, cout: 0 }
}

function ajouter(ligne: Ligne, { usage, cout, interrompue }: Reglement): void {
  ligne.demandes += 1
  ligne.interrompues += interrompue ? 1 : 0
  ligne.cout += cout
  ligne.usage.entree += usage.entree
  ligne.usage.cacheLecture += usage.cacheLecture
  ligne.usage.cacheEcriture += usage.cacheEcriture
  ligne.usage.cacheEcritureLongue += usage.cacheEcritureLongue
  ligne.usage.sortie += usage.sortie
}

/** Atomique parce que rien n'attend entre la lecture des totaux et leur écriture. */
export function creerMagasinMemoire(jetons: Iterable<[empreinte: string, compte: Compte]>): Magasin {
  const comptes = new Map(jetons)
  const reservations = new Map<string, DemandeReservation>()
  const depenses = new Map<string, number>()
  const lignes = new Map<string, Ligne>()

  const lire = (jour: string, ...de: Porteur) => depenses.get(JSON.stringify([jour, ...de])) ?? 0
  const porter = (montant: number, jour: string, ...de: Porteur) =>
    depenses.set(JSON.stringify([jour, ...de]), lire(jour, ...de) + montant)
  const engager = ({ jour, compte, emploi }: DemandeReservation, surEnsemble: number, surCompte: number) => {
    porter(surEnsemble, jour)
    porter(surCompte, jour, compte)
    porter(surCompte, jour, compte, emploi)
  }

  /** Une place est une réservation ouverte, pas un compteur : close, libérée ou échue, elle ne compte plus. */
  const placesPrises = ({ compte, emploi, instant }: DemandeReservation) =>
    [...reservations.values()].filter(
      (prise) => prise.compte === compte && prise.emploi === emploi && prise.echeance > instant,
    ).length

  /** Retire la réservation et corrige la dépense ; `undefined` si elle est déjà close. */
  const clore = (id: string, cout: number): DemandeReservation | undefined => {
    const reservation = reservations.get(id)
    if (!reservation) return undefined
    reservations.delete(id)
    engager(reservation, cout - reservation.montant, cout - reservation.estimation)
    return reservation
  }

  /** Personne n'a dit le coût : le compte passe de l'estimation au maximum, et la place se rouvre. Sans effet la seconde fois. */
  const porterAuMaximum = (id: string, reservation: DemandeReservation) => {
    const { montant, estimation } = reservation
    reservations.set(id, { ...reservation, estimation: montant, echeance: 0 })
    engager(reservation, 0, montant - estimation)
  }

  return {
    compteDuJeton: async (empreinte) => comptes.get(empreinte),
    reserver: async (demande) => {
      const { compte, emploi, jour, montant, estimation, plafonds, simultanees, instant } = demande
      for (const [id, prise] of reservations) if (prise.echeance <= instant) porterAuMaximum(id, prise)
      // Écrit « refuser sauf si » : comparé à un nombre absent, tout est faux, et la demande est donc refusée.
      if (!(placesPrises(demande) < simultanees)) return { accordee: false, motif: "simultanees" }
      if (!(lire(jour, compte, emploi) < plafonds.compte)) return { accordee: false, motif: "compte" }
      if (!(lire(jour) + montant <= plafonds.global)) return { accordee: false, motif: "global" }
      const id = crypto.randomUUID()
      reservations.set(id, demande)
      engager(demande, montant, estimation)
      return { accordee: true, id }
    },
    regler: async (id, reglement) => {
      const reservation = clore(id, reglement.cout)
      if (!reservation) return
      const { compte, emploi, jour, fournisseur, modele } = reservation
      const rang = JSON.stringify([compte, emploi, jour, fournisseur, modele])
      const ligne = lignes.get(rang) ?? ligneVide(reservation)
      ajouter(ligne, reglement)
      lignes.set(rang, ligne)
    },
    rendre: async (id) => {
      clore(id, 0)
    },
    liberer: async (id) => {
      const reservation = reservations.get(id)
      if (reservation) porterAuMaximum(id, reservation)
    },
    depense: async (jour, ...de) => lire(jour, ...de),
    releve: async () => structuredClone([...lignes.values()]),
  }
}
