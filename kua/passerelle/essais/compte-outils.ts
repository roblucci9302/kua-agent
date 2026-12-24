// Décor des essais de compte : un banc avec un faux service d'e-mails et une horloge réglable, et le rôle de Kua
// (demander, ouvrir le lien, échanger). Le défi est calculé à part, par `node:crypto`.
import { expect } from "bun:test"
import { createHash, randomBytes } from "node:crypto"
import { creerComptesMemoire } from "../comptes.ts"
import type { Comptes } from "../comptes.ts"
import type { Connexion } from "../connexion.ts"
import { creerFauxService } from "../faux-service.ts"
import type { FauxService } from "../faux-service.ts"
import type { ServiceComptes } from "../service.ts"
import type { Objet } from "../types.ts"
import { amontNormal, creerBanc } from "./outils.ts"

export const INVITEE = "invitee@example.com"
export const INCONNUE = "inconnue@example.com"
export const ADRESSE_ESSAI = "essai@example.com"
export const SECRET_ADMIN = "secret-d-administration-de-demonstration"
export const ADRESSE_PUBLIQUE = "https://kua.example.com"
export const DEBUT = Date.parse("2026-12-23T08:00:00Z")
export const MINUTE_MS = 60_000
export const JOUR_MS = 24 * 60 * MINUTE_MS

export type Passerelle = (requete: Request) => Promise<Response>
export type OptionsComptes = Pick<Connexion, "limites" | "source"> & {
  service?: (faux: FauxService) => ServiceComptes
  comptes?: (memoire: Comptes) => Comptes
  adressePublique?: string
  sansSecret?: boolean
}

export async function creerBancComptes(options: OptionsComptes = {}) {
  const temps = { maintenant: DEBUT }
  const travaux: Promise<void>[] = []
  const faux = creerFauxService()
  const memoire = creerComptesMemoire()
  const banc = await creerBanc(amontNormal("openai"), {
    horloge: () => new Date(temps.maintenant),
    connexion: {
      comptes: options.comptes?.(memoire) ?? memoire,
      service: options.service?.(faux) ?? faux,
      adressePublique: options.adressePublique ?? ADRESSE_PUBLIQUE,
      ...(options.sansSecret ? {} : { secretAdmin: SECRET_ADMIN }),
      apresReponse: (travail) => travaux.push(travail),
      ...(options.limites ? { limites: options.limites } : {}),
      ...(options.source ? { source: options.source } : {}),
    },
  })
  return {
    ...banc,
    comptes: memoire,
    envois: faux.envois,
    avancer: (ms: number) => void (temps.maintenant += ms),
    /** Attend tout ce qui se fait après les réponses. */
    finir: async () => void (await Promise.all(travaux.splice(0))),
  }
}
export type BancComptes = Awaited<ReturnType<typeof creerBancComptes>>

export function poster(chemin: string, corps?: unknown, porteur?: string): Request {
  return new Request(`${ADRESSE_PUBLIQUE}${chemin}`, {
    method: "POST",
    headers: porteur === undefined ? {} : { authorization: `Bearer ${porteur}` },
    ...(corps === undefined ? {} : { body: typeof corps === "string" ? corps : JSON.stringify(corps) }),
  })
}

export const lireJson = async (reponse: Response) => (await reponse.json()) as Objet // corps JSON écrit par la passerelle

// --- Administration ---------------------------------------------------------------------------

export const administrer = (banc: { passerelle: Passerelle }, geste: string, corps: unknown, secret = SECRET_ADMIN) =>
  banc.passerelle(poster(`/admin/${geste}`, corps, secret))

/** Invite, et rend l'identifiant du compte. */
export async function inviter(banc: { passerelle: Passerelle }, adresse: string, essai?: boolean): Promise<string> {
  const reponse = await administrer(banc, "inviter", { adresse, ...(essai === undefined ? {} : { essai }) })
  expect(reponse.status).toBe(200)
  return String((await lireJson(reponse)).compte)
}

