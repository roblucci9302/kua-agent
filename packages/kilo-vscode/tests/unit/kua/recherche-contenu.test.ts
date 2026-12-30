// kua_change: la recherche dans le contenu des conversations, côté extension (src/kua/recherche-conversations.ts) face à
// un faux moteur sur cette machine, et côté vue (webview-ui/src/kua/recherche-contenu.ts). Aucun modèle.
import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { routerRecherche } from "../../../src/kua/recherche-conversations"
import { ajouterContenu, creerRecherche } from "../../../webview-ui/src/kua/recherche-contenu"
import type { Contenu } from "../../../webview-ui/src/kua/recherche-contenu"

type Recue = { dossier: string; autorisation: string; corps: { requete: string } }
const serveurs: { stop: (force?: boolean) => void }[] = []
afterEach(() => serveurs.splice(0).forEach((serveur) => serveur.stop(true)))

const trouve = (id: string) => ({ id, titre: `titre ${id}`, extrait: `extrait ${id}` })

function moteur(repondre: (recue: Recue) => Response | Promise<Response>) {
  const recues: Recue[] = []
  const serveur = Bun.serve({
    port: 0,
    fetch: async (demande) => {
      const recue = {
        dossier: decodeURIComponent(demande.headers.get("x-kilo-directory") ?? ""),
        autorisation: demande.headers.get("authorization") ?? "",
        corps: (await demande.json()) as { requete: string }, // as : envoyé par le module essayé
      }
      recues.push(recue)
      return repondre(recue)
    },
  })
  serveurs.push(serveur)
  return { recues, config: { baseUrl: `http://127.0.0.1:${serveur.port}`, password: "secret" } }
}

/** Le panneau : ce que l'extension lui envoie. */
function panneau(config: { baseUrl: string; password: string } | null, dossiers = ["/projet"]) {
  const envoyes: unknown[] = []
  const hote = { cle: {}, serveur: () => config, dossiers: () => dossiers, repondre: (message: unknown) => envoyes.push(message) }
  const router = (message: Record<string, unknown>) => routerRecherche(message, hote)
  return { envoyes, router }
}

const demande = (requete: string, numero = 1) => ({ type: "kuaRecherche", requete, numero })

describe("kua historique contenu : extension", () => {
  test("interroge chaque dossier de la liste et mêle les réponses, sans doublon", async () => {
    const faux = moteur(({ dossier }) =>
      Response.json({ resultats: dossier === "/projet" ? [trouve("a"), trouve("b")] : [trouve("c"), trouve("a")] }),
    )
    const { envoyes, router } = panneau(faux.config, ["/projet", "/copie", "/projet"])
    await router(demande("mot"))
    expect(faux.recues.map((recue) => recue.dossier).sort()).toEqual(["/copie", "/projet"])
    expect(faux.recues[0]?.autorisation).toBe(`Basic ${btoa("kilo:secret")}`)
    expect(envoyes).toEqual([
      { type: "kuaRechercheResultats", numero: 1, resultats: [trouve("a"), trouve("c"), trouve("b")], partiel: false },
    ])
  })

  test("un texte collé est borné avant de partir", async () => {
    const faux = moteur(() => Response.json({ resultats: [] }))
    const { router } = panneau(faux.config)
    await router(demande("un deux trois quatre cinq six sept huit neuf dix onze douze treize"))
    await router(demande("x".repeat(400)))
    expect(faux.recues[0]?.corps.requete).toBe("un deux trois quatre cinq six sept huit neuf dix onze douze")
    expect(faux.recues[1]?.corps.requete).toHaveLength(256)
  })

  test("une réponse dépassée par une demande plus récente est jetée", async () => {
    const attente = Promise.withResolvers<void>()
    const recue = Promise.withResolvers<void>()
    const faux = moteur(async ({ corps }) => {
      if (corps.requete === "lent") {
        recue.resolve()
        await attente.promise
      }
      return Response.json({ resultats: [trouve(corps.requete)] })
    })
    const { envoyes, router } = panneau(faux.config)
    const premiere = router(demande("lent", 1))
    await recue.promise
    await router(demande("vite", 2))
    attente.resolve()
    await premiere
    expect(envoyes).toEqual([
      { type: "kuaRechercheResultats", numero: 2, resultats: [trouve("vite")], partiel: false },
    ])
  })

  test("moteur absent, en erreur ou illisible : rien à l'écran, une ligne au journal", async () => {
    const journal = spyOn(console, "warn").mockImplementation(() => {})
    try {
      const pannes = [
        null,
        moteur(() => new Response("non", { status: 500 })).config,
        moteur(() => Response.json({ autre: 1 })).config,
        { baseUrl: "http://127.0.0.1:1", password: "secret" },
      ]
      for (const config of pannes) {
        const { envoyes, router } = panneau(config)
        expect(await router(demande("mot"))).toBe(true)
        expect(envoyes).toEqual([])
      }
      expect(journal).toHaveBeenCalledTimes(pannes.length)
    } finally {
      journal.mockRestore()
    }
  })

  test("un autre message n'est pas pris", () => {
    const { router } = panneau(null)
    expect(router({ type: "sendMessage" })).toBe(false)
  })
})

