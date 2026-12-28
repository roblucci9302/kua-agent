// De quoi fabriquer des petits projets jetables et lire leurs mesures.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after } from "node:test"
import { fileURLToPath } from "node:url"

import { mesurer } from "../mesurer.mjs"

export const BIEN = fileURLToPath(new URL("./projets/bien", import.meta.url))
export const MAL = fileURLToPath(new URL("./projets/mal", import.meta.url))

const jetables = []
after(() => jetables.forEach((dossier) => rmSync(dossier, { recursive: true, force: true })))

export function ecrire(dossier, fichiers) {
  for (const [chemin, contenu] of Object.entries(fichiers)) {
    mkdirSync(dirname(join(dossier, chemin)), { recursive: true })
    writeFileSync(join(dossier, chemin), contenu)
  }
  return dossier
}

/** Un dossier neuf, fait d'une copie (ou de rien) et de ces fichiers. */
export function projet(fichiers = {}, copie) {
  const dossier = mkdtempSync(join(tmpdir(), "kua-qualite-"))
  jetables.push(dossier)
  if (copie) cpSync(copie, dossier, { recursive: true })
  return ecrire(dossier, fichiers)
}

export const lire = (dossier, chemin) => readFileSync(join(dossier, chemin), "utf8")

/** « chemin:ligne » de la première ligne qui porte ce texte. */
export function lieu(dossier, chemin, motif) {
  const rang = lire(dossier, chemin).split("\n").findIndex((ligne) => ligne.includes(motif))
  if (rang < 0) throw new Error(`« ${motif} » introuvable dans ${chemin}`)
  return `${chemin}:${rang + 1}`
}

export const faitDe = (mesure, id) => mesure.faits.find((fait) => fait.id === id)
export const juger = (fichiers, id, options) => faitDe(mesurer(projet(fichiers), options), id)
