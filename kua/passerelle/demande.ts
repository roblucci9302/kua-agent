// Du corps reçu au corps envoyé : lu, vérifié, reconstruit, borné, et son coût majoré.
import { corpsAnthropic, finaliserAnthropic } from "./demande/anthropic.ts"
import { bornerIntermediaire, corpsChat, finaliserChat } from "./demande/chat.ts"
import { CORPS_COMPLETION_OCTETS, ecartDeCompletion } from "./demande/completion.ts"
import { corpsGoogle, finaliserGoogle } from "./demande/google.ts"
import { corpsOpenai, finaliserOpenai } from "./demande/openai.ts"
import { RefusDemande, contexteNeuf, enregistrement } from "./demande/regles.ts"
import type { Contexte, Regle } from "./demande/regles.ts"
import { RefusKua } from "./erreurs.ts"
import { FOURNISSEURS } from "./fournisseurs.ts"
import type { Appel } from "./fournisseurs.ts"
import { allongementNfc, lireAuPlus, peser } from "./octets.ts"
import { coutMajore, entreePayable, trouverModele } from "./prix.ts"
import type { Modele } from "./prix.ts"
import type { Emploi, NomFormat, NomFournisseur, Objet, Plafonds } from "./types.ts"

const CORPS_MAX_OCTETS = 10 * 1024 * 1024
/** Consignes que le fournisseur ajoute une fois par demande, pour les outils ou un format imposé : 1 500 octets au plus. */
const JETONS_FIXES = 2_000
/** Balises, champs et nombres d'une longue session : moins de 8 000 pour 25 outils et 40 appels. */
const JETONS_DE_STRUCTURE = 10_000
/** Le code en fait plutôt trois ou quatre : l'agent résume donc avant d'être refusé. À mesurer. */
const OCTETS_PAR_JETON = 5
/** Le moins qu'un jeton de texte ait couvert en vrai : 2,1 octets, sur 2 245 demandes de dix modèles. */
const OCTETS_PAR_JETON_AU_MOINS = 2
/** La plus longue entrée annoncée, quel que soit le modèle. */
const ENTREE_ANNONCEE_MAX = 200_000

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

async function lireTexte(requete: Request, emploi: Emploi): Promise<string> {
  const max = emploi === "completion" ? CORPS_COMPLETION_OCTETS : CORPS_MAX_OCTETS
  const annonce = Number(requete.headers.get("content-length") ?? 0)
  const { octets, entier } =
    annonce > max ? { octets: undefined, entier: false } : await lireAuPlus(requete.body, max)
  if (!entier && emploi === "completion") throw new RefusKua(400, "kua_demande", { motif: "completion_corps" })
  if (!entier) throw new RefusKua(413, "kua_contexte", { motif: "corps" })
  return new TextDecoder("utf-8", { fatal: true }).decode(octets)
}

/** `montant` : le plus que la demande puisse coûter. `estimation` : le plus d'après nos mesures ; jamais au-dessus de `montant`. */
type Chiffrage = { montant: number; estimation: number }
export type DemandePrete = Chiffrage & {
  modele: Modele
  corps: string
  sortie: number
  champsRetires: number
  champsAdaptes: number
  cacheLong: boolean
}

/** Le même calcul deux fois, palier compris : seuls changent les octets de texte que couvre un jeton. Un au moins, c'est sûr. */
function chiffrer(modele: Modele, corps: Objet, texte: string, sortie: number, contexte: Contexte): Chiffrage {
  const octets = peser(texte) - contexte.octetsImages + allongementNfc(corps)
  const reste = contexte.images * modele.jetonsParImage + contexte.jetonsAjoutes + JETONS_FIXES
  const chiffre = (texteEnJetons: number) =>
    coutMajore(modele, { entree: texteEnJetons + reste, sortie, cacheLong: contexte.cacheLong })
  return { montant: chiffre(octets), estimation: chiffre(Math.ceil(octets / OCTETS_PAR_JETON_AU_MOINS)) }
}

/**
 * Le contexte annoncé, sortie comprise : ce que le plafond de l'ensemble laisse envoyer d'un coup, à un jeton par octet, sans
 * dépasser ce que le fabricant accepte. La limite d'un compte n'y change rien. Cache de cinq minutes, le seul que l'agent demande.
 */
export function contexteAccepte(modele: Modele, { global }: Plafonds): number {
  const payable = entreePayable(modele, modele.sortieMax, global, CORPS_MAX_OCTETS)
  const octets = Math.max(0, payable - JETONS_FIXES - JETONS_DE_STRUCTURE)
  const duFabricant = modele.entreeMax ?? modele.contexte - modele.sortieMax
  return modele.sortieMax + Math.min(Math.floor(octets / OCTETS_PAR_JETON), duFabricant, ENTREE_ANNONCEE_MAX)
}

export async function preparer(
  requete: Request,
  fournisseur: NomFournisseur,
  appel: Appel,
  table: readonly Modele[],
  emploi: Emploi,
): Promise<DemandePrete> {
  try {
    const recu: unknown = JSON.parse(await lireTexte(requete, emploi))
    const contexte = contexteNeuf()
    const propre = enregistrement(REGLES[FOURNISSEURS[fournisseur].format](recu, contexte))
    const modele = trouverModele(table, fournisseur, appel.modele ?? String(propre.model))
    if (!modele) throw new RefusKua(400, "kua_route", { motif: "modele" })
    const { corps, sortie, adaptes = 0 } = finaliser(fournisseur, propre, modele)
    const texte = JSON.stringify(corps)
    const chiffrage = chiffrer(modele, corps, texte, sortie, contexte)
    if (emploi === "completion") {
      const flux = appel.flux === true || propre.stream === true
      const motif = ecartDeCompletion({ modele, sortie, contexte, flux, montant: chiffrage.montant })
      if (motif) throw new RefusKua(400, "kua_demande", { motif })
    }
    const { champsRetires, cacheLong } = contexte
    return { modele, corps: texte, sortie, ...chiffrage, champsRetires, champsAdaptes: adaptes, cacheLong }
  } catch (erreur) {
    if (erreur instanceof RefusKua) throw erreur
    // JSON ou UTF-8 illisible, imbrication trop profonde, client parti pendant l'envoi : même réponse.
    throw new RefusKua(400, "kua_demande", { motif: erreur instanceof RefusDemande ? erreur.raison : "illisible" })
  }
}