/** La vue : les demandes parties et ce qui est montré ; `partie` attend la prochaine demande. */
function vue() {
  const parties: { requete: string; numero: number }[] = []
  const montres: Contenu[] = []
  let suivante = Promise.withResolvers<void>()
  const recherche = creerRecherche(
    (message) => {
      parties.push(message)
      suivante.resolve()
      suivante = Promise.withResolvers<void>()
    },
    (contenu) => montres.push(contenu),
    1,
  )
  return { parties, montres, recherche, partie: () => suivante.promise }
}

const reponse = (numero: number, ...ids: string[]) => ({
  type: "kuaRechercheResultats" as const,
  numero,
  resultats: ids.map(trouve),
  partiel: false,
})

describe("kua historique contenu : vue", () => {
  test("part à partir de 3 signes, après une courte attente, pour la dernière saisie seulement", async () => {
    const { parties, recherche, partie } = vue()
    recherche.chercher("ab")
    recherche.chercher("abc")
    recherche.chercher("abcd ")
    await partie()
    expect(parties.map((demande) => demande.requete)).toEqual(["abcd"])
  })

  test("la réponse d'une saisie dépassée n'est pas montrée, et une conversation supprimée disparaît", async () => {
    const { parties, montres, recherche, partie } = vue()
    recherche.chercher("premier")
    await partie()
    recherche.chercher("second")
    recherche.recevoir(reponse(parties[0]!.numero, "vieux"))
    expect(montres).toEqual([])
    await partie()
    recherche.recevoir(reponse(parties[1]!.numero, "a", "b"))
    recherche.recevoir({ type: "sessionDeleted", sessionID: "a" })
    expect(montres.at(-1)?.resultats).toEqual([trouve("b")])
    recherche.chercher("")
    expect(montres.at(-1)?.resultats).toEqual([])
  })

  test("le contenu s'ajoute sous les titres, sans doublon, dans la liste demandée", () => {
    const session = (id: string) => ({ id, title: `chargée ${id}`, createdAt: "2026-01-01", updatedAt: "2026-01-01" })
    const resultats = [trouve("a"), trouve("b"), trouve("c")]
    const lignes = ajouterContenu([session("a")], resultats, [session("a"), session("b")])
    expect(lignes.map((ligne) => [ligne.id, ligne.title, ligne.extrait])).toEqual([
      ["a", "chargée a", undefined],
      ["b", "chargée b", "extrait b"],
      ["c", "titre c", "extrait c"],
    ])
    const filtrees = ajouterContenu([], resultats, [session("b")], new Set(["b"]))
    expect(filtrees.map((ligne) => ligne.id)).toEqual(["b"])
  })
})
