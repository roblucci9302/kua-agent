// Lance la passerelle sur cette machine seulement : `node kua/passerelle/lancer.ts`.
import type { AddressInfo } from "node:net"
import { creerComptesMemoire } from "./comptes.ts"
import { lireConfiguration } from "./config.ts"
import type { Configuration, ReglagesComptes } from "./config.ts"
import type { Connexion } from "./connexion.ts"
import { creerFauxService } from "./faux-service.ts"
import { creerMagasinMemoire } from "./magasin.ts"
import { creerPasserelle } from "./passerelle.ts"
import { creerServeur } from "./serveur.ts"
import type { Journal } from "./types.ts"

const HOTE = "127.0.0.1"

const journal: Journal = (entree) => {
  process.stdout.write(`${JSON.stringify({ date: new Date().toISOString(), ...entree })}\n`)
}

/** Lu ici et nulle part ailleurs : ce faux service n'écrit à personne et ne doit servir que sur cette machine. */
const SERVICE = "KUA_SERVICE_COMPTES"

function creerComptes(comptes: ReglagesComptes): Connexion {
  if (process.env[SERVICE] !== "faux")
    throw new Error(`${SERVICE} : « faux » est attendu, seul service de comptes de ce lanceur (aucun e-mail ne part)`)
  return {
    ...comptes,
    comptes: creerComptesMemoire(),
    service: creerFauxService(),
    apresReponse: () => undefined, // ce serveur reste en vie : le travail finit de lui-même
  }
}

function demarrer({ port, jetons, reglages, comptes }: Configuration): void {
  const connexion = comptes ? { connexion: creerComptes(comptes) } : {}
  const magasin = creerMagasinMemoire(jetons)
  const serveur = creerServeur(creerPasserelle({ reglages, magasin, journal, ...connexion }))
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
