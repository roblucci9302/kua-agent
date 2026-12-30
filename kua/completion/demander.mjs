#!/usr/bin/env node
// kua_change: fichier propre à Kua (mesure de la complétion). Le coureur : lance le vrai moteur, lui demande chaque trou, une demande
// à la fois, et dépose ce qui est revenu. Lancé par machine.sh, sous l'utilisateur du moteur, qui n'atteint pas la clé.
// Usage : node demander.mjs <nom court du modèle> <run> <commit> <sortie.json> <cinquante | taille> <faux | vrai> <forme>
//   Une taille (fenetre/jeu.mjs) : les 200 trous des fenêtres, raccourcis ici, avant le moteur. Le compte rendu dit alors aussi la
//   taille, le genre de l'IA et l'empreinte du moteur : des passages différents ne se comparent pas.
//   La forme de la demande (packages/opencode/src/kua/completion.ts) est donnée au moteur seul, et écrite dans tout compte rendu.
//   Variables : KUA_MESURE_ADRESSE (la passerelle), _ACCES (fichier de son jeton), _JOURNAL (son journal), _MOTEUR (le programme),
//   _MODELES (kilo-vscode/src/kua/modeles.ts empaqueté), et HOME, un dossier à lui.
// Par trou : id, etat (« texte » ou « panne »), texte, motif, ms (vues d'ici), statut (de la route), fournisseur (statut rendu par
//   l'IA ou la passerelle), refaite, lignes (au journal), et ce que la dernière ligne en dit : dureeMs, usage, nanodollars (null si le fournisseur ne les a pas dits).
// Le texte d'une IA n'est ni exécuté ni affiché : le journal du run est public.
// Sortie : 0 déposé, 3 pas pu mesurer.
import { spawn } from "node:child_process"
import { createHash, randomBytes } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { delimiter, dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

import { choisir } from "../vrai-modele/lancement.mjs"
import { choisirTrous } from "./fenetre/jeu.mjs"

const DEMARRAGE_MS = 60_000
const REPONSE_MS = 30_000
const LIGNE_MS = 5_000
const PAS_MS = 10
/** Plafond atteint, solde vide ou clé refusée : la suivante aurait la même réponse. */
const PLUS_LA_PEINE = [402, 424]
/** La route le dit elle-même : rien n'est parti. */
const JAMAIS_PARTIE = [400, 401, 403, 422, 503]

const dormir = (ms) => new Promise((fin) => setTimeout(fin, ms))
async function attendre(fait, limiteMs) {
  for (const limite = Date.now() + limiteMs; Date.now() < limite; await dormir(PAS_MS)) if (await fait()) return true
  return false
}

/** Les lignes finales du journal de la passerelle : une par demande qu'elle a reçue. La dernière peut être à moitié écrite. */
export const lireFins = (journal) =>
  journal
    .split("\n")
    .slice(0, -1)
    .filter((ligne) => ligne.startsWith("{"))
    .map((ligne) => JSON.parse(ligne))
    .filter(({ evenement }) => ["fin", "refus", "panne"].includes(evenement))

function lireReponse({ statut, corps }) {
  let lu
  try {
    lu = JSON.parse(corps)
  } catch {}
  if (statut !== 200) return { etat: "panne", motif: "refus", fournisseur: Number.isInteger(lu?.statut) ? lu.statut : null }
  if (typeof lu?.texte !== "string") return { etat: "panne", motif: "illisible" }
  return lu.pasLu ? { etat: "panne", motif: "pas-lu" } : { etat: "texte", texte: lu.texte }
}

/** `envoyer(trou)` rend { statut, corps } ; `lireJournal()` le journal entier de la passerelle. */
export async function demanderTout({ trous, envoyer, lireJournal, ligneMs = LIGNE_MS }) {
  const fins = () => lireFins(lireJournal())
  const depart = fins().length
  let vues = depart

  async function demander(trou) {
    const debut = performance.now()
    const recue = await envoyer(trou).catch(() => undefined)
    const ms = Math.round(performance.now() - debut)
    const lue = recue ? lireReponse(recue) : { etat: "panne", motif: "sans-reponse" }
    const rienNEstParti = lue.motif === "pas-lu" || JAMAIS_PARTIE.includes(recue?.statut)
    if (!rienNEstParti) await attendre(() => fins().length > vues, ligneMs)
    const neuves = fins().slice(vues)
    vues += neuves.length
    const { dureeMs = null, usage = null, code, interrompue, ...couts } = neuves.at(-1) ?? {}
    // Sans usage final, la passerelle compte le maximum réservé, qui protège le plafond mais ne mesure rien ; un coût nul non plus.
    const cout = interrompue ? null : (couts.coutFournisseurNanodollars ?? couts.coutNanodollars)
    // Une réponse vide sans ligne : l'IA n'a jamais été interrogée, elle n'a donc pas « rien proposé ».
    const muette = lue.etat === "texte" && lue.texte === "" && neuves.length === 0
    return {
      id: trou.id,
      texte: "",
      motif: null,
      fournisseur: null,
      ...(muette ? { etat: "panne", motif: "pas-partie" } : lue),
      ms,
      statut: recue?.statut ?? null,
      refaite: false,
      lignes: neuves.length,
      dureeMs,
      usage,
      nanodollars: cout || null,
      arret: PLUS_LA_PEINE.includes(lue.fournisseur) || code === "kua_plafond",
    }
  }

  const demandes = []
  let arretee = false
  for (const trou of trous) {
    if (arretee) {
      demandes.push({ id: trou.id, etat: "panne", texte: "", motif: "arretee", lignes: 0 })
      continue
    }
    let une = await demander(trou)
    // Rien n'était parti : la même demande peut revenir, une fois.
    if (une.motif === "pas-lu") une = { ...(await demander(trou)), refaite: true }
    const { arret, ...gardee } = une
    demandes.push(gardee)
    arretee = arret
  }
  const lignes = fins().slice(depart)
  // Aucun identifiant ne relie une demande à sa ligne : une ligne de trop ou de moins, et durées et coûts seraient ceux d'une autre.
  const comptesJustes =
    lignes.length === demandes.reduce((somme, { lignes: siennes }) => somme + siennes, 0) &&
    demandes.every(({ etat, lignes: siennes }) => (etat === "texte" ? siennes === 1 : siennes <= 1))
  return { comptesJustes, depenseNanodollars: lignes.reduce((somme, { coutNanodollars = 0 }) => somme + coutNanodollars, 0), demandes }
}

async function lancerMoteur({ programme, maison, adresse, configuration, motDePasse, forme }) {
  const coupures = JSON.parse(readFileSync(new URL("../banc-public/coupures.json", import.meta.url), "utf8"))
  const env = {
    ...coupures.environnement,
    // Le moteur embarque son `rg` à côté de lui.
    PATH: [process.env.PATH, dirname(programme)].join(delimiter),
    HOME: maison,
    KILO_CLIENT: "vscode",
    KILO_SERVER_PASSWORD: motDePasse,
    KUA_PASSERELLE_URL: adresse,
    KUA_COMPLETION_FORME: forme,
    KILO_CONFIG_CONTENT: JSON.stringify({ ...coupures.configuration, ...configuration }),
  }
  const moteur = spawn(programme, ["serve", "--port", "0"], { cwd: maison, env, stdio: ["ignore", "pipe", "pipe"] })
  let sortie = ""
  let port
  for (const flux of [moteur.stdout, moteur.stderr])
    flux.setEncoding("utf8").on("data", (bloc) => {
      if (port) return
      sortie += bloc
      port = /listening on http:\/\/\S+?:(\d+)/.exec(sortie)?.[1]
    })
  moteur.on("error", () => {})
  const pret = await attendre(() => port || moteur.exitCode !== null, DEMARRAGE_MS)
  if (!pret || !port) {
    moteur.kill("SIGKILL")
    // Aucune IA n'a encore répondu : ces lignes ne viennent que du moteur.
    throw new Error(`le moteur n'a pas démarré : ${sortie.trim().split("\n").at(-1)}`)
  }
  return { racine: `http://127.0.0.1:${port}`, arreter: () => moteur.kill("SIGKILL") }
}

async function principal([nom, run, commit, sortie, taille, genre, forme]) {
  const { KUA_MESURE_ADRESSE: adresse, KUA_MESURE_ACCES, KUA_MESURE_JOURNAL, KUA_MESURE_MOTEUR: programme, KUA_MESURE_MODELES, HOME: maison } = process.env
  const { trous, empreinte, entete } = choisirTrous(taille)
  if (entete.taille) Object.assign(entete, { genre, moteur: createHash("sha256").update(readFileSync(programme)).digest("hex") })
  const { modele: choisi } = choisir(nom)
  const modele = `kua/${choisi.fournisseur}/${choisi.id}`
  const jeton = readFileSync(KUA_MESURE_ACCES, "utf8").trim()
  const lireJournal = () => readFileSync(KUA_MESURE_JOURNAL, "utf8")
  const { configurerModeles } = await import(pathToFileURL(KUA_MESURE_MODELES).href)
  const annonce = await fetch(`${adresse}/v1/modeles`, { headers: { authorization: `Bearer ${jeton}` } })
  if (!annonce.ok) throw new Error(`liste des modèles : statut ${annonce.status}`)
  const configuration = configurerModeles(adresse, await annonce.json())
  const projet = join(maison, "projet")
  mkdirSync(projet)

  const motDePasse = randomBytes(24).toString("hex")
  const { racine, arreter } = await lancerMoteur({ programme, maison, adresse, configuration, motDePasse, forme })
  try {
    const appeler = async (methode, chemin, corps) => {
      const reponse = await fetch(`${racine}${chemin}`, {
        method: methode,
        headers: { authorization: `Basic ${btoa(`kilo:${motDePasse}`)}`, "content-type": "application/json", "x-kilo-directory": projet },
        body: JSON.stringify(corps),
        signal: AbortSignal.timeout(REPONSE_MS),
      })
      return { statut: reponse.status, corps: await reponse.text() }
    }
    const remise = await appeler("PUT", "/kua/jeton", { jeton })
    if (remise.statut !== 200) throw new Error(`jeton refusé par le moteur : statut ${remise.statut}`)
    const envoyer = ({ chemin, langue, debut, fin }) => appeler("POST", "/kua/completion", { modele, chemin, langue, debut, fin })

    // À blanc : le curseur touche une clé, le moteur charge donc tout et n'envoie rien. Un réglage faux se voit avant toute dépense,
    // et le premier trou ne porte pas le démarrage du moteur.
    const avant = lireFins(lireJournal()).length
    let blanc
    const chaud = await attendre(async () => {
      blanc = await envoyer({ chemin: "a.ts", langue: "typescript", debut: `a = "${"sk"}-`, fin: '"' })
      return blanc.statut !== 200 || !JSON.parse(blanc.corps).pasLu
    }, REPONSE_MS)
    if (!chaud || blanc.statut !== 200) throw new Error(`demande à blanc refusée : statut ${blanc?.statut}`)
    if (lireFins(lireJournal()).length !== avant) throw new Error("la demande à blanc est partie chez l'IA")

    const mesure = await demanderTout({ trous, envoyer, lireJournal })
    writeFileSync(sortie, `${JSON.stringify({ run, commit, modele: nom, trous: empreinte, forme, ...entete, ...mesure }, null, 2)}\n`)
    const pannes = mesure.demandes.filter(({ etat }) => etat === "panne").length
    console.log(`${nom} : ${mesure.demandes.length} demandes, ${pannes} panne(s), ${mesure.demandes.filter(({ refaite }) => refaite).length} refaite(s), comptes ${mesure.comptesJustes ? "justes" : "FAUX"}, ${mesure.depenseNanodollars / 1e9} $ comptés au plafond`)
  } finally {
    arreter()
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await principal(process.argv.slice(2))
  } catch (erreur) {
    console.error(`::error::Mesure de la completion : ${erreur.message}`)
    process.exitCode = 3
  }
}
