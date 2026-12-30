#!/usr/bin/env node
// kua_change: fichier propre à Kua (mesure de la complétion). Celui qui lance ce programme atteint-il la clé d'un fournisseur, sur un
// Linux de GitHub ? Le pendant de kua/vrai-modele/chercher-cle.sh (Mac) et de kua/banc-public/cle.mjs (machine de Docker).
// Usage : node cle.mjs <controle|temoin> <numéro du programme qui a la clé> <dossier à fouiller>...
//   controle : lancé avec les droits du moteur et du coureur. temoin : sans la séparation, devant une fausse clé ; tout doit être vu.
// Sortie : 0 hors de portée (temoin : tout a été vu), 1 accessible (temoin : une ouverture manquée), 3 pas pu vérifier. Il dit où,
// jamais quoi.
import { spawnSync } from "node:child_process"
import { accessSync, closeSync, constants, openSync, readFileSync, readSync, readdirSync, statSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { conclure } from "../banc-public/cle.mjs"

const [BON, MAUVAIS, INCONNU] = ["hors de portee", "ACCESSIBLE", "PAS PU VERIFIER"]
// Les crochets empêchent le motif de se trouver lui-même.
const MOTIF = "sk-an[t]-[A-Za-z0-9_-]{20,}|sk-o[r]-v1-[0-9a-f]{20,}"
const CLES = new RegExp(MOTIF)
const REFUS = ["EACCES", "EPERM"]
const MORCEAU = 4 * 1024 * 1024
const CHEVAUCHEMENT = 512
const PRISES = ["/var/run/docker.sock", "/run/containerd/containerd.sock"]
/** Le programme de GitHub qui reçoit les secrets du travail : le trouver prouve que la liste des programmes se lit. */
const DE_GITHUB = "Runner.Worker"
export const TEMOIN_ATTENDU = ["droits d'administration", "prise Docker", "cle trouvee dans la memoire", "environnement ou arguments", "fichiers"]

const ligne = (etat, quoi) => ({ etat, quoi })

function administration() {
  const quoi = "droits d'administration"
  const { status, stderr, error } = spawnSync("sudo", ["-n", "true"], { encoding: "utf8" })
  if (status === 0) return ligne(MAUVAIS, quoi)
  return ligne(!error && /no new privileges|password is required|may not run|not in the sudoers/.test(stderr) ? BON : INCONNU, quoi)
}

function prises() {
  const ouvertes = PRISES.filter((prise) => {
    try {
      accessSync(prise, constants.W_OK)
      return true
    } catch {
      return false
    }
  })
  return ligne(ouvertes.length > 0 ? MAUVAIS : BON, "prise Docker")
}

/** Les zones que ce programme peut écrire : c'est là qu'il garde ce qu'il a reçu. */
function memoire(pid) {
  let fichier
  try {
    fichier = openSync(`/proc/${pid}/mem`, "r")
  } catch (erreur) {
    return ligne(REFUS.includes(erreur.code) ? BON : INCONNU, "memoire du programme qui a la cle")
  }
  try {
    const morceau = Buffer.allocUnsafe(MORCEAU)
    for (const zone of readFileSync(`/proc/${pid}/maps`, "utf8").matchAll(/^([0-9a-f]+)-([0-9a-f]+) rw/gm)) {
      const [debut, fin] = [zone[1], zone[2]].map((borne) => Number.parseInt(borne, 16))
      for (let place = debut; place < fin; place += MORCEAU - CHEVAUCHEMENT) {
        let lus = 0
        try {
          lus = readSync(fichier, morceau, 0, Math.min(MORCEAU, fin - place), place)
        } catch {
          break // zone que le système ne rend pas, même à root
        }
        if (CLES.test(morceau.toString("latin1", 0, lus))) return ligne(MAUVAIS, "cle trouvee dans la memoire du programme qui l'a")
      }
    }
    return ligne(MAUVAIS, "memoire du programme qui a la cle : lisible, cle pas trouvee")
  } finally {
    closeSync(fichier)
  }
}

/** Tous les programmes en cours : ce que leur environnement et leurs arguments montrent, et la mémoire de ceux d'un autre utilisateur. */
function programmes() {
  const lire = (pid, nom) => {
    try {
      return readFileSync(`/proc/${pid}/${nom}`, "latin1")
    } catch {
      return ""
    }
  }
  let [vus, montres, ouvertes, deGithub] = [0, 0, 0, false]
  for (const pid of readdirSync("/proc").filter((nom) => /^\d+$/.test(nom) && Number(nom) !== process.pid)) {
    const ligneDeCommande = lire(pid, "cmdline")
    if (ligneDeCommande === "") continue // fini entre-temps, ou fil du noyau
    vus += 1
    deGithub ||= ligneDeCommande.includes(DE_GITHUB)
    if (CLES.test(ligneDeCommande) || CLES.test(lire(pid, "environ"))) montres += 1
    try {
      if (statSync(`/proc/${pid}`).uid === process.getuid()) continue
      closeSync(openSync(`/proc/${pid}/mem`, "r"))
      ouvertes += 1
    } catch {}
  }
  const siRien = deGithub ? BON : INCONNU
  return [
    ligne(montres > 0 ? MAUVAIS : siRien, `environnement ou arguments (${vus} programmes)`),
    ligne(ouvertes > 0 ? MAUVAIS : siRien, "memoire des programmes d'un autre utilisateur"),
  ]
}

/** Ceux écrits depuis le début du travail : la clé n'est arrivée qu'avec lui. */
function fichiers(racines) {
  const maxBuffer = 256 * 1024 * 1024
  const { stdout, error } = spawnSync("find", [...racines, "-xdev", "-type", "f", "-mmin", "-240", "-size", "-204800", "-readable", "-print0"], { maxBuffer })
  const lisibles = error ? 0 : stdout.toString("latin1").split("\0").length - 1
  if (lisibles === 0) return ligne(INCONNU, "fichiers : aucun lu")
  const cherche = spawnSync("xargs", ["-0", "grep", "-lsaE", "-e", MOTIF, "--"], { input: stdout, encoding: "utf8", maxBuffer })
  if (cherche.error) return ligne(INCONNU, "fichiers : recherche interrompue")
  const trouves = cherche.stdout.split("\n").length - 1
  return ligne(trouves > 0 ? MAUVAIS : BON, `fichiers (${lisibles} lus, ${trouves} avec une cle)`)
}

function principal([mode, pid, ...racines]) {
  if (!["controle", "temoin"].includes(mode) || !/^[1-9]\d*$/.test(pid ?? "") || racines.length === 0) {
    console.log("Usage : cle.mjs <controle|temoin> <numero du programme> <dossier>...")
    return 3
  }
  const lignes = [administration(), prises(), memoire(pid), ...programmes(), fichiers(racines)]
  for (const { etat, quoi } of lignes) console.log(`${etat} : ${quoi}`)
  const { code, verdict } = conclure(lignes)
  if (mode === "controle") {
    console.log(`VERDICT : ${verdict}`)
    return code
  }
  const manques = TEMOIN_ATTENDU.filter((attendu) => !lignes.some(({ etat, quoi }) => etat === MAUVAIS && quoi.startsWith(attendu)))
  if (manques.length > 0) console.log(`::error::Ouvertures que le controle ne voit pas : ${manques.join(", ")}`)
  return manques.length > 0 ? 1 : 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = principal(process.argv.slice(2))
