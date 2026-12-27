// kua_change: décor propre à Kua, sans essai : une demande telle que le moteur l'envoie. Le vrai moteur, lancé avec
// l'environnement que pose l'extension, face à la vraie passerelle dont seul le fournisseur est factice. Le corps est lu à
// l'arrivée sur la passerelle. Partagé par premiere-demande.test.ts (ce qu'il pèse) et consignes-modele.test.ts (ce qu'il dit).
import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { z } from "zod"
import { appliquerCoupures } from "../../../kilo-vscode/src/kua/coupures"
import { configurerModeles } from "../../../kilo-vscode/src/kua/modeles"
import { JETON, lireListe } from "../../../../kua/passerelle/essais/outils.ts"
import type { Modele } from "../../../../kua/passerelle/prix.ts"
import { dossierJetable, lancerMoteur, servirPasserelle, type Moteur } from "./moteur-kua"

const RACINE = path.resolve(import.meta.dir, "../../../..")
export const lire = (chemin: string) => readFileSync(path.join(RACINE, chemin), "utf8")

/** Ce que `server-manager.ts` pose sur le moteur et qui peut changer la demande. */
export const ENV_DE_L_EXTENSION = {
  KILO_CLIENT: "vscode",
  KILO_ENABLE_QUESTION_TOOL: "true",
  KILOCODE_FEATURE: "vscode-extension",
  KILO_APP_NAME: "kilo-code",
  KILO_EDITOR_NAME: "Kua",
  KILO_PLATFORM: "vscode",
  KILO_DISABLE_CLAUDE_CODE: "true",
  KILO_DISABLE_CHANNEL_DB: "true",
  KILO_EXPERIMENTAL_DISABLE_FILEWATCHER: "true",
  KILO_EXPERIMENTAL_CLAUDE_MIGRATION: "false",
}

const Bloc = z.object({ type: z.string(), text: z.string().optional() })
export const Corps = z.object({
  system: z.array(Bloc),
  messages: z.array(z.object({ role: z.string(), content: z.union([z.string(), z.array(Bloc)]) })),
  tools: z.array(z.object({ name: z.string(), description: z.string(), input_schema: z.unknown() })),
})
export type Corps = z.infer<typeof Corps>

export const texteSysteme = (corps: Corps) => corps.system.map((bloc) => bloc.text ?? "").join("\n")

const jetables: Awaited<ReturnType<typeof dossierJetable>>[] = []
const moteurs: Moteur[] = []
const fermetures: (() => void)[] = []

/** À appeler après les essais : arrête les moteurs, ferme les serveurs, supprime les dossiers. */
export async function toutFermer() {
  await Promise.all(moteurs.splice(0).map((moteur) => moteur.arreter()))
  for (const fermer of fermetures.splice(0)) fermer()
  await Promise.all(jetables.splice(0).map((jetable) => jetable.supprimer()))
}

/**
 * Un moteur et sa passerelle. `inventes` : des noms de modèles en plus du Claude Haiku de la table du serveur, à son prix
 * et dans son format ; c'est le nom qui choisit le texte système.
 */
