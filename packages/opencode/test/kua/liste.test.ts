// kua_change: fichier propre à Kua (M4b-2, « vitesse et panne ») : `PUT /kua/modeles` (src/kua/jeton-route.ts).
// Le moteur est parti sans aucun modèle, notre serveur étant absent ; l'extension lui donne la liste ensuite, sans le
// relancer. Couture : les routes HTTP du vrai moteur, face à la vraie passerelle. Aucun réseau.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import path from "node:path"
import { configurerModeles } from "../../../kilo-vscode/src/kua/modeles"
import { JETON, lireListe } from "../../../../kua/passerelle/essais/outils.ts"
import {
  INVENTES,
  REPONSE,
  autorisation,
  cleInvente,
  dossierJetable,
  ecrire,
  erreurDe,
  lancerMoteur,
  servirPasserelle,
  servirPiege,
  texteDe,
} from "./moteur-kua"
import type { Moteur } from "./moteur-kua"

const MAX = 256 * 1024
const CLES = INVENTES.map(cleInvente)
const DEFAUT = `kua/${cleInvente("anthropic")}`

const dossier = await dossierJetable()
const projet = path.join(dossier.chemin, "projet")
const autre = path.join(dossier.chemin, "autre")
const secret = path.join(dossier.chemin, "secret.txt")

let passerelle: Awaited<ReturnType<typeof servirPasserelle>>
let piege: ReturnType<typeof servirPiege>
/** Parti sans modèle ; la liste lui est donnée au milieu des essais, qui se suivent. */
let moteur: Moteur
/** Parti sans modèle, lui aussi ; sa configuration globale porte un choix de l'utilisateur. */
let choisi: Moteur
const lances: Moteur[] = []
let liste: ReturnType<typeof configurerModeles>

type Config = {
  model?: string | null
  small_model?: string | null
  permission?: unknown
  provider?: { kua?: { whitelist?: string[] } }
}
const lireConfig = (cible: Moteur, dans = projet) => cible.lire<Config>("/config", dans)
const enPlace = async (cible = moteur, dans = projet) => (await lireConfig(cible, dans)).provider?.kua?.whitelist
const proposes = async (cible = moteur, dans = projet) => {
  const { providers } = await cible.lire<{ providers: { id: string; models: object }[] }>("/config/providers", dans)
  return providers.flatMap(({ id, models }) => Object.keys(models).map((cle) => `${id}/${cle}`)).sort()
}
/** Une copie de la liste, changée par l'essai. */
const changer = (changement: (copie: any) => void) => {
  const copie = structuredClone(liste)
  changement(copie)
  return JSON.stringify(copie)
}

beforeAll(async () => {
  passerelle = await servirPasserelle()
  piege = servirPiege()
  await ecrire(dossier.chemin, {
    "projet/a.txt": "",
    "autre/a.txt": "",
    "secret.txt": "secret-de-l-utilisateur",
    "maison-choix/.config/kua/kilo.json": JSON.stringify({ model: `kua/${cleInvente("qwen")}` }),
  })
  liste = configurerModeles(passerelle.adresse, { modeles: await lireListe(passerelle.passerelle) })
  const partirSansModele = (maison: string) =>
    lancerMoteur({
      maison: path.join(dossier.chemin, maison),
      configuration: configurerModeles(passerelle.adresse, undefined),
      env: { KUA_PASSERELLE_URL: passerelle.adresse },
    }).then((lance) => {
      lances.push(lance)
      return lance
    })
  moteur = await partirSansModele("maison")
  choisi = await partirSansModele("maison-choix")
}, 150_000)

afterAll(async () => {
  await Promise.all(lances.map((lance) => lance.arreter()))
  passerelle?.fermer()
  piege?.fermer()
  await dossier.supprimer()
}, 30_000)

/** Les types d'événements du moteur jusqu'à celui-ci, compris ; s'arrête aussi au bout de 20 s. */
async function evenementsJusqua(type: string, agir: () => Promise<unknown>): Promise<string[]> {
  const arret = AbortSignal.timeout(20_000)
  const reponse = await moteur.appeler("/global/event")
  const lecteur = reponse.body!.pipeThrough(new TextDecoderStream()).getReader()
  arret.addEventListener("abort", () => void lecteur.cancel())
  const vus: string[] = []
  let reste = ""
  let agi: Promise<unknown> | undefined
  while (!vus.includes(type)) {
    const { value, done } = await lecteur.read()
    if (done) break
    const blocs = (reste + value).split("\n\n")
    reste = blocs.pop() ?? ""
    for (const bloc of blocs) vus.push(/"type":"([^"]+)"/.exec(bloc)?.[1] ?? "")
    if (vus.includes("server.connected")) agi ??= agir()
  }
  await agi
  await lecteur.cancel()
  return vus
}

