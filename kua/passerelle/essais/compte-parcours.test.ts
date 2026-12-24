// Couture : le vrai serveur HTTP, puis le lanceur et la commande d'administration lancés sous Node 22 ; ailleurs, la
// passerelle vue de l'extérieur. Faux service d'e-mails, faux modèle.
import { afterEach, describe, expect, spyOn, test } from "bun:test"
import { spawn } from "node:child_process"
import type { ChildProcess } from "node:child_process"
import http from "node:http"
import type { AddressInfo } from "node:net"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { TABLE } from "../prix.ts"
import { creerServeur } from "../serveur.ts"
import {
  ADRESSE_ESSAI,
  ADRESSE_PUBLIQUE,
  INCONNUE,
  INVITEE,
  SECRET_ADMIN,
  administrer,
  attendreRefus,
  cliquer,
  connecter,
  creerBancComptes,
  defiDe,
  demanderLien,
  echanger,
  espionner,
  hasard,
  inviter,
  lienRecu,
  lireJetonRendu,
  lireJson,
  ouvrir,
  poster,
  revoquer,
  vue,
} from "./compte-outils.ts"
import type { AppelNote, Passerelle } from "./compte-outils.ts"
import {
  CHEMINS,
  FLUX,
  JOUR,
  TEMOIN_REPONSE,
  USAGE_ATTENDU,
  corpsAgent,
  coutDe,
  demande,
  enteteJeton,
} from "./outils.ts"

const DOSSIER = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const DELAI_ESSAI_MS = 60_000
const ATTENTE_DEPART_MS = 20_000

const serveurs: http.Server[] = []
const processus: ChildProcess[] = []

afterEach(() => {
  for (const lance of processus.splice(0)) lance.kill("SIGKILL")
  for (const serveur of serveurs.splice(0)) {
    serveur.closeAllConnections()
    serveur.close()
  }
})

async function ecouter(serveur: http.Server): Promise<number> {
  serveurs.push(serveur)
  await new Promise<void>((resoudre) => serveur.listen(0, "127.0.0.1", resoudre))
  return (serveur.address() as AddressInfo).port // un serveur en écoute sur un port rend toujours cette forme
}

/** Un port libre à l'instant : l'adresse publique doit être connue avant le démarrage. */
async function trouverPort(): Promise<number> {
  const serveur = http.createServer()
  const port = await ecouter(serveur)
  await new Promise((resoudre) => serveur.close(resoudre))
  return port
}

function lancer(fichier: string, parametres: string[], environnement: Record<string, string>) {
  const lance = spawn("node", [path.join(DOSSIER, fichier), ...parametres], {
    env: { PATH: process.env.PATH ?? "", ...environnement },
    stdio: ["ignore", "pipe", "pipe"],
  })
  processus.push(lance)
  const sortie = { texte: "" }
  const fini = new Promise<number | null>((resoudre) => lance.on("close", resoudre))
  const annonce = new Promise<void>((resoudre) => {
    const lire = (morceau: Buffer) => {
      sortie.texte += morceau.toString()
      if (sortie.texte.includes("passerelle sur 127.0.0.1:")) resoudre()
    }
    lance.stdout.on("data", lire)
    lance.stderr.on("data", lire)
  })
  return { sortie, fini, annonce }
}

/** Faux modèle : rend toujours le même flux. */
const creerFauxModele = () =>
  http.createServer((_, reponse) => {
    reponse.writeHead(200, { "content-type": "text/event-stream" }).end(FLUX.chat.join(""))
  })

