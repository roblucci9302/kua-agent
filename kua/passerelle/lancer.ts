// Lance la passerelle sur cette machine seulement : `node kua/passerelle/lancer.ts`.
import type { AddressInfo } from "node:net"
import { lireConfiguration } from "./config.ts"
import type { Configuration } from "./config.ts"
import { creerMagasinMemoire } from "./magasin.ts"
import { creerPasserelle } from "./passerelle.ts"
import { creerServeur } from "./serveur.ts"
import type { Journal } from "./types.ts"

const HOTE = "127.0.0.1"

const journal: Journal = (entree) => {
  process.stdout.write(`${JSON.stringify({ date: new Date().toISOString(), ...entree })}\n`)
}

function demarrer({ port, jetons, reglages }: Configuration): void {
  const serveur = creerServeur(creerPasserelle({ reglages, magasin: creerMagasinMemoire(jetons), journal }))
  serveur.on("error", (erreur) => {
    process.stderr.write(`passerelle arrêtée : ${"code" in erreur ? String(erreur.code) : erreur.name}\n`)
    process.exitCode = 1
  })
  serveur.listen(port, HOTE, () => {
    process.stdout.write(`passerelle sur ${HOTE}:${(serveur.address() as AddressInfo).port}\n`)
  })
}

try {
  demarrer(lireConfiguration(process.env))
} catch (erreur) {
  process.stderr.write(`configuration refusée : ${erreur instanceof Error ? erreur.message : "inconnue"}\n`)
  process.exitCode = 1
}
