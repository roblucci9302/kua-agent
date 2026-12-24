// kua_change: module de Kua (chantier 1.4) : services de Kilo coupés au lancement du moteur.
//
// Promesse : rien ne part chez Kilo ni vers une télémétrie. Relevé et décisions par domaine :
// notes/reseau-kua.md du projet. Deux appelants : server-manager.ts (appliquerCoupures), APRÈS
// l'environnement de l'utilisateur (process.env, extraEnv), pour qu'une variable de l'utilisateur
// ne puisse pas annuler une coupure ; coupures-hote.ts (couperAdressesDuProcessus), premier module
// chargé par extension.ts, pour les adresses lues par l'hôte d'extensions lui-même.
//
// Variables (lues dans le code de Kilo 7.8.40) :
// - KILO_TELEMETRY_LEVEL=off : télémétrie PostHog du moteur (us.i.posthog.com). « off » n'est pas
//   une valeur permise par Telemetry.level (kilo-telemetry/src/telemetry.ts) : coupée, et
//   l'éditeur ne peut pas la rallumer (setHostEnabled garde ce refus).
// - KILO_DISABLE_PRESENCE=1 : présence par le service d'événements (events.kiloapps.io).
// - KILO_DISABLE_SESSION_INGEST=1, KILO_DISABLE_SHARE=1 : ingestion et partage des sessions
//   (ingest.kilosessions.ai).
// - KILO_DISABLE_MODELS_FETCH=1 : catalogue models.dev en ligne ; décision du porteur (09/12) :
//   catalogue embarqué (core/src/models-dev.ts lit alors celui de la construction).
// - KILO_DISABLE_AUTOUPDATE=1 : mise à jour du moteur par lui-même (cli/upgrade.ts).
// - KILO_DISABLE_LSP_DOWNLOAD=1 : téléchargement de serveurs de langage (github.com, npm).
// - KILO_DISABLE_DEFAULT_PLUGINS=1 : extensions du moteur installées d'office depuis npm.
// Variables de Kua (lues par nos modules du moteur, opencode/src/kua/) :
// - KUA_SANS_NPM=1 : ni SDK de fournisseur non embarqué ni extension de l'agent depuis npm
//   (décision 13 : npm reste permis pour les formateurs et les serveurs de langage).
// - KUA_SONDE_LOCALE=1 : après une coupure, le retour du réseau se lit sur les interfaces de la
//   machine, au lieu de joindre kilo.ai, example.com et cloudflare.com.
// Adresses : une valeur vide ne coupe pas (`||` dans kilo-gateway/src/api/constants.ts), une
// adresse locale fermée (port 9, « discard ») coupe : la connexion est refusée sur la machine.
// - KILO_API_URL : api.kilo.ai et app.kilo.ai (catalogue de la place de marché, comptes).
// - KILO_AI_GATEWAY_URL : ai-gateway.kilo.ai (passerelle de modèles de Kilo).
// - KILO_AUTO_ROUTING_URL : auto-routing.kiloapps.io (routage automatique).
// - KILO_SESSION_INGEST_URL : ingest.kilosessions.ai.
// - EVENT_SERVICE_URL : events.kiloapps.io (WebSocket ; le nom est sans KILO_, constants.ts).
// - KILO_MARKETPLACE_BASE_URL : api.kilo.ai/api/marketplace.
// Configuration (KILO_CONFIG_CONTENT, fusionnée par le moteur après les fichiers de l'utilisateur
// et du projet, config/config.ts) :
// - disabled_providers += "kilo" : la passerelle de Kilo n'est plus proposée ni interrogée
//   (provider/models.ts). Les autres fournisseurs de Kilo, Apertis compris, sont écartés par `enabled_providers`
//   (plus bas).
// - share: "disabled", autoupdate: false, experimental.openTelemetry: false : les mêmes coupures
//   côté configuration, que le panneau de réglages ne peut pas rallumer.
// Modèles (M4b-1, modeles.ts) : `provider`, `enabled_providers`, `model` et `small_model` sont les nôtres, à la place de ceux
// de l'utilisateur : toute demande passe par notre serveur. Posés même sans aucun modèle, ils écartent aussi ceux que
// donneraient un projet, l'environnement ou une clé enregistrée. Seule exception : un choix GLOBAL de l'utilisateur pour un
// modèle de notre liste reste (packages/opencode/src/kua/choix-modele.ts).
// - KUA_PASSERELLE_URL : l'adresse contrôlée de notre serveur, ou rien (le moteur refuse alors toute demande).
// - KUA_JETON*, BUN_CONFIG_VERBOSE_FETCH retirées : le jeton est remis après le démarrage (acces.ts), jamais par
//   l'environnement, et Bun n'écrit pas les en-têtes des demandes dans un journal.
// - NO_PROXY, no_proxy : serveur sur cette machine, joint sans le proxy de l'utilisateur.
// PATH : le dossier du moteur (bin/, où `rg` est embarqué) est ajouté EN FIN : le moteur trouve
// `rg` par le PATH (core/src/ripgrep/binary.ts) au lieu de le télécharger depuis github.com, et un
// `rg` de l'utilisateur garde la priorité.

