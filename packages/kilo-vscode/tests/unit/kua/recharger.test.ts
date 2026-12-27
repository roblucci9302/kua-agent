// kua_change: fichier propre à Kua. Le modèle affiché reste le même après « Recharger », fichier de réglages sain, changé ou
// abîmé. Couture : deux vrais KiloProvider (le chat et les Réglages) face au vrai moteur, sur cette machine ; le modèle est
// celui que choisit le vrai composeur (webview-ui/src/context/model-selection.ts) avec les messages reçus. Aucun réseau.
import { afterAll, beforeAll, describe, expect, it } from "bun:test"
import { writeFile } from "node:fs/promises"
import path from "node:path"
import { createKiloClient } from "@kilocode/sdk/v2/client"
import { dossierJetable, ecrire, lancerMoteur, autorisation, type Moteur } from "../../../../opencode/test/kua/moteur-kua"
import { appliquerCoupures } from "../../../src/kua/coupures"
import { resolveModelSelection } from "../../../webview-ui/src/context/model-selection"
import { creerAcces } from "../../../src/kua/acces"
import { annonce, fauxServeur, fermerTout, JETON, liste } from "./decor-acces"
import { coffreDuMac, poserAcces } from "./decor-coffre"
import { preparerProjet } from "../../../../../kua/ecran/reglages-serveurs.mjs"

// Le double de vscode vient du préchargement commun (tests/setup/vscode-mock.ts).
const { KiloProvider } = await import("../../../src/KiloProvider")

const MODELE = { providerID: "kua", modelID: "qwen/zorglub-9" }
const DELAI = 60_000
/** Sans rien de neuf pendant ce temps, et aucune demande en route : tout est arrivé. */
const CALME_MS = 1_000
// [DEBUG-r3ch] mesure provisoire
const RETARD = Number(process.env.DEBUG_RETARD ?? 0)
const TOURS = Number(process.env.DEBUG_TOURS ?? 0)

const SAIN = `{\n  "username": "avant",\n  "mcp": { "absent": { "type": "local", "command": ["kua-commande-absente"] } }\n}\n`
const CHANGE = SAIN.replace("avant", "apres")
const ABIME = SAIN.slice(0, SAIN.lastIndexOf("}"))

type Message = { type: string; [cle: string]: unknown }
type Interne = {
  connectionState: string
  fetchAndSendProviders: () => Promise<void>
  fetchAndSendConfig: () => Promise<void>
  fetchAndSendAgents: () => Promise<void>
  reload: () => Promise<void>
  dispose: () => void
  handleEvent: (evenement: object, dossier?: string) => void
  postMessage: (message: unknown) => void
  [cle: string]: unknown
}

const dossier = await dossierJetable()
const maison = path.join(dossier.chemin, "maison")
const projet = path.join(dossier.chemin, "projet")
const reglages = path.join(maison, ".config/kua/kilo.jsonc")
let moteur: Moteur
let racine = ""
let acces: ReturnType<typeof creerAcces>

beforeAll(async () => {
  await ecrire(dossier.chemin, { "projet/a.txt": "", "maison/.config/kua/kilo.jsonc": SAIN })
  for (const args of [["init", "-q", "-b", "main"], ["add", "a.txt"], ["-c", "user.name=essai", "-c", "user.email=essai@example.invalid", "commit", "-q", "-m", "depart"]])
    Bun.spawnSync(["git", "-C", projet, ...args])
  preparerProjet({ dossier: projet })
  // Comme dans l'application : Kua s'ouvre sans modèle, on se connecte, puis la liste est donnée au moteur en marche.
  const serveur = await fauxServeur(liste(annonce()))
  const coffre = coffreDuMac()
  acces = creerAcces(() => coffre.secrets, { KUA_PASSERELLE_URL: serveur.adresse })
  const vide = await acces.preparer()
  const env = appliquerCoupures(maison, {}, vide)
  moteur = await lancerMoteur({
    maison,
    configuration: JSON.parse(env.KILO_CONFIG_CONTENT ?? "{}"),
    env: { KUA_PASSERELLE_URL: serveur.adresse, KILO_EXPERIMENTAL_DISABLE_FILEWATCHER: "" },
  })
  racine = /listening on (http:\/\/[^\s/]+)/.exec(moteur.sortie())![1]!
  await vide.remettre(Number(new URL(racine).port), atob(autorisation().slice("Basic ".length)).slice("kilo:".length))
  await poserAcces(coffre, serveur.adresse, JETON)
  while (!acces.pleine()) await Bun.sleep(50)
}, DELAI)

