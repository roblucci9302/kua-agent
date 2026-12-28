#!/usr/bin/env node
// Plusieurs mesures en un tableau lisible sans savoir coder.
// Usage : node kua/qualite/rapport.mjs <mesure.json> […] ; les mesures de mesurer.mjs et de muter.mjs d'un même projet se rejoignent.
import { readFileSync, realpathSync } from "node:fs"
import { fileURLToPath } from "node:url"

/** Ce qui casserait le tableau, ou y glisserait du balisage : un nom de projet ne vient pas de nous. */
const texte = (valeur) => String(valeur).replace(/[|\r\n<>[\]`]/g, " ")

function case_(fait) {
  if (!fait || fait.ok === null) {
    return fait?.prevues ? `❔ pas pu mesurer (${fait.jouees} jouées sur ${fait.prevues} prévues)` : "❔ pas pu mesurer"
  }
  if (fait.id === "fautes-attrapees") {
    return `${fait.ok ? "✅" : "❌"} ${fait.valeur} % (${fait.attrapees} sur ${fait.jouees} jouées, ${fait.prevues} prévues)`
  }
  if (fait.ok) return "✅"
  if (fait.id === "essais") return "❌ aucun essai qui vérifie"
  if (fait.id === "doubles") return `❌ ${fait.valeur} % recopié`
  return `❌ ${fait.valeur}`
}

/** Deux mesures d'un même nom se rejoignent si elles parlent de faits différents ; sinon ce sont deux projets. */
function rejoindre(mesures) {
  const lignes = []
  for (const { projet, faits } of mesures) {
    let ligne = lignes.find((l) => l.projet === projet && faits.every(({ id }) => !l.faits.has(id)))
    if (!ligne) lignes.push((ligne = { projet, faits: new Map() }))
    for (const fait of faits) ligne.faits.set(fait.id, fait)
  }
  return lignes.map(({ projet, faits }) => [projet, faits])
}

export function rapport(mesures) {
  const projets = rejoindre(mesures)
  const colonnes = new Map(mesures.flatMap(({ faits }) => faits.map(({ id, nom }) => [id, nom])))
  const rang = (cellules) => `| ${cellules.join(" | ")} |`
  const lignes = projets.map(([projet, faits]) => rang([texte(projet), ...[...colonnes.keys()].map((id) => case_(faits.get(id)))]))
  const raisons = projets.flatMap(([projet, faits]) =>
    [...faits.values()].filter(({ ok }) => ok === null).map(({ nom, raison }) => `- ${texte(projet)}, « ${nom} » : ${texte(raison)}`))
  return [
    rang(["Projet", ...colonnes.values()]),
    rang(["---", ...[...colonnes].map(() => "---")]),
    ...lignes,
    "",
    "✅ bon · ❌ défaut (le nombre dit combien) · ❔ pas pu mesurer, ce n'est ni bon ni mauvais",
    ...(raisons.length ? ["", "Pourquoi certaines cases n'ont pas pu être mesurées :", ...raisons] : []),
    "",
  ].join("\n")
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const fichiers = process.argv.slice(2)
  if (fichiers.length === 0) {
    console.error("Usage : node rapport.mjs <mesure.json> […]")
    process.exit(2)
  }
  console.log(rapport(fichiers.map((fichier) => JSON.parse(readFileSync(fichier, "utf8")))))
}
