#!/usr/bin/env node
// kua_change: fichier propre à Kua (mesure de la complétion). Le juge des cinquante trous.
//
// Usage : node kua/completion/juger.mjs <reponses.json> <verdicts.json>
// Entrée : un tableau, une réponse par trou : { "id": "ts-01", "etat": "texte" | "panne", "texte": "..." }.
//   Ou le fichier de demander.mjs, où ce tableau est sous « demandes ».
// Sortie : un tableau, une ligne par trou connu, dans l'ordre des trous : { "id": "ts-01", "verdict": "..." }.
//   « juste »        le fichier complété passe l'essai du trou.
//   « faux »         essai rouge, code illisible, sortie avant la fin, programme tué (mémoire épuisée), ou délai dépassé.
//   « rien »         texte vide ou blanc.
//   « pas-verifie »  panne annoncée, réponse absente, double ou mal formée ; outil absent ou qui ne se lance pas ;
//                    ou la bonne réponse du trou, jouée d'abord par
//                    le même outil, ne passe pas.
// Code de sortie : 0 si tous les trous ont leur ligne, 2 si le juge n'a pas pu travailler.
//
// Le code complété vient d'une IA : il ne se lance que dans GitHub Actions (travail sans aucun secret), dans un dossier
// jetable, avec les seules variables posées ici, et son groupe de processus est tué à la fin. Rien de ce qu'il écrit
// n'est recopié : le compte rendu est public, il ne porte que des identifiants, des verdicts et des nombres.
import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { lireTrous } from "./trous.mjs"

const DELAI_MS = 10_000
// La première compilation Go construit aussi la bibliothèque standard.
const DELAI_COMPILATION_MS = 180_000
const SORTIE_GARDEE = 20_000

/** « ok » (code 0), « echec », « delai » (tué par nous), « tue » (par un autre : mémoire épuisée, abandon) ou « panne » (pas parti). */
function lancer(programme, arguments_, { cwd, env, delaiMs }) {
  return new Promise((rendre) => {
    let fils
    try {
      // Un groupe à part : le délai doit arrêter aussi ce que le code a lancé.
      fils = spawn(programme, arguments_, { cwd, env, detached: true, stdio: ["ignore", "pipe", "pipe"] })
    } catch {
      return rendre({ issue: "panne", sortie: "" })
    }
    let sortie = ""
    let depasse = false
    const garder = (morceau) => (sortie = (sortie + morceau).slice(-SORTIE_GARDEE))
    const arreter = () => {
      if (!fils.pid) return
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
    }, delaiMs)
    fils.stdout.on("data", garder)
    fils.stderr.on("data", garder)
    fils.on("error", () => {
      clearTimeout(minuterie)
      rendre({ issue: "panne", sortie: "" })
    })
    fils.on("exit", arreter)
    fils.on("close", (code, signal) => {
      clearTimeout(minuterie)
      rendre({ issue: depasse ? "delai" : signal ? "tue" : code === 0 ? "ok" : "echec", sortie })
    })
  })
}

// Chaque langue ajoute à l'essai une dernière instruction qui écrit un mot tiré au hasard : un code de sortie 0 sans ce
// mot veut dire que le code complété a quitté le programme avant la fin de l'essai.
const LANGUES = {
  typescript: {
    fichier: () => "essai.ts",
    fin: (mot) => `\nconsole.log("${mot}")\n`,
    // --no-install : un paquet inconnu dans une réponse ne doit pas être téléchargé.
    jouer: ({ outils, options }) => lancer(outils.bun, ["--no-install", "essai.ts"], options),
  },
  python: {
    fichier: () => "essai.py",
    fin: (mot) => `\nprint("${mot}")\n`,
    jouer: ({ outils, options }) => lancer(outils.python3, ["-B", "essai.py"], options),
  },
  go: {
    fichier: (chemin) => join(dirname(chemin), "essai_test.go"),
    fin: (mot) => `\nfunc TestZzzFin(t *testing.T) { println("${mot}") }\n`,
    // Compiler n'exécute rien de la réponse ; le programme joué ensuite ne reçoit pas le cache de compilation.
    async jouer({ outils, options, trou, base, delaiCompilationMs }) {
      writeFileSync(join(options.cwd, "go.mod"), "module banc\n\ngo 1.22\n")
      const programme = join(base, "essai.test")
      const compile = await lancer(outils.go, ["test", "-c", "-o", programme, `./${dirname(trou.chemin)}`], {
        ...options,
        env: { ...options.env, ...options.go },
        delaiMs: delaiCompilationMs,
      })
      if (compile.issue !== "ok") return compile
      return lancer(programme, ["-test.v"], { ...options, cwd: join(options.cwd, dirname(trou.chemin)) })
    },
  },
}

