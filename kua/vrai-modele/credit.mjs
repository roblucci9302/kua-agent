// Le total que le banc peut dépenser chez un intermédiaire est tenu par la limite posée sur la clé elle-même : elle vaut pour
// tous les lancements réunis, ce que le plafond d'un lancement ne peut pas faire. Ici, on la lit avant la première demande
// payante. Trois réponses : « bon », « refuse », « pas-verifie » ; seule la première laisse partir.
// Champs lus : https://openrouter.ai/docs/api-reference/limits (28/12/2026). La clé n'est jamais dans une raison.
import { enDollars } from "./lancement.mjs";

const DELAI_MS = 10_000;
const CLE_REFUSEE = [401, 403];

const refuser = (raison) => ({ verdict: "refuse", raison });
const inconnu = (raison) => ({ verdict: "pas-verifie", raison });
const estMontant = (valeur) => typeof valeur === "number" && Number.isFinite(valeur);

/** `limiteMax` : la plus haute limite permise sur la clé ; `plafond` : ce que ce lancement peut dépenser ; `plancher` : ce qui doit rester après lui. En dollars. */
export async function lireCredit({ adresse, cle, limiteMax, plafond, plancher = 0, appeler = fetch, delaiMs = DELAI_MS }) {
  let statut;
  let texte;
  try {
    // Une redirection emporterait la clé ailleurs.
    const reponse = await appeler(`${adresse}/key`, { headers: { authorization: `Bearer ${cle}` }, redirect: "manual", signal: AbortSignal.timeout(delaiMs) });
    statut = reponse.status;
    texte = await reponse.text();
  } catch (erreur) {
    return inconnu(`pas de réponse du fournisseur (${erreur.cause?.code ?? erreur.name})`);
  }
  if (CLE_REFUSEE.includes(statut)) return refuser("le fournisseur ne reconnaît pas cette clé");
  if (statut !== 200) return inconnu(`le fournisseur a répondu ${statut}`);
  let lu;
  try {
    lu = JSON.parse(texte).data;
  } catch {
    return inconnu("réponse illisible");
  }
  const { limit: limite, limit_remaining: reste, limit_reset: recharge } = lu ?? {};
  if (limite === null) return refuser(`la clé n'a aucune limite de dépense ; en poser une de ${enDollars(limiteMax)} au plus, sans recharge`);
  if (!estMontant(limite) || !estMontant(reste) || reste > limite || recharge === undefined) return inconnu("réponse illisible");
  if (recharge !== null) return refuser("la limite de la clé se recharge : elle ne borne pas le total");
  if (!(limite <= limiteMax)) return refuser(`la limite de la clé est de ${enDollars(limite)}, ${enDollars(limiteMax)} au plus sont permis`);
  if (!(reste >= plafond)) return refuser(`il reste ${enDollars(reste)} sur la clé, moins que le plafond de ce lancement (${enDollars(plafond)}) ; l'abaisser`);
  if (!(reste >= plafond + plancher)) return refuser(`il reste ${enDollars(reste)} sur la clé : ce lancement (${enDollars(plafond)}) entamerait la réserve de ${enDollars(plancher)}`);
  return { verdict: "bon", limiteDollars: limite, resteDollars: reste };
}