import * as path from "path"
import { parseJsonc } from "../agent-manager/user-keybindings"
import type { Acces } from "./acces"
import { BOUCLE_LOCALE, configurerModeles, FOURNISSEUR_KUA } from "./modeles"

/** Adresse locale fermée : toute connexion y est refusée sans quitter la machine. */
export const ADRESSE_COUPEE = "http://127.0.0.1:9"
const ADRESSE_COUPEE_WS = "ws://127.0.0.1:9"

const FOURNISSEUR_KILO = "kilo"

const DRAPEAUX: Readonly<Record<string, string>> = {
  KILO_TELEMETRY_LEVEL: "off",
  KILO_DISABLE_PRESENCE: "1",
  KILO_DISABLE_SESSION_INGEST: "1",
  KILO_DISABLE_SHARE: "1",
  KILO_DISABLE_MODELS_FETCH: "1",
  KILO_DISABLE_AUTOUPDATE: "1",
  KILO_DISABLE_LSP_DOWNLOAD: "1",
  KILO_DISABLE_DEFAULT_PLUGINS: "1",
  KUA_SANS_NPM: "1",
  KUA_SONDE_LOCALE: "1",
}

const ADRESSES: Readonly<Record<string, string>> = {
  KILO_API_URL: ADRESSE_COUPEE,
  KILO_AI_GATEWAY_URL: ADRESSE_COUPEE,
  KILO_AUTO_ROUTING_URL: ADRESSE_COUPEE,
  KILO_SESSION_INGEST_URL: ADRESSE_COUPEE,
  EVENT_SERVICE_URL: ADRESSE_COUPEE_WS,
  KILO_MARKETPLACE_BASE_URL: ADRESSE_COUPEE,
}

/** Jamais dans l'environnement du moteur ; la seconde y revient avec l'adresse contrôlée. */
const RETIREES = /^(KUA_JETON.*|KUA_PASSERELLE.*|BUN_CONFIG_VERBOSE_FETCH)$/i
const SANS_PROXY = ["127.0.0.1", "localhost", "::1"]

type Env = Record<string, string | undefined>
type AccesDuMoteur = Pick<Acces, "adresse" | "modeles">
type Objet = Record<string, unknown>

function estObjet(valeur: unknown): valeur is Objet {
  return typeof valeur === "object" && valeur !== null && !Array.isArray(valeur)
}

/**
 * Configuration de l'utilisateur passée par KILO_CONFIG_CONTENT, fusionnée avec la nôtre qui
 * l'emporte ; ses fournisseurs et ses modèles sont remplacés, pas fusionnés. Illisible (ou autre
 * chose qu'un objet) : le moteur l'ignorerait avec un avertissement (config/config.ts) ; on n'en
 * garde rien et on pose la nôtre seule.
 */
