// kua_change: essais de Kua, l'attente ressentie de la complétion. La mesure écrit son tableau sur la sortie standard et ne
// choisit aucun réglage : la règle est écrite à part, avant elle. Les essais d'abord : elle sait dire non.
import { describe, expect, it } from "bun:test"
import type { Cadence } from "../../../../src/kua/completion"
import { Places } from "../../../../src/kua/completion-cadence"
import { mesurer, monter, type Mesure } from "./outil"

const FRAPPEURS = [120, 180, 260]
const FRAPPES = 24_000
/** Part des réponses qui sont la vraie suite : personne ne la connaît pour du code ordinaire, on en essaie trois. */
const JUSTES = [0.25, 0.5, 0.8]
const COURT = 1_500
/** Borne d'un calcul (aucune attente réelle : l'horloge est simulée), au-dessus des 5 s que bun donne par défaut. */
const BORNE = { timeout: 60_000 }

const REGLAGES: { nom: string; cadence: Cadence }[] = [undefined, 300, 150, 100].flatMap((pause) =>
  [1, 2].map((vivantes) => ({
    nom: `${pause === undefined ? "aujourd'hui" : `pause ${pause} ms`}, ${vivantes} vivante${vivantes > 1 ? "s" : ""}`,
    cadence: { pause, vivantes },
  })),
)

const ms = (valeur: number) => (Number.isFinite(valeur) ? `${valeur} ms` : "jamais")
const cellule = (m: Mesure) =>
  `${m.demandes} dem. ; méd. ${ms(m.mediane)} ; 9e déc. ${ms(m.neuvieme)} ; ${Math.round(m.rapides * 100)} % < 600 ms ; ${m.arrets} arrêts, ${m.muets} muets`

describe("kua completion attente : la mesure sait dire non", () => {
  it(
    "une pause de 1 000 ms fait attendre plus longtemps qu'une pause de 150 ms",
    async () => {
      const longue = await mesurer({ pause: 1_000 }, 180, COURT)
      const courte = await mesurer({ pause: 150 }, 180, COURT)
      expect(longue.rapides).toBeLessThan(courte.rapides)
      expect(longue.mediane).toBeGreaterThanOrEqual(courte.mediane)
      expect(longue.neuvieme).toBeGreaterThanOrEqual(courte.neuvieme)
    },
    BORNE,
  )

  it(
    "un moteur qui ne répond pas donne « jamais »",
    async () => {
      const muette = await mesurer({}, 180, COURT, { muet: true })
      expect(muette.arrets).toBeGreaterThan(0)
      expect(muette.demandes).toBeGreaterThan(0)
      expect([muette.mediane, muette.neuvieme, muette.rapides]).toEqual([Infinity, Infinity, 0])
    },
    BORNE,
  )

  it(
    "des réponses plus souvent justes servent plus d'arrêts vite, avec moins de demandes",
    async () => {
      const peu = await mesurer({}, 180, COURT, { justes: 0.25 })
      const souvent = await mesurer({}, 180, COURT, { justes: 0.8 })
      expect(souvent.rapides).toBeGreaterThan(peu.rapides)
      expect(souvent.demandes).toBeLessThan(peu.demandes)
    },
    BORNE,
  )
})

describe("kua completion attente : deux réponses vivantes", () => {
  it("deux places partent ensemble, pas trois ; la plus ancienne ne paraît plus après la plus récente", async () => {
    const places = new Places(2)
    const [ancienne, recente] = [await places.prendre(), await places.prendre()]
    expect(places.libre()).toBe(false)
    expect(recente?.paraitre()).toBe(true)
    expect(ancienne?.paraitre()).toBe(false)
    ancienne?.rendre()
    recente?.rendre()
    const [premiere, seconde] = [await places.prendre(), await places.prendre()]
    expect([premiere?.paraitre(), seconde?.paraitre()]).toEqual([true, true])
    places.fermer()
  })

  it("à l'écran, une réponse lente partie avant ne remplace pas la plus récente", async () => {
    const fenetre = await monter({ pause: 100, vivantes: 2 }, (_, debut) =>
      debut.endsWith("x ") ? { apres: 200, texte: "recente" } : { apres: 1_500, texte: "x ancienne" },
    )
    try {
      const { horloge, frapper, vues } = fenetre
      const proposer = (debut: string) => frapper("/projet/a.ts", "typescript", debut, "\n")
      void proposer("const a = ")
      await horloge.avancer(10)
      const seconde = proposer("const a = x ")
      await horloge.avancer(2_000)
      expect(await seconde).toBe("recente")
      const relue = proposer("const a = x ")
      await horloge.avancer(2_100)
      expect(await relue).toBe("recente")
      expect(vues.demandes).toBe(2)
    } finally {
      fenetre.demonter()
    }
  })
})

describe("kua completion attente : mesure", () => {
  const lignes = new Map<string, Mesure[]>()

  const CAS = JUSTES.flatMap((justes) =>
    REGLAGES.map(({ nom, cadence }) => ({ nom: `${justes * 100} % justes, ${nom}`, cadence, justes })),
  )

  for (const { nom, cadence, justes } of CAS) {
    it(
      nom,
      async () => {
        const mesures: Mesure[] = []
        for (const frappeur of FRAPPEURS) mesures.push(await mesurer(cadence, frappeur, FRAPPES, { justes }))
        lignes.set(nom, mesures)
        for (const mesure of mesures) expect(mesure.frappes).toBeGreaterThanOrEqual(FRAPPES)
      },
      BORNE,
    )
  }

  it("le tableau est complet, et aucun réglage n'en recopie un autre", () => {
    process.stdout.write(
      [
        "",
        `Attente ressentie, complétion (frappeurs ${FRAPPEURS.join(", ")} ms ; demandes pour 1 000 frappes).`,
        "Réponses simulées : la vraie suite jusqu'à la fin de la ligne pour la part dite « justes », un texte sans rapport sinon.",
        "Un arrêt d'au moins 1 s non servi avant la touche suivante compte « jamais ». Les arrêts où Kua se tait exprès sont à part.",
        `| réglage | ${FRAPPEURS.map((f) => `${f} ms`).join(" | ")} |`,
        `|---|${FRAPPEURS.map(() => "---|").join("")}`,
        ...[...lignes].map(([nom, mesures]) => `| ${nom} | ${mesures.map(cellule).join(" | ")} |`),
        "",
      ].join("\n"),
    )
    expect([...lignes.keys()]).toEqual(CAS.map((cas) => cas.nom))
    expect([...lignes.values()].every((mesures) => mesures.length === FRAPPEURS.length)).toBe(true)
    expect(new Set([...lignes.values()].map((mesures) => JSON.stringify(mesures))).size).toBe(CAS.length)
  })
})
