// kua_change: module de Kua (M4b-1, M6a) : tout appel de l'extension à notre serveur passe ici, avec les mêmes protections.
// Par `https` de Node et non par `fetch`, qui ne sait pas imposer la vérification du certificat : ici elle tient même si
// `NODE_TLS_REJECT_UNAUTHORIZED=0` l'a coupée. Une redirection n'est pas suivie : jeton et code ne partent pas ailleurs.
import * as http from "http"
import * as https from "https"

export type Appel = {
  /** Envoyé par `POST`, en JSON ; absent : `GET`. */
  corps?: object
  jeton?: string
  /** Couvre tout, corps de la réponse compris. */
  delaiMs: number
  maxOctets: number
}

/**
 * `corps` absent : statut autre que 200, réponse trop longue ou illisible. `erreur` : le nom que notre serveur donne à son
 * refus, dans l'en-tête `x-kua-erreur` ; un relais qui refuse à sa place ne le met pas.
 */
export type Reponse = { statut: number; corps?: unknown; erreur?: string }

/** La réponse du serveur ; `undefined` : il n'a pas répondu, ou pas à temps. L'adresse est déjà contrôlée (modeles.ts). */
export function appelerServeur(cible: string, appel: Appel): Promise<Reponse | undefined> {
  return new Promise((resolve) => {
    const envoi = appel.corps === undefined ? undefined : JSON.stringify(appel.corps)
    const options: https.RequestOptions = {
      method: envoi === undefined ? "GET" : "POST",
      headers: {
        ...(appel.jeton === undefined ? {} : { authorization: `Bearer ${appel.jeton}` }),
        ...(envoi === undefined ? {} : { "content-type": "application/json" }),
      },
      rejectUnauthorized: true,
    }
    const recevoir = (reponse: http.IncomingMessage) => {
      const statut = reponse.statusCode ?? 0
      const erreur = reponse.headers["x-kua-erreur"]
      if (statut !== 200) return finir({ statut, erreur: typeof erreur === "string" ? erreur : undefined })
      const morceaux: Buffer[] = []
      let taille = 0
      reponse.on("data", (morceau: Buffer) => {
        taille += morceau.length
        if (taille > appel.maxOctets) return finir({ statut })
        morceaux.push(morceau)
      })
      reponse.on("error", () => finir())
      reponse.on("end", () => finir({ statut, corps: lireJson(Buffer.concat(morceaux).toString("utf8")) }))
    }
    const demande = cible.startsWith("https:")
      ? https.request(cible, options, recevoir)
      : http.request(cible, options, recevoir)
    demande.on("error", () => finir())
    const garde = setTimeout(() => finir(), appel.delaiMs)
    demande.end(envoi)

    /** Le premier appel compte : `resolve` ignore les suivants. */
    function finir(reponse?: Reponse) {
      clearTimeout(garde)
      demande.destroy()
      resolve(reponse)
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
