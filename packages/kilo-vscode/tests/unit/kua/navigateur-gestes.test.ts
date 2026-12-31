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

/** Des champs secrets que seul leur nom trahit. */
const NOMS_SECRETS = [
  ...["name=otp", "id=user_mdp", "name=motdepasse", "id=IBAN", "name=card_number", "id=cardnum"],
  ...["name=security-code", "name=security_code", "id=securityCode"],
]

/** Une page ouverte et déjà lue par l'agent : ses repères sont connus. */
async function lue(contenu: ConstructorParameters<typeof FaussePage>[0], url?: string, options?: Parameters<typeof monter>[0]) {
  const montage = await nouveau(options)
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

  it("le contenu d'un cadre d'un autre site ne sort ni du relevé ni de l'image, sur un site public comme en local", async () => {
    const html = `
      <iframe aria-label="Pub" data-ref="e1" data-cadre="0"></iframe>
      <iframe aria-label="Page" data-ref="e2" data-cadre="1"></iframe>
      <button aria-label="Après" data-ref="e3"></button>`
    for (const url of ["http://localhost:3000/", SITE]) {
      const cadres = [
        { url: "https://pub.example/", html: '<button aria-label="Contenu étranger" data-ref="f1e1"></button>' },
        { url: `${url}cadre`, html: '<button aria-label="Interne" data-ref="f2e1"></button>' },
      ]
      const { montage, page, premier } = await lue({ html, cadres }, url)
      expect(JSON.stringify(premier.corps)).not.toMatch(/Contenu étranger|f1e1/)
      expect(premier.corps.snapshot).toContain("not shown")
      expect(premier.corps.snapshot).toContain('  - button "Interne" [ref=f2e1]\n- button "Après" [ref=e3]')
      const masques = page.photos.at(-1)?.mask ?? []
      expect(masques.map(({ cadre }) => cadre)).toEqual(page.cadres)
      for (const { selecteur } of masques) expect(selecteur).toContain("iframe")
      // Un cadre que rien n'identifie est traité comme étranger.
      page.releve = () => '- iframe:\n  - text: Contenu étranger\n- text: "Fin"'
      const { corps } = await montage.agir("ses_a", { action: "read" })
      expect(corps.snapshot).not.toContain("Contenu étranger")
      expect(corps.snapshot).toContain('- text: "Fin"')
    }
  })

  /** Range le premier cadre de la page dans un composant web posé sur `#hote`. */
  const ranger = (page: FaussePage, mode: "open" | "closed") => {
    const { document } = page.principal.fenetre
    const cadre = document.createElement("iframe")
    document.getElementById("hote")!.attachShadow({ mode }).append(cadre)
    page.cadres[1].element = cadre
  }

  it("un cadre étranger qu'on ne sait pas masquer : la page se lit, sans image", async () => {
    const cadres = [{ url: "https://pub.example/", html: "" }]
    const { page, agir } = await lue({ html: `${FORMULAIRE}<div id="hote"></div>`, cadres })
    ranger(page, "closed")
    const { statut, corps } = await agir({ action: "read" })
    expect(statut).toBe(200)
    expect(corps.snapshot).toContain("Valider")
    expect(corps.screenshot).toBeUndefined()
  })

  it("cliquer ce qui contient un cadre rangé dans un composant web est refusé", async () => {
    for (const mode of ["open", "closed"] as const) {
      const html =
        '<div aria-label="Boîte" data-ref="e1"><p><b id="hote"></b></p></div><button aria-label="Libre" data-ref="e2"></button>'
      const { page, agir } = await lue({ html, cadres: [{ url: "https://pub.example/", html: "" }] })
      ranger(page, mode)
      expect([mode, (await agir({ action: "click", ref: "e1" })).statut]).toEqual([mode, 400])
      expect([mode, (await agir({ action: "click", ref: "e2" })).statut]).toEqual([mode, 200])
      expect(page.journal).toEqual([{ geste: "click", ref: "e2" }])
    }
  })

  it("élément dans un cadre : refusé s'il vient d'un autre site, permis s'il vient de la page", async () => {
    // Le nom du bouton imite un repère : même annoncé par la page, celui du cadre étranger ne se vise pas.
    const html = `
      <iframe aria-label="Un" data-ref="e1" data-cadre="0"></iframe><iframe aria-label="Deux" data-ref="e2" data-cadre="1"></iframe>
      <button aria-label="Ici [ref=f1e1]" data-ref="e3"></button>`
    const cadres = [
      { url: "https://pub.example/", html: '<button aria-label="Payer" data-ref="f1e1"></button>' },
      { url: "http://localhost:3000/cadre", html: '<button aria-label="Valider" data-ref="f2e1"></button>' },
    ]
    const { page, agir } = await lue({ html, cadres })
    const refus = await agir({ action: "click", ref: "f1e1" })
    expect(refus.statut).toBe(400)
    expect(refus.corps.error).toContain("another site")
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

  it("mot de passe et paiement : se remplissent sur une application locale, sans que la valeur revienne", async () => {
    for (const attribut of SECRETS) {
      const { page, agir } = await lue({ html: `<input ${attribut} aria-label="Champ" data-ref="e1">` })
      const { statut, corps } = await agir({ action: "fill", ref: "e1", text: "valeur inventée" })
      expect([attribut, statut]).toEqual([attribut, 200])
      expect(page.journal).toHaveLength(1)
      expect(JSON.stringify(corps)).not.toContain("inventée")
    }
  })

  it("un champ que son nom désigne est secret aussi, même en texte ordinaire", async () => {
    const attributs = ["name=user_pass", "id=Pwd2", "name=client_secret", "id=cvc", "name=carteCVV", "name=cardNumber", "id=card-number", "autocomplete=x-pass"]
    for (const attribut of attributs) {
      const html = `<input type="text" ${attribut} aria-label="Champ" data-ref="e1" value="valeur inventée">
        <input type="submit" name="reset-password" value="Envoyer"><button aria-label="Envoyer" data-ref="e2"></button>`
      const { premier, page } = await lue({ html })
      expect([attribut, premier.corps.snapshot]).toEqual([
        attribut,
        '- textbox "Champ" [ref=e1]: [hidden]\n- button "Envoyer" [ref=e2]',
      ])
      expect(page.photos.at(-1)?.mask).toHaveLength(1)
    }
  })

  it("les noms qui ne trahissent un secret que sur un site public ne cachent rien d'une application locale", async () => {
    // « motdepasse » contient « pass », secret partout.
    for (const attribut of NOMS_SECRETS.filter((nom) => nom !== "name=motdepasse")) {
      const html = `<input ${attribut} aria-label="Champ" data-ref="e1" value="valeur inventée">`
      const lu = async (url?: string) => (await lue({ html }, url)).premier.corps.snapshot
      expect([attribut, await lu()]).toEqual([attribut, '- textbox "Champ" [ref=e1]: valeur inventée'])
      expect([attribut, await lu(SITE)]).toEqual([attribut, '- textbox "Champ" [ref=e1]: [hidden]'])
    }
    const html = '<input name="footprint" aria-label="Empreinte" data-ref="e1" value="12 tonnes">'
    expect((await lue({ html }, SITE)).premier.corps.snapshot).toContain("12 tonnes")
  })

  it("un secret vu une fois reste caché, même quand son champ a disparu et que la page a été rechargée", async () => {
    const secret = "valeur inventée"
    const { montage, page, agir } = await lue({ html: `<input type="password" value="${secret}">` })
    page.principal.fenetre.document.body.innerHTML = ""
    page.releve = () => `- text: Bonjour ${secret}`
    page.titre = `Compte ${secret}`
    page.principal.adresse = `http://localhost:3000/?p=${encodeURIComponent(secret)}`
    page.erreur(`refusé : ${secret}`)
    for (const recharger of [false, true]) {
      if (recharger) await montage.courtier.refresh("ses_a")
      const { statut, corps } = await agir({ action: "read" })
      expect(statut).toBe(200)
      expect(corps.snapshot).toContain("Bonjour")
      for (const fuite of [secret, encodeURIComponent(secret)]) expect(JSON.stringify(corps)).not.toContain(fuite)
    }
  })

  it("une touche juge aussi l'élément qui a le focus, où qu'il soit", async () => {
    const html = '<input type="file" id="fichier" aria-label="Fichier" data-ref="e1"><iframe id="cadre" data-cadre="0"></iframe>'
    const cadres = [{ url: "https://pub.example/", html: "<input>" }]
    const { page, agir } = await lue({ html, cadres })
    const document = page.principal.fenetre.document
    expect((await agir({ action: "press", text: "Tab" })).statut).toBe(200)
    document.getElementById("fichier")!.focus()
    expect((await agir({ action: "press", text: "Enter" })).statut).toBe(400)
    Object.defineProperty(document, "activeElement", { configurable: true, value: document.getElementById("cadre") })
    expect((await agir({ action: "press", text: "Enter" })).statut).toBe(400)
    expect(page.journal).toEqual([{ geste: "press", valeur: "Tab" }])
  })

  it("une page qui déplace le focus vers un champ de fichier ne reçoit pas le texte", async () => {
    const html = '<input id="nom" aria-label="Nom" data-ref="e1"><input type="file" id="fichier" aria-label="Fichier" data-ref="e2">'
    const { page, agir } = await lue({ html })
    const document = page.principal.fenetre.document
    document.getElementById("nom")!.addEventListener("focus", () => document.getElementById("fichier")!.focus())
    expect((await agir({ action: "fill", ref: "e1", text: "essai" })).statut).toBe(400)
    expect(page.journal).toEqual([])
  })

  it("la valeur d'un mot de passe ne sort ni du relevé, ni du titre, ni de l'adresse, ni des erreurs, ni de l'image", async () => {
    const secret = "valeur inventée"
    const html = `<input type="password" aria-label="Mot de passe" data-ref="e1" value="${secret}"><iframe data-cadre="0"></iframe>`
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

  it("sur un site public, les erreurs de console ne sortent pas : elles peuvent venir d'un autre site", async () => {
    const { page, agir } = await lue({ html: FORMULAIRE }, SITE)
    page.erreur("écrite par un cadre")
    const { statut, corps } = await agir({ action: "read" })
    expect(statut).toBe(200)
    expect(corps.errors).toEqual([])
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
    // Le nom du bouton vient de la page accordée, et ne va qu'à l'utilisateur ; du site d'arrivée, rien.
    const { element, ...reste } = corps
    expect(element).toBe("Valider")
    expect(JSON.stringify(reste)).not.toMatch(/Compte privé|id=7|Valider/)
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

  it("une panne de Playwright devient une phrase fixe ; son détail va au journal, jamais le texte écrit", async () => {
    const journal: string[] = []
    const montage = await nouveau({ log: (...arguments_) => void journal.push(arguments_.map(String).join(" ")) })
    const page = await montage.ouvrir("ses_a", new FaussePage({ html: FORMULAIRE }))
    await montage.agir("ses_a", { action: "read" })
    const pannes = [
      ["elementHandle.fill: Timeout 5000ms exceeded.\nCall log:\n  - fill(\"confidentiel\")", "covered"],
      ["elementHandle.fill: Element is not attached to the DOM", "read"],
      ["elementHandle.fill: Error: Element is not an <input>\nCall log:\n  - fill(\"confidentiel\")", "read"],
    ]
    for (const [message, attendu] of pannes) {
      page.surGeste = () => {
        throw new Error(message)
      }
      const { statut, corps } = await montage.agir("ses_a", { action: "fill", ref: "e1", text: "confidentiel" })
      expect(statut).toBe(400)
      expect(corps.error).toContain(attendu)
      expect(corps.error).not.toMatch(/confidentiel|Call log|<input>/)
    }
    expect(journal.join("\n")).toContain("not an <input>")
    expect(journal.join("\n")).not.toContain("confidentiel")
  })

  it("la réponse nomme l'élément visé, même quand le geste l'a fait disparaître", async () => {
    const { page, agir } = await lue({ html: '<button aria-label="Saluer" data-ref="e1"></button><i data-ref="e2"></i>' })
    page.surGeste = () => {
      page.releve = () => "- text: Bonjour"
    }
    expect((await agir({ action: "click", ref: "e1" })).corps.element).toBe("Saluer")
    expect((await agir({ action: "read" })).corps.element).toBeUndefined()
  })

  it("le nom de l'élément ne porte jamais une valeur secrète ni le texte écrit", async () => {
    const secret = "valeur inventée"
    const html = `<input type="password" aria-label="Mot de passe" data-ref="e1" value="${secret}">
      <button aria-label="Copier ${secret}" data-ref="e2"></button><input aria-label="Nom" data-ref="e3">`
    const { agir } = await lue({ html })
    const copie = await agir({ action: "click", ref: "e2" })
    expect(copie.corps.element).toBe("Copier [hidden]")
    expect((await agir({ action: "fill", ref: "e1", text: "autre" })).corps.element).toBe("Mot de passe")
    expect((await agir({ action: "fill", ref: "e3", text: "confidentiel" })).corps.element).toBe("Nom")
  })

  it("un secret qui porte une apostrophe reste caché dans une ligne écrite entre apostrophes", async () => {
    const html = `<input type="password" aria-label="Clé" data-ref="e1" value="l'été2027">
      <button aria-label="Copier : l'été2027" data-ref="e2"></button>`
    const { page, agir } = await lue({ html })
    page.releve = () => "- 'button \"Copier : l''été2027\" [ref=e2]'"
    const { corps } = await agir({ action: "read" })
    expect(corps.snapshot).toBe("- 'button \"Copier : [hidden]\" [ref=e2]'")
    expect((await agir({ action: "click", ref: "e2" })).corps.element).toBe("Copier : [hidden]")
  })

  it("un nom fait du contenu d'un champ ne se montre pas ; celui de l'étiquette d'un champ, oui", async () => {
    const html = `<table><tbody><tr><td contenteditable="true" data-ref="e1">Salaire 3200</td></tr></tbody></table>
      <label><input type="checkbox" data-ref="e2">Autre : <input value="Awa"></label>
      <label>Prénom <input data-ref="e3"></label>`
    const { page, agir } = await lue({ html })
    page.releve = () => '- cell "Salaire 3200" [ref=e1]\n- checkbox "Autre : Awa" [ref=e2]\n- textbox "Prénom" [ref=e3]'
    await agir({ action: "read" })
    expect((await agir({ action: "click", ref: "e1" })).corps.element).toBeUndefined()
    expect((await agir({ action: "click", ref: "e2" })).corps.element).toBeUndefined()
    expect((await agir({ action: "click", ref: "e3" })).corps.element).toBe("Prénom")
  })

  it("un secret codé autrement dans une adresse reste caché, sans perdre le site ni les autres liens", async () => {
    const html = '<input type="password" aria-label="Clé" data-ref="e1" value="So(l) + été!">'
    const montage = await nouveau()
    const page = await montage.ouvrir("ses_a", new FaussePage({ html }))
    for (const code of ["So%28l%29+%2B+%C3%A9t%C3%A9%21", "So(l)%20+%20%c3%a9t%c3%a9!"]) {
      page.principal.adresse = `http://localhost:3000/entrer?cle=${code}`
      page.releve = () => `- /url: /suite?cle=${code}\n- /url: /prix%20bas`
      const { corps } = await montage.agir("ses_a", { action: "read" })
      expect(corps.url).toBe("http://localhost:3000/[hidden]")
      expect(corps.snapshot).toBe("- /url: [hidden]\n- /url: /prix%20bas")
    }
  })

  it("un nom pris dans un champ voisin, un texte modifiable ou un composant web ne se montre pas", async () => {
    const html = `<div contenteditable="true"><h1 id="titre">Mon texte</h1></div>
      <button aria-labelledby="titre" data-ref="e1"></button><button data-ref="e2"><i id="composant"></i></button>
      <form data-ref="e3"><input name="labels"></form><p><input type="checkbox"> <b data-ref="e4">Accepter</b></p>
      <label><input type="checkbox" data-ref="e5"> Accepter <input type="radio"></label>`
    const { page, agir } = await lue({ html })
    const document = page.principal.fenetre.document
    document.getElementById("composant")!.attachShadow({ mode: "open" }).innerHTML = "<input>"
    page.releve = () => ["e1", "e2", "e3", "e4", "e5"].map((ref) => `- button "Nom ${ref}" [ref=${ref}]`).join("\n")
    await agir({ action: "read" })
    const noms = []
    for (const ref of ["e1", "e2", "e3", "e4", "e5"]) {
      const { statut, corps } = await agir({ action: "click", ref })
      noms.push([statut, corps.element])
    }
    expect(noms).toEqual([[200, undefined], [200, undefined], [200, undefined], [200, "Nom e4"], [200, "Nom e5"]])
  })

  it("un nom d'élément trop long est coupé à 80 caractères", async () => {
    const { agir } = await lue({ html: `<button aria-label="${"x".repeat(200)}" data-ref="e1"></button>` })
    expect((await agir({ action: "click", ref: "e1" })).corps.element).toBe("x".repeat(80))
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

const BOUTIQUE = `
  <form action="https://boutique.example/recu?panier=7">
    <input aria-label="Nom" data-ref="e1"><button aria-label="Envoyer" data-ref="e2">Envoyer</button>
  </form>
  <select aria-label="Pays" data-ref="e3"><option value="fr">France</option><option value="cf">Centrafrique</option></select>
  <a href="https://ailleurs.example/aide?x=1" aria-label="Aide" data-ref="e4">Aide</a>`
const ENVOYER = { action: "click", ref: "e2" }

/** Un site public, ouvert et lu, avec le trajet entier d'un geste : ce que montre la carte, le clic, le geste. */
async function surLeSite(contenu: ConstructorParameters<typeof FaussePage>[0], options?: Parameters<typeof monter>[0]) {
  const { montage, page } = await lue(contenu, SITE, options)
  return {
    montage,
    page,
    billets: montage.billets,
    document: page.principal.fenetre.document,
    carte: (geste: Record<string, unknown>) => montage.ou("ses_a", geste),
    accorder: (geste: Record<string, unknown>, pendant?: () => unknown) => montage.accorder("ses_a", geste, pendant),
  }
}

describe("kua navigateur : les gestes accordés", () => {
  it("avant la carte, le courtier dit l'élément, l'option et où le geste envoie, et ne fait rien", async () => {
    const { montage, page, carte, billets } = await surLeSite({ html: BOUTIQUE })
    const recu = "https://boutique.example/recu?…"
    const cas = [
      [ENVOYER, { element: "Envoyer", role: "button", destination: recu }],
      [{ action: "fill", ref: "e1", text: "Awa" }, { element: "Nom", role: "textbox" }],
      [{ action: "press", ref: "e1", text: "Enter" }, { element: "Nom", role: "textbox", destination: recu }],
      [{ action: "press", ref: "e1", text: "Tab" }, { element: "Nom", role: "textbox" }],
      [{ action: "select", ref: "e3", text: "cf" }, { element: "Pays", role: "combobox", option: "Centrafrique" }],
      [{ action: "select", ref: "e3", text: "France" }, { element: "Pays", role: "combobox", option: "France" }],
      [{ action: "click", ref: "e4" }, { element: "Aide", role: "link", destination: "https://ailleurs.example/aide?…" }],
    ] as const
    const ici = (await montage.ou("ses_a")).corps
    expect(ici).not.toHaveProperty("element")
    for (const [geste, vu] of cas)
      expect(await carte(geste)).toEqual({ statut: 200, corps: { ...ici, ...vu, billet: expect.any(String) } })
    expect(new Set(billets).size).toBe(cas.length)
    expect(page.journal).toEqual([])
  })

  it("accordé, chaque geste part, et une seule fois", async () => {
    const { montage, page, accorder, billets } = await surLeSite({ html: BOUTIQUE })
    const gestes = [
      { action: "fill", ref: "e1", text: "Awa" },
      { action: "select", ref: "e3", text: "cf" },
      { action: "press", ref: "e1", text: "Enter" },
      ENVOYER,
    ]
    for (const geste of gestes) {
      const { statut, corps } = await accorder(geste)
      expect([geste, statut]).toEqual([geste, 200])
      expect(corps.snapshot).toContain("Envoyer")
    }
    const partis = [
      { geste: "fill", ref: "e1", valeur: "Awa" },
      { geste: "select", ref: "e3", valeur: "cf" },
      { geste: "press", valeur: "Enter" },
      { geste: "click", ref: "e2" },
    ]
    expect(page.journal).toEqual(partis)
    expect((await montage.agir("ses_a", { ...ENVOYER, accord: billets.at(-1) })).statut).toBe(400)
    expect(page.journal).toEqual(partis)
  })

  it("sans accord, ou avec celui d'un autre geste, rien ne part", async () => {
    const { montage, page, carte } = await surLeSite({ html: BOUTIQUE })
    const accord = "billet-invente"
    const jamais = async (geste: Record<string, unknown>) => {
      const { statut, corps } = await montage.agir("ses_a", geste)
      expect([geste, statut]).toEqual([geste, 400])
      expect(corps.error).toContain("Nothing was done")
    }
    for (const geste of [
      ENVOYER,
      { action: "fill", ref: "e1", text: "essai" },
      { action: "select", ref: "e3", text: "France" },
      { action: "press", ref: "e1", text: "Enter" },
      { ...ENVOYER, accord },
      { ...ENVOYER, accord: true },
    ])
      await jamais(geste)
    const donne = async (geste: Record<string, unknown>) => (await carte(geste)).corps.billet
    await jamais({ action: "click", ref: "e4", accord: await donne(ENVOYER) })
    await jamais({ action: "fill", ref: "e1", text: "Autre", accord: await donne({ action: "fill", ref: "e1", text: "Awa" }) })
    await jamais({ ...ENVOYER, accord: { billet: await donne(ENVOYER) } })
    expect((await montage.agir("ses_a", { action: "press", text: "Enter", accord })).statut).toBe(400)
    expect(page.journal).toEqual([])
  })

  it("nom, rôle, destination ou option changés pendant la carte : rien n'est fait, la page a changé", async () => {
    const long = `Envoyer ${"x".repeat(100)}`
    const choisir = { action: "select", ref: "e3", text: "cf" }
    type Site = Awaited<ReturnType<typeof surLeSite>>
    const cas: [Record<string, unknown>, (site: Site) => void][] = [
      [ENVOYER, ({ document }) => document.querySelector("button")!.setAttribute("aria-label", "Payer")],
      // La carte coupe un long nom : la suite, qu'elle ne montre pas, compte aussi.
      [ENVOYER, ({ document }) => document.querySelector("button")!.setAttribute("aria-label", `${long} et payer`)],
      [ENVOYER, ({ page }) => void (page.releve = () => `- link "${long}" [ref=e2]`)],
      [ENVOYER, ({ document }) => document.querySelector("form")!.setAttribute("action", "https://ailleurs.example/")],
      [ENVOYER, ({ document }) => document.querySelector("form")!.setAttribute("action", "https://boutique.example/recu?panier=8")],
      [choisir, ({ document }) => void (document.querySelectorAll("option")[1]!.textContent = "Tchad")],
    ]
    for (const [rang, [geste, changer]] of cas.entries()) {
      const site = await surLeSite({ html: BOUTIQUE.replace('aria-label="Envoyer"', `aria-label="${long}"`) })
      const { statut, corps } = await site.accorder(geste, () => changer(site))
      expect([rang, statut]).toEqual([rang, 400])
      expect(corps.error).toContain("page changed")
      expect(site.page.journal).toEqual([])
    }
  })

  it("deux cartes pour le même geste : chacune n'accorde que ce qu'elle montre", async () => {
    const { montage, page, document, carte } = await surLeSite({ html: BOUTIQUE })
    const premiere = (await carte(ENVOYER)).corps
    document.querySelector("form")!.setAttribute("action", "https://ailleurs.example/")
    const seconde = (await carte(ENVOYER)).corps
    expect([premiere.destination, seconde.destination]).toEqual(["https://boutique.example/recu?…", "https://ailleurs.example/"])
    const refuse = await montage.agir("ses_a", { ...ENVOYER, accord: premiere.billet })
    expect([refuse.statut, refuse.corps.error]).toEqual([400, expect.stringContaining("page changed")])
    expect(page.journal).toEqual([])
    expect((await montage.agir("ses_a", { ...ENVOYER, accord: seconde.billet })).statut).toBe(200)
    expect(page.journal).toEqual([{ geste: "click", ref: "e2" }])
  })

  it("élément remplacé par un autre tout pareil, ou disparu : rien n'est fait", async () => {
    for (const remplacer of [true, false]) {
      const { page, document, accorder } = await surLeSite({ html: BOUTIQUE })
      const { statut, corps } = await accorder(ENVOYER, () => {
        const bouton = document.querySelector("button")!
        if (remplacer) bouton.replaceWith(bouton.cloneNode(true))
        else bouton.remove()
      })
      expect([remplacer, statut]).toEqual([remplacer, 400])
      expect(corps.error).toContain("read")
      expect(page.journal).toEqual([])
    }
  })

  it("page rechargée ou partie ailleurs pendant la carte : rien n'est fait ; un repère d'avant ne pose pas de carte", async () => {
    const { montage, page, carte, accorder } = await surLeSite({ html: BOUTIQUE })
    expect((await accorder(ENVOYER, () => montage.courtier.refresh("ses_a"))).statut).toBe(400)
    const perime = await carte(ENVOYER)
    expect(perime.statut).toBe(400)
    expect(perime.corps.error).toContain("last snapshot")
    await montage.agir("ses_a", { action: "read" })
    const parti = await accorder(ENVOYER, () => void (page.principal.adresse = "https://ailleurs.example/"))
    expect(parti.statut).toBe(400)
    expect(parti.corps.error).toContain("another site")
    expect(page.journal).toEqual([])
  })

  it("champ secret : refusé avant la carte, et s'il le devient pendant ; l'utilisateur le remplit lui-même", async () => {
    const attributs = ["type=password", "autocomplete=one-time-code", "autocomplete=cc-number", "name=user_pass", ...NOMS_SECRETS]
    for (const attribut of attributs) {
      const html = `<label aria-label="Étiquette" data-ref="e2"><input ${attribut} aria-label="Champ" data-ref="e1"></label>`
      const { carte } = await surLeSite({ html })
      for (const geste of [
        { action: "fill", ref: "e1", text: "essai" },
        { action: "fill", ref: "e2", text: "essai" },
        { action: "press", ref: "e1", text: "Enter" },
        { action: "click", ref: "e1" },
      ]) {
        const { statut, corps } = await carte(geste)
        expect([attribut, geste, statut]).toEqual([attribut, geste, 400])
        expect(corps.error).toMatch(/not allowed.*user/)
      }
    }
    const { page, document, carte, accorder } = await surLeSite({
      html: `${BOUTIQUE}<input type="submit" name="reset-password" aria-label="Oublié" data-ref="e5">`,
    })
    const remplir = { action: "fill", ref: "e1", text: "essai" }
    const devenu = await accorder(remplir, () => document.querySelector("input")!.setAttribute("type", "password"))
    expect(devenu.statut).toBe(400)
    expect(page.journal).toEqual([])
    // Un bouton n'est pas un champ, même quand son nom parle de mot de passe.
    expect((await carte({ action: "click", ref: "e5" })).statut).toBe(200)
  })

  it("fichier, cadre d'un autre site, et ce qui porte un cadre : refusés avant la carte", async () => {
    const html = `<input type="file" aria-label="Fichier" data-ref="e1">
      <div aria-label="Boîte" data-ref="e2"><iframe aria-label="Cadre" data-ref="e3" data-cadre="0"></iframe></div>
      <button aria-label="Ici [ref=f1e1]" data-ref="e4"></button>`
    const cadres = [{ url: "https://pub.example/", html: '<button aria-label="Payer" data-ref="f1e1"></button>' }]
    const { page, carte } = await surLeSite({ html, cadres })
    for (const [geste, dit] of [
      [{ action: "click", ref: "f1e1" }, "another site"],
      [{ action: "click", ref: "e1" }, "File fields"],
      [{ action: "click", ref: "e2" }, "frame"],
    ] as const) {
      const { statut, corps } = await carte(geste)
      expect([geste, statut]).toEqual([geste, 400])
      expect(corps.error).toContain(dit)
    }
    expect(page.journal).toEqual([])
  })

  it("un texte ou une touche ne va qu'à l'élément de la carte, même si la page déplace le focus", async () => {
    for (const geste of [
      { action: "fill", ref: "e1", text: "essai" },
      { action: "press", ref: "e1", text: "Enter" },
    ]) {
      const { page, document, accorder } = await surLeSite({ html: `${BOUTIQUE}<input id="autre" aria-label="Autre">` })
      document.querySelector("input")!.addEventListener("focus", () => document.getElementById("autre")!.focus())
      expect([geste, (await accorder(geste)).statut]).toEqual([geste, 400])
      expect(page.journal).toEqual([])
    }
  })

  it("ce que la carte ne saurait pas nommer justement est refusé avant elle", async () => {
    const html = `<table><tbody><tr><td contenteditable="true" data-ref="e1">Salaire 3200</td></tr></tbody></table>
      <button data-ref="e2"></button><div data-ref="e3"><a href="https://ailleurs.example/">Aide</a><p>Bas</p></div>
      <select data-ref="e4"><option>France</option></select>`
    const releve = () =>
      '- cell "Salaire 3200" [ref=e1]\n- button [ref=e2]\n- group "Pied" [ref=e3]\n- combobox "Pays" [ref=e4]'
    const { page, carte } = await surLeSite({ html, releve })
    for (const geste of [
      { action: "click", ref: "e1" },
      { action: "click", ref: "e2" },
      { action: "click", ref: "e3" },
      { action: "select", ref: "e4", text: "Tchad" },
      { action: "press", text: "Enter" },
    ])
      expect([geste, (await carte(geste)).statut]).toEqual([geste, 400])
    expect(page.journal).toEqual([])
  })

  it("nom et destination trop longs : coupés, et la coupe se voit ; une valeur secrète y reste cachée", async () => {
    const secret = "valeur inventée"
    const html = `<input type="password" value="${secret}"><button aria-label="${"x".repeat(200)}" data-ref="e1"></button>
      <a href="https://ailleurs.example/${"y".repeat(400)}" aria-label="Copier ${secret}" data-ref="e2"></a>`
    const { carte } = await surLeSite({ html })
    expect((await carte({ action: "click", ref: "e1" })).corps.element).toBe(`${"x".repeat(79)}…`)
    const { element, destination } = (await carte({ action: "click", ref: "e2" })).corps
    expect(element).toBe("Copier [hidden]")
    expect(destination).toMatch(/^https:\/\/ailleurs\.example\/y+…$/)
    expect(String(destination)).toHaveLength(200)
  })

  it("le geste mène à un autre site : son contenu ne sort pas, et l'ancienne page n'est pas rendue comme un résultat", async () => {
    const { page, accorder } = await surLeSite({ html: BOUTIQUE })
    page.surGeste = () => {
      page.principal.adresse = "https://ailleurs.example/compte?id=7"
      page.titre = "Compte privé"
    }
    const parti = await accorder(ENVOYER)
    expect(parti.corps).toMatchObject({ moved: "https://ailleurs.example", snapshot: "" })
    expect(JSON.stringify(parti.corps)).not.toMatch(/Compte privé|id=7/)

    // Le passage attend la réponse de l'utilisateur, dans la fenêtre de l'éditeur.
    const passages: ((url: URL) => Promise<boolean>)[] = []
    const attend = await surLeSite(
      { html: BOUTIQUE },
      {
        network: async (_page, { approve }) => {
          passages.push(approve)
          return { active: true, authorize: () => undefined, close: async () => undefined }
        },
      },
    )
    attend.montage.courtier.bind(
      (route) => route,
      () => new Promise<boolean>(() => undefined),
    )
    const seconde = await attend.montage.ouvrir("ses_b", new FaussePage({ html: BOUTIQUE }), SITE)
    await attend.montage.agir("ses_b", { action: "read" })
    seconde.surGeste = () => void passages.at(-1)!(new URL("https://ailleurs.example/x"))
    const { statut, corps } = await attend.montage.accorder("ses_b", { action: "click", ref: "e4" })
    expect(statut).toBe(200)
    expect(corps).toMatchObject({ asks: "https://ailleurs.example", snapshot: "" })
    expect(corps).not.toHaveProperty("title")
  })

  it("l'élément a une seconde pour répondre ; sans réponse, rien ne se rejoue sans nouvelle carte", async () => {
    const { montage, page, accorder, billets } = await surLeSite({ html: BOUTIQUE })
    page.surGeste = () => {
      throw new Error("elementHandle.click: Timeout 1000ms exceeded.")
    }
    const { statut, corps } = await accorder(ENVOYER)
    expect([statut, corps.error]).toEqual([400, expect.stringContaining("did not respond")])
    page.surGeste = undefined
    expect((await montage.agir("ses_a", { ...ENVOYER, accord: billets.at(-1) })).statut).toBe(400)
    expect(page.journal).toEqual([])
    expect(page.delais).toEqual([1_000])
  })

  it("application locale : le courtier n'annonce rien, ne demande aucun accord, et laisse cinq secondes comme avant", async () => {
    const { montage, page, agir } = await lue({ html: `${BOUTIQUE}<input type="password" aria-label="Code" data-ref="e5">` })
    const ici = (await montage.ou("ses_a")).corps
    expect((await montage.ou("ses_a", { action: "fill", ref: "e5", text: "essai" })).corps).toEqual(ici)
    expect((await agir({ action: "fill", ref: "e5", text: "essai" })).statut).toBe(200)
    expect((await agir(ENVOYER)).statut).toBe(200)
    expect(page.delais).toEqual([5_000, 5_000])
  })
})
