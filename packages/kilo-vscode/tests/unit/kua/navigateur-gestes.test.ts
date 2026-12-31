// kua_change: essais de Kua. L'agent lit la page du navigateur intégré et y agit ; ce qui est interdit est refusé par le
// courtier. Couture : le vrai `BrowserBroker`, joint par HTTP comme le fait le moteur, devant de fausses pages.
import { afterEach, describe, expect, it } from "bun:test"
import { FaussePage, monter, type Montage } from "./decor-navigateur"

const montages: Montage[] = []
const nouveau = async (...options: Parameters<typeof monter>) => {
  const montage = await monter(...options)
  montages.push(montage)
  return montage
}
afterEach(async () => {
  await Promise.all(montages.splice(0).map(({ courtier }) => courtier.disposeAsync()))
})

const SITE = "https://boutique.example/"
const FORMULAIRE = `
  <input aria-label="Nom" data-ref="e1" value="Ada">
  <button aria-label="Valider" data-ref="e2">Valider</button>
  <select aria-label="Pays" data-ref="e3"><option>France</option></select>`

/** Une page ouverte et déjà lue par l'agent : ses repères sont connus. */
async function lue(contenu: ConstructorParameters<typeof FaussePage>[0], url?: string) {
  const montage = await nouveau()
  const page = await montage.ouvrir("ses_a", new FaussePage(contenu), url)
  const premier = await montage.agir("ses_a", { action: "read" })
  expect(premier.statut).toBe(200)
  return { montage, page, premier, agir: (geste: Record<string, unknown>) => montage.agir("ses_a", geste) }
}

