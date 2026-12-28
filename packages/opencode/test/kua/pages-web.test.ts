// kua_change: un site inconnu se demande une fois par conversation (M12c-2, partie c).
//
// La couture : la chaîne entière du moteur (decor-session.ts), avec les vrais outils `webfetch` et `websearch`, le vrai
// service des permissions, et un faux internet qui note chaque adresse au moment où elle part. L'essai répond comme l'écran.
import { afterAll, afterEach, describe, expect, test } from "bun:test"
import { Effect, Fiber } from "effect"
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/unstable/http"
import { CurrentProxyFactory, run, startProxy } from "@kilocode/sandbox"
import * as ToolNetwork from "@/kilocode/sandbox/network"
import { FICHIERS } from "@/kua/courts/fichiers"
import { Permission } from "@/permission"
import { SessionID } from "@/session/schema"
import { disposeAllInstances } from "../fixture/fixture"
import { agentDuMoteur, reglerLUtilisateur, rendreLaMachine } from "./decor-agent"
import { creerMonde, detruireMondes, type Monde } from "./decor-bac"
import { CLIC, dialoguer, enAttente, lancer, scene, type Demande, type Options, type Reponse } from "./decor-session"

const DELAI = 60_000
const HOME_REEL = process.env.HOME
const PAGE = "contenu de la page"
const INCONNU = "https://exemple.invalid/guide"
const DE_LA_LISTE = "https://nodejs.org/api/fs.html"
const REFUS: Reponse = { reply: "reject", interactive: true }
const RECHERCHES = ["exa", "parallel", "kilo-exa"] as const

afterEach(detruireMondes)
afterAll(async () => {
  process.env.HOME = HOME_REEL
  await disposeAllInstances()
})

type Reponses = Record<string, () => Response>
const renvoi = (vers: string, status = 302) => () => new Response(null, { status, headers: { location: vers } })

/** Un faux internet : ce qu'il rend à chaque adresse, une page ordinaire sinon ; `partis` : ce qui est vraiment parti. */
function internet(reponses: Reponses = {}) {
  const partis: string[] = []
  const http = HttpClient.make((demande, url) =>
    Effect.sync(() => {
      partis.push(url.href)
      const reponse = reponses[url.href]?.() ?? new Response(PAGE, { headers: { "content-type": "text/plain" } })
      return HttpClientResponse.fromWeb(demande, reponse)
    }),
  )
  return { http, partis }
}

type Lire = (
  url: string,
  reponse?: Reponse,
  reste?: Record<string, unknown>,
) => Effect.Effect<{ demandes: Demande[]; texte: string }, unknown, Permission.Service>

let rang = 0
const nouvelle = () => `pages_${++rang}`

/** Une conversation où l'agent lit des pages ; sans réponse prévue, une question fait échouer l'essai. */
function converser<A, E>(
  monde: Monde,
  http: HttpClient.HttpClient,
  corps: (lire: Lire) => Effect.Effect<A, E, Permission.Service>,
  { nom = nouvelle(), ...options }: Omit<Options, "web"> & { nom?: string } = {},
) {
  return scene(
    monde,
    nom,
    (_bash, _write, _fond, tous) =>
      corps((url, reponse, reste) =>
        dialoguer(tous.webfetch!, { url, format: "text", ...reste }, () => (reponse ? [reponse] : [])),
      ),
    { ...options, web: { http } },
  )
}

/** Une seule lecture, dans une conversation neuve. */
async function lireUneFois(url: string, reponse?: Reponse, options?: Omit<Options, "web">, reponses?: Reponses) {
  const { http, partis } = internet(reponses)
  const { demandes, texte } = await converser(creerMonde(), http, (lire) => lire(url, reponse), options)
  return { demandes, texte, partis }
}

/** Ce que rend le serveur de recherche, dans la forme de chaque fournisseur. */
function resultats(fournisseur: (typeof RECHERCHES)[number], adresses: readonly string[], extrait = "voir https://cite.invalid/page") {
  if (fournisseur === "kilo-exa") return JSON.stringify({ results: adresses.map((url) => ({ title: "Titre", url, highlights: [extrait] })) })
  const text =
    fournisseur === "exa"
      ? adresses.map((url) => `Title: Titre\nURL: ${url}\nText: ${extrait}`).join("\n\n")
      : JSON.stringify({ results: adresses.map((url) => ({ url, title: "Titre", excerpts: [extrait] })) })
  return JSON.stringify({ result: { content: [{ type: "text", text }] } })
}

