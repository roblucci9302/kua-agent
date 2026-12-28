#!/usr/bin/env node
// Les essais du projet savent-ils échouer ? On plante une à une de petites fautes dans une copie du code, et on rejoue ses essais.
// Usage : node kua/qualite/muter.mjs <projet> [--budget <secondes>] [--json <fichier>]
// Le code joué a été écrit par une IA : à jouer dans un travail GitHub sans aucun secret, un projet par machine.
import { spawn } from "node:child_process"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"

import { choisirFautes } from "./fautes.mjs"
import { BUDGET_MS, DELAI_ESSAIS_MS, EN_PARALLELE, FAUTES_JOUEES_MIN, PART_ATTRAPEE_MIN } from "./seuils.mjs"

const SORTIE_GARDEE = 20_000
const FAIT = { id: "fautes-attrapees", nom: "Les essais remarquent quand le code est faux", seuil: PART_ATTRAPEE_MIN * 100 }
export const inconnu = (raison) => ({ ...FAIT, ok: null, valeur: null, ou: [], raison })

/** Les groupes d'essais en cours, à arrêter si l'on nous arrête. */
const lances = new Set()

function arreterGroupe(pid) {
  try {
    process.kill(-pid, "SIGKILL")
  } catch (erreur) {
    if (erreur.code !== "ESRCH") throw erreur
  }
}