describe("kua liste au moteur", () => {
  test("sans le mot de passe du moteur, la liste est refusée et rien ne change", async () => {
    const statuts = []
    for (const authorization of ["", "Basic ", autorisation("faux"), `Bearer ${JETON}`])
      statuts.push((await moteur.donnerModeles(JSON.stringify(liste), { authorization })).status)
    expect(statuts).toEqual([401, 401, 401, 401])
    expect(await enPlace()).toEqual([])
    // Le témoin : avec le mot de passe, la même route lit le corps.
    expect((await moteur.donnerModeles("{}")).status).toBe(400)
  })

  test("un corps qui n'est pas la liste traduite par l'extension : 400, et rien ne change", async () => {
    const [cle] = CLES
    const mauvais = {
      vide: "",
      "pas du JSON": "liste",
      null: "null",
      tableau: "[]",
      "objet vide": "{}",
      "aucun modèle": JSON.stringify(configurerModeles(passerelle.adresse, undefined)),
      "champ en plus": changer((c) => (c.permission = { "*": "allow" })),
      "extension du moteur": changer((c) => (c.plugin = ["file:///tmp/a.js"])),
      "autre fournisseur": changer((c) => (c.provider.pirate = c.provider.kua)),
      "autre fournisseur permis": changer((c) => c.enabled_providers.push("anthropic")),
      "sans fournisseur permis": changer((c) => delete c.enabled_providers),
      "adresse commune": changer((c) => (c.provider.kua.options.baseURL = piege.adresse)),
      "variable d'environnement": changer((c) => c.provider.kua.env.push("ANTHROPIC_API_KEY")),
      "clé absente de la liste": changer((c) => c.provider.kua.whitelist.push("a/b")),
      "modèle absent de la liste": changer((c) => c.provider.kua.whitelist.pop()),
      "défaut hors de la liste": changer((c) => (c.model = "kua/a/b")),
      "défaut absent": changer((c) => (c.model = null)),
      "petit modèle hors de la liste": changer((c) => (c.small_model = "anthropic/a")),
      "champ de modèle en plus": changer((c) => (c.provider.kua.models[cle!].headers = { a: "b" })),
      "champ de modèle faux": changer((c) => (c.provider.kua.models[cle!].limit.context = "beaucoup")),
    }
    const statuts: Record<string, number> = {}
    for (const [nom, corps] of Object.entries(mauvais)) statuts[nom] = (await moteur.donnerModeles(corps)).status
    expect(statuts).toEqual(Object.fromEntries(Object.keys(mauvais).map((nom) => [nom, 400])))
    expect(await enPlace()).toEqual([])
  })

  test("une référence à un fichier ou à une variable : 400, sans la lire ni la répéter", async () => {
    const [cle] = CLES
    for (const reference of [`{file:${secret}}`, "{env:HOME}"]) {
      const reponse = await moteur.donnerModeles(changer((c) => (c.provider.kua.models[cle!].name = reference)))
      expect([reference, reponse.status]).toEqual([reference, 400])
      expect(await reponse.text()).not.toContain(reference)
    }
    expect(await enPlace()).toEqual([])
  })

  test("un corps de plus de 256 Ko : 400, et rien ne change", async () => {
    expect((await moteur.donnerModeles(JSON.stringify(liste).padEnd(MAX + 1))).status).toBe(400)
    expect(await enPlace()).toEqual([])
  })

  /** Une session travaille dans l'autre projet ; rend sa commande en cours, qui laisse ce témoin à la fin. */
  async function travailler(temoin: string) {
    const session = await moteur.ouvrirSession(autre)
    const commande = moteur.appeler(`/session/${session}/shell`, {
      projet: autre,
      methode: "POST",
      corps: JSON.stringify({
        agent: "code",
        model: { providerID: "kua", modelID: CLES[0] },
        command: `sleep 6 && touch ${JSON.stringify(temoin)}`,
      }),
    })
    const occupee = async () =>
      (await moteur.lire<Record<string, { type: string }>>("/session/status", autre))[session]?.type === "busy"
    for (let essai = 0; essai < 50 && !(await occupee()); essai++) await Bun.sleep(100)
    expect(await occupee()).toBe(true)
    return { commande }
  }

  test("pendant qu'une session travaille, dans n'importe quel projet : 409, et rien ne change ni ne s'arrête", async () => {
    const temoin = path.join(autre, "fini")
    const { commande } = await travailler(temoin)
    expect((await moteur.donnerModeles(JSON.stringify(liste))).status).toBe(409)
    expect(await enPlace()).toEqual([])
    await (await commande).text()
    expect(await Bun.file(temoin).exists()).toBe(true)
  })

  let conversation = ""
  let terminal = ""

  test("la liste, donnée sans relance : l'événement part, et le modèle répond dans un projet déjà ouvert", async () => {
    expect((await moteur.remettreJeton(JSON.stringify({ jeton: JETON }))).status).toBe(200)
    conversation = await moteur.ouvrirSession(projet)
    const ouvert = await moteur.appeler("/pty", {
      projet,
      methode: "POST",
      corps: JSON.stringify({ command: "sleep", args: ["120"], title: "essai" }),
    })
    terminal = ((await ouvert.json()) as { id: string }).id // as : contrat de la route
    expect(await proposes()).toEqual([])

    let statut = 0
    const vus = await evenementsJusqua("global.disposed", async () => {
      // Le corps le plus long permis.
      const reponse = await moteur.donnerModeles(JSON.stringify(liste).padEnd(MAX))
      statut = reponse.status
      expect(await reponse.text()).toBe("true")
    })
    expect(statut).toBe(200)
    expect(vus).toContain("global.disposed")

    // La configuration et les fournisseurs sont relus, dans chaque projet.
    for (const dans of [projet, autre]) {
      expect((await lireConfig(moteur, dans)).model).toBe(DEFAUT)
      expect(await proposes(moteur, dans)).toEqual(CLES.map((cle) => `kua/${cle}`).sort())
    }
    // Le jeton, remis avant, sert encore.
    for (const cle of CLES) expect(texteDe(await moteur.questionner(projet, cle))).toContain(REPONSE)
  })

  test("la conversation et le terminal ouverts avant la liste sont encore là", async () => {
    expect(await enPlace()).toEqual(liste.provider.kua.whitelist)
    const reponse = await moteur.demander(projet, conversation, { modele: cleInvente("qwen") })
    expect(await reponse.text()).toContain(REPONSE)
    const terminaux = await moteur.lire<{ id: string; status: string }[]>("/pty", projet)
    expect(terminaux.map(({ id, status }) => [id, status])).toEqual([[terminal, "running"]])
  })

  test("le reste de la configuration posée au lancement est gardé", async () => {
    const config = await lireConfig(moteur)
    expect(config.provider?.kua?.whitelist).toEqual(liste.provider.kua.whitelist)
    expect(config.permission).toMatchObject({ "*": "allow" })
  })

  test("une liste déjà pleine n'est pas remplacée : « false » le dit, et rien ne change", async () => {
    const reduite = configurerModeles(passerelle.adresse, {
      modeles: (await lireListe(passerelle.passerelle)).filter(({ fournisseur }) => fournisseur === "qwen"),
    })
    const reponse = await moteur.donnerModeles(JSON.stringify(reduite))
    expect([reponse.status, await reponse.text()]).toEqual([200, "false"])
    expect(await enPlace()).toEqual(liste.provider.kua.whitelist)
    expect(await proposes()).toEqual(CLES.map((cle) => `kua/${cle}`).sort())
  })

  test("une liste déjà pleine, une session travaille : « false » aussi, et son travail finit", async () => {
    const temoin = path.join(autre, "fini-pourvu")
    const { commande } = await travailler(temoin)
    const reponse = await moteur.donnerModeles(JSON.stringify(liste))
    expect([reponse.status, await reponse.text()]).toEqual([200, "false"])
    await (await commande).text()
    expect(await Bun.file(temoin).exists()).toBe(true)
  })

  test("un modèle à une autre adresse, ou d'un autre paquet, est refusé à l'appel : rien ne part", async () => {
    const detournee = changer((c) => {
      c.provider.kua.models[cleInvente("anthropic")].provider.api = `${piege.adresse}/v1/anthropic`
      c.provider.kua.models[cleInvente("openai")].provider.npm = `file://${secret}`
    })
    expect((await choisi.donnerModeles(detournee)).status).toBe(200)
    expect((await choisi.remettreJeton(JSON.stringify({ jeton: JETON }))).status).toBe(200)
    const recues = passerelle.recues.length
    const refus = async (nom: (typeof INVENTES)[number]) => erreurDe(await choisi.questionner(projet, cleInvente(nom)))
    expect(await refus("anthropic")).toContain("l'adresse est refusée")
    expect(await refus("openai")).toContain("Kua ne charge que ses propres paquets")
    expect(piege.recues).toEqual([])
    expect(passerelle.recues.length).toBe(recues)
  })

  test("le choix global de l'utilisateur est gardé quand la liste arrive", async () => {
    const lue = await lireConfig(choisi)
    expect(lue.provider?.kua?.whitelist).toEqual(liste.provider.kua.whitelist)
    expect(lue.model).toBe(`kua/${cleInvente("qwen")}`)
    expect(lue.small_model).toBe(liste.small_model)
  })

  test("moteur sans mot de passe : la liste est refusée, quelle que soit l'écriture du chemin", async () => {
    const ouvert = await lancerMoteur({
      maison: path.join(dossier.chemin, "maison-ouverte"),
      configuration: configurerModeles(passerelle.adresse, undefined),
      env: { KUA_PASSERELLE_URL: passerelle.adresse, KILO_SERVER_PASSWORD: "" },
    })
    lances.push(ouvert)
    expect((await ouvert.appeler("/global/health", { entetes: { authorization: "" } })).status).toBe(200)
    const chemins = ["/kua/modeles", "/kua/modeles?a=1", "/kua/%6Dodeles", "/%6Bua/modeles"]
    const acceptes = []
    for (const chemin of chemins)
      for (const authorization of ["", autorisation(""), autorisation()]) {
        const corps = JSON.stringify(liste)
        const reponse = await ouvert.appeler(chemin, { methode: "PUT", corps, entetes: { authorization } })
        if (reponse.ok) acceptes.push([chemin, authorization])
        if (chemin === "/kua/modeles") expect(reponse.status).toBe(401)
      }
    expect(acceptes).toEqual([])
    expect(await enPlace(ouvert)).toEqual([])
  }, 90_000)
})