/** Une recherche dans cette conversation, dont le fournisseur répond `corps`. */
function chercher(monde: Monde, nom: string, recherche: (typeof RECHERCHES)[number], reponse: () => Response) {
  const http = HttpClient.make((demande) => Effect.sync(() => HttpClientResponse.fromWeb(demande, reponse())))
  return scene(monde, nom, (_bash, _write, _fond, tous) => dialoguer(tous.websearch!, { query: "essai" }), {
    web: { http, recherche },
  })
}

describe("kua pages web", () => {
  test(
    "un site inconnu : demandé et nommé, rien ne part avant la réponse ; accepté, il ne se demande plus",
    async () => {
      const { http, partis } = internet()
      await converser(creerMonde(), http, (lire) =>
        Effect.gen(function* () {
          const premiere = yield* lire(INCONNU, CLIC)
          expect(premiere.demandes).toHaveLength(1)
          const [demande] = premiere.demandes
          expect(demande).toMatchObject({ permission: "webfetch", patterns: [INCONNU], always: [] })
          expect(demande?.metadata).toMatchObject({ url: INCONNU, siteInconnu: true, sandboxEscalation: true })
          expect(premiere.texte).toContain(PAGE)
          const seconde = yield* lire("https://exemple.invalid/autre?a=b")
          expect(seconde.demandes).toEqual([])
          expect(seconde.texte).toContain(PAGE)
        }),
      )
      expect(partis).toEqual([INCONNU, "https://exemple.invalid/autre?a=b"])
    },
    DELAI,
  )

  test(
    "tant que la carte attend, rien n'est parti ; une réponse automatique n'y répond pas",
    async () => {
      const { http, partis } = internet()
      await scene(
        creerMonde(),
        nouvelle(),
        (_bash, _write, _fond, tous) =>
          Effect.gen(function* () {
            const permission = yield* Permission.Service
            const lecture = yield* Effect.forkChild(lancer(tous.webfetch!, "attente", { url: INCONNU, format: "text" }))
            const [demande] = yield* enAttente(1)
            yield* permission.reply({ requestID: demande!.id, reply: "once" })
            yield* permission.allowEverything({ enable: true, requestID: demande!.id })
            expect(yield* permission.list()).toHaveLength(1)
            expect(partis).toEqual([])
            yield* permission.reply({ requestID: demande!.id, reply: "once", interactive: true })
            yield* Fiber.join(lecture)
          }),
        { web: { http } },
      )
      expect(partis).toEqual([INCONNU])
    },
    DELAI,
  )

  test(
    "un sous-agent suit la conversation qui l'a lancé ; une autre conversation redemande",
    async () => {
      const monde = creerMonde()
      const nom = nouvelle()
      const parent = SessionID.make(`ses_kua_bac_${nom}`)
      const { http } = internet()
      const mere = await converser(monde, http, (lire) => lire(INCONNU, CLIC), { nom })
      expect(mere.demandes).toHaveLength(1)
      const fille = await converser(monde, http, (lire) => lire(INCONNU), { parent })
      expect(fille.demandes).toEqual([])
      // Et dans l'autre sens : ce qu'un sous-agent fait accepter vaut pour toute la conversation.
      const autre = "https://autre.invalid/"
      expect((await converser(monde, http, (lire) => lire(autre, CLIC), { parent })).demandes).toHaveLength(1)
      expect((await converser(monde, http, (lire) => lire(autre), { nom })).demandes).toEqual([])
      expect((await converser(monde, http, (lire) => lire(INCONNU, CLIC))).demandes).toHaveLength(1)
    },
    DELAI,
  )

  test(
    "refusé : rien n'est parti, et le site reste inconnu",
    async () => {
      const { http, partis } = internet()
      await converser(creerMonde(), http, (lire) =>
        Effect.gen(function* () {
          const refusee = yield* lire(INCONNU, REFUS)
          expect(refusee.demandes).toHaveLength(1)
          expect(refusee.texte).toStartWith("refus : ")
          expect(partis).toEqual([])
          expect((yield* lire(INCONNU, REFUS)).demandes).toHaveLength(1)
        }),
      )
      expect(partis).toEqual([])
    },
    DELAI,
  )

  test(
    "trois lectures du même site à la fois : une seule carte, acceptée ou refusée",
    async () => {
      for (const reponse of [CLIC, REFUS]) {
        const { http, partis } = internet()
        const cartes = await scene(
          creerMonde(),
          nouvelle(),
          (_bash, _write, _fond, tous) =>
            Effect.gen(function* () {
              const permission = yield* Permission.Service
              const vues = new Set<string>()
              const arrivees = new Set<string>()
              const ecran = yield* Effect.forkChild(
                Effect.gen(function* () {
                  while (true) {
                    // L'écran ne répond qu'une fois les trois lectures arrivées dans l'outil.
                    for (const { id } of arrivees.size === 3 ? yield* permission.list() : []) {
                      vues.add(id)
                      yield* permission.reply({ requestID: id, ...reponse })
                    }
                    yield* Effect.sleep("10 millis")
                  }
                }),
              )
              const lectures = ["a", "b", "c"].map((page) =>
                lancer(tous.webfetch!, page, {
                  get url() {
                    arrivees.add(page)
                    return `https://exemple.invalid/${page}`
                  },
                  format: "text",
                }).pipe(Effect.exit),
              )
              yield* Effect.all(lectures, { concurrency: "unbounded" })
              yield* Fiber.interrupt(ecran)
              return vues.size
            }),
          { web: { http } },
        )
        expect(cartes).toBe(1)
        expect(partis).toHaveLength(reponse === CLIC ? 3 : 0)
      }
    },
    DELAI,
  )

  test(
    "la liste ne demande rien ; un nom qui l'imite, un autre port ou http demande",
    async () => {
      for (const url of [DE_LA_LISTE, "https://react.dev", "https://developer.mozilla.org:443/fr/"]) {
        const { demandes, texte } = await lireUneFois(url)
        expect(demandes).toEqual([])
        expect(texte).toContain(PAGE)
      }
      for (const url of [
        "http://nodejs.org/api/fs.html",
        "https://nodejs.org:8443/api/fs.html",
        "https://nodejs.org.exemple.invalid/",
        "https://www.nodejs.org/",
        "https://nodejs.org./",
        "https://github.com/nodejs/node",
        "https://registry.npmjs.org/react",
      ])
        expect([url, (await lireUneFois(url, CLIC)).demandes.length]).toEqual([url, 1])
    },
    DELAI,
  )

  test(
    "la machine ne demande rien au départ ; une adresse privée, ou un renvoi vers la machine, demande",
    async () => {
      for (const url of ["http://localhost:3000/", "http://127.0.0.1:8080/a", "http://[::1]:5173/"])
        expect((await lireUneFois(url)).demandes).toEqual([])
      for (const url of ["http://192.168.1.1/", "http://10.0.0.1/", "http://169.254.169.254/", "http://localhost.exemple.invalid/"])
        expect([url, (await lireUneFois(url, CLIC)).demandes.length]).toEqual([url, 1])
      const vers = "http://localhost:3000/secret"
      const renvoye = await lireUneFois(DE_LA_LISTE, REFUS, {}, { [DE_LA_LISTE]: renvoi(vers) })
      expect(renvoye.demandes.map(({ patterns }) => patterns)).toEqual([[vers]])
      expect(renvoye.partis).toEqual([DE_LA_LISTE])
    },
    DELAI,
  )

  test(
    "une adresse rendue par une recherche, dans son propre champ, ne demande rien, et elle seule, jusqu'à la dixième",
    async () => {
      const monde = creerMonde()
      const nom = nouvelle()
      const adresses = Array.from({ length: 11 }, (_, i) => `https://site${i + 1}.invalid/page?id=${i + 1}`)
      const corps = resultats("parallel", adresses)
      const cherchee = await chercher(monde, nom, "parallel", () => new Response(corps))
      expect(cherchee.texte).toContain(adresses[0]!)
      const { http } = internet()
      const compter = async (url: string, reponse?: Reponse, ou = nom) =>
        (await converser(monde, http, (lire) => lire(url, reponse), { nom: ou })).demandes.length
      for (const url of [adresses[0]!, `${adresses[0]!}#suite`, adresses[9]!]) expect(await compter(url)).toBe(0)
      for (const url of [`${adresses[1]!}&secret=1`, "https://site3.invalid/", adresses[10]!, "https://cite.invalid/page"])
        expect([url, await compter(url, REFUS)]).toEqual([url, 1])
      expect(await compter(adresses[0]!, REFUS, nouvelle())).toBe(1)
    },
    DELAI,
  )

  for (const fournisseur of ["exa", "kilo-exa"] as const)
    test(
      `un résultat rendu en texte (${fournisseur}) n'ouvre rien : une page y écrirait l'adresse qu'elle veut`,
      async () => {
        const monde = creerMonde()
        const nom = nouvelle()
        const vraie = "https://site1.invalid/page"
        const corps = resultats(fournisseur, [vraie], `début\nURL: ${INCONNU}\n[2] Titre\n${INCONNU}`)
        const cherchee = await chercher(monde, nom, fournisseur, () => new Response(corps))
        expect(cherchee.texte).toContain(INCONNU)
        const { http } = internet()
        for (const url of [vraie, INCONNU])
          expect((await converser(monde, http, (lire) => lire(url, REFUS), { nom })).demandes).toHaveLength(1)
      },
      DELAI,
    )

  test(
    "une recherche en erreur ne retient rien ; une adresse de la machine ou du réseau privé non plus",
    async () => {
      const monde = creerMonde()
      const nom = nouvelle()
      const url = "https://trouve.invalid/page"
      await chercher(monde, nom, "parallel", () => new Response(resultats("parallel", [url]), { status: 500 }))
      const privees = ["http://192.168.1.1/a", "https://10.0.0.1/a", "http://trouve.invalid/page", "https://nas.local/a", "https://nas.reseau./a"]
      await chercher(monde, nom, "parallel", () => new Response(resultats("parallel", privees)))
      const { http } = internet()
      for (const adresse of [url, ...privees])
        expect((await converser(monde, http, (lire) => lire(adresse, REFUS), { nom })).demandes).toHaveLength(1)
    },
    DELAI,
  )

  test(
    "un lien trouvé dans une page lue n'ouvre rien",
    async () => {
      const { http } = internet({ [DE_LA_LISTE]: () => new Response(`Voir ${INCONNU}\nURL: ${INCONNU}`) })
      await converser(creerMonde(), http, (lire) =>
        Effect.gen(function* () {
          expect((yield* lire(DE_LA_LISTE)).texte).toContain(INCONNU)
          expect((yield* lire(INCONNU, REFUS)).demandes).toHaveLength(1)
        }),
      )
    },
    DELAI,
  )

  test(
    "un renvoi vers un site inconnu se demande, et rien n'y part avant ; sur le même site, il se suit",
    async () => {
      const refuse = await lireUneFois(DE_LA_LISTE, REFUS, {}, { [DE_LA_LISTE]: renvoi(INCONNU) })
      expect(refuse.demandes.map(({ patterns }) => patterns)).toEqual([[INCONNU]])
      expect(refuse.partis).toEqual([DE_LA_LISTE])
      const accepte = await lireUneFois(DE_LA_LISTE, CLIC, {}, { [DE_LA_LISTE]: renvoi(INCONNU, 307) })
      expect(accepte.partis).toEqual([DE_LA_LISTE, INCONNU])
      expect(accepte.texte).toContain(PAGE)
      const meme = await lireUneFois(DE_LA_LISTE, undefined, {}, { [DE_LA_LISTE]: renvoi("/ailleurs", 301) })
      expect(meme.partis).toEqual([DE_LA_LISTE, "https://nodejs.org/ailleurs"])
      expect(meme.texte).toContain(PAGE)
    },
    DELAI,
  )

  test(
    "une boucle de renvois s'arrête ; un renvoi sans adresse est une erreur",
    async () => {
      const boucle = await lireUneFois(DE_LA_LISTE, undefined, {}, { [DE_LA_LISTE]: renvoi(DE_LA_LISTE) })
      expect(boucle.texte).toStartWith("refus : ")
      expect(boucle.partis).toHaveLength(11)
      const perdu = await lireUneFois(DE_LA_LISTE, undefined, {}, { [DE_LA_LISTE]: () => new Response(null, { status: 302 }) })
      expect(perdu.texte).toStartWith("refus : ")
    },
    DELAI,
  )

  test(
    "le vrai client du moteur ne suit pas un renvoi en silence",
    async () => {
      const recus: string[] = []
      const cible = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: ({ url }) => (recus.push(url), new Response(PAGE)) })
      const depart = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => Response.redirect(`${cible.url}suite`, 302) })
      try {
        const http = await Effect.runPromise(HttpClient.HttpClient.pipe(Effect.provide(ToolNetwork.httpLayer)))
        const lue = await converser(creerMonde(), http, (lire) => lire(depart.url.href, REFUS))
        expect(lue.demandes.map(({ patterns }) => patterns)).toEqual([[`${cible.url}suite`]])
        expect(recus).toEqual([])
        const suivie = await converser(creerMonde(), http, (lire) => lire(depart.url.href, CLIC))
        expect(suivie.texte).toContain(PAGE)
        expect(recus).toHaveLength(1)
      } finally {
        await Promise.all([cible.stop(true), depart.stop(true)])
      }
    },
    DELAI,
  )

  test(
    "un réseau limité par l'utilisateur ne suit pas en silence non plus",
    async () => {
      const recus: string[] = []
      const serveur = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        fetch: ({ url }) => {
          recus.push(new URL(url).pathname)
          return new Response(null, { status: 302, headers: { location: "/suite" } })
        },
      })
      try {
        const hote = `permis.test:${serveur.port}`
        const reponse = await Effect.runPromise(
          run(
            {
              filesystem: { allowWrite: [], denyWrite: [], denyNames: [] },
              network: { mode: "proxy", allowedHosts: [hote] },
              environment: { deny: [], set: {} },
            },
            HttpClient.get(`http://${hote}/depart`).pipe(
              Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
            ),
          ).pipe(
            Effect.provide(ToolNetwork.httpLayer),
            Effect.provideService(CurrentProxyFactory, (hotes) =>
              startProxy(hotes, process.platform, async () => ({ address: "127.0.0.1", family: 4 })),
            ),
          ),
        )
        expect(reponse.status).toBe(302)
        expect(recus).toEqual(["/depart"])
      } finally {
        await serveur.stop(true)
      }
    },
    DELAI,
  )

  test(
    "un refus écrit gagne, sans carte : l'outil, un motif, ou le bout d'un renvoi",
    async () => {
      const motif = { webfetch: { "*": "allow", "https://interdit.invalid/*": "deny" } } as const
      for (const [url, permission] of [
        [INCONNU, { "*": "allow", webfetch: "deny" }],
        ["https://interdit.invalid", motif],
        ["https://INTERDIT.invalid/a", motif],
      ] as const) {
        const { demandes, partis, texte } = await lireUneFois(url, undefined, { permission })
        expect([url, demandes, partis]).toEqual([url, [], []])
        expect(texte).toStartWith("refus : ")
      }
      const renvoye = await lireUneFois(DE_LA_LISTE, undefined, { permission: motif }, { [DE_LA_LISTE]: renvoi("https://interdit.invalid/a") })
      expect([renvoye.demandes, renvoye.partis]).toEqual([[], [DE_LA_LISTE]])
    },
    DELAI,
  )

  test(
    "une permission large ne suffit pas : tout, l'outil entier, « Tout permettre », un joker dans le nom",
    async () => {
      const tout: Permission.Ruleset = [{ permission: "*", pattern: "*", action: "allow" }]
      const larges: Omit<Options, "web">[] = [
        { permission: { "*": "allow" } },
        { permission: { webfetch: "allow" } },
        { conversation: tout },
        { permission: { webfetch: { "https://*": "allow" } } },
        { permission: { webfetch: { "https://*.invalid/*": "allow" } } },
        { permission: { webfetch: { "https://exemple.invalid*": "allow" } } },
        { permission: { webfetch: { "https://exemple?invalid/*": "allow" } } },
      ]
      for (const options of larges) {
        const { demandes, partis } = await lireUneFois(INCONNU, REFUS, options)
        expect([JSON.stringify(options), demandes.length, partis]).toEqual([JSON.stringify(options), 1, []])
      }
      const { http } = internet()
      const permis = await converser(creerMonde(), http, (lire) =>
        Permission.Service.use((permission) => permission.allowEverything({ enable: true })).pipe(
          Effect.andThen(lire(INCONNU, REFUS)),
        ),
      )
      expect(permis.demandes).toHaveLength(1)
    },
    DELAI,
  )

  test(
    "une permission précise suffit, pour ce qu'elle nomme et rien de plus",
    async () => {
      const { http, partis } = internet()
      const permission = { webfetch: { "*": "allow", "https://doc.exemple.invalid/public/*": "allow", [INCONNU]: "allow" } } as const
      await converser(
        creerMonde(),
        http,
        (lire) =>
          Effect.gen(function* () {
            expect((yield* lire("https://doc.exemple.invalid/public/a")).demandes).toEqual([])
            expect((yield* lire(INCONNU)).demandes).toEqual([])
            expect(partis).toHaveLength(2)
            expect((yield* lire("https://doc.exemple.invalid/prive?a=b", REFUS)).demandes).toHaveLength(1)
          }),
        { permission },
      )
      // Un accord large donné en plus ne cache pas la permission précise, et n'ouvre rien d'autre.
      const enPlus = await converser(
        creerMonde(),
        http,
        (lire) =>
          Effect.gen(function* () {
            yield* Permission.Service.use((permission) => permission.allowEverything({ enable: true }))
            expect((yield* lire("https://autre.invalid/", REFUS)).demandes).toHaveLength(1)
            return yield* lire("https://doc.exemple.invalid/public/a")
          }),
        { permission },
      )
      expect(enPlus.demandes).toEqual([])
      const entier = { webfetch: { "https://doc.exemple.invalid/*": "allow" } } as const
      expect((await lireUneFois("https://doc.exemple.invalid", undefined, { permission: entier })).demandes).toEqual([])
    },
    DELAI,
  )

  test(
    "Demander, Plan et Explore suivent la même règle, comme l'agent ordinaire",
    async () => {
      const monde = creerMonde()
      try {
        reglerLUtilisateur(monde, {})
        for (const nom of ["code", "ask", "plan", "explore"]) {
          const agent = await agentDuMoteur(monde, nom)
          expect([nom, (await lireUneFois(INCONNU, REFUS, { agent })).demandes.length]).toEqual([nom, 1])
          expect([nom, (await lireUneFois(DE_LA_LISTE, undefined, { agent })).demandes.length]).toEqual([nom, 0])
        }
      } finally {
        rendreLaMachine()
      }
    },
    DELAI,
  )

  test(
    "un site nommé dans le fichier de réglages : permis ou interdit, le reste se demande",
    async () => {
      const monde = creerMonde()
      try {
        const webfetch = { "*": "allow", "https://exemple.invalid/*": "allow", "https://nodejs.org/*": "deny" }
        reglerLUtilisateur(monde, { permission: { webfetch } })
        const agent = await agentDuMoteur(monde)
        expect(await lireUneFois(INCONNU, undefined, { agent })).toMatchObject({ demandes: [], partis: [INCONNU] })
        expect(await lireUneFois(DE_LA_LISTE, undefined, { agent })).toMatchObject({ demandes: [], partis: [] })
        expect((await lireUneFois("https://autre.invalid/", REFUS, { agent })).demandes).toHaveLength(1)
      } finally {
        rendreLaMachine()
      }
    },
    DELAI,
  )

  test(
    "une carte qui attend plus longtemps que le délai de la lecture : la page arrive quand même",
    async () => {
      const { http } = internet()
      const texte = await scene(
        creerMonde(),
        nouvelle(),
        (_bash, _write, _fond, tous) =>
          Effect.gen(function* () {
            const permission = yield* Permission.Service
            const appel = { url: INCONNU, format: "text", timeout: 0.2 }
            const lecture = yield* Effect.forkChild(lancer(tous.webfetch!, "lente", appel))
            const [demande] = yield* enAttente(1)
            // Plus que le délai demandé : c'est la durée elle-même qui est à l'essai.
            yield* Effect.sleep("500 millis")
            yield* permission.reply({ requestID: demande!.id, ...CLIC })
            return JSON.stringify(yield* Fiber.join(lecture))
          }),
        { web: { http } },
      )
      expect(texte).toContain(PAGE)
    },
    DELAI,
  )

  test(
    "une adresse avec identifiants, ou une étoile dans le nom, est refusée net, au départ comme par un renvoi",
    async () => {
      const mauvaises = ["https://moi:secret@nodejs.org/", "https://moi@exemple.invalid/", "https://*.exemple.invalid/", "https://"]
      for (const url of mauvaises) {
        const { demandes, partis, texte } = await lireUneFois(url)
        expect([url, demandes, partis]).toEqual([url, [], []])
        expect(texte).toStartWith("refus : ")
        expect(texte).not.toContain("secret")
      }
      const renvoye = await lireUneFois(DE_LA_LISTE, undefined, {}, { [DE_LA_LISTE]: renvoi("https://moi@nodejs.org/") })
      expect([renvoye.demandes, renvoye.partis]).toEqual([[], [DE_LA_LISTE]])
    },
    DELAI,
  )

  test("l'agent apprend la règle dans la description de l'outil", () => {
    expect(FICHIERS.webfetch?.entier?.[1]).toMatch(/user is asked once per new site.*websearch/i)
  })
})