export async function monter({
  reglages,
  inventes = [],
  environnement = {},
}: { reglages?: object; inventes?: readonly string[]; environnement?: Record<string, string> } = {}) {
  const jetable = await dossierJetable()
  jetables.push(jetable)
  const maison = path.join(jetable.chemin, "maison")
  mkdirSync(path.join(maison, ".config/kua"), { recursive: true })
  if (reglages) writeFileSync(path.join(maison, ".config/kua/kilo.json"), JSON.stringify(reglages))

  const table = (JSON.parse(lire("kua/passerelle/modeles.json")) as { modeles: Modele[] }).modeles // as : notre table
  const haiku = table.find((modele) => modele.id.startsWith("claude-haiku"))
  if (!haiku) throw new Error("pas pu mesurer : aucun Claude Haiku dans la table du serveur")
  const passerelle = await servirPasserelle({
    table: [haiku, ...inventes.map((id) => ({ ...haiku, id, nom: id }))],
  })
  const corps: string[] = []
  // Un geste à jouer quand la prochaine demande avec des outils arrive, avant que le modèle réponde : ses outils sont
  // déjà proposés, aucun n'est encore exécuté.
  const arrivee: { jouer?: () => Promise<void> } = {}
  const avecOutils = (un: string) => Array.isArray((JSON.parse(un) as { tools?: unknown }).tools) // as : lu
  const relais = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (requete) => {
      if (requete.method === "POST") {
        const recu = await requete.clone().text()
        corps.push(recu)
        const jouer = avecOutils(recu) ? arrivee.jouer : undefined
        if (jouer) {
          arrivee.jouer = undefined
          await jouer()
        }
      }
      return passerelle.passerelle(requete)
    },
  })
  fermetures.push(() => passerelle.fermer(), () => relais.stop(true))
  const adresse = `http://127.0.0.1:${relais.port}`
  const modeles = configurerModeles(adresse, { modeles: await lireListe(passerelle.passerelle) })
  const env = appliquerCoupures(
    path.join(jetable.chemin, "bin"),
    { PATH: process.env.PATH ?? "", ...ENV_DE_L_EXTENSION },
    { adresse, modeles },
  )
  const moteur = await lancerMoteur({
    maison,
    configuration: modeles,
    env: {
      ...Object.fromEntries(Object.entries(env).flatMap(([nom, valeur]) => (valeur === undefined ? [] : [[nom, valeur]]))),
      ...environnement,
    },
  })
  moteurs.push(moteur)
  await moteur.remettreJeton(JSON.stringify({ jeton: JETON }))

  const projet = (nom: string, fichiers: Record<string, string> = {}) => {
    const dossier = path.join(jetable.chemin, nom)
    mkdirSync(dossier, { recursive: true })
    execFileSync("git", ["init", "-q"], { cwd: dossier, stdio: "ignore" })
    for (const [fichier, contenu] of Object.entries(fichiers)) writeFileSync(path.join(dossier, fichier), contenu)
    return dossier
  }
  const reference = (modele: string) => `${haiku.fournisseur}/${modele}`
  /** Envoie au moteur et rend les corps des demandes avec outils parties depuis, dans l'ordre. */
  const demandes = async (chemin: string, dossier: string, demande: object) => {
    const avant = corps.length
    const reponse = await moteur.appeler(chemin, { projet: dossier, methode: "POST", corps: JSON.stringify(demande) })
    const rendu = await reponse.text()
    if (!reponse.ok) throw new Error(`pas pu mesurer : ${reponse.status} ${rendu}`)
    const parties = corps.slice(avant).filter(avecOutils)
    if (parties.length === 0) throw new Error(`pas pu mesurer : aucune demande avec des outils n'est partie : ${rendu.slice(0, 2000)}`)
    return parties
  }
  const message = (dossier: string, session: string, texte = "Bonjour", modele = haiku.id, agent = "code") =>
    demandes(`/session/${session}/message`, dossier, {
      model: { providerID: "kua", modelID: reference(modele) },
      agent,
      editorContext: { shell: "/bin/zsh", visibleFiles: [], openTabs: [] },
      parts: [{ type: "text", text: texte }],
    })
  /** Un message, envoyé comme le fait le panneau ; rend le corps de la demande qui porte les outils. */
  const envoyer = async (dossier: string, session: string, texte?: string, modele?: string, agent?: string) =>
    (await message(dossier, session, texte, modele, agent))[0]!
  /** Une commande (`/review`, `/init`), envoyée comme le fait le panneau. */
  const commander = async (dossier: string, session: string, command: string) =>
    (await demandes(`/session/${session}/command`, dossier, { command, arguments: "", model: `kua/${reference(haiku.id)}` }))[0]!
  return {
    projet,
    envoyer,
    message,
    commander,
    appeler: moteur.appeler,
    scene: passerelle.scene,
    arrivee,
    session: (dossier: string) => moteur.ouvrirSession(dossier),
  }
}
