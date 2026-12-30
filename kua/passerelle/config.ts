// Configuration du lanceur, lue dans l'environnement. Une valeur fautive arrête le démarrage ; le message
// nomme la variable et jamais son contenu.
import { FOURNISSEURS, estNomFournisseur } from "./fournisseurs.ts"
import type { Compte } from "./magasin.ts"
import { NANODOLLARS } from "./prix.ts"
import type { NomFournisseur, Reglages } from "./types.ts"

export type ReglagesComptes = { adressePublique: string; secretAdmin: string }
export type Configuration = {
  port: number
  jetons: [empreinte: string, compte: Compte][]
  reglages: Reglages
  /** Absent : pas de comptes sur invitation, seuls les jetons fixes ouvrent. */
  comptes?: ReglagesComptes
}
type Environnement = Record<string, string | undefined>

const PORT_MAX = 65_535
const PLAFOND_JOUR_DOLLARS = "3.5"
const PLAFOND_COMPTE_DOLLARS = "1"
const PLAFOND_COMPLETION_DOLLARS = "0.25"
const DEMANDES_SIMULTANEES = "4"
/** L'éditeur en a deux en route par fenêtre, et deux fenêtres sont courantes. */
const COMPLETIONS_SIMULTANEES = 4
const EMPREINTE = /^[0-9a-f]{64}$/
const NOM_COMPTE = /^[\w-]{1,64}$/
const CLE = /^[\x21-\x7e]+$/
/** Au plus la longueur d'un jeton : le secret arrive dans le même en-tête. */
const SECRET_ADMIN = /^[\x21-\x7e]{32,512}$/
const MONTANT = /^\d{1,6}(\.\d{1,6})?$/
const BOUCLE_LOCALE = ["127.0.0.1", "localhost", "[::1]"]

function refuser(variable: string, attendu: string): never {
  throw new Error(`${variable} : ${attendu}`)
}

function lirePort(environnement: Environnement): number {
  const nom = "KUA_PASSERELLE_PORT"
  const valeur = environnement[nom] ?? ""
  if (!/^\d{1,5}$/.test(valeur) || Number(valeur) > PORT_MAX) refuser(nom, "un numéro de port est attendu")
  return Number(valeur)
}

function lireJetons(environnement: Environnement): Configuration["jetons"] {
  const nom = "KUA_PASSERELLE_JETONS"
  const attendu = 'une liste JSON de {"empreinte", "compte"} est attendue'
  let liste: unknown
  try {
    liste = JSON.parse(environnement[nom] ?? "")
  } catch {
    return refuser(nom, attendu)
  }
  if (!Array.isArray(liste) || liste.length === 0) return refuser(nom, attendu)
  return liste.map((element: unknown) => {
    const { empreinte, compte } = Object(element) as { empreinte?: unknown; compte?: unknown }
    if (typeof empreinte !== "string" || !EMPREINTE.test(empreinte)) return refuser(nom, attendu)
    if (typeof compte !== "string" || !NOM_COMPTE.test(compte)) return refuser(nom, attendu)
    return [empreinte, { id: compte, revoque: false }]
  })
}

function lirePlafond(environnement: Environnement, nom: string, defaut: string): number {
  const valeur = environnement[nom] ?? defaut
  if (!MONTANT.test(valeur) || Number(valeur) === 0) refuser(nom, "un montant en dollars, plus grand que zéro, est attendu")
  return Math.round(Number(valeur) * NANODOLLARS)
}

function lireSimultanees(environnement: Environnement): number {
  const nom = "KUA_DEMANDES_SIMULTANEES"
  const valeur = environnement[nom] ?? DEMANDES_SIMULTANEES
  if (!/^[1-9]\d?$/.test(valeur)) refuser(nom, "un nombre de 1 à 99 est attendu")
  return Number(valeur)
}

/** `https`, ou `http` vers cette machine seulement : la clé du serveur y voyage. */
function lireAdresse(environnement: Environnement, nom: string, defaut: string): string {
  const valeur = environnement[nom] ?? defaut
  const adresse = URL.canParse(valeur) ? new URL(valeur) : undefined
  const sure =
    adresse?.protocol === "https:" || (adresse?.protocol === "http:" && BOUCLE_LOCALE.includes(adresse.hostname))
  if (!adresse || !sure || /[?#@]/.test(valeur)) return refuser(nom, "une adresse https sans paramètre est attendue")
  return valeur.replace(/\/+$/, "")
}

function lireFournisseur(environnement: Environnement, fournisseur: NomFournisseur): { cle?: string; adresse: string } {
  const majuscules = fournisseur.toUpperCase()
  const nomCle = `KUA_CLE_${majuscules}`
  const cle = environnement[nomCle] ?? ""
  const adresse = lireAdresse(environnement, `KUA_AMONT_${majuscules}`, FOURNISSEURS[fournisseur].adresse)
  if (cle === "") return { adresse }
  if (!CLE.test(cle)) refuser(nomCle, "une clé sans espace ni retour à la ligne est attendue")
  return { cle, adresse }
}

/** Les deux, ou aucune : une seule serait un oubli, et les comptes manqueraient sans que rien ne le dise. */
export function lireComptes(environnement: Environnement): ReglagesComptes | undefined {
  const nomAdresse = "KUA_ADRESSE_PUBLIQUE"
  const nomSecret = "KUA_SECRET_ADMIN"
  const secretAdmin = environnement[nomSecret] ?? ""
  if (secretAdmin === "" && (environnement[nomAdresse] ?? "") === "") return undefined
  if (!SECRET_ADMIN.test(secretAdmin)) refuser(nomSecret, "32 à 512 signes sans espace sont attendus")
  return { adressePublique: lireAdresse(environnement, nomAdresse, ""), secretAdmin }
}

export function lireConfiguration(environnement: Environnement): Configuration {
  const noms = Object.keys(FOURNISSEURS).filter(estNomFournisseur)
  const fournisseurs = Object.fromEntries(noms.map((nom) => [nom, lireFournisseur(environnement, nom)]))
  const comptes = lireComptes(environnement)
  const sansJetons = comptes !== undefined && !environnement.KUA_PASSERELLE_JETONS
  return {
    ...(comptes ? { comptes } : {}),
    port: lirePort(environnement),
    jetons: sansJetons ? [] : lireJetons(environnement),
    reglages: {
      fournisseurs: fournisseurs as Reglages["fournisseurs"], // construit sur tous les noms, ci-dessus
      plafonds: {
        global: lirePlafond(environnement, "KUA_PLAFOND_JOUR_DOLLARS", PLAFOND_JOUR_DOLLARS),
        compte: lirePlafond(environnement, "KUA_PLAFOND_COMPTE_DOLLARS", PLAFOND_COMPTE_DOLLARS),
      },
      simultanees: lireSimultanees(environnement),
      completion: {
        plafond: lirePlafond(environnement, "KUA_PLAFOND_COMPLETION_DOLLARS", PLAFOND_COMPLETION_DOLLARS),
        simultanees: COMPLETIONS_SIMULTANEES,
      },
    },
  }
}
