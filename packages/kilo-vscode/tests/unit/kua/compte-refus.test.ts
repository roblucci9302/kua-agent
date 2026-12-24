// kua_change: essais de Kua (M6a, « se connecter à Kua ») : ce que la connexion refuse. N'importe quelle page web peut ouvrir
// une adresse `kua://` sans question : seul un lien demandé par ce Mac, encore valable, a un effet. Mêmes coutures que
// compte-connexion.test.ts, plus un faux serveur qui répond de travers.
import { afterEach, describe, expect, it, setSystemTime } from "bun:test"
import * as fs from "node:fs"
import * as path from "node:path"
import { fauxServeur, fermer, fermerTout } from "./decor-acces"
import { coffreDuMac, poserAcces } from "./decor-coffre"
import {
  INCONNUE,
  INVITEE,
  MINUTE_MS,
  connecter,
  demander,
  ecouterConsole,
  fenetre,
  jusqua,
  repit,
  secretsDans,
  serveurDeKua,
  type Fenetre,
} from "./decor-compte"

afterEach(() => {
  setSystemTime()
  fermerTout()
})

const JETON = `kua_${"a".repeat(43)}`
const SECRET = "s".repeat(43)
const AUTRE = "t".repeat(43)
const ROUTE = "kua://kua.agent/kua/connexion"

/** Remet cette adresse à la fenêtre, et rend ce qu'elle a changé : états du panneau, mises au premier plan. */
async function effetDe(kua: Fenetre, lien: string) {
  const avant = { etats: kua.vue.etats().length, devant: kua.mises.devant }
  await kua.recevoir(lien)
  await repit()
  return { etats: kua.vue.etats().length - avant.etats, devant: kua.mises.devant - avant.devant }
}
const RIEN = { etats: 0, devant: 0 }

