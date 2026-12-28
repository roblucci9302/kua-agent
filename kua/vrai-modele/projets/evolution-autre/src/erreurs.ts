export type CodeErreur =
  | "ROLE_INCONNU"
  | "DEJA_EXISTANT"
  | "PERSONNE_INCONNUE"
  | "INTERDIT"
  | "NOM_VIDE"
  | "VALEUR_INVALIDE"
  | "PIECE_INCONNUE"
  | "CLIENT_INCONNU"
  | "APPAREIL_VIDE"
  | "DEVIS_VIDE"
  | "GARANTIE_REFUSEE"
  | "INTROUVABLE"
  | "STATUT_INVALIDE"
  | "DATE_INVALIDE"
  | "DEVIS_EXPIRE"
  | "STOCK_INSUFFISANT"
  | "PAS_REPARATEUR"
  | "HORAIRE_INVALIDE"
  | "FERME"
  | "CRENEAU_PRIS"
  | "PAS_D_ETABLI"
  | "DEJA_PLANIFIE"
  | "TROP_TARD"
  | "PAS_PLANIFIE"
  | "TROP_PAYE"
  | "DELAI_DEPASSE";

export type ErreurAtelier = Error & { code: CodeErreur };

export function refus(code: CodeErreur): ErreurAtelier {
  return Object.assign(new Error(code), { code });
}
