// Invite, coupe, ou prend le lien d'une invitation d'essai, sur la passerelle de `KUA_ADRESSE_PUBLIQUE` :
//   node kua/passerelle/admin.ts inviter <adresse> [--essai]
//   node kua/passerelle/admin.ts revoquer <adresse>
//   node kua/passerelle/admin.ts lien-essai <adresse>
// Écrit la réponse du serveur, en JSON. Sort 0 si c'est fait, 1 si c'est refusé, 2 si la commande est mal écrite.
import { lireComptes } from "./config.ts"
import { estObjet } from "./types.ts"

const GESTES = ["inviter", "revoquer", "lien-essai"]
const USAGE = "usage : admin.ts inviter <adresse> [--essai] | revoquer <adresse> | lien-essai <adresse>"

class Echec extends Error {
  readonly sortie: number
  constructor(message: string, sortie = 1) {
    super(message)
    this.sortie = sortie
  }
}

function lireCommande([geste, adresse, option, ...reste]: string[]) {
  const essai = option === "--essai"
  const juste = geste !== undefined && GESTES.includes(geste) && adresse !== undefined && reste.length === 0
  if (!juste || (option !== undefined && !(essai && geste === "inviter"))) throw new Echec(USAGE, 2)
  return { geste, corps: { adresse, ...(essai ? { essai } : {}) } }
}

/** La phrase du serveur. Un faux secret y ressemble à une session fermée : le serveur ne dit pas que la route existe. */
async function direRefus(reponse: Response): Promise<string> {
  if (reponse.status === 401) return "refusé : secret d'administration faux, ou comptes non réglés sur ce serveur"
  const corps: unknown = await reponse.json().catch(() => undefined)
  const erreur = estObjet(corps) ? corps.error : undefined
  const message = estObjet(erreur) ? erreur.message : undefined
  return `refusé (${reponse.status}) : ${typeof message === "string" ? message : "réponse illisible"}`
}

async function commander(parametres: string[]): Promise<string> {
  const { geste, corps } = lireCommande(parametres)
  const reglages = lireComptes(process.env)
  if (!reglages) throw new Echec("KUA_ADRESSE_PUBLIQUE et KUA_SECRET_ADMIN sont attendues")
  const reponse = await fetch(`${reglages.adressePublique}/admin/${geste}`, {
    method: "POST",
    headers: { authorization: `Bearer ${reglages.secretAdmin}`, "content-type": "application/json" },
    body: JSON.stringify(corps),
    redirect: "error", // le secret ne va qu'à l'adresse réglée
  })
  if (!reponse.ok) throw new Echec(await direRefus(reponse))
  return reponse.text()
}

try {
  process.stdout.write(`${await commander(process.argv.slice(2))}\n`)
} catch (erreur) {
  process.stderr.write(`${erreur instanceof Error ? erreur.message : "échec inconnu"}\n`)
  process.exitCode = erreur instanceof Echec ? erreur.sortie : 1
}
