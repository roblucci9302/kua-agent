export type CodeRefus =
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

export class Refus extends Error {
  readonly code: CodeRefus;

  constructor(code: CodeRefus) {
    super(code);
    this.name = "Refus";
    this.code = code;
  }
}

export function refuser(code: CodeRefus): never {
  throw new Refus(code);
}

export function trouver<T>(table: Map<string, T>, cle: string, code: CodeRefus): T {
  return table.get(cle) ?? refuser(code);
}