describe("kua compte refus", () => {
  it("déjà connecté : le lien d'une demande restée en attente montre Kua, sans recouvrir le chat ni rien envoyer", async () => {
    const serveur = await serveurDeKua()
    const coffre = coffreDuMac()
    const kua = await fenetre(coffre, serveur.adresse)
    await demander(serveur, kua)
    const demandes = await coffre.secrets.get("kua.connexion")
    const lien = await serveur.cliquer()
    await kua.recevoir(lien)
    await kua.vue.attendre("connecte")
    await repit()
    // Une autre fenêtre demandait un lien au même moment : son attente a été rangée après.
    await coffre.secrets.store("kua.connexion", demandes!)
    expect(await effetDe(kua, lien)).toEqual({ etats: 0, devant: 1 })
    expect(serveur.vers("/compte/jeton")).toHaveLength(1)
  })

  it("tentative inconnue : aucun effet, aucun appel au serveur, pas même au premier plan", async () => {
    const serveur = await serveurDeKua()
    const kua = await fenetre(coffreDuMac(), serveur.adresse)
    await demander(serveur, kua)
    const appels = serveur.appels.length
    for (const suite of [`tentative=${SECRET}&code=${AUTRE}`, `tentative=${SECRET}&erreur=expire`, "erreur=expire", ""])
      expect(await effetDe(kua, `${ROUTE}?${suite}`)).toEqual(RIEN)
    expect(serveur.appels).toHaveLength(appels)
    expect(kua.vue.etat().etape).toBe("lien")
  })

  it("tentative connue, code absent ou mal formé : aucun effet, et le vrai lien ouvre encore", async () => {
    const serveur = await serveurDeKua()
    const kua = await fenetre(coffreDuMac(), serveur.adresse)
    await demander(serveur, kua)
    const lien = await serveur.cliquer()
    const tentative = new URL(lien).searchParams.get("tentative")
    for (const suite of ["", "&code=", "&code=abc", `&code=${SECRET}x`, "&erreur=autre"])
      expect(await effetDe(kua, `${ROUTE}?tentative=${tentative}${suite}`)).toEqual(RIEN)
    expect(serveur.vers("/compte/jeton")).toEqual([])
    await kua.recevoir(lien)
    await kua.vue.attendre("connecte")
  })

  it("les adresses de Kilo et toute autre route n'ont aucun effet, même avec un lien valable", async () => {
    const serveur = await serveurDeKua()
    const kua = await fenetre(coffreDuMac(), serveur.adresse)
    await demander(serveur, kua)
    const suite = (await serveur.cliquer()).split("?")[1]
    for (const route of ["/kilocode/s/abc", "/kilocode/switch", "/kilocode/model", "/kua/connexion/", "/kua", "/KUA/connexion"])
      expect(await effetDe(kua, `kua://kua.agent${route}?${suite}&model=x&agent=code`)).toEqual(RIEN)
    expect(serveur.vers("/compte/jeton")).toEqual([])
  })

  it("l'extension n'ouvre qu'une porte aux adresses `kua://`, et c'est celle de la connexion", () => {
    const source = fs.readFileSync(path.resolve(import.meta.dir, "../../../src/extension.ts"), "utf8")
    expect(source.match(/registerUriHandler/g)).toHaveLength(1)
    const porte = source.slice(source.indexOf("registerUriHandler"), source.indexOf("registerUriHandler") + 400)
    expect(porte).toContain("recevoirAdresse(uri,")
    expect(source).not.toMatch(/\/kilocode\\?\/(s|switch|model)\b/)
    expect(source).not.toMatch(/openCloudSession|selectKiloModel/)
  })

  it("code faux : « ce lien a expiré », l'attente est effacée, et le vrai code n'ouvre plus rien", async () => {
    const serveur = await serveurDeKua()
    const coffre = coffreDuMac()
    const kua = await fenetre(coffre, serveur.adresse)
    await demander(serveur, kua)
    const lien = await serveur.cliquer()
    const faux = new URL(lien)
    faux.searchParams.set("code", SECRET)
    await kua.recevoir(faux.href)
    await kua.vue.attendre("expire")
    expect(kua.vue.etat()).toMatchObject({ adresse: INVITEE })
    expect(kua.vue.etat().erreur).toBeUndefined()
    expect(secretsDans(coffre.contenu())).toEqual([])
    expect(await effetDe(kua, lien)).toEqual(RIEN)
    expect(serveur.vers("/compte/jeton")).toHaveLength(1)
    expect(kua.chemins()).toEqual([])
  })

  it("lien refusé dans une fenêtre : l'autre, qui l'avait demandé, le dit aussi", async () => {
    const serveur = await serveurDeKua()
    const coffre = coffreDuMac()
    const [une, autre] = [await fenetre(coffre, serveur.adresse), await fenetre(coffre, serveur.adresse)]
    await demander(serveur, une)
    const faux = new URL(await serveur.cliquer())
    faux.searchParams.set("code", SECRET)
    await autre.recevoir(faux.href)
    await autre.vue.attendre("expire")
    await une.vue.attendre("expire")
  })

  it("l'heure du Mac a reculé : une attente et des envois datés du futur ne comptent plus", async () => {
    const serveur = await serveurDeKua()
    const coffre = coffreDuMac()
    const vraie = Date.now()
    setSystemTime(new Date(vraie + 60 * MINUTE_MS))
    const avant = await fenetre(coffre, serveur.adresse)
    for (const _ of [1, 2, 3]) {
      await demander(serveur, avant)
      await avant.vue.dire("changer")
    }
    setSystemTime(new Date(vraie))
    const kua = await fenetre(coffre, serveur.adresse)
    await demander(serveur, kua) // depuis « adresse », et sans être bloqué
    expect(serveur.vers("/compte/lien")).toHaveLength(4)
  })

  it("le panneau ne peut pas venir au premier plan : dit sans le contenu de l'erreur, et le lien ouvre encore", async () => {
    const lignes = ecouterConsole()
    const serveur = await serveurDeKua()
    const kua = await fenetre(coffreDuMac(), serveur.adresse)
    await demander(serveur, kua)
    const lien = await serveur.cliquer()
    kua.mises.panne = new Error(`échec pour ${lien} ${SECRET}`)
    await kua.recevoir(lien)
    await kua.vue.attendre("lien", ({ erreur }) => erreur === "serveur")
    expect(secretsDans(lignes.join("\n"))).toEqual([])
    kua.mises.panne = undefined
    await kua.recevoir(lien)
    await kua.vue.attendre("connecte")
  })

  it("lien servi deux fois : la seconde remise est ignorée, connecté ou non", async () => {
    const serveur = await serveurDeKua()
    const kua = await fenetre(coffreDuMac(), serveur.adresse)
    const lien = await connecter(serveur, kua)
    expect(await effetDe(kua, lien)).toEqual(RIEN)
    expect(serveur.vers("/compte/jeton")).toHaveLength(1)
    expect(kua.vue.etat().etape).toBe("connecte")
  })

  it("lien déjà ouvert ailleurs : le serveur renvoie « expire », et Kua le dit", async () => {
    const serveur = await serveurDeKua()
    const kua = await fenetre(coffreDuMac(), serveur.adresse)
    await demander(serveur, kua)
    await serveur.cliquer()
    const second = await serveur.cliquer()
    expect(new URL(second).searchParams.get("erreur")).toBe("expire")
    await kua.recevoir(second)
    await kua.vue.attendre("expire")
    expect(kua.mises.devant).toBe(1)
    expect(serveur.vers("/compte/jeton")).toEqual([])
    await kua.vue.dire("renvoyer")
    await kua.vue.attendre("lien")
  })

  it("attente échue : le lien est ignoré sans appel, l'écran dit « expire », et la fenêtre rouverte ne la montre plus", async () => {
    const serveur = await serveurDeKua()
    const coffre = coffreDuMac()
    const kua = await fenetre(coffre, serveur.adresse)
    await demander(serveur, kua)
    const lien = await serveur.cliquer()
    setSystemTime(new Date(Date.now() + 15 * MINUTE_MS + 1))
    await kua.recevoir(lien)
    await kua.vue.attendre("expire")
    expect(serveur.vers("/compte/jeton")).toEqual([])
    expect(kua.mises.devant).toBe(0)
    const rouverte = await fenetre(coffre, serveur.adresse)
    await rouverte.vue.attendre("adresse")
  })

  it("l'attente échoit sous les yeux de l'utilisateur : l'écran passe seul à « expire »", async () => {
    const serveur = await serveurDeKua()
    const coffre = coffreDuMac()
    const vraie = Date.now()
    setSystemTime(new Date(vraie - 15 * MINUTE_MS + 2_500))
    await demander(serveur, await fenetre(coffre, serveur.adresse))
    setSystemTime()
    const kua = await fenetre(coffre, serveur.adresse)
    await kua.vue.attendre("lien")
    await kua.vue.attendre("expire")
    expect(kua.vue.etat().adresse).toBe(INVITEE)
  })

  it("quatre adresses demandées : seules les trois dernières attentes sont gardées", async () => {
    const serveur = await serveurDeKua()
    const coffre = coffreDuMac()
    const kua = await fenetre(coffre, serveur.adresse)
    await demander(serveur, kua)
    const premier = await serveur.cliquer()
    for (const rang of [1, 2, 3]) {
      await kua.vue.dire("changer")
      await demander(serveur, kua, `autre-${rang}@exemple.test`)
    }
    expect(secretsDans(coffre.contenu())).toHaveLength(6) // une tentative et un vérificateur chacune
    expect(await effetDe(kua, premier)).toEqual(RIEN)
    expect(serveur.vers("/compte/jeton")).toEqual([])
  })

  it("tentative d'un autre serveur : ignorée, aucun des deux n'est appelé", async () => {
    const [ancien, nouveau] = [await serveurDeKua(), await serveurDeKua()]
    const coffre = coffreDuMac()
    await demander(ancien, await fenetre(coffre, ancien.adresse))
    const kua = await fenetre(coffre, nouveau.adresse)
    await kua.vue.attendre("adresse")
    expect(await effetDe(kua, await ancien.cliquer())).toEqual(RIEN)
    expect(ancien.vers("/compte/jeton")).toEqual([])
    expect(nouveau.appels).toEqual([])
  })

  it("jeton d'un autre serveur : il ne part ni au serveur du moment, ni au moteur ; Kua demande de se connecter", async () => {
    const serveur = await serveurDeKua()
    const coffre = coffreDuMac()
    await poserAcces(coffre, "https://ancien.exemple.test", JETON)
    const kua = await fenetre(coffre, serveur.adresse)
    await kua.vue.attendre("adresse")
    expect(serveur.appels).toEqual([])
    expect(kua.chemins()).toEqual([])
    expect(kua.acces.etat().kuaPanne).toBe("connexion")
    await poserAcces(coffre, "https://autre.exemple.test", JETON) // rangé par une autre fenêtre, réglée autrement
    await repit()
    expect([serveur.appels, kua.chemins(), kua.vue.etat().etape]).toEqual([[], [], "adresse"])
  })

  it("coffre illisible ou jeton mal formé : Kua demande de se connecter", async () => {
    const serveur = await serveurDeKua()
    for (const abimer of [
      (texte: string) => texte.slice(1),
      (texte: string) => texte.replace(JETON, "avec un espace"),
      () => JSON.stringify({ adresse: 1, jeton: null }),
    ]) {
      const coffre = coffreDuMac()
      await poserAcces(coffre, serveur.adresse, JETON)
      const [cle] = coffre.cles()
      await coffre.secrets.store(cle!, abimer((await coffre.secrets.get(cle!))!))
      const kua = await fenetre(coffre, serveur.adresse)
      await kua.vue.attendre("adresse")
    }
    expect(serveur.appels).toEqual([])
  })

  it("adresse mal écrite : dite sous le champ, sans appel", async () => {
    const serveur = await serveurDeKua()
    const { vue } = await fenetre(coffreDuMac(), serveur.adresse)
    await vue.attendre("adresse")
    for (const adresse of ["", "invitee", "invitee@", "a b@exemple.test", `${"a".repeat(250)}@exemple.test`]) {
      await vue.dire("envoyer", adresse)
      await vue.attendre("adresse", (etat) => etat.erreur === "adresse" && etat.adresse === adresse)
    }
    expect(serveur.appels).toEqual([])
    await vue.dire("envoyer", `  ${INVITEE} `)
    await vue.attendre("lien", ({ erreur, adresse }) => erreur === undefined && adresse === INVITEE)
  })

  it("adresse non invitée : le même état que pour une invitée, à l'adresse près", async () => {
    const serveur = await serveurDeKua()
    const vues = []
    for (const adresse of [INVITEE, INCONNUE]) {
      const kua = await fenetre(coffreDuMac(), serveur.adresse)
      await demander(serveur, kua, adresse)
      vues.push(JSON.stringify(kua.vue.etats()).replaceAll(adresse, "…"))
    }
    expect(vues[1]).toBe(vues[0]!)
    expect(serveur.envois.map((envoi) => envoi.adresse)).toEqual([INVITEE])
  })

  it("serveur injoignable : dit, l'adresse gardée, et rien n'est mis en attente", async () => {
    const serveur = await serveurDeKua()
    const coffre = coffreDuMac()
    const { vue } = await fenetre(coffre, serveur.adresse)
    await vue.attendre("adresse")
    await serveur.couper()
    await vue.dire("envoyer", INVITEE)
    await vue.attendre("adresse", ({ erreur }) => erreur === "serveur")
    expect(vue.etat().adresse).toBe(INVITEE)
    expect(vue.etat().reessayer).toBeFalsy()
    expect(coffre.contenu()).toBe("")
    serveur.rouvrir()
    await vue.dire("envoyer", INVITEE)
    await vue.attendre("lien", ({ erreur }) => erreur === undefined)
  })

  it("réponse de travers au lien demandé : panne, redirection, trop longue, illisible ; jamais « lien »", async () => {
    const ailleurs = await fauxServeur(JSON.stringify({ tentative: SECRET }))
    const corps = JSON.stringify({ tentative: SECRET, expire: "2026-12-24T00:00:00.000Z" })
    const reponses = [
      () => new Response(corps, { status: 500 }),
      () => new Response(null, { status: 307, headers: { location: `${ailleurs.adresse}/compte/lien` } }),
      () => new Response(corps.padEnd(64 * 1024)),
      () => new Response(`${corps}!`),
      () => Response.json({ tentative: "courte" }),
      () => Response.json({ tentative: null }),
    ]
    const scene = { repondre: reponses[0]! }
    const serveur = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => scene.repondre() })
    fermer(() => void serveur.stop(true))
    const { vue } = await fenetre(coffreDuMac(), `http://127.0.0.1:${serveur.port}`)
    await vue.attendre("adresse")
    for (const repondre of reponses) {
      scene.repondre = repondre
      const avant = vue.etats().length
      await vue.dire("envoyer", INVITEE)
      await jusqua(() => vue.etats().length >= avant + 2 && !vue.etat().occupe, "une réponse au panneau")
      expect(vue.etat()).toMatchObject({ etape: "adresse", erreur: "serveur" })
    }
    expect(ailleurs.demandes).toEqual([])
    scene.repondre = () => new Response(corps)
    await vue.dire("envoyer", INVITEE)
    await vue.attendre("lien")
  })

  it("échange : une panne du serveur n'est pas un refus, et une réponse sans jeton valable ne connecte pas", async () => {
    const reponses: Record<string, () => Response> = {
      "/compte/lien": () => Response.json({ tentative: SECRET }),
      "/compte/jeton": () => Response.json({ jeton: "avec un espace" }),
    }
    const serveur = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: ({ url }) => reponses[new URL(url).pathname]?.() ?? new Response(null, { status: 404 }),
    })
    fermer(() => void serveur.stop(true))
    const coffre = coffreDuMac()
    const kua = await fenetre(coffre, `http://127.0.0.1:${serveur.port}`)
    await kua.vue.attendre("adresse")
    await kua.vue.dire("envoyer", INVITEE)
    await kua.vue.attendre("lien")
    await kua.recevoir(`${ROUTE}?tentative=${SECRET}&code=${AUTRE}`)
    await kua.vue.attendre("lien", ({ erreur, reessayer }) => erreur === "serveur" && reessayer === true)
    reponses["/compte/jeton"] = () => new Response(null, { status: 503 })
    const avant = kua.vue.etats().length
    await kua.vue.dire("reessayer")
    await jusqua(() => kua.vue.etats().length >= avant + 2 && !kua.vue.etat().occupe, "une réponse au panneau")
    expect(kua.vue.etat()).toMatchObject({ etape: "lien", erreur: "serveur", reessayer: true })
    reponses["/compte/jeton"] = () => new Response(null, { status: 401 })
    await kua.vue.dire("reessayer")
    await kua.vue.attendre("expire")
    expect(kua.chemins()).toEqual([])
    expect(coffre.contenu()).not.toContain("espace")
  })

  it("trois envois par quart d'heure pour une adresse : ensuite plus d'appel, et le panneau sait jusqu'à quand", async () => {
    const serveur = await serveurDeKua()
    const coffre = coffreDuMac()
    const kua = await fenetre(coffre, serveur.adresse)
    const debut = Date.now()
    await demander(serveur, kua)
    for (const nombre of [2, 3]) {
      expect(kua.vue.etat().renvoiLe).toBeUndefined()
      await kua.vue.dire("renvoyer")
      await jusqua(() => serveur.vers("/compte/lien").length === nombre, "une demande de plus")
      await kua.vue.attendre("lien")
    }
    const jusquA = kua.vue.etat().renvoiLe ?? 0
    expect(jusquA).toBeGreaterThanOrEqual(debut + 15 * MINUTE_MS)
    expect(jusquA).toBeLessThan(Date.now() + 15 * MINUTE_MS + 1)
    await kua.vue.dire("renvoyer")
    await repit()
    // Ni en changeant d'adresse et en revenant, ni avec des majuscules, ni dans une autre fenêtre.
    await kua.vue.dire("changer")
    await kua.vue.attendre("adresse")
    await kua.vue.dire("envoyer", INVITEE.toUpperCase())
    await kua.vue.attendre("lien", ({ renvoiLe }) => renvoiLe === jusquA)
    const autre = await fenetre(coffre, serveur.adresse)
    await autre.vue.attendre("lien", ({ renvoiLe }) => renvoiLe === jusquA)
    await autre.vue.dire("renvoyer")
    await repit()
    expect(serveur.vers("/compte/lien")).toHaveLength(3)
    // Une autre adresse n'est pas bloquée ; celle-ci se rouvre au bout du quart d'heure.
    await kua.vue.dire("changer")
    await kua.vue.attendre("adresse")
    await kua.vue.dire("envoyer", INCONNUE)
    await kua.vue.attendre("lien", ({ adresse, renvoiLe }) => adresse === INCONNUE && renvoiLe === undefined)
    setSystemTime(new Date(jusquA + 1))
    const plusTard = await fenetre(coffre, serveur.adresse)
    await plusTard.vue.attendre("lien")
    await plusTard.vue.dire("changer")
    await demander(serveur, plusTard)
    expect(serveur.vers("/compte/lien")).toHaveLength(5)
  })

  it("rien de secret à la console ni au panneau, quand le lien est refusé ou le serveur coupé", async () => {
    const lignes = ecouterConsole()
    const serveur = await serveurDeKua()
    const kua = await fenetre(coffreDuMac(), serveur.adresse)
    await demander(serveur, kua)
    const lien = await serveur.cliquer()
    await serveur.couper()
    await kua.recevoir(lien)
    await kua.vue.attendre("lien", ({ erreur }) => erreur === "serveur")
    serveur.rouvrir()
    await kua.vue.dire("changer")
    await kua.vue.dire("reessayer") // le code gardé en mémoire est oublié avec l'étape
    await repit()
    expect(kua.vue.etat().etape).toBe("adresse")
    const faux = new URL(lien)
    faux.searchParams.set("code", SECRET)
    await kua.recevoir(faux.href)
    await kua.vue.attendre("expire")
    await kua.recevoir(`${ROUTE}?tentative=${SECRET}&code=${AUTRE}`)
    await repit()
    expect(secretsDans(JSON.stringify(kua.vue.messages))).toEqual([])
    expect(secretsDans(lignes.join("\n"))).toEqual([])
  })

  it("un message du panneau mal formé ne fait rien", async () => {
    const serveur = await serveurDeKua()
    const { vue } = await fenetre(coffreDuMac(), serveur.adresse)
    await vue.attendre("adresse")
    const avant = vue.etats().length
    for (const message of [{}, { geste: "inconnu" }, { geste: "envoyer" }, { geste: "envoyer", adresse: 4 }, { geste: 3 }])
      await vue.recevoir({ type: "kuaConnexion", ...message })
    for (const geste of ["renvoyer", "changer", "reessayer"]) await vue.dire(geste)
    await repit()
    expect(vue.etats()).toHaveLength(avant)
    expect(serveur.appels).toEqual([])
  })
})