afterAll(async () => {
  await moteur?.arreter()
  fermerTout()
  await dossier.supprimer()
}, DELAI)

/** Le chat et les Réglages ouverts sur ce projet, prévenus par le vrai flux d'événements du moteur. */
async function ouvrir() {
  const journal: string[] = []
  const depart = Date.now()
  const noter = (texte: string) => void journal.push(`${Date.now() - depart} ms  ${texte}`)
  let enRoute = 0
  let dernier = Date.now()
  const suivre = async (demande: Request) => {
    const nom = `${demande.method} ${new URL(demande.url).pathname}`
    if (nom.endsWith("/global/event")) return fetch(demande)
    enRoute++
    const debut = Date.now()
    noter(`${nom} part`)
    try {
      await Bun.sleep(Math.random() * RETARD)
      const reponse = await fetch(demande)
      noter(`${nom} : ${reponse.status} en ${Date.now() - debut} ms`)
      if (!reponse.ok) noter(await reponse.clone().text())
      return reponse
    } catch (erreur) {
      noter(`${nom} : ${String(erreur)}`)
      throw erreur
    } finally {
      enRoute--
      dernier = Date.now()
    }
  }
  const client = createKiloClient({
    baseUrl: racine,
    headers: { Authorization: autorisation() },
    fetch: Object.assign(suivre, { preconnect: fetch.preconnect }) as typeof fetch, // as : le SDK n'appelle qu'avec une Request
  })
  const panneau = (nom: string) => {
    const messages: Message[] = []
    const service = {
      getClient: () => client,
      kuaAcces: acces,
      drainPendingPrompts: async () => {},
      resolveEventSessionId: () => undefined,
      unregisterVisible: () => {},
      unregisterAttached: () => {},
    }
    // as : l'essai lit et remplace des membres privés, comme ceux de Kilo
    const lui = new KiloProvider({} as never, service as never, undefined, { rootDirectory: () => projet }) as unknown as Interne
    lui.connectionState = "connected"
    lui.postMessage = (message) => {
      const recu = message as Message // as : tout message du panneau porte son type
      messages.push(recu)
      dernier = Date.now()
      noter(`${nom} reçoit ${recu.type}${recu.type === "providersLoaded" ? ` ${JSON.stringify({ ready: recu.ready, connected: recu.connected, loadFailed: recu.loadFailed })}` : ""}`)
    }
    for (const suite of ["IndexingStatus", "Notifications"]) lui[`fetchAndSend${suite}`] = async () => {}
    return { lui, messages }
  }
  const [chat, pageReglages] = [panneau("chat"), panneau("réglages")]
  // Le flux s'éteint avec le moteur : l'abandonner lèverait une erreur dans l'essai.
  const vue = { fermee: false }
  const { stream } = await client.global.event()
  void (async () => {
    for await (const { payload, directory } of stream) {
      if (vue.fermee) return
      if (payload.type === "sync" || payload.type === "server.heartbeat") continue
      noter(`événement ${payload.type} ${directory ?? ""}`)
      if (directory && directory !== "global" && directory !== projet) continue
      for (const { lui } of [chat, pageReglages]) lui.handleEvent(payload, directory)
    }
  })().catch(() => {})
  const calme = async () => {
    const limite = Date.now() + 30_000
    while ((enRoute > 0 || Date.now() - dernier < CALME_MS) && Date.now() < limite) await Bun.sleep(20)
    noter(`calme, ${enRoute} demande(s) en route`)
  }
  for (const { lui } of [chat, pageReglages])
    await Promise.all([lui.fetchAndSendProviders(), lui.fetchAndSendConfig(), lui.fetchAndSendAgents()])
  await calme()
  return {
    chat: chat.messages,
    reglages: pageReglages.messages,
    page: pageReglages.lui,
    calme,
    recharger: async () => {
      noter("--- Recharger")
      await pageReglages.lui.reload()
      await calme()
    },
    journal: () => journal.join("\n"),
    fermer: () => {
      vue.fermee = true
      chat.lui.dispose()
      pageReglages.lui.dispose()
    },
  }
}