describe("kua navigateur : les gestes", () => {
  it("lit la page : adresse, titre, relevé avec ses repères, image", async () => {
    const { premier } = await lue({ html: FORMULAIRE })
    expect(premier.corps).toMatchObject({
      url: "http://localhost:3000/",
      title: "Mon application",
      snapshot: '- textbox "Nom" [ref=e1]: Ada\n- button "Valider" [ref=e2]\n- combobox "Pays" [ref=e3]',
      truncated: false,
      errors: [],
      screenshot: `data:image/jpeg;base64,${Buffer.from("image").toString("base64")}`,
    })
  })

  it("remplit, clique, choisit et appuie sur une touche ; l'image ne vient qu'avec la lecture", async () => {
    const { page, agir } = await lue({ html: FORMULAIRE })
    const rempli = await agir({ action: "fill", ref: "e1", text: "Grace" })
    expect(rempli.corps.snapshot).toContain('"Nom" [ref=e1]: Grace')
    expect(rempli.corps.screenshot).toBeUndefined()
    for (const geste of [
      { action: "select", ref: "e3", text: "France" },
      { action: "click", ref: "e2" },
      { action: "press", ref: "e1", text: "Enter" },
    ])
      expect((await agir(geste)).statut).toBe(200)
    expect(page.journal).toEqual([
      { geste: "fill", ref: "e1", valeur: "Grace" },
      { geste: "select", ref: "e3", valeur: "France" },
      { geste: "click", ref: "e2" },
      { geste: "press", valeur: "Enter" },
    ])
  })

  it("atteint la page de cette conversation, et elle seule", async () => {
    const montage = await nouveau()
    const a = await montage.ouvrir("ses_a", new FaussePage({ html: FORMULAIRE }))
    const b = await montage.ouvrir("ses_b", new FaussePage({ html: FORMULAIRE }))
    await montage.agir("ses_a", { action: "read" })
    await montage.agir("ses_b", { action: "read" })
    expect((await montage.agir("ses_b", { action: "click", ref: "e2" })).statut).toBe(200)
    expect([a.journal.length, b.journal.length]).toEqual([0, 1])
    // L'accord donné pour la page de A ne sert pas sur celle de B, même adresse et même navigation.
    const deA = (await montage.ou("ses_a")).corps
    expect((await montage.agir("ses_b", { action: "click", ref: "e2" }, deA)).statut).toBe(400)
    expect(b.journal).toHaveLength(1)
  })

  it("sans page ouverte, ou depuis un autre dossier : une phrase qui dit quoi faire", async () => {
    const { montage } = await lue({ html: FORMULAIRE })
    for (const chemin of ["/browser/where", "/browser/act"]) {
      const inconnue = await montage.poster(chemin, { ...montage.qui("ses_z"), action: "read" })
      expect([chemin, inconnue.statut]).toEqual([chemin, 400])
      expect(inconnue.corps.error).toContain("browser_open")
      const ailleurs = await montage.poster(chemin, { sessionID: "ses_a", directory: "/tmp/autre", action: "read" })
      expect([chemin, ailleurs.statut]).toEqual([chemin, 400])
    }
  })

  it("la page a changé de site entre l'accord et le geste : refusé, relire", async () => {
    const { montage, page } = await lue({ html: FORMULAIRE })
    const accorde = (await montage.ou("ses_a")).corps
    expect(accorde).toMatchObject({ origin: "http://localhost:3000", local: true })
    page.principal.adresse = SITE
    for (const geste of [{ action: "click", ref: "e2" }, { action: "read" }]) {
      const { statut, corps } = await montage.agir("ses_a", geste, accorde)
      expect(statut).toBe(400)
      expect(corps.error).toContain("read")
      expect(corps.snapshot).toBeUndefined()
    }
    expect(page.journal).toEqual([])
    expect((await montage.ou("ses_a")).corps).toMatchObject({ origin: "https://boutique.example", local: false })
  })

  it("la page a été rechargée depuis l'accord : on peut la lire, pas y agir", async () => {
    const { montage, page } = await lue({ html: FORMULAIRE })
    const accorde = (await montage.ou("ses_a")).corps
    await montage.courtier.refresh("ses_a")
    expect((await montage.agir("ses_a", { action: "press", text: "Enter" }, accorde)).statut).toBe(400)
    expect(page.journal).toEqual([])
    expect((await montage.agir("ses_a", { action: "read" }, accorde)).statut).toBe(200)
  })

  it("repère inconnu, jamais lu ou d'une page d'avant : refusé, relire", async () => {
    const { montage, page, agir } = await lue({ html: `${FORMULAIRE}<i data-ref="e9"></i>` })
    for (const ref of ["e77", "e9"]) {
      const { statut, corps } = await agir({ action: "click", ref })
      expect([ref, statut]).toEqual([ref, 400])
      expect(corps.error).toContain("read")
    }
    await montage.courtier.refresh("ses_a")
    expect((await agir({ action: "click", ref: "e2" })).statut).toBe(400)
    expect(page.journal).toEqual([])
  })

  it("élément dans un cadre : refusé s'il vient d'un autre site, permis s'il vient de la page", async () => {
    const html = '<iframe aria-label="Un" data-ref="e1" data-cadre="0"></iframe><iframe aria-label="Deux" data-ref="e2" data-cadre="1"></iframe>'
    const cadres = [
      { url: "https://pub.example/", html: '<button aria-label="Payer" data-ref="f1e1"></button>' },
      { url: "http://localhost:3000/cadre", html: '<button aria-label="Valider" data-ref="f2e1"></button>' },
    ]
    const { page, agir } = await lue({ html, cadres })
    expect((await agir({ action: "click", ref: "f1e1" })).statut).toBe(400)
    expect((await agir({ action: "press", ref: "f1e1", text: "Enter" })).statut).toBe(400)
    expect(page.journal).toEqual([])
    expect((await agir({ action: "click", ref: "f2e1" })).statut).toBe(200)
  })

  it("cliquer un cadre, ou ce qui en contient un, est refusé : le clic partirait chez l'autre site", async () => {
    const html = '<div aria-label="Boîte" data-ref="e1"><iframe aria-label="Cadre" data-ref="e2" data-cadre="0"></iframe></div>'
    const { page, agir } = await lue({ html, cadres: [{ url: "https://pub.example/", html: "" }] })
    for (const ref of ["e1", "e2"]) expect((await agir({ action: "click", ref })).statut).toBe(400)
    expect(page.journal).toEqual([])
  })

  it("champ de fichier : toujours refusé, même sur une application locale, même par son étiquette", async () => {
    const html =
      '<input type="file" id="f" aria-label="Fichier" data-ref="e1"><label for="f" aria-label="Choisir" data-ref="e2">Choisir</label>'
    const { page, agir } = await lue({ html })
    for (const geste of [
      { action: "click", ref: "e1" },
      { action: "click", ref: "e2" },
      { action: "fill", ref: "e1", text: "/etc/hosts" },
      { action: "press", ref: "e1", text: "Enter" },
    ])
      expect([geste, (await agir(geste)).statut]).toEqual([geste, 400])
    expect(page.journal).toEqual([])
  })

  const SECRETS = [
    'type="password"',
    'autocomplete="current-password"',
    'autocomplete="new-password"',
    'autocomplete="one-time-code"',
    'autocomplete="cc-number"',
    'autocomplete="section-a billing CC-CSC"',
  ]

  it("mot de passe et paiement : refusés sur un site public, en remplissage comme en frappe", async () => {
    for (const attribut of SECRETS) {
      const { page, agir } = await lue({ html: `<input ${attribut} aria-label="Champ" data-ref="e1">` }, SITE)
      for (const geste of [
        { action: "fill", ref: "e1", text: "essai" },
        { action: "press", ref: "e1", text: "Enter" },
      ])
        expect([attribut, geste.action, (await agir(geste)).statut]).toEqual([attribut, geste.action, 400])
      expect(page.journal).toEqual([])
    }
  })

  it("mot de passe et paiement : permis sur une application locale ; un champ ordinaire l'est aussi sur un site", async () => {
    for (const attribut of SECRETS) {
      const { page, agir } = await lue({ html: `<input ${attribut} aria-label="Champ" data-ref="e1">` })
      expect([attribut, (await agir({ action: "fill", ref: "e1", text: "essai" })).statut]).toEqual([attribut, 200])
      expect(page.journal).toHaveLength(1)
    }
    const { agir } = await lue({ html: '<input autocomplete="email" aria-label="Mél" data-ref="e1">' }, SITE)
    expect((await agir({ action: "fill", ref: "e1", text: "essai" })).statut).toBe(200)
  })

  it("une touche juge aussi l'élément qui a le focus, où qu'il soit", async () => {
    const html = '<input type="password" id="mdp" aria-label="Mot de passe" data-ref="e1"><iframe id="cadre" data-cadre="0"></iframe>'
    const cadres = [{ url: "https://pub.example/", html: "<input>" }]
    const { page, agir } = await lue({ html, cadres }, SITE)
    const document = page.principal.fenetre.document
    expect((await agir({ action: "press", text: "Tab" })).statut).toBe(200)
    document.getElementById("mdp")!.focus()
    expect((await agir({ action: "press", text: "Enter" })).statut).toBe(400)
    Object.defineProperty(document, "activeElement", { configurable: true, value: document.getElementById("cadre") })
    expect((await agir({ action: "press", text: "Enter" })).statut).toBe(400)
    expect(page.journal).toEqual([{ geste: "press", valeur: "Tab" }])
  })

  it("une page qui déplace le focus vers un mot de passe ne reçoit pas le texte", async () => {
    const html = '<input id="nom" aria-label="Nom" data-ref="e1"><input type="password" id="mdp" aria-label="Mot de passe" data-ref="e2">'
    const { page, agir } = await lue({ html }, SITE)
    const document = page.principal.fenetre.document
    document.getElementById("nom")!.addEventListener("focus", () => document.getElementById("mdp")!.focus())
    expect((await agir({ action: "fill", ref: "e1", text: "essai" })).statut).toBe(400)
    expect(page.journal).toEqual([])
  })

  it("la valeur d'un mot de passe ne sort ni du relevé, ni du titre, ni de l'adresse, ni des erreurs, ni de l'image", async () => {
    const secret = "valeur inventée"
    const html = `<input type="password" aria-label="Mot de passe" data-ref="e1" value="${secret}">`
    const cadres = [{ url: "https://pub.example/", html: '<input autocomplete="cc-number" aria-label="Carte" data-ref="f1e1" value="0000111">' }]
    const montage = await nouveau()
    const page = await montage.ouvrir("ses_a", new FaussePage({ html, cadres, titre: `Bonjour ${secret}` }))
    page.principal.adresse = `http://localhost:3000/?p=${encodeURIComponent(secret)}&q=valeur+invent%C3%A9e`
    page.erreur(`refusé : ${secret}`)
    const { statut, corps } = await montage.agir("ses_a", { action: "read" })
    expect(statut).toBe(200)
    const tout = JSON.stringify(corps)
    for (const fuite of [secret, encodeURIComponent(secret), "valeur+invent", "0000111"]) expect(tout).not.toContain(fuite)
    expect(corps.snapshot).toContain('- textbox "Mot de passe" [ref=e1]')
    expect(corps.errors).toHaveLength(1)
    expect(page.photos.at(-1)?.mask?.map(({ cadre }) => cadre)).toEqual(page.cadres)
  })

  it("cache aussi une valeur courte, réécrite par le relevé, rangée dessous, ou d'un champ sans repère", async () => {
    const html = '<input type="password" aria-label="Code" data-ref="e1" value="a&quot;b  c"><input autocomplete="cc-csc" aria-label="Crypto" value="12">'
    const releve = () =>
      [
        '- \'textbox "Code: secret" [active] [ref=e1]\': "a\\"b c"',
        '- textbox "Code" [ref=e1]:',
        "  - /placeholder: indice",
        '  - text: "a\\"b c"',
        '- textbox "Crypto": "12"',
        '- textbox "Nom" [ref=e4]: Ada',
        '- button "Valider" [ref=e2]',
      ].join("\n")
    const { premier } = await lue({ html: `${html}<input data-ref="e4" value="Ada">`, releve })
    expect(premier.corps.snapshot).not.toContain('b c"')
    expect(premier.corps.snapshot).not.toContain('"12"')
    expect(premier.corps.snapshot).toContain('- textbox "Nom" [ref=e4]: Ada\n- button "Valider" [ref=e2]')
  })

  it("seules quelques touches passent, et les demandes mal formées ou trop longues sont refusées", async () => {
    const { montage, page, agir } = await lue({ html: FORMULAIRE })
    for (const text of ["Enter", "Tab", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Backspace", "Delete"])
      expect([text, (await agir({ action: "press", text })).statut]).toEqual([text, 200])
    for (const text of ["Home", "End", "PageUp", "PageDown", "Space"])
      expect([text, (await agir({ action: "press", text })).statut]).toEqual([text, 200])
    const joues = page.journal.length
    for (const geste of [
      { action: "press", text: "Control+A" },
      { action: "press", text: "a" },
      { action: "press" },
      { action: "evaluate", text: "1" },
      { action: "click" },
      { action: "click", ref: 'e2" >> body' },
      { action: "fill", ref: "e1" },
      { action: "fill", ref: "e1", text: "x".repeat(4001) },
      { action: "fill", ref: "e1", text: 3 },
      { action: "click", ref: "e2", origin: undefined },
      { action: "click", ref: "e2", navigation: "1" },
    ])
      expect([geste, (await agir(geste)).statut]).toEqual([geste, 400])
    expect(page.journal).toHaveLength(joues)
    const enorme = montage.agir("ses_a", { action: "read", text: "x".repeat(40_000) })
    expect(await enorme.then(({ statut }) => statut).catch(() => 400)).toBe(400)
  })

  it("un long relevé est coupé, la coupure est dite, et ce qui n'a pas été montré ne se vise pas", async () => {
    const lignes = Array.from({ length: 2000 }, (_, rang) => `- button "Choix numéro ${rang}" [ref=e${rang}]`)
    const html = '<button data-ref="e5"></button><button data-ref="e1999"></button>'
    const { premier, agir } = await lue({ html, releve: () => lignes.join("\n") })
    expect(premier.corps.truncated).toBe(true)
    expect(premier.corps.snapshot!.length).toBeLessThanOrEqual(20_000)
    expect(lignes).toContain(premier.corps.snapshot!.split("\n").at(-1)!)
    expect((await agir({ action: "click", ref: "e1999" })).statut).toBe(400)
    expect((await agir({ action: "click", ref: "e5" })).statut).toBe(200)
  })

  it("ne rend que les nouvelles erreurs de console", async () => {
    const { page, agir } = await lue({ html: FORMULAIRE })
    page.erreur("première")
    page.emettre("console", { type: () => "log", text: () => "bavardage" })
    expect((await agir({ action: "read" })).corps.errors).toEqual(["[error] première"])
    page.surGeste = () => page.emettre("pageerror", new Error("seconde"))
    expect((await agir({ action: "click", ref: "e2" })).corps.errors).toEqual(["seconde"])
    page.surGeste = undefined
    expect((await agir({ action: "read" })).corps.errors).toEqual([])
  })

  it("un clic qui emmène sur un autre site ne rend rien de son contenu", async () => {
    const { page, agir } = await lue({ html: FORMULAIRE })
    page.surGeste = () => {
      page.principal.adresse = `${SITE}compte?id=7`
      page.titre = "Compte privé"
    }
    const { statut, corps } = await agir({ action: "click", ref: "e2" })
    expect(statut).toBe(200)
    expect(corps).toMatchObject({ moved: "https://boutique.example", snapshot: "" })
    expect(JSON.stringify(corps)).not.toMatch(/Compte privé|id=7|Valider/)
  })

  it("l'arrêt de l'utilisateur : un geste qui attend son tour n'est pas joué", async () => {
    const { montage, page } = await lue({ html: FORMULAIRE })
    const barriere = Promise.withResolvers<void>()
    const entre = Promise.withResolvers<void>()
    page.surGeste = () => {
      entre.resolve()
      return barriere.promise
    }
    const accorde = (await montage.ou("ses_a")).corps
    const premier = montage.agir("ses_a", { action: "click", ref: "e2" }, accorde)
    await entre.promise
    // Le serveur du courtier dit lui-même quand la seconde demande arrive, et quand il la voit coupée.
    const arrivee = Promise.withResolvers<void>()
    const coupee = Promise.withResolvers<void>()
    montage.courtier["server"]!.once("request", (_demande, reponse) => {
      reponse.once("close", () => coupee.resolve())
      arrivee.resolve()
    })
    const arret = new AbortController()
    const corps = { ...montage.qui("ses_a"), ...accorde, action: "press", text: "Enter" }
    const second = montage.poster("/browser/act", corps, { signal: arret.signal }).catch(() => "coupé")
    await arrivee.promise
    arret.abort()
    expect(await second).toBe("coupé")
    await coupee.promise
    barriere.resolve()
    expect((await premier).statut).toBe(200)
    expect((await montage.agir("ses_a", { action: "read" })).statut).toBe(200)
    expect(page.journal).toEqual([{ geste: "click", ref: "e2" }])
  })

  it("page tombée, navigateur éteint, dossier non approuvé : une phrase claire, jamais une exception", async () => {
    const etat = { enabled: true, trusted: true }
    const montage = await nouveau({ enabled: () => etat.enabled, trusted: () => etat.trusted })
    const page = await montage.ouvrir("ses_a", new FaussePage({ html: FORMULAIRE }))
    const accorde = (await montage.ou("ses_a")).corps
    page.emettre("crash")
    const tombee = await montage.agir("ses_a", { action: "read" }, accorde)
    expect(tombee.statut).toBe(400)
    expect(tombee.corps.error).toContain("browser_open")
    for (const cle of ["enabled", "trusted"] as const) {
      etat[cle] = false
      const { statut, corps } = await montage.agir("ses_a", { action: "read" }, accorde)
      expect([cle, statut, typeof corps.error]).toEqual([cle, 400, "string"])
      etat[cle] = true
    }
  })

  it("une panne de Playwright devient une phrase, sans son journal ni le texte écrit", async () => {
    const { page, agir } = await lue({ html: FORMULAIRE })
    const pannes = [
      ["elementHandle.fill: Timeout 5000ms exceeded.\nCall log:\n  - fill(\"confidentiel\")", "covered"],
      ["elementHandle.fill: Element is not attached to the DOM", "read"],
      ["elementHandle.fill: Error: Element is not an <input>\nCall log:\n  - fill(\"confidentiel\")", "not an <input>"],
    ]
    for (const [message, attendu] of pannes) {
      page.surGeste = () => {
        throw new Error(message)
      }
      const { statut, corps } = await agir({ action: "fill", ref: "e1", text: "confidentiel" })
      expect(statut).toBe(400)
      expect(corps.error).toContain(attendu)
      expect(corps.error).not.toMatch(/confidentiel|Call log/)
    }
  })

  it("sans le jeton du moteur, rien ne répond", async () => {
    const { montage, page } = await lue({ html: FORMULAIRE })
    for (const chemin of ["/browser/where", "/browser/act"]) {
      const { statut } = await montage.poster(chemin, montage.qui("ses_a"), { headers: { authorization: "Bearer faux" } })
      expect([chemin, statut]).toEqual([chemin, 401])
    }
    expect(page.journal).toEqual([])
  })
})
