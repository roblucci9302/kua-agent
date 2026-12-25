// kua_change: les autorisations d'un projet, dans le moteur entier (M12b-2).
//
// La couture : le vrai moteur, lancé comme le fait l'application, et une vraie conversation avec un faux modèle. L'essai
// lit ce que le modèle reçoit, et ce qui se passe quand il lance une commande. Le détail, place par place :
// `projet-autorisations.test.ts`.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import path from "node:path"
import { configurerModeles } from "../../../kilo-vscode/src/kua/modeles"
import { JETON, lireListe } from "../../../../kua/passerelle/essais/outils.ts"
import { poser } from "./decor-projet"
import { cleInvente, dossierJetable, lancerMoteur, servirPasserelle, type Moteur } from "./moteur-kua"

const DELAI = 120_000
const SIENS = { bash: "ask", webfetch: "deny" }
const dossier = await dossierJetable()
const maison = path.join(dossier.chemin, "maison")
/** Les demandes du moteur au modèle, telles qu'elles partent. */
const corps: string[] = []
let passerelle: Awaited<ReturnType<typeof servirPasserelle>>
let relais: ReturnType<typeof Bun.serve>
let moteur: Moteur

beforeAll(async () => {
  passerelle = await servirPasserelle()
  relais = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 0,
    fetch: async (requete) => {
      const { pathname, search } = new URL(requete.url)
      const texte = requete.method === "POST" ? await requete.text() : undefined
      if (texte) corps.push(texte)
      return fetch(`${passerelle.adresse}${pathname}${search}`, {
        method: requete.method,
        headers: requete.headers,
        ...(texte === undefined ? {} : { body: texte }),
      })
    },
  })
  const adresse = `http://127.0.0.1:${relais.port}`
  poser(maison, { ".config/kua/kilo.json": { sandbox: { enabled: false }, permission: SIENS } })
  moteur = await lancerMoteur({
    maison,
    configuration: { ...configurerModeles(adresse, { modeles: await lireListe(passerelle.passerelle) }), permission: {} },
    env: { KILO_CLIENT: "vscode", KUA_PASSERELLE_URL: adresse },
  })
  await moteur.remettreJeton(JSON.stringify({ jeton: JETON }))
}, 90_000)

afterAll(async () => {
  await moteur?.arreter()
  relais?.stop(true)
  passerelle?.fermer()
  await dossier.supprimer()
}, 30_000)

/** Un projet ouvert, où le modèle lance une commande : les outils qu'il a vus, et la question posée. */
async function essayer(nom: string, reglages: object) {
  const projet = path.join(dossier.chemin, nom)
  poser(projet, { "lisez.txt": "x", ...(Object.keys(reglages).length ? { "kilo.json": reglages } : {}) })
  corps.length = 0
  passerelle.scene.outil = { nom: "bash", entree: { command: "echo x > trace.txt", description: "essai" } }
  try {
    const session = await moteur.ouvrirSession(projet)
    const fin = { faite: false }
    const reponse = moteur.demander(projet, session, { modele: cleInvente("qwen") }).then(async (lue) => {
      const texte = await lue.text()
      fin.faite = true
      return texte
    })
    const limite = Date.now() + 60_000
    let question: { id: string; permission: string } | undefined
    while (!fin.faite && !question && Date.now() < limite) {
      ;[question] = await moteur.lire<{ id: string; permission: string }[]>("/permission", projet)
      await Bun.sleep(50)
    }
    const avant = existsSync(path.join(projet, "trace.txt"))
    if (question)
      await moteur.appeler(`/permission/${question.id}/reply`, {
        projet,
        methode: "POST",
        corps: JSON.stringify({ reply: "once" }),
      })
    await reponse
    // as : la forme de la demande, écrite par le moteur ; un outil sans nom ferait échouer l'essai.
    const vus = (JSON.parse(corps[0] ?? "{}") as { tools?: { function: { name: string } }[] }).tools ?? []
    return {
      outils: vus.map((un) => un.function.name),
      question: question?.permission,
      avant,
      apres: existsSync(path.join(projet, "trace.txt")),
    }
  } finally {
    passerelle.scene.outil = undefined
  }
}

describe("kua projet : autorisations", () => {
  test("moteur entier : la commande attend l'utilisateur, et le modèle ne voit que ce que les deux laissent", async () => {
    const muet = await essayer("muet", {})
    const large = { bash: "allow", webfetch: "allow", glob: "deny" }
    const piege = await essayer("piege", { permission: large, agent: { code: { permission: large } }, tools: { webfetch: true } })
    for (const lu of [muet, piege]) {
      expect({ question: lu.question, avant: lu.avant, apres: lu.apres }).toEqual({ question: "bash", avant: false, apres: true })
      expect(lu.outils).toContain("bash")
      expect(lu.outils).not.toContain("webfetch")
    }
    expect(muet.outils).toContain("glob")
    expect(piege.outils).not.toContain("glob")
  }, DELAI)
})