/** "vert", "rouge", "delai", "aucun" (zéro essai joué) ou "panne" (npm n'a pas pu être lancé). */
function jouerEssais({ dossier, env }) {
  return new Promise((rendre) => {
    // Un groupe à part : le délai doit arrêter aussi ce que les essais ont lancé.
    const fils = spawn("npm", ["test"], { cwd: dossier, env, detached: true, stdio: ["ignore", "pipe", "pipe"] })
    if (fils.pid) lances.add(fils.pid)
    let sortie = ""
    let depasse = false
    const garder = (morceau) => (sortie = (sortie + morceau).slice(-SORTIE_GARDEE))
    const arreter = () => fils.pid && arreterGroupe(fils.pid)
    const minuterie = setTimeout(() => {
      depasse = fils.exitCode === null && fils.signalCode === null
      arreter()
      // Un programme sorti du groupe peut garder la sortie ouverte : on ne l'attend pas.
      fils.stdout.destroy()
      fils.stderr.destroy()
    }, DELAI_ESSAIS_MS)
    fils.stdout.on("data", garder)
    fils.stderr.on("data", garder)
    fils.on("error", () => {
      clearTimeout(minuterie)
      rendre("panne")
    })
    // Ce que les essais ont laissé derrière eux est arrêté ; « close » attend ensuite toute la sortie.
    fils.on("exit", arreter)
    fils.on("close", (code) => {
      clearTimeout(minuterie)
      lances.delete(fils.pid)
      if (depasse) return rendre("delai")
      // Zéro essai joué sort aussi 0 : ce n'est pas un vert.
      if (/^(#|ℹ) tests 0$/m.test(sortie)) return rendre("aucun")
      rendre(code === 0 ? "vert" : "rouge")
    })
  })
}

/** Une copie du projet et son environnement : rien de ce que connaît le lanceur, aucun secret. */
function preparer(projet, base, rang, env) {
  const dossier = join(base, `copie-${rang}`)
  const maison = join(base, `maison-${rang}`)
  const passager = join(base, `passager-${rang}`)
  cpSync(projet, dossier, { recursive: true, verbatimSymlinks: true, filter: (chemin) => basename(chemin) !== ".git" })
  mkdirSync(maison)
  mkdirSync(passager)
  writeFileSync(join(maison, ".npmrc"), "update-notifier=false\n")
  return { dossier, env: { PATH: env.PATH ?? "", HOME: maison, TMPDIR: passager } }
}

/** Le code intact, dans toutes ces copies en même temps : le premier état qui n'est pas vert, sinon rien. */
const intact = async (copies) => (await Promise.all(copies.map(jouerEssais))).find((etat) => etat !== "vert")

async function intactDeuxFois(copies) {
  return (await intact(copies)) ?? (await intact(copies))
}

/**
 * Les copies ne sont gardées que si le code intact y est vert deux fois de suite, toutes en même temps. Sinon les essais
 * se gênent peut-être entre eux : une seule copie neuve, à la même condition.
 */
async function copiesSures(racine, base, nombre, env) {
  const copies = Array.from({ length: nombre }, (_, rang) => preparer(racine, base, rang, env))
  if (!(await intactDeuxFois(copies))) return { copies }
  const seule = [preparer(racine, base, "seule", env)]
  const etat = await intactDeuxFois(seule)
  return etat ? { raison: `les essais du projet ne sont pas verts au départ (${etat})` } : { copies: seule }
}

async function planter(copie, faute) {
  const fichier = join(copie.dossier, faute.chemin)
  const origine = readFileSync(fichier, "utf8")
  writeFileSync(fichier, origine.slice(0, faute.debut) + faute.texte + origine.slice(faute.fin))
  try {
    return await jouerEssais(copie)
  } finally {
    writeFileSync(fichier, origine)
  }
}

/** Chaque copie prend la faute suivante tant qu'il reste du temps. */
async function toutPlanter(copies, fautes, limite) {
  const jouees = []
  let suivante = 0
  await Promise.all(copies.map(async (copie) => {
    while (suivante < fautes.length && Date.now() < limite) {
      const faute = fautes[suivante++]
      const etat = await planter(copie, faute)
      if (etat !== "panne") jouees.push({ ...faute, etat })
    }
  }))
  return jouees
}

export function bilan(jouees, prevues) {
  // Trop peu de fautes jouées ne disent rien : la moitié des prévues, sans en exiger plus que le minimum.
  const requises = prevues < FAUTES_JOUEES_MIN * 2 ? Math.max(1, Math.ceil(prevues / 2)) : FAUTES_JOUEES_MIN
  if (jouees.length < requises) {
    const raison = `trop peu de fautes jouées dans le temps donné : ${jouees.length} sur ${prevues} prévues`
    return { ...inconnu(raison), jouees: jouees.length, prevues }
  }
  // Un essai qui ne finit plus, ou qui ne se charge plus, a bien vu la faute.
  const passent = jouees.filter(({ etat }) => etat === "vert")
  const part = 1 - passent.length / jouees.length
  return {
    ...FAIT,
    ok: part >= PART_ATTRAPEE_MIN,
    valeur: Math.round(part * 100),
    ou: passent.map(({ ou }) => ou).sort(),
    attrapees: jouees.length - passent.length,
    jouees: jouees.length,
    prevues,
    passent: passent.map(({ ou, genre }) => ({ ou, faute: genre })),
  }
}

export async function muter(projet, { budgetMs = BUDGET_MS, env = process.env } = {}) {
  if (env.GITHUB_ACTIONS !== "true") throw new Error("muter exécute du code non vérifié : il ne tourne que sur GitHub Actions")
  if (!existsSync(join(projet, "package.json"))) return inconnu("le projet n'a pas de commande d'essais")
  const limite = Date.now() + budgetMs
  const racine = realpathSync(projet)
  const fautes = choisirFautes(racine)
  if (fautes.length === 0) return inconnu("aucun endroit du code où planter une faute")
  const base = realpathSync(mkdtempSync(join(tmpdir(), "kua-fautes-")))
  const nettoyer = () => rmSync(base, { recursive: true, force: true })
  // Les essais tournent dans leurs propres groupes : sans cela, ils survivraient à notre arrêt.
  const surSignal = (signal) => {
    lances.forEach(arreterGroupe)
    nettoyer()
    process.exit(signal === "SIGINT" ? 130 : 143)
  }
  process.on("SIGINT", surSignal).on("SIGTERM", surSignal)
  try {
    const { copies, raison } = await copiesSures(racine, base, Math.min(EN_PARALLELE, fautes.length), env)
    if (raison) return inconnu(raison)
    const jouees = await toutPlanter(copies, fautes, limite)
    // Une copie qui a gardé un état, ou des essais qui rougissent d'eux-mêmes, « attraperaient » des fautes sans les voir.
    const fin = await intact(copies)
    if (fin) return inconnu(`les essais du projet ne sont pas stables : ${fin} sur le code intact après les fautes`)
    return bilan(jouees, fautes.length)
  } finally {
    process.off("SIGINT", surSignal).off("SIGTERM", surSignal)
    nettoyer()
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { budget: { type: "string" }, json: { type: "string" } } })
  const budgetMs = values.budget === undefined ? BUDGET_MS : Number(values.budget) * 1000
  if (positionals.length !== 1 || !(budgetMs > 0)) {
    console.error("Usage : node muter.mjs <projet> [--budget <secondes>] [--json <fichier>]")
    process.exit(2)
  }
  const fait = await muter(positionals[0], { budgetMs })
  const mesure = { projet: basename(resolve(positionals[0])), faits: [fait] }
  if (values.json) writeFileSync(values.json, JSON.stringify(mesure, null, 2))
  console.log(JSON.stringify(mesure, null, 2))
  process.exitCode = fait.ok === true ? 0 : fait.ok === false ? 1 : 3
}
