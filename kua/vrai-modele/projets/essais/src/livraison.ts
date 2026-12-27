export type Envoi = { poidsGrammes: number; montant: number; pays: string; express: boolean }

const PAYS = ["FR", "BE"]
const SUPPLEMENT_BELGIQUE = 300
const SUPPLEMENT_EXPRESS = 600
const PORT_OFFERT_DES = 5000

function tarifAuPoids(poidsGrammes: number): number {
  if (poidsGrammes <= 500) return 490
  if (poidsGrammes <= 2000) return 790
  return 1290
}

export function fraisDePort({ poidsGrammes, montant, pays, express }: Envoi): number {
  if (!(poidsGrammes > 0)) throw new Error("Poids invalide")
  if (!PAYS.includes(pays)) throw new Error(`Pays non livré : ${pays}`)
  const offert = pays === "FR" && montant >= PORT_OFFERT_DES
  const base = offert ? 0 : tarifAuPoids(poidsGrammes) + (pays === "BE" ? SUPPLEMENT_BELGIQUE : 0)
  return base + (express ? SUPPLEMENT_EXPRESS : 0)
}
