// kua_change: module de Kua (voie stricte) : le moteur pose lui-même les coupures de Kua, quel que soit qui le lance.
//
// Promesse : rien ne part chez Kilo ni vers une mesure d'audience, même quand le moteur est lancé à la main dans un
// terminal, sans l'extension. PREMIER import de chaque programme construit du moteur (script/build.ts) : des modules
// figent leurs adresses et leurs interrupteurs à leur chargement (kilo-gateway/src/api/constants.ts, core/src/flag/flag.ts,
// share/share-next.ts). Il n'importe donc rien, et agit dès qu'il est chargé.
//
// Une variable contraire de l'utilisateur est écrasée : aucune option, même pour un essai, ne rouvre ces adresses dans le
// moteur livré. Le reste de son environnement ne change pas (ni KUA_PASSERELLE_URL, ni le jeton, ni KILO_CONFIG_CONTENT) :
// à la main, ses fournisseurs restent, par les SDK livrés avec Kua (KUA_SANS_NPM).
//
// Raison de chaque ligne : en-tête de packages/kilo-vscode/src/kua/coupures.ts. Même liste là-bas et dans
// kua/banc-public/coupures.json : test/kua/coupures-moteur.test.ts l'exige.

/** Adresse locale fermée : la connexion est refusée sans quitter la machine. Une valeur vide ne couperait pas. */
const COUPEE = "http://127.0.0.1:9"

export const COUPURES: Readonly<Record<string, string>> = {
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
  KILO_API_URL: COUPEE,
  KILO_AI_GATEWAY_URL: COUPEE,
  KILO_AUTO_ROUTING_URL: COUPEE,
  KILO_SESSION_INGEST_URL: COUPEE,
  EVENT_SERVICE_URL: "ws://127.0.0.1:9",
  KILO_MARKETPLACE_BASE_URL: COUPEE,
}

Object.assign(process.env, COUPURES)
