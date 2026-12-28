#!/usr/bin/env node
// Les essais du projet savent-ils échouer ? On plante une à une de petites fautes dans une copie du code, et on rejoue ses essais.
// Usage : node kua/qualite/muter.mjs <projet> [--budget <secondes>] [--json <fichier>]
// Le code joué a été écrit par une IA : sur une machine jetable de GitHub seulement, avec un environnement vidé.
import { spawn } from "node:child_process"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"

import { choisirFautes } from "./fautes.mjs"
import { BUDGET_MS, DELAI_ESSAIS_MS, EN_PARALLELE, PART_ATTRAPEE_MIN } from "./seuils.mjs"

const SORTIE_GARDEE = 20_000
const FAIT = { id: "fautes-attrapees", nom: "Les essais remarquent quand le code est faux", seuil: PART_ATTRAPEE_MIN * 100 }
const inconnu = (raison) => ({ ...FAIT, ok: null, valeur: null, ou: [], raison })

/** "vert", "rouge", "delai", "aucun" (zéro essai joué) ou "panne" (npm n'a pas pu être lancé). */
function jouerEssais(dossier, env) {
  return new Promise((rendre) => {
    // Un groupe à part : le délai doit arrêter aussi ce que les essais ont lancé.
    const fils = spawn("npm", ["test"], { cwd: dossier, env, detached: true, stdio: ["ignore", "pipe", "pipe"] })
    let sortie = ""
    let depasse = false
    const garder = (morceau) => (sortie = (sortie + morceau).slice(-SORTIE_GARDEE))
    const arreter = () => {
      try {
        process.kill(-fils.pid, "SIGKILL")
      } catch (erreur) {
        if (erreur.code !== "ESRCH") throw erreur
      }
    }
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

async function planter({ dossier, env }, faute) {
  const fichier = join(dossier, faute.chemin)
  const origine = readFileSync(fichier, "utf8")
  writeFileSync(fichier, origine.slice(0, faute.debut) + faute.texte + origine.slice(faute.fin))
  try {
    return await jouerEssais(dossier, env)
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

function bilan(jouees, prevues) {
  if (jouees.length === 0) return inconnu("aucune faute n'a pu être jouée dans le temps donné")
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
  try {
    const copies = Array.from({ length: Math.min(EN_PARALLELE, fautes.length) }, (_, rang) => preparer(racine, base, rang, env))
    const depart = await jouerEssais(copies[0].dossier, copies[0].env)
    if (depart !== "vert") return inconnu(`les essais du projet ne sont pas verts au départ (${depart})`)
    const jouees = await toutPlanter(copies, fautes, limite)
    // Des essais qui rougissent parfois d'eux-mêmes « attraperaient » des fautes sans les voir.
    const fin = await jouerEssais(copies[0].dossier, copies[0].env)
    if (fin !== "vert") return inconnu(`les essais du projet ne sont pas stables : ${fin} sur le code intact après les fautes`)
    return bilan(jouees, fautes.length)
  } finally {
    rmSync(base, { recursive: true, force: true })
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
