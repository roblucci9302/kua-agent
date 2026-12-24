// kua_change: module de Kua (M4b-1, « Kua répond par notre serveur ») : ce que l'extension fait pour le moteur à chacun de
// ses démarrages. Appelé par services/cli-backend/server-manager.ts, à deux moments :
// - `preparer`, avant le lancement : lit la liste des modèles, traduite par modeles.ts. Ne lève jamais : sans adresse, sans
//   jeton ou sans réponse valable, le moteur démarre sans aucun modèle ;
// - `remettre`, une fois son port connu : donne le jeton au moteur, par sa route `PUT /kua/jeton`. Refusée, elle fait
//   échouer le démarrage.
// Le jeton ne passe ni par l'environnement du moteur, que liraient les commandes de l'agent, ni par un journal.
import * as fs from "fs"
import * as http from "http"
import * as https from "https"
import { configurerModeles, lireAdresse, type ConfigurationModeles } from "./modeles"

/** Vide jusqu'à la mise en ligne de notre serveur (M13) : sans `KUA_PASSERELLE_URL`, aucun modèle. */
const ADRESSE_DU_SERVEUR = ""

const LISTE_DELAI_MS = 3_000
const LISTE_MAX_OCTETS = 256 * 1024
/** La même borne que le moteur (packages/opencode/src/kua/jeton.ts) et le serveur (kua/passerelle/acces.ts). */
const FORME_DU_JETON = /^[\x21-\x7e]{1,512}$/

/**
 * PROVISOIRE, réservé au banc d'essai, retiré par M6 (la connexion) : le jeton vient d'un fichier, effacé aussitôt lu.
 * Un fichier qu'on ne peut pas effacer n'est pas employé.
 */
function prendreJeton(fichier: string | undefined): string | undefined {
  if (!fichier) return undefined
  try {
    const lu = fs.readFileSync(fichier, "utf8").trim()
    fs.unlinkSync(fichier)
    return FORME_DU_JETON.test(lu) ? lu : undefined
  } catch {
    return undefined // absent : déjà pris au démarrage précédent, ou jamais posé
  }
}

/**
 * Le JSON de `GET /v1/modeles`, ou `undefined`. Par `https` de Node et non par `fetch`, qui ne sait pas imposer la
 * vérification du certificat : ici elle tient même si `NODE_TLS_REJECT_UNAUTHORIZED=0` l'a coupée. Une redirection n'est
 * pas suivie. Le délai couvre tout, corps compris.
 */
function lireListe(adresse: string, jeton: string): Promise<unknown> {
  return new Promise((resolve) => {
    const options: https.RequestOptions = { headers: { authorization: `Bearer ${jeton}` }, rejectUnauthorized: true }
    const recevoir = (reponse: http.IncomingMessage) => {
      if (reponse.statusCode !== 200) return finir()
      const morceaux: Buffer[] = []
      let taille = 0
      reponse.on("data", (morceau: Buffer) => {
        taille += morceau.length
        if (taille > LISTE_MAX_OCTETS) return finir()
        morceaux.push(morceau)
      })
      reponse.on("error", () => finir())
      reponse.on("end", () => finir(Buffer.concat(morceaux).toString("utf8")))
    }
    const cible = `${adresse}/v1/modeles`
    const demande = cible.startsWith("https:") ? https.get(cible, options, recevoir) : http.get(cible, options, recevoir)
    demande.on("error", () => finir())
    const garde = setTimeout(() => finir(), LISTE_DELAI_MS)

    /** Le premier appel compte : `resolve` ignore les suivants. */
    function finir(texte?: string) {
      clearTimeout(garde)
      demande.destroy()
      resolve(texte === undefined ? undefined : lireJson(texte))
    }
  })
}

function lireJson(texte: string): unknown {
  try {
    return JSON.parse(texte)
  } catch {
    return undefined
  }
}

export type Acces = {
  /** L'adresse du serveur, contrôlée ; `undefined` : aucun modèle. */
  adresse: string | undefined
  modeles: ConfigurationModeles
  /** Donne le jeton au moteur qui écoute sur ce port ; lève s'il le refuse. Sans adresse ou sans jeton : rien à donner. */
  remettre: (port: number, motDePasse: string) => Promise<void>
}

/** Garde le jeton en mémoire d'un démarrage du moteur à l'autre. */
export function creerAcces(env: NodeJS.ProcessEnv = process.env) {
  let jeton: string | undefined

  async function preparer(): Promise<Acces> {
    jeton = prendreJeton(env.KUA_JETON_FICHIER) ?? jeton
    const adresse = lireAdresse(env.KUA_PASSERELLE_URL || ADRESSE_DU_SERVEUR)
    const pris = adresse === undefined ? undefined : jeton
    const reponse = adresse && pris ? await lireListe(adresse, pris).catch(() => undefined) : undefined
    return {
      adresse,
      modeles: configurerModeles(adresse, reponse),
      remettre: async (port, motDePasse) => {
        if (pris !== undefined) await remettreJeton(pris, port, motDePasse)
      },
    }
  }

  return { preparer }
}

async function remettreJeton(jeton: string, port: number, motDePasse: string): Promise<void> {
  const reponse = await fetch(`http://127.0.0.1:${port}/kua/jeton`, {
    method: "PUT",
    headers: {
      authorization: `Basic ${Buffer.from(`kilo:${motDePasse}`).toString("base64")}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ jeton }),
    redirect: "error",
  })
  if (reponse.status !== 200) throw new Error(`le moteur a refusé le jeton (${reponse.status})`)
}
