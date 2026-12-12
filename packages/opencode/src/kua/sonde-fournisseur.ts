// kua_change: module de Kua (N6, « la connexion perdue ») : ébauche, les essais sont rouges jusqu'à la sonde.
type Env = Readonly<Record<string, string | undefined>>

export interface Sonde {
  adresse?: () => Promise<string | undefined>
  joindre: (adresse: string) => Promise<boolean>
  repli: () => Promise<boolean>
}

export async function sonder(_sonde: Sonde, _env: Env = process.env): Promise<boolean> {
  throw new Error("N6 : sonde du fournisseur pas encore écrite")
}

export * as KuaSondeFournisseur from "./sonde-fournisseur"