/** Le modèle que montre le composeur d'une conversation neuve, après ces messages. */
function affiche(messages: readonly Message[]) {
  const fournisseurs = messages.findLast(({ type }) => type.startsWith("providers"))
  const reglagesLus = messages.findLast(({ type }) => type === "configLoaded" || type === "configUpdated")
  if (fournisseurs?.type !== "providersLoaded") return null
  const defaut = (reglagesLus?.config as { model?: string } | undefined)?.model // as : la configuration du moteur
  const [providerID = "", ...reste] = (defaut ?? "").split("/")
  return resolveModelSelection({
    providers: fournisseurs.providers as never, // as : le message même que lit le composeur
    connected: fournisseurs.connected as string[], // as : idem
    ready: fournisseurs.ready as boolean, // as : idem
    organizationId: fournisseurs.ready === false ? undefined : ((fournisseurs.organizationId as string | undefined) ?? null), // as : idem
    fallback: { providerID, modelID: reste.join("/") },
  })
}

describe("kua modele apres Recharger", () => {
  for (const [nom, texte] of [
    ["fichier sain, inchangé", SAIN],
    ["fichier sain, changé", CHANGE],
    ["fichier abîmé", ABIME],
  ] as const)
    it(nom, async () => {
      const vue = await ouvrir()
      try {
        expect(affiche(vue.chat), vue.journal()).toEqual(MODELE)
        await writeFile(reglages, texte)
        await vue.recharger()
        if (JSON.stringify(affiche(vue.chat)) !== JSON.stringify(MODELE)) console.log(vue.journal(), moteur.sortie().slice(-20_000))
        expect(affiche(vue.chat)).toEqual(MODELE)
      } finally {
        vue.fermer()
      }
    }, DELAI)
})

// [DEBUG-r3ch] mesure provisoire : combien de fois, et avec quel journal
if (TOURS > 0)
  it("mesure", async () => {
    const comptes: Record<string, number> = {}
    for (let i = 0; i < TOURS; i++) {
      const cas = ["inchange", "change", "abime"][i % 3]!
      const vue = await ouvrir()
      if (i % 2) {
        const { bindings } = vue.reglages.findLast(({ type }) => type.startsWith("config")) as any
        await (vue.page as any).handleUpdateConfig({ username: `enregistre-${i}` }, {}, [], [], bindings?.global?.id ?? bindings?.global)
        await vue.calme()
      }
      const texte = cas === "inchange" ? await Bun.file(reglages).text() : cas === "change" ? SAIN.replace("avant", `tour-${i}`) : SAIN.replace("avant", `tour-${i}`).slice(0, -3)
      await writeFile(reglages, texte)
      await vue.recharger()
      const bon = JSON.stringify(affiche(vue.chat)) === JSON.stringify(MODELE)
      comptes[`${cas} ${bon ? "gardé" : "PERDU"}`] = (comptes[`${cas} ${bon ? "gardé" : "PERDU"}`] ?? 0) + 1
      if (!bon || i < 3) console.log(`[DEBUG-r3ch] tour ${i} ${cas} ${bon ? "gardé" : "PERDU"}\n${vue.journal()}`)
      vue.fermer()
    }
    console.log("[DEBUG-r3ch] bilan", JSON.stringify(comptes))
    console.log(moteur.sortie().split("\n").filter((l) => /ERROR|WARN|valid effect/.test(l)).slice(-60).join("\n"))
  }, 1_200_000)