function configuration(texte: string | undefined, modeles: Acces["modeles"]): string {
  const lue = texte ? parseJsonc(texte) : undefined
  const utilisateur: Objet = estObjet(lue) ? lue : {}
  const desactives = Array.isArray(utilisateur.disabled_providers)
    ? utilisateur.disabled_providers.filter((id): id is string => typeof id === "string" && id !== FOURNISSEUR_KUA)
    : []
  const experimental = estObjet(utilisateur.experimental) ? utilisateur.experimental : {}
  return JSON.stringify({
    ...utilisateur,
    ...modeles,
    disabled_providers: desactives.includes(FOURNISSEUR_KILO) ? desactives : [...desactives, FOURNISSEUR_KILO],
    share: "disabled",
    autoupdate: false,
    experimental: { ...experimental, openTelemetry: false },
  })
}

/** Nom de la variable PATH telle qu'écrite dans l'environnement (« Path » sous Windows). */
function nomPath(env: Env): string {
  return Object.keys(env).find((nom) => nom.toUpperCase() === "PATH") ?? "PATH"
}

function ajouterEnFin(valeur: string | undefined, dossier: string): string {
  if (!valeur) return dossier
  if (valeur.split(path.delimiter).includes(dossier)) return valeur
  return `${valeur}${path.delimiter}${dossier}`
}

/** Les exceptions au proxy avec cette machine en plus, écrites sous les deux noms ; rien si le serveur est ailleurs. */
function exceptionsAuProxy(env: Env, adresse: string | undefined): Env {
  if (adresse === undefined || !BOUCLE_LOCALE.includes(new URL(adresse).hostname)) return {}
  const presentes = [env.NO_PROXY, env.no_proxy].flatMap((liste) => (liste ?? "").split(","))
  const hotes = new Set(presentes.map((hote) => hote.trim()).filter(Boolean))
  // « * » seul veut dire « jamais de proxy » ; dans une liste, il ne voudrait plus rien dire.
  const liste = hotes.has("*") ? "*" : [...new Set([...hotes, ...SANS_PROXY])].join(",")
  return { NO_PROXY: liste, no_proxy: liste }
}

/**
 * Environnement du moteur avec les coupures de Kua. `env` n'est pas modifié.
 * @param dossierBinaire dossier de `bin/kua` dans l'extension, où `rg` est embarqué
 * @param acces notre serveur et ses modèles ; sans lui, le moteur n'a aucun modèle
 */
export function appliquerCoupures(dossierBinaire: string, env: Readonly<Env>, acces?: AccesDuMoteur): Env {
  const nom = nomPath(env)
  const { adresse, modeles } = acces ?? { adresse: undefined, modeles: configurerModeles(undefined, undefined) }
  return {
    ...Object.fromEntries(Object.entries(env).filter(([variable]) => !RETIREES.test(variable))),
    ...exceptionsAuProxy(env, adresse),
    ...(adresse !== undefined && { KUA_PASSERELLE_URL: adresse }),
    ...DRAPEAUX,
    ...ADRESSES,
    KILO_CONFIG_CONTENT: configuration(env.KILO_CONFIG_CONTENT, modeles),
    [nom]: ajouterEnFin(env[nom], dossierBinaire),
  }
}

/**
 * Coupe les adresses de Kilo dans l'environnement du processus courant (l'hôte d'extensions).
 * `@kilocode/kilo-gateway` fige ses adresses au chargement (KILO_AI_GATEWAY_BASE) : le panneau
 * joignait ai-gateway.kilo.ai (catalogue des modèles d'indexation) sans passer par le moteur.
 * Appelée par `coupures-hote.ts`, premier module chargé par `extension.ts`.
 */
export function couperAdressesDuProcessus(env: Env): void {
  Object.assign(env, ADRESSES)
}
