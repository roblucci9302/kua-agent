// kua_change: décor propre à Kua (M6a, « se connecter à Kua »), sans essai : la vraie passerelle et ses comptes, avec son
// faux service d'e-mails, sur un port de cette machine ; et des fenêtres de Kua, qui partagent un coffre
// (decor-coffre.ts), chacune avec son vrai accès (src/kua/acces.ts), un faux moteur et de vrais panneaux.
import { administrer, creerBancComptes, lienRecu, type OptionsComptes } from "../../../../../kua/passerelle/essais/compte-outils"
import { creerAcces } from "../../../src/kua/acces"
import { recevoirAdresse } from "../../../src/kua/compte-lien"
import { fauxMoteur, fauxPanneau, fermer } from "./decor-acces"
import type { CoffreDuMac } from "./decor-coffre"

export const INVITEE = "invitee@exemple.test"
export const INCONNUE = "inconnue@exemple.test"
export const MINUTE_MS = 60_000
export const MOT_DE_PASSE = "mot-de-passe-d-essai"

export type AppelNote = { methode: string; chemin: string; autorisation: string | null; corps: string }

/** La passerelle sur un port de cette machine, qu'on peut couper et rouvrir ; note ce qu'elle reçoit. */
export async function serveurDeKua(options: OptionsComptes = {}) {
  const appels: AppelNote[] = []
  const attente = Promise.withResolvers<(requete: Request) => Promise<Response>>()
  const scene: { retenue?: Promise<void> } = {}
  const ouvrir = (port: number) =>
    Bun.serve({
      hostname: "127.0.0.1",
      port,
      async fetch(requete) {
        const { method: methode, headers, url } = requete
        const corps = await requete.text()
        appels.push({ methode, chemin: new URL(url).pathname, autorisation: headers.get("authorization"), corps })
        await scene.retenue
        const passerelle = await attente.promise
        return passerelle(new Request(url, { method: methode, headers, ...(corps ? { body: corps } : {}) }))
      },
    })
  const etat = { serveur: ouvrir(0) }
  const port = etat.serveur.port!
  fermer(() => void etat.serveur.stop(true))
  const adresse = `http://127.0.0.1:${port}`
  const banc = await creerBancComptes({ ...options, adressePublique: adresse })
  attente.resolve(banc.passerelle)
  expectOk(await administrer(banc, "inviter", { adresse: INVITEE }))

  return {
    ...banc,
    adresse,
    appels,
    scene,
    vers: (chemin: string) => appels.filter((appel) => appel.chemin === chemin),
    couper: () => etat.serveur.stop(true),
    rouvrir: () => {
      etat.serveur = ouvrir(port)
    },
    /** Ouvre le dernier lien envoyé à cette adresse, comme un navigateur : rend l'adresse `kua://` où il renvoie. */
    cliquer: async (destinataire = INVITEE, lien?: string) => {
      await banc.finir()
      const reponse = await banc.passerelle(new Request(lien ?? lienRecu(banc, destinataire)))
      return reponse.headers.get("location") ?? ""
    },
  }
}
export type ServeurDeKua = Awaited<ReturnType<typeof serveurDeKua>>

function expectOk(reponse: Response) {
  if (!reponse.ok) throw new Error(`décor : la passerelle a répondu ${reponse.status}`)
}

type EtatVu = {
  etape?: string
  adresse?: string
  erreur?: string
  raison?: string
  occupe?: boolean
  reessayer?: boolean
  renvoiLe?: number
  session?: boolean
  courriel?: string
}
type Panneau = Awaited<ReturnType<typeof fauxPanneau>>

export async function jusqua(vrai: () => boolean, quoi: string, delaiMs = 3_000) {
  const fin = performance.now() + delaiMs
  while (!vrai()) {
    if (performance.now() > fin) throw new Error(`attendu : ${quoi}`)
    await Bun.sleep(5)
  }
}

/** Laisse finir ce qui ne doit rien produire. */
export const repit = () => Bun.sleep(120)

