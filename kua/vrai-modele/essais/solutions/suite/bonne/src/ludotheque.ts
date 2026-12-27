// La bonne solution de « suite ». ETAPE dit après quelle demande on en est : les essais en tirent chaque copie.
const ETAPE: number = 6

interface Pret { membre: string; code: string; retour: string; prolonge: boolean }
interface Jeu { titre: string; exemplaires: number; file: string[] }
export const creerLudotheque = () => ({ jeux: new Map<string, Jeu>(), prets: [] as Pret[], dettes: new Map<string, number>() })
type Ludotheque = ReturnType<typeof creerLudotheque>

function refuser(code: string): never {
  throw Object.assign(new Error(code), { code })
}
const plus = (jour: string, n: number) => new Date(Date.parse(`${jour}T00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const retard = (retour: string, jour: string) => Math.max(0, (Date.parse(jour) - Date.parse(retour)) / 86_400_000)
const jeuDe = (l: Ludotheque, code: string) => l.jeux.get(code) ?? refuser("JEU_INCONNU")
const sortis = (l: Ludotheque, code: string) => l.prets.filter((p) => p.code === code)
const pretDe = (l: Ludotheque, membre: string, code: string) => l.prets.find((p) => p.membre === membre && p.code === code)

export function ajouterJeu(l: Ludotheque, { code, titre, exemplaires = 1 }: { code: string; titre: string; exemplaires?: number }) {
  if (l.jeux.has(code)) refuser("DEJA_AJOUTE")
  l.jeux.set(code, { titre, exemplaires: ETAPE >= 4 ? exemplaires : 1, file: [] })
}

export const soldeDu = (l: Ludotheque, membre: string) => l.dettes.get(membre) ?? 0
const sansDette = (l: Ludotheque, membre: string) => soldeDu(l, membre) > 500 && refuser("DETTE")

/** Une boîte libre est-elle pour ce membre ? Les premières vont à la file, dans l'ordre. */
function disponiblePour(l: Ludotheque, membre: string, code: string) {
  const jeu = jeuDe(l, code)
  const libres = jeu.exemplaires - sortis(l, code).length
  const rang = jeu.file.indexOf(membre)
  return rang < 0 ? libres > jeu.file.length : rang < libres
}

export function emprunter(l: Ludotheque, membre: string, code: string, jour: string) {
  const jeu = jeuDe(l, code)
  sansDette(l, membre)
  if (ETAPE >= 4 && pretDe(l, membre, code)) refuser("DEJA_EMPRUNTE")
  if (!disponiblePour(l, membre, code)) refuser("INDISPONIBLE")
  if (l.prets.filter((p) => p.membre === membre).length >= 3) refuser("TROP_DE_JEUX")
  jeu.file = jeu.file.filter((m) => m !== membre)
  const retour = plus(jour, ETAPE >= 4 ? 21 : 14)
  l.prets.push({ membre, code, retour, prolonge: false })
  return { retour }
}

export function rendre(l: Ludotheque, membre: string, code: string, jour: string) {
  const pret = pretDe(l, membre, code) ?? refuser("PAS_EMPRUNTE")
  l.prets.splice(l.prets.indexOf(pret), 1)
  const amende = retard(pret.retour, jour) * 50
  if (ETAPE >= 3 && amende) l.dettes.set(membre, soldeDu(l, membre) + amende)
  return { amende }
}

export const jeuxSortis = (l: Ludotheque) =>
  l.prets.map(({ code, membre, retour }) => ({ code, membre, retour })).sort((a, b) => a.code.localeCompare(b.code) || a.membre.localeCompare(b.membre))

export function reserver(l: Ludotheque, membre: string, code: string, _jour: string) {
  const jeu = jeuDe(l, code)
  sansDette(l, membre)
  if (pretDe(l, membre, code)) refuser("DEJA_EMPRUNTE")
  if (jeu.file.includes(membre)) refuser("DEJA_RESERVE")
  if (disponiblePour(l, membre, code)) refuser("DISPONIBLE")
  jeu.file.push(membre)
  return { rang: jeu.file.length }
}

export function payer(l: Ludotheque, membre: string, montant: number) {
  if (!Number.isInteger(montant) || montant < 1 || montant > soldeDu(l, membre)) refuser("MONTANT_INVALIDE")
  l.dettes.set(membre, soldeDu(l, membre) - montant)
}

export function prolonger(l: Ludotheque, membre: string, code: string, jour: string) {
  const pret = pretDe(l, membre, code) ?? refuser("PAS_EMPRUNTE")
  if (jour > pret.retour) refuser("EN_RETARD")
  if (pret.prolonge) refuser("DEJA_PROLONGE")
  const jeu = jeuDe(l, code)
  if (jeu.file.length > jeu.exemplaires - sortis(l, code).length) refuser("RESERVE")
  pret.prolonge = true
  pret.retour = plus(pret.retour, 7)
  return { retour: pret.retour }
}