/** Vrai si le fichier complété par `texte` passe l'essai ; sinon l'issue : « echec », « delai », « tue » ou « panne ». */
async function essayer(trou, texte, { racine, cacheGo, outils, delaiMs, delaiCompilationMs }) {
  const base = mkdtempSync(join(racine, "trou-"))
  try {
    const cwd = join(base, "projet")
    const env = { PATH: process.env.PATH, HOME: join(base, "maison"), TMPDIR: join(base, "tmp") }
    const go = {
      GOCACHE: cacheGo,
      GOPATH: join(base, "gopath"),
      GOENV: "off",
      GOTOOLCHAIN: "local",
      GOPROXY: "off",
      CGO_ENABLED: "0",
    }
    const langue = LANGUES[trou.langue]
    const mot = `fin-${randomBytes(12).toString("hex")}`
    for (const dossier of [env.HOME, env.TMPDIR, dirname(join(cwd, trou.chemin))]) mkdirSync(dossier, { recursive: true })
    writeFileSync(join(cwd, trou.chemin), trou.debut + texte + trou.fin)
    writeFileSync(join(cwd, langue.fichier(trou.chemin)), trou.essai + langue.fin(mot))
    const options = { cwd, env, go, delaiMs }
    const { issue, sortie } = await langue.jouer({ outils, options, trou, base, delaiCompilationMs })
    if (issue !== "ok") return issue
    return sortie.includes(mot) ? "passe" : "echec"
  } catch {
    return "panne"
  } finally {
    try {
      // Le code joué peut avoir retiré des droits dans son dossier : la racine est de toute façon effacée à la fin.
      rmSync(base, { recursive: true, force: true })
    } catch {}
  }
}

/**
 * Un programme sorti de son groupe survit à son trou, et pourrait toucher aux suivants. Premier de sa propre liste de programmes
 * (juger.sh), le juge les tue tous ; ailleurs, il ne connaît pas les autres et n'y touche pas.
 */
export function tuerLesRestes() {
  if (process.pid !== 1) return
  try {
    process.kill(-1, "SIGKILL")
  } catch (erreur) {
    if (erreur.code !== "ESRCH") throw erreur
  }
}

async function juger1(trou, reponses, contexte) {
  if (reponses.length !== 1) return "pas-verifie"
  const { etat, texte } = reponses[0]
  if (etat !== "texte" || typeof texte !== "string") return "pas-verifie"
  if (texte.trim() === "") return "rien"
  // Le fait qui sépare « code faux » de « outil en panne » : le même outil réussit d'abord la bonne réponse.
  if ((await essayer(trou, trou.bonne, contexte)) !== "passe") return "pas-verifie"
  const issue = await essayer(trou, texte, contexte)
  return issue === "passe" ? "juste" : issue === "panne" ? "pas-verifie" : "faux"
}

export async function juger(reponses, options = {}) {
  if (process.env.GITHUB_ACTIONS !== "true") throw new Error("Le code complété par une IA ne se lance que dans GitHub Actions.")
  const racine = mkdtempSync(join(tmpdir(), "kua-juge-"))
  try {
    const contexte = {
      racine,
      cacheGo: options.cacheGo ?? join(racine, "cache-go"),
      outils: { bun: "bun", python3: "python3", go: "go", ...options.outils },
      delaiMs: options.delaiMs ?? DELAI_MS,
      delaiCompilationMs: options.delaiCompilationMs ?? DELAI_COMPILATION_MS,
    }
    const lignes = []
    for (const trou of options.trous ?? lireTrous()) {
      const siennes = reponses.filter((reponse) => reponse?.id === trou.id)
      lignes.push({ id: trou.id, verdict: await juger1(trou, siennes, contexte) })
      tuerLesRestes()
    }
    return lignes
  } finally {
    try {
      // Un ménage raté (programme sorti du groupe qui écrit encore) ne doit pas faire perdre les verdicts.
      rmSync(racine, { recursive: true, force: true })
    } catch {}
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [entree, sortie] = process.argv.slice(2)
  try {
    const lu = JSON.parse(readFileSync(entree, "utf8"))
    const reponses = Array.isArray(lu) ? lu : lu.demandes
    if (!Array.isArray(reponses)) throw new Error()
    const lignes = await juger(reponses)
    writeFileSync(sortie, `${JSON.stringify(lignes, null, 2)}\n`)
    for (const { id, verdict } of lignes) console.log(`${id} ${verdict}`)
  } catch {
    // Aucun détail : une erreur de lecture recopierait un morceau de la réponse d'une IA.
    console.error("Juge de la complétion : pas pu travailler (entrée illisible, sortie impossible, ou hors de GitHub Actions).")
    process.exitCode = 2
  }
}
