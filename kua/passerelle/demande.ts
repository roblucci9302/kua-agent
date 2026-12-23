// Du corps reçu au corps envoyé : lu, vérifié, reconstruit, borné, et son coût majoré.
import { corpsAnthropic, finaliserAnthropic } from "./demande/anthropic.ts"
import { corpsChat, finaliserChat } from "./demande/chat.ts"
import { corpsGoogle, finaliserGoogle } from "./demande/google.ts"
import { corpsOpenai, finaliserOpenai } from "./demande/openai.ts"
import { RefusDemande, contexteNeuf, enregistrement } from "./demande/regles.ts"
import type { Contexte, Regle } from "./demande/regles.ts"
import { RefusKua } from "./erreurs.ts"
import { FOURNISSEURS } from "./fournisseurs.ts"
import type { Appel } from "./fournisseurs.ts"
import { lireAuPlus } from "./octets.ts"
import { coutMajore, trouverModele } from "./prix.ts"
import type { Modele } from "./prix.ts"
import type { NomFormat, NomFournisseur, Objet } from "./types.ts"

const CORPS_MAX_OCTETS = 10 * 1024 * 1024
/** Un jeton couvre rarement moins de deux octets de code ou de texte. */
const OCTETS_PAR_JETON = 2
/** Plus que ce qu'aucun des cinq fournisseurs ne compte pour une image. */
const JETONS_PAR_IMAGE = 16_384

const REGLES: Record<NomFormat, Regle> = {
  anthropic: corpsAnthropic,
  openai: corpsOpenai,
  google: corpsGoogle,
  chat: corpsChat,
}

function finaliser(fournisseur: NomFournisseur, corps: Objet, sortieMax: number): { corps: Objet; sortie: number } {
  const { format } = FOURNISSEURS[fournisseur]
  if (format === "anthropic") return finaliserAnthropic(corps, sortieMax)
  if (format === "openai") return finaliserOpenai(corps, sortieMax)
  if (format === "google") return finaliserGoogle(corps, sortieMax)
  return finaliserChat(corps, sortieMax, fournisseur)
}

async function lireTexte(requete: Request): Promise<string> {
  const annonce = Number(requete.headers.get("content-length") ?? 0)
  const { octets, entier } =
    annonce > CORPS_MAX_OCTETS
      ? { octets: undefined, entier: false }
      : await lireAuPlus(requete.body, CORPS_MAX_OCTETS)
  if (!entier) throw new RefusKua(413, "kua_contexte", { motif: "corps" })
  return new TextDecoder("utf-8", { fatal: true }).decode(octets)
}

export type DemandePrete = { modele: Modele; corps: string; sortie: number; montant: number; champsRetires: number }

function majorer(modele: Modele, corps: string, sortie: number, contexte: Contexte): number {
  const octetsTexte = new TextEncoder().encode(corps).length - contexte.octetsImages
  const entree = Math.ceil(octetsTexte / OCTETS_PAR_JETON) + contexte.images * JETONS_PAR_IMAGE
  return coutMajore(modele, { entree, sortie, cacheLong: contexte.cacheLong })
}

export async function preparer(
  requete: Request,
  fournisseur: NomFournisseur,
  appel: Appel,
  table: readonly Modele[],
): Promise<DemandePrete> {
  try {
    const recu: unknown = JSON.parse(await lireTexte(requete))
    const contexte = contexteNeuf()
    const propre = enregistrement(REGLES[FOURNISSEURS[fournisseur].format](recu, contexte))
    const modele = trouverModele(table, fournisseur, appel.modele ?? String(propre.model))
    if (!modele) throw new RefusKua(400, "kua_route", { motif: "modele" })
    const { corps, sortie } = finaliser(fournisseur, propre, modele.sortieMax)
    const texte = JSON.stringify(corps)
    const montant = majorer(modele, texte, sortie, contexte)
    return { modele, corps: texte, sortie, montant, champsRetires: contexte.champsRetires }
  } catch (erreur) {
    if (erreur instanceof RefusKua) throw erreur
    // JSON ou UTF-8 illisible, imbrication trop profonde, client parti pendant l'envoi : même réponse.
    throw new RefusKua(400, "kua_demande", { motif: erreur instanceof RefusDemande ? erreur.raison : "illisible" })
  }
}
