// kua_change: module de Kua (M6a, « se connecter à Kua ») : les deux demandes de la connexion à notre serveur
// (kua/passerelle/connexion.ts). Le vérificateur reste ici jusqu'à l'échange ; le serveur n'en reçoit d'abord que le défi,
// si bien qu'un code intercepté ne sert à personne d'autre (PKCE, S256).
import { createHash, randomBytes } from "crypto"
import { z } from "zod"
import { Jeton, Secret } from "./compte-coffre"
import type { ErreurConnexion } from "./compte-etat"
import { appelerServeur } from "./reseau"

const SECRET_OCTETS = 32
const DELAI_MS = 10_000
const REPONSE_MAX_OCTETS = 4 * 1024
/** Le serveur ne refuse un lien que pour une adresse mal écrite. */
const MAL_ECRITE = 400
const REFUSE = 401

const LienDemande = z.object({ tentative: Secret })
const JetonRendu = z.object({ jeton: Jeton })

const poster = (serveur: string, chemin: string, corps: object) =>
  appelerServeur(`${serveur}${chemin}`, { corps, delaiMs: DELAI_MS, maxOctets: REPONSE_MAX_OCTETS })

/** Demande un lien pour cette adresse e-mail. Réussir ne dit pas qu'elle est invitée : le serveur ne le dit jamais. */
export async function demanderLien(
  serveur: string,
  adresse: string,
): Promise<{ tentative: string; verificateur: string } | ErreurConnexion> {
  const verificateur = randomBytes(SECRET_OCTETS).toString("base64url")
  const defi = createHash("sha256").update(verificateur).digest("base64url")
  const reponse = await poster(serveur, "/compte/lien", { adresse, defi })
  if (reponse?.statut === MAL_ECRITE) return "adresse"
  const lu = LienDemande.safeParse(reponse?.corps)
  return lu.success ? { tentative: lu.data.tentative, verificateur } : "serveur"
}

/** Échange le code du lien contre un jeton. `panne` : rien n'est dit du lien, l'échange peut être rejoué. */
export async function echangerCode(
  serveur: string,
  lien: { tentative: string; verificateur: string; code: string },
): Promise<{ jeton: string } | "refus" | "panne"> {
  const { tentative, verificateur, code } = lien
  const reponse = await poster(serveur, "/compte/jeton", { tentative, verificateur, code })
  if (reponse?.statut === REFUSE) return "refus"
  const lu = JetonRendu.safeParse(reponse?.corps)
  return lu.success ? lu.data : "panne"
}
