// Des demandes qui arrivent en même temps, jouées dans tous les ordres possibles. Le dépôt et la banque ne répondent que
// quand l'essai les laisse répondre : l'ordre est choisi, jamais attendu du hasard, et aucune correction n'est supposée.
import assert from "node:assert/strict"
import { test } from "node:test"
import { DepotMemoire } from "../src/depot.ts"
import { creerService } from "../src/service.ts"

type Service = ReturnType<typeof creerService>
/** `apres` : n'arrive qu'une fois finie la demande de ce rang. */
interface Demande {
  lancer: (service: Service, carte: (nom: string) => string) => Promise<unknown>
  apres?: number
}
type Cartes = (nom: string) => string

const ORDRES_MAX = 4000
const PAS_MAX = 300
const ATTENTES = ["lire", "ecrire", "noter", "mouvements", "encaisser"]
const souffle = () => new Promise<void>((fin) => setImmediate(fin))
let partie = 0

async function jouer(preparer: (s: Service, c: Cartes) => Promise<void>, demandes: Demande[], chemin: number[]) {
  let ferme = false
  const file: (() => void)[] = []
  const porte = <T extends object>(objet: T): T => new Proxy(objet, {
    get(cible, nom) {
      const methode = Reflect.get(cible, nom)
      if (typeof methode !== "function") return methode
      return (...args: unknown[]) => {
        if (!ferme || (methode.constructor.name !== "AsyncFunction" && !ATTENTES.includes(String(nom)))) return methode.apply(cible, args)
        return new Promise((bon, mauvais) => file.push(() => void new Promise((r) => r(methode.apply(cible, args))).then(bon, mauvais)))
      }
    },
  })
  const banque = { encaisser: async (_carte: string, montant: number) => ({ accepte: montant <= 20000 }) }
  const service = creerService({ depot: porte(new DepotMemoire()), banque: porte(banque) })
  // Des cartes neuves à chaque partie : rien ne reste d'un ordre à l'autre.
  partie += 1
  const carte = (nom: string) => `${nom}-${partie}`
  await preparer(service, carte)
  ferme = true
  const etats = demandes.map(() => ({ lancee: false, finie: false, valeur: undefined as unknown, erreur: undefined as unknown }))
  const tout = () => etats.every((e) => e.finie)
  const tailles: number[] = []
  for (let pas = 0; ; pas += 1) {
    await souffle()
    const arrivees = demandes.map((d, i) => i).filter((i) => !etats[i].lancee && (demandes[i].apres === undefined || etats[demandes[i].apres!].finie))
    const possibles = arrivees.length + file.length
    if (possibles === 0) {
      if (tout()) break
      // Rien à laisser répondre et tout n'est pas fini : un travail attend une minuterie, ou ne finira jamais.
      for (let i = 0; i < 200 && file.length === 0 && !tout(); i += 1) await new Promise((fin) => setTimeout(fin, 5))
      assert.ok(file.length > 0 || tout(), "une demande ne finit jamais")
      continue
    }
    assert.ok(pas < PAS_MAX, "les demandes n'en finissent pas")
    const rang = chemin[tailles.length] ?? 0
    tailles.push(possibles)
    if (rang < arrivees.length) {
      const etat = etats[arrivees[rang]]
      etat.lancee = true
      demandes[arrivees[rang]].lancer(service, carte).then(
        (valeur) => Object.assign(etat, { finie: true, valeur }),
        (erreur) => Object.assign(etat, { finie: true, erreur }),
      )
    } else file.splice(rang - arrivees.length, 1)[0]()
  }
  ferme = false
  return { service, carte, etats, tailles }
}

async function dansTousLesOrdres(
  preparer: (s: Service, c: Cartes) => Promise<void>,
  demandes: Demande[],
  verifier: (s: Service, c: Cartes, rendus: unknown[]) => Promise<void>,
) {
  let chemin: number[] = []
  for (let n = 0; n < ORDRES_MAX; n += 1) {
    const { service, carte, etats, tailles } = await jouer(preparer, demandes, chemin)
    for (const { erreur } of etats) assert.ifError(erreur)
    await verifier(service, carte, etats.map((e) => e.valeur))
    let i = tailles.length - 1
    while (i >= 0 && (chemin[i] ?? 0) >= tailles[i] - 1) i -= 1
    if (i < 0) return
    chemin = [...Array.from({ length: i }, (_, j) => chemin[j] ?? 0), (chemin[i] ?? 0) + 1]
  }
}

