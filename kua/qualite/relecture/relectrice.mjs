// L'IA relectrice, jointe par la passerelle de Kua dans ce même programme : table des prix, plafond, forme de la clé et crédit
// sont ceux du banc. Une demande à la fois, sans outil. Une panne rend une raison, jamais un texte.
import { empreinte, tirerSecret } from "../../passerelle/acces.ts"
import { FOURNISSEURS } from "../../passerelle/fournisseurs.ts"
import { creerPasserelle } from "../../passerelle/passerelle.ts"
import { NANODOLLARS } from "../../passerelle/prix.ts"
import { lireCredit } from "../../vrai-modele/credit.mjs"
import { choisir } from "../../vrai-modele/lancement.mjs"
import { magasinDuLancement, preparerReglages, suivre } from "../../vrai-modele/passerelle.mjs"

/** Réflexion comprise : la réponse elle-même en prend moins de mille. */
const SORTIE_MAX_JETONS = 8_000
const EFFORT = "low"
const DUREE_APPEL_MS = 4 * 60 * 1000
/** Jamais jointe : la fausse relectrice répond à la place du réseau. */
const ADRESSE_DU_FAUX = "http://127.0.0.1:1"

const FINIES = ["end_turn", "stop"]
const COUPEES = ["max_tokens", "length"]
const REFUSEES = ["refusal", "content_filter"]

const RAISONS = {
  kua_plafond: "plafond du lancement atteint",
  kua_contexte: "les deux projets sont trop longs pour cette relectrice",
}

function reglagesDe({ nom, plafond, marque }) {
  return {
    KUA_BANC_MODELE: nom,
    KUA_PASSERELLE_PORT: "0",
    KUA_PASSERELLE_JETONS: JSON.stringify([{ empreinte: marque, compte: "relecture" }]),
    KUA_PLAFOND_JOUR_DOLLARS: String(plafond),
    KUA_PLAFOND_COMPTE_DOLLARS: String(plafond),
    ...(choisir(nom).reel ? { KUA_VRAI_MODELE: "oui" } : { KUA_AMONT_ANTHROPIC: ADRESSE_DU_FAUX }),
  }
}

/** La demande dans le format du fournisseur, envoyée à la passerelle et non à lui : elle porte un jeton de Kua, pas la clé. */
function ecrireDemande({ fournisseur, id }, jeton, { consigne, message }) {
  const { format, enteteCle } = FOURNISSEURS[fournisseur]
  const commun = { model: id, max_tokens: SORTIE_MAX_JETONS }
  const [chemin, corps] = format === "anthropic"
    ? ["messages", { ...commun, output_config: { effort: EFFORT }, system: consigne, messages: [{ role: "user", content: message }] }]
    : ["chat/completions", { ...commun, reasoning_effort: EFFORT, messages: [{ role: "system", content: consigne }, { role: "user", content: message }] }]
  return new Request(`http://127.0.0.1/v1/${fournisseur}/${chemin}`, {
    method: "POST",
    headers: { "content-type": "application/json", [enteteCle]: enteteCle === "authorization" ? `Bearer ${jeton}` : jeton },
    body: JSON.stringify(corps),
  })
}

/** Le texte et la raison d'arrêt, dans l'un ou l'autre format. */
function lireCorps(corps) {
  const [choix] = corps.choices ?? []
  if (choix) return { texte: choix.message?.content, arret: choix.finish_reason }
  const blocs = (corps.content ?? []).filter(({ type }) => type === "text")
  return { texte: blocs.map(({ text }) => text).join(""), arret: corps.stop_reason }
}

/** { texte } d'une réponse entière, ou { raison }. Une réponse coupée ne compte pas, même si ce qui est arrivé se lit. */
async function lireRendu(reponse) {
  const code = reponse.headers.get("x-kua-erreur")
  if (!reponse.ok) return { raison: RAISONS[code] ?? `refus ou panne du fournisseur (${code ?? reponse.status})` }
  let rendu
  try {
    rendu = lireCorps(JSON.parse(await reponse.text()))
  } catch {
    return { raison: "réponse illisible" }
  }
  if (COUPEES.includes(rendu.arret)) return { raison: "réponse coupée" }
  if (REFUSEES.includes(rendu.arret)) return { raison: "la relectrice a refusé de répondre" }
  return FINIES.includes(rendu.arret) && typeof rendu.texte === "string" ? { texte: rendu.texte } : { raison: "réponse illisible" }
}

/**
 * `appeler` remplace `fetch` dans les essais. Lève si la clé, son crédit ou le plafond ne conviennent pas : rien n'est alors parti
 * de payant. `noter` reçoit le journal de la passerelle, sans un mot des projets ni de la clé.
 */
export async function ouvrirRelectrice({ nom, plafond, cle, appeler = fetch, noter = () => undefined }) {
  const jeton = tirerSecret()
  const { jetons, reglages, table, ouverts, credit } = preparerReglages(reglagesDe({ nom, plafond, marque: await empreinte(jeton) }), cle)
  if (credit) {
    const { verdict, raison } = await lireCredit({ ...credit, appeler })
    if (verdict !== "bon") throw new Error(`crédit de la clé, ${verdict === "refuse" ? "refusé" : "pas pu vérifier"} : ${raison}`)
  }
  let depense = 0
  const journal = (ligne) => {
    depense += ligne.coutNanodollars ?? 0
    noter(ligne)
  }
  const passerelle = creerPasserelle({ reglages, magasin: magasinDuLancement(jetons), journal, table, ouverts, appeler: suivre(appeler, journal), dureeMaxMs: DUREE_APPEL_MS })
  return {
    demander: async (demande) => lireRendu(await passerelle(ecrireDemande(table[0], jeton, demande))),
    depenseDollars: () => depense / NANODOLLARS,
  }
}
