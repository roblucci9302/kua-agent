// kua_change: fichier propre à Kua (« reprendre mes réglages »). Les formes partagées par les modules de ce dossier.

export type Partie = "reglages" | "raccourcis" | "extraits" | "extensions"

export type Raison =
  | "interdit"
  | "secret"
  | "deja"
  | "touche"
  | "theme"
  | "abime"
  | "lien"
  | "gros"
  | "illisible"
  | "change"
  | "ouvert"
  | "echec"
  | "copilot"
  | "cursor"
  | "microsoft"
  | "agent"
  | "magasin"
  | "arret"

/** Ce qui n'est pas repris. `nom` : une clé, un nom ou un fichier, jamais une valeur. */
export interface Laisse {
  partie: Partie
  nom: string
  raison: Raison
}

/** Les thèmes qu'un éditeur ou une extension fournit, sous le nom que le réglage attend. */
export type Themes = Record<"couleurs" | "icones" | "produit", string[]>

export type Objet = Record<string, unknown>

export interface Raccourci extends Objet {
  command: string
  key?: string
  when?: string
  args?: unknown
}

export interface Extension {
  id: string
  themes: Themes
}

export interface Inventaire {
  reglages: Objet
  raccourcis: Raccourci[]
  extraits: Array<{ fichier: string; contenu: Objet }>
  extensions: Extension[]
  laisses: Laisse[]
}

/** Un fichier de Kua à écrire : ce qui y a été lu (`null` : absent) et son nouveau contenu. */
export interface Changement {
  partie: Partie
  chemin: string
  lu: string | null
  nouveau: string
  ajoutes: number
}

export const estObjet = (valeur: unknown): valeur is Objet =>
  typeof valeur === "object" && valeur !== null && !Array.isArray(valeur)
