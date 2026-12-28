// Du corps reçu au corps envoyé : lu, vérifié, reconstruit, borné, et son coût majoré.
import { corpsAnthropic, finaliserAnthropic } from "./demande/anthropic.ts"
import { bornerIntermediaire, corpsChat, finaliserChat } from "./demande/chat.ts"
import { corpsGoogle, finaliserGoogle } from "./demande/google.ts"
import { corpsOpenai, finaliserOpenai } from "./demande/openai.ts"
import { RefusDemande, contexteNeuf, enregistrement } from "./demande/regles.ts"
import type { Contexte, Regle } from "./demande/regles.ts"
import { RefusKua } from "./erreurs.ts"
import { FOURNISSEURS } from "./fournisseurs.ts"
import type { Appel } from "./fournisseurs.ts"
import { allongementNfc, lireAuPlus, peser } from "./octets.ts"
import { coutMajore, entreePayable, plafondParDemande, trouverModele } from "./prix.ts"
import type { Modele } from "./prix.ts"
import type { NomFormat, NomFournisseur, Objet, Plafonds } from "./types.ts"

const CORPS_MAX_OCTETS = 10 * 1024 * 1024
/** Consignes que le fournisseur ajoute une fois par demande, pour les outils ou un format imposé : 1 500 octets au plus. */
const JETONS_FIXES = 2_000
/** Balises, champs et nombres d'une longue session : moins de 8 000 pour 25 outils et 40 appels. */
const JETONS_DE_STRUCTURE = 10_000
/** Le code en fait plutôt trois ou quatre : l'agent résume donc avant d'être refusé. À mesurer. */
const OCTETS_PAR_JETON = 5

const REGLES: Record<NomFormat, Regle> = {
  anthropic: corpsAnthropic,
  openai: corpsOpenai,
  google: corpsGoogle,
  chat: corpsChat,
}

function finaliser(fournisseur: NomFournisseur, corps: Objet, modele: Modele): { corps: Objet; sortie: number; adaptes?: number } {
  const { sortieMax } = modele
  const reglages = FOURNISSEURS[fournisseur]
  if (reglages.format === "chat") {
    const pret = finaliserChat(corps, sortieMax, reglages.champSortie)
    return reglages.intermediaire ? { ...pret, ...bornerIntermediaire(pret.corps, modele) } : pret
  }
  if (reglages.format === "anthropic") return finaliserAnthropic(corps, modele)
  if (reglages.format === "openai") return finaliserOpenai(corps, sortieMax)
  return finaliserGoogle(corps, sortieMax)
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

export type DemandePrete = { modele: Modele; corps: string; sortie: number; montant: number; champsRetires: number; champsAdaptes: number; cacheLong: boolean }

/** Le plus que la demande puisse coûter. Un jeton de texte couvre au moins un octet. */
function majorer(modele: Modele, corps: Objet, texte: string, sortie: number, contexte: Contexte): number {
  const octets = peser(texte) - contexte.octetsImages + allongementNfc(corps)
  const images = contexte.images * modele.jetonsParImage
  const entree = octets + images + contexte.jetonsAjoutes + JETONS_FIXES
  return coutMajore(modele, { entree, sortie, cacheLong: contexte.cacheLong })
}

/**
 * Le contexte, sortie comprise, qu'un compte neuf peut vraiment employer : la réservation compte un jeton par octet,
 * elle refuse donc bien avant la fenêtre du fabricant. Cache de cinq minutes, le seul que l'agent demande.
 */
export function contexteAccepte(modele: Modele, plafonds: Plafonds): number {
  const payable = entreePayable(modele, modele.sortieMax, plafondParDemande(plafonds), CORPS_MAX_OCTETS)
  const octets = Math.max(0, payable - JETONS_FIXES - JETONS_DE_STRUCTURE)
  return modele.sortieMax + Math.floor(octets / OCTETS_PAR_JETON)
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
    const { corps, sortie, adaptes = 0 } = finaliser(fournisseur, propre, modele)
    const texte = JSON.stringify(corps)
    const montant = majorer(modele, corps, texte, sortie, contexte)
    const { champsRetires, cacheLong } = contexte
    return { modele, corps: texte, sortie, montant, champsRetires, champsAdaptes: adaptes, cacheLong }
  } catch (erreur) {
    if (erreur instanceof RefusKua) throw erreur
    // JSON ou UTF-8 illisible, imbrication trop profonde, client parti pendant l'envoi : même réponse.
    throw new RefusKua(400, "kua_demande", { motif: erreur instanceof RefusDemande ? erreur.raison : "illisible" })
  }
}