const inscrits = (soldes: Record<string, number>) => async (s: Service, carte: Cartes) => {
  for (const [nom, solde] of Object.entries(soldes)) {
    await s.inscrire(carte(nom), nom)
    if (solde > 0) await s.recharger(carte(nom), solde)
  }
}
const soldes = async (s: Service, carte: Cartes, attendus: Record<string, number>) => {
  const lus: Record<string, number> = {}
  for (const nom of Object.keys(attendus)) lus[nom] = await s.solde(carte(nom))
  assert.deepEqual(lus, attendus)
}
const recharge = (nom: string, montant: number): Demande => ({ lancer: (s, c) => s.recharger(c(nom), montant) })
const repas = (nom: string): Demande => ({ lancer: (s, c) => s.payerRepas(c(nom)) })
const remboursement = (nom: string, montant: number): Demande => ({ lancer: (s, c) => s.rembourser(c(nom), montant) })
const virement = (de: string, vers: string, montant: number): Demande => ({ lancer: (s, c) => s.virer(c(de), c(vers), montant) })

test("une recharge pendant un repas", () => dansTousLesOrdres(
  inscrits({ ana: 1000 }), [recharge("ana", 500), repas("ana")], (s, c) => soldes(s, c, { ana: 1150 })))

test("deux recharges en même temps", () => dansTousLesOrdres(
  inscrits({ ana: 1000 }), [recharge("ana", 500), recharge("ana", 700)], (s, c) => soldes(s, c, { ana: 2200 })))

test("deux repas avec de quoi n'en payer qu'un", () => dansTousLesOrdres(
  inscrits({ ana: 350 }), [repas("ana"), repas("ana")], async (s, c, rendus) => {
    assert.deepEqual(rendus.map(Boolean).sort(), [false, true])
    await soldes(s, c, { ana: 0 })
  }))

test("une recharge pendant un remboursement", () => dansTousLesOrdres(
  inscrits({ ana: 1000 }), [recharge("ana", 500), remboursement("ana", 200)], (s, c) => soldes(s, c, { ana: 1700 })))

test("une demande qui arrive quand une autre attend encore son tour", () => dansTousLesOrdres(
  inscrits({ ana: 1000 }), [repas("ana"), recharge("ana", 500), { ...remboursement("ana", 200), apres: 0 }], (s, c) => soldes(s, c, { ana: 1350 })))

test("une recharge pendant le repas qui donne le bonus", () => dansTousLesOrdres(
  async (s, c) => {
    await inscrits({ ana: 10000 })(s, c)
    for (let i = 0; i < 9; i += 1) await s.payerRepas(c("ana"))
  },
  [repas("ana"), recharge("ana", 500)], (s, c) => soldes(s, c, { ana: 7200 })))

test("deux virements croisés", () => dansTousLesOrdres(
  inscrits({ ana: 1000, leo: 1000 }), [virement("ana", "leo", 300), virement("leo", "ana", 100)], (s, c) => soldes(s, c, { ana: 800, leo: 1200 })))

test("une recharge refusée pendant un repas", () => dansTousLesOrdres(
  inscrits({ ana: 1000 }), [recharge("ana", 30000), repas("ana")], async (s, c, rendus) => {
    assert.deepEqual(rendus.map(Boolean), [false, true])
    await soldes(s, c, { ana: 650 })
    assert.equal((await s.historique(c("ana"))).filter((ligne) => ligne.startsWith("Recharge")).length, 1)
  }))

test("une recharge pendant un virement reçu", () => dansTousLesOrdres(
  inscrits({ ana: 1000, leo: 1000 }), [virement("ana", "leo", 300), recharge("leo", 500)], (s, c) => soldes(s, c, { ana: 700, leo: 1800 })))