export async function revoquer(banc: { passerelle: Passerelle }, adresse: string): Promise<void> {
  expect((await administrer(banc, "revoquer", { adresse })).status).toBe(200)
}

// --- Le rôle de Kua ---------------------------------------------------------------------------

export const hasard = () => randomBytes(32).toString("base64url")
export const defiDe = (verificateur: string) => createHash("sha256").update(verificateur).digest("base64url")

export type Essai = { verificateur: string; tentative: string }

/** Demande un lien et attend que l'envoi soit fini. */
export async function demanderLien(banc: BancComptes, adresse: string, verificateur = hasard()): Promise<Essai> {
  const reponse = await banc.passerelle(poster("/compte/lien", { adresse, defi: defiDe(verificateur) }))
  expect(reponse.status).toBe(200)
  await banc.finir()
  return { verificateur, tentative: String((await lireJson(reponse)).tentative) }
}

/** Le dernier lien reçu à cette adresse ; l'essai échoue ici s'il n'y en a pas. */
export function lienRecu(banc: BancComptes, adresse = INVITEE): string {
  const lien = banc.envois.findLast((envoi) => envoi.adresse === adresse)?.lien
  expect(lien).toBeString()
  return String(lien)
}

/** Ouvre un lien comme un navigateur, et rend où il est renvoyé. */
export async function ouvrir(banc: { passerelle: Passerelle }, lien: string) {
  const reponse = await banc.passerelle(new Request(lien))
  expect(reponse.status).toBe(302)
  const vers = new URL(reponse.headers.get("location") ?? "about:blank")
  expect(vers.href.split("?")[0]).toBe("kua://kua.agent/kua/connexion")
  return Object.fromEntries(vers.searchParams)
}

/** Ouvre un lien valable et rend le code. */
export async function cliquer(banc: { passerelle: Passerelle }, lien: string): Promise<string> {
  const { code, erreur } = await ouvrir(banc, lien)
  expect(erreur).toBeUndefined()
  expect(code).toMatch(/^[\w-]{43}$/)
  return String(code)
}

export const echanger = (banc: { passerelle: Passerelle }, corps: Record<string, unknown>) =>
  banc.passerelle(poster("/compte/jeton", corps))

export async function lireJetonRendu(reponse: Response): Promise<string> {
  expect(reponse.status).toBe(200)
  const { jeton } = await lireJson(reponse)
  expect(jeton).toMatch(/^kua_[\w-]{43}$/)
  return String(jeton)
}

export async function attendreRefus(reponse: Response, statut: number, code: string): Promise<void> {
  expect([reponse.status, reponse.headers.get("x-kua-erreur")]).toEqual([statut, code])
}

/** Tout le chemin d'une invitée, jusqu'au jeton. */
export async function connecter(banc: BancComptes, adresse = INVITEE): Promise<string> {
  const essai = await demanderLien(banc, adresse)
  const code = await cliquer(banc, lienRecu(banc, adresse))
  return lireJetonRendu(await echanger(banc, { ...essai, code }))
}

// --- Observation ------------------------------------------------------------------------------

export type AppelNote = { nom: string; parametres: unknown[] }

/** Le même objet, dont chaque appel est noté avant d'être fait. */
export function espionner<T extends object>(cible: T, notes: AppelNote[]): T {
  return new Proxy(cible, {
    get(objet, nom) {
      const valeur: unknown = Reflect.get(objet, nom)
      if (typeof valeur !== "function") return valeur
      return (...parametres: unknown[]): unknown => {
        notes.push({ nom: String(nom), parametres })
        return Reflect.apply(valeur, objet, parametres)
      }
    },
  })
}

/** Ce qu'un demandeur voit d'une réponse, la tentative tirée au hasard mise à part. */
export async function vue(reponse: Response) {
  const texte = (await reponse.text()).replace(/"tentative":"[\w-]{43}"/, '"tentative":"…"')
  return { statut: reponse.status, entetes: [...reponse.headers].sort(), texte }
}