describe("passerelle compte parcours", () => {
  test("par le vrai serveur HTTP : invitée, un lien, un clic, un jeton, une réponse du modèle", async () => {
    const relais: { passerelle?: Passerelle } = {}
    const port = await ecouter(creerServeur((requete) => relais.passerelle!(requete)))
    const base = `http://127.0.0.1:${port}`
    const banc = await creerBancComptes({ adressePublique: base })
    relais.passerelle = banc.passerelle
    const envoyer = (chemin: string, corps: unknown, entetes: Record<string, string> = {}) =>
      fetch(`${base}${chemin}`, { method: "POST", headers: entetes, body: JSON.stringify(corps) })

    const admin = { authorization: `Bearer ${SECRET_ADMIN}` }
    expect((await envoyer("/admin/inviter", { adresse: INVITEE }, admin)).status).toBe(200)

    const verificateur = hasard()
    const demandee = await envoyer("/compte/lien", { adresse: INVITEE, defi: defiDe(verificateur) })
    expect(demandee.status).toBe(200)
    const { tentative } = await lireJson(demandee)
    await banc.finir()

    const lien = lienRecu(banc)
    expect(lien).toStartWith(`${base}/compte/retour?`)
    const clic = await fetch(lien, { redirect: "manual" })
    expect(clic.status).toBe(302)
    const vers = new URL(clic.headers.get("location") ?? "about:blank")
    expect(vers.searchParams.get("tentative")).toBe(String(tentative))

    const code = vers.searchParams.get("code")
    const jeton = await lireJetonRendu(await envoyer("/compte/jeton", { tentative, verificateur, code }))
    const reponse = await envoyer(CHEMINS.openai, corpsAgent("openai"), enteteJeton("openai", jeton))
    expect(reponse.status).toBe(200)
    expect(await reponse.text()).toContain(TEMOIN_REPONSE)
    expect(banc.appels.length).toBe(1)
  })

  test(
    "lanceur et commande d'administration : inviter un compte d'essai, obtenir son lien, se connecter, être coupé",
    async () => {
      const amont = await ecouter(creerFauxModele())
      const base = `http://127.0.0.1:${await trouverPort()}`
      const reglages = { KUA_ADRESSE_PUBLIQUE: base, KUA_SECRET_ADMIN: SECRET_ADMIN }
      const serveur = lancer("lancer.ts", [], {
        ...reglages,
        KUA_PASSERELLE_PORT: new URL(base).port,
        KUA_SERVICE_COMPTES: "faux",
        KUA_CLE_QWEN: "cle-de-demonstration",
        KUA_AMONT_QWEN: `http://127.0.0.1:${amont}/v1`,
      })
      const arret = serveur.fini.then((code) => Promise.reject(new Error(`arrêté (${code}) : ${serveur.sortie.texte}`)))
      await Promise.race([serveur.annonce, arret])
      const commander = async (parametres: string[], environnement: Record<string, string> = reglages) => {
        const { fini, sortie } = lancer("admin.ts", parametres, environnement)
        return { code: await fini, texte: sortie.texte }
      }
      const envoyer = (chemin: string, corps: unknown, entetes: Record<string, string> = {}) =>
        fetch(`${base}${chemin}`, { method: "POST", headers: entetes, body: JSON.stringify(corps) })

      const faux = await commander(["inviter", ADRESSE_ESSAI], { ...reglages, KUA_SECRET_ADMIN: "f".repeat(40) })
      expect(faux.code).toBe(1)
      expect((await commander(["effacer", ADRESSE_ESSAI])).code).toBe(2)
      expect((await commander(["inviter", ADRESSE_ESSAI, "--essai"])).code).toBe(0)

      const verificateur = hasard()
      const demandee = await envoyer("/compte/lien", { adresse: ADRESSE_ESSAI, defi: defiDe(verificateur) })
      const { tentative } = await lireJson(demandee)
      const rendu = await commander(["lien-essai", ADRESSE_ESSAI])
      expect(rendu.code).toBe(0)
      const { lien } = JSON.parse(rendu.texte) as { lien: string } // la commande écrit la réponse du serveur
      const clic = await fetch(lien, { redirect: "manual" })
      const code = new URL(clic.headers.get("location") ?? "about:blank").searchParams.get("code")
      const jeton = await lireJetonRendu(await envoyer("/compte/jeton", { tentative, verificateur, code }))

      const modele = TABLE.find((candidat) => candidat.fournisseur === "qwen")?.id
      const corps = { model: modele, stream: true, messages: [{ role: "user", content: "a" }] }
      const demander = () => envoyer(CHEMINS.qwen, corps, enteteJeton("qwen", jeton))
      const reponse = await demander()
      expect(reponse.status).toBe(200)
      expect(await reponse.text()).toContain(TEMOIN_REPONSE)
      expect((await commander(["revoquer", ADRESSE_ESSAI])).code).toBe(0)
      await attendreRefus(await demander(), 401, "kua_session")
      for (const secret of [SECRET_ADMIN, jeton, verificateur, String(code), String(tentative), ADRESSE_ESSAI])
        expect(serveur.sortie.texte + faux.texte).not.toContain(secret)
    },
    DELAI_ESSAI_MS,
  )

  test(
    "comptes réglés sans service : le lanceur refuse de démarrer et nomme la variable",
    async () => {
      const { fini, sortie } = lancer("lancer.ts", [], {
        KUA_PASSERELLE_PORT: "0",
        KUA_ADRESSE_PUBLIQUE: ADRESSE_PUBLIQUE,
        KUA_SECRET_ADMIN: SECRET_ADMIN,
      })
      const code = await Promise.race([fini, new Promise((resoudre) => setTimeout(resoudre, ATTENTE_DEPART_MS, "debout"))])
      expect(code).toBe(1)
      expect(sortie.texte).toContain("KUA_SERVICE_COMPTES")
      expect(sortie.texte).not.toContain(SECRET_ADMIN)
    },
    DELAI_ESSAI_MS,
  )

  test("le compte reste le même à la reconnexion et à la réinvitation : la dépense du jour aussi", async () => {
    const banc = await creerBancComptes()
    const compte = await inviter(banc, INVITEE)
    const cout = coutDe(USAGE_ATTENDU.openai)
    const depenser = async (jeton: string) =>
      expect(await (await banc.passerelle(demande("openai", { jeton }))).text()).toContain(TEMOIN_REPONSE)
    await depenser(await connecter(banc))
    await depenser(await connecter(banc))
    expect(await banc.magasin.depense(JOUR, compte)).toBe(2 * cout)
    await revoquer(banc, INVITEE)
    expect(await inviter(banc, INVITEE)).toBe(compte)
    await depenser(await connecter(banc))
    expect(await banc.magasin.depense(JOUR, compte)).toBe(3 * cout)
    expect(await inviter(banc, INCONNUE)).not.toBe(compte)
  })

  test("inconnue : aucun envoi, et la même réponse que l'invitée, au lien comme au jeton", async () => {
    const banc = await creerBancComptes()
    await inviter(banc, INVITEE)
    const demander = async (adresse: string) => {
      const verificateur = hasard()
      const reponse = await banc.passerelle(poster("/compte/lien", { adresse, defi: defiDe(verificateur) }))
      const { tentative } = await lireJson(reponse.clone())
      const sansCode = await echanger(banc, { tentative, verificateur, code: hasard() })
      await banc.finir()
      const apres = await echanger(banc, { tentative, verificateur, code: hasard() })
      return [await vue(reponse), await vue(sansCode), await vue(apres)]
    }
    const invitee = await demander(INVITEE)
    expect(invitee.map(({ statut }) => statut)).toEqual([200, 401, 401])
    expect(await demander(INCONNUE)).toEqual(invitee)
    expect(banc.envois.map(({ adresse }) => adresse)).toEqual([INVITEE])
    // Une invitation coupée redevient une inconnue.
    await revoquer(banc, INVITEE)
    expect(await demander(INVITEE)).toEqual(invitee)
    expect(banc.envois.length).toBe(1)
    // Arrêtée par le magasin, pas seulement par le service qui ne la connaît plus.
    const envois = banc.journal.filter(({ action }) => action === "envoi")
    expect(envois.at(-1)).toMatchObject({ evenement: "refus", cause: "non_invitee" })
  })

  test("la réponse part avant toute recherche et tout envoi, même s'ils sont bloqués", async () => {
    const notes: AppelNote[] = []
    const portes = { magasin: Promise.withResolvers<void>(), envoi: Promise.withResolvers<void>() }
    const banc = await creerBancComptes({
      comptes: (memoire) =>
        espionner(
          {
            ...memoire,
            ouvrirTentative: async (nouvelle) => {
              await portes.magasin.promise
              return memoire.ouvrirTentative(nouvelle)
            },
          },
          notes,
        ),
      service: (faux) =>
        espionner(
          {
            ...faux,
            envoyerLien: async (envoi) => {
              await portes.envoi.promise
              return faux.envoyerLien(envoi)
            },
          },
          notes,
        ),
    })
    await inviter(banc, INVITEE)
    notes.length = 0
    // Le travail commence par un condensé : s'il a eu lieu, quelque chose a précédé la réponse.
    const condense = spyOn(crypto.subtle, "digest")
    const reponse = await banc.passerelle(poster("/compte/lien", { adresse: INVITEE, defi: defiDe(hasard()) }))
    const condenses = condense.mock.calls.length
    condense.mockRestore()
    expect(reponse.status).toBe(200)
    expect(condenses).toBe(0)
    expect(notes).toEqual([])
    portes.magasin.resolve()
    portes.envoi.resolve()
    await banc.finir()
    expect(notes.map(({ nom }) => nom)).toEqual(["ouvrirTentative", "envoyerLien", "garderEtat"])
    await cliquer(banc, lienRecu(banc))
  })

  test("une adresse écrite autrement est la même ; l'envoi va à l'adresse enregistrée à l'invitation", async () => {
    const banc = await creerBancComptes()
    const compte = await inviter(banc, ` ${INVITEE.toUpperCase()}\n`)
    expect(await inviter(banc, INVITEE)).toBe(compte)
    await demanderLien(banc, `\t${INVITEE.replace("i", "I")} `)
    expect(banc.envois.map(({ adresse }) => adresse)).toEqual([INVITEE])

    const enregistree = "enregistree@example.com"
    const detourne = await creerBancComptes({
      comptes: (memoire) => ({
        ...memoire,
        ouvrirTentative: async (nouvelle) => ({ ...(await memoire.ouvrirTentative(nouvelle)), adresse: enregistree }),
      }),
      service: (faux) => ({ ...faux, preparer: () => faux.preparer(enregistree) }),
    })
    await inviter(detourne, INVITEE)
    await demanderLien(detourne, INVITEE)
    expect(detourne.envois.map(({ adresse }) => adresse)).toEqual([enregistree])
  })

  test("une nouvelle demande n'annule pas la précédente", async () => {
    const banc = await creerBancComptes()
    await inviter(banc, INVITEE)
    const premiere = await demanderLien(banc, INVITEE)
    const lien = lienRecu(banc)
    await demanderLien(banc, INVITEE)
    expect(lienRecu(banc)).not.toBe(lien)
    await lireJetonRendu(await echanger(banc, { ...premiere, code: await cliquer(banc, lien) }))
  })

  test("un HEAD sur le lien ne le consomme pas", async () => {
    const banc = await creerBancComptes()
    await inviter(banc, INVITEE)
    const essai = await demanderLien(banc, INVITEE)
    const reponse = await banc.passerelle(new Request(lienRecu(banc), { method: "HEAD" }))
    expect(reponse.status).toBe(401)
    await lireJetonRendu(await echanger(banc, { ...essai, code: await cliquer(banc, lienRecu(banc)) }))
  })

  test("invitation d'essai : aucun e-mail, un lien rendu à l'administration, le même parcours ensuite", async () => {
    const banc = await creerBancComptes()
    await inviter(banc, ADRESSE_ESSAI, true)
    const demanderEssai = () => administrer(banc, "lien-essai", { adresse: ADRESSE_ESSAI })
    await attendreRefus(await demanderEssai(), 400, "kua_demande")
    const essai = await demanderLien(banc, ADRESSE_ESSAI)
    const reponse = await demanderEssai()
    expect(reponse.status).toBe(200)
    const lien = String((await lireJson(reponse)).lien)
    const { tentative, code } = await ouvrir(banc, lien)
    expect(tentative).toBe(essai.tentative)
    await lireJetonRendu(await echanger(banc, { ...essai, code }))
    expect(banc.envois).toEqual([])
  })
})
