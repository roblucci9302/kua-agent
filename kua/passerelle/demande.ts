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
/** Consignes que le fournisseur ajoute une fois par demande, pour les outils ou un format imposé : 1 500 octets au plus. */
const JETONS_FIXES = 2_000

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

export type DemandePrete = { modele: Modele; corps: string; sortie: number; montant: number; champsRetires: number; cacheLong: boolean }

const peser = (texte: string) => new TextEncoder().encode(texte).length

/**
 * Le plus que la demande puisse coûter. Un jeton de texte couvre au moins un octet, compté après la
 * normalisation NFC par laquelle commence le découpage de Qwen : elle peut allonger un caractère.
 */
function majorer(modele: Modele, corps: string, sortie: number, contexte: Contexte): number {
  const octets = Math.max(peser(corps), peser(corps.normalize("NFC")))
  const entree = octets - contexte.octetsImages + contexte.jetonsAjoutes + JETONS_FIXES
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
    const { champsRetires, cacheLong } = contexte
    return { modele, corps: texte, sortie, montant, champsRetires, cacheLong }
  } catch (erreur) {
    if (erreur instanceof RefusKua) throw erreur
    // JSON ou UTF-8 illisible, imbrication trop profonde, client parti pendant l'envoi : même réponse.
    throw new RefusKua(400, "kua_demande", { motif: erreur instanceof RefusDemande ? erreur.raison : "illisible" })
  }
}