const vueDe = (panneau: Panneau) => {
  const etats = () => panneau.recus("kuaConnexionEtat").map(({ etat }) => etat as EtatVu) // as : ce que lit la vue
  const etat = (): EtatVu => etats().at(-1) ?? {}
  return {
    ...panneau,
    etats,
    etat,
    /** La langue dite avec le dernier état. */
    langue: () => panneau.recus("kuaConnexionEtat").at(-1)?.langue,
    dire: (geste: string, adresse?: string) =>
      panneau.recevoir({ type: "kuaConnexion", geste, ...(adresse === undefined ? {} : { adresse }) }),
    /** Attend cette étape, plus rien en cours. */
    attendre: (etape: string, critere: (etat: EtatVu) => boolean = () => true) =>
      jusqua(
        () => etat().etape === etape && !etat().occupe && critere(etat()),
        `l'étape « ${etape} », vue : ${JSON.stringify(etats())}`,
      ),
  }
}
export type Vue = ReturnType<typeof vueDe>

/** Une fenêtre de Kua ouverte sur ce Mac : son accès, son moteur, un panneau qui a demandé l'état. */
export async function fenetre(coffre: CoffreDuMac, adresse: string | undefined, options: { arretee?: boolean } = {}) {
  /** Ce que l'accès a demandé au service qui tient le moteur (connection-service.ts). */
  const service = { arrets: 0, relances: 0 }
  const acces = creerAcces(() => coffre.secrets, { KUA_PASSERELLE_URL: adresse }, {
    arreter: () => void service.arrets++,
    relancer: async () => {
      service.relances++
      await demarrer()
    },
  })
  const moteur = await fauxMoteur()
  /** Fois où le panneau a été mis au premier plan ; `panne` : ce que l'éditeur lève à la place. */
  const mises: { devant: number; panne?: Error } = { devant: 0 }
  const demarrer = async () => {
    const depart = await acces.preparer()
    await depart.remettre(moteur.port, MOT_DE_PASSE)
    return depart
  }
  if (!options.arretee) await demarrer()
  const ouvrirPanneau = async (reglages?: Parameters<typeof fauxPanneau>[2]) => {
    const vue = vueDe(await fauxPanneau(acces, undefined, reglages))
    await vue.dire("etat")
    return vue
  }
  const vue = await ouvrirPanneau()
  return {
    acces,
    moteur,
    service,
    mises,
    demarrer,
    ouvrirPanneau,
    vue,
    /** L'éditeur remet cette adresse `kua://` à cette fenêtre. */
    recevoir: async (lien: string) => {
      const { pathname: path, searchParams } = new URL(lien)
      // Comme l'éditeur : la requête lui arrive décodée.
      const query = [...searchParams].map(([nom, valeur]) => `${nom}=${valeur}`).join("&")
      await recevoirAdresse({ path, query }, acces.compte, () => {
        mises.devant++
        if (mises.panne) throw mises.panne
      })
    },
    remises: () =>
      moteur.demandes
        .filter(({ methode, chemin }) => methode === "PUT" && chemin === "/kua/jeton")
        .map(({ corps }) => String(JSON.parse(corps).jeton)),
    chemins: () => moteur.demandes.map(({ chemin }) => chemin),
    demandes: () => moteur.demandes.map(({ methode, chemin }) => `${methode} ${chemin}`),
  }
}
export type Fenetre = Awaited<ReturnType<typeof fenetre>>

/** De l'adresse au lien demandé, par les messages du panneau. */
export async function demander(serveur: ServeurDeKua, { vue }: Fenetre, adresse = INVITEE) {
  await vue.attendre("adresse")
  await vue.dire("envoyer", adresse)
  await vue.attendre("lien")
  await serveur.finir()
}

/** Tout le chemin d'une invitée, dans cette fenêtre. */
export async function connecter(serveur: ServeurDeKua, ouverte: Fenetre) {
  await demander(serveur, ouverte)
  const lien = await serveur.cliquer()
  await ouverte.recevoir(lien)
  await ouverte.vue.attendre("connecte")
  return lien
}

/** Ce que la console reçoit pendant l'essai. */
export function ecouterConsole() {
  const lignes: string[] = []
  const vrais = { log: console.log, warn: console.warn, error: console.error, info: console.info, debug: console.debug }
  const noter = (...ligne: unknown[]) => {
    lignes.push(ligne.map((mot) => (mot instanceof Error ? `${mot.message} ${mot.stack}` : Bun.inspect(mot))).join(" "))
  }
  Object.assign(console, { log: noter, warn: noter, error: noter, info: noter, debug: noter })
  fermer(() => void Object.assign(console, vrais))
  return lignes
}

/** Tentative, vérificateur, code et jeton ont tous cette forme : 43 signes tirés au hasard. */
export const secretsDans = (texte: string) => texte.match(/(?<![\w-])(?:kua_)?[\w-]{43}(?![\w-])/g) ?? []
