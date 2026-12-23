// Les jetons facturés, lus dans la réponse de chaque format. Seul l'usage *final* compte : un usage
// partiel, illisible ou négatif laisse le montant réservé.
import { creerDecoupeurJson, creerDecoupeurSse } from "./sse.ts"
import type { Decoupeur } from "./sse.ts"
import type { NomFormat, Objet, Usage } from "./types.ts"

type Lecteur = (evenement: Objet) => Usage | undefined

const estObjet = (valeur: unknown): valeur is Objet =>
  typeof valeur === "object" && valeur !== null && !Array.isArray(valeur)
const objetOuVide = (valeur: unknown): Objet => (estObjet(valeur) ? valeur : {})
const listeOuVide = (valeur: unknown): unknown[] => (Array.isArray(valeur) ? valeur : [])

/** Un nombre de jetons absent compte zéro ; autre chose qu'un entier positif donne NaN, que `verifier` écarte. */
const jetons = (valeur: unknown): number => {
  if (valeur === undefined || valeur === null) return 0
  return typeof valeur === "number" ? valeur : Number.NaN
}
const verifier = (usage: Usage): Usage | undefined =>
  Object.values(usage).every((nombre) => Number.isSafeInteger(nombre) && nombre >= 0) ? usage : undefined

/** L'entrée arrive au début (`message_start`), la sortie et la raison d'arrêt à la fin (`message_delta`). */
function lecteurAnthropic(): Lecteur {
  let cumul: Objet = {}
  return (evenement) => {
    const debut = evenement.type === "message_start"
    const porteur = debut ? objetOuVide(evenement.message) : evenement
    // Un compte nul dans le dernier événement veut dire « inchangé ».
    const connus = Object.entries(objetOuVide(porteur.usage)).filter(([, valeur]) => valeur !== null)
    cumul = { ...cumul, ...Object.fromEntries(connus) }
    const arret = evenement.type === "message_delta" ? objetOuVide(evenement.delta).stop_reason : porteur.stop_reason
    if (debut || typeof arret !== "string") return undefined
    if (typeof cumul.input_tokens !== "number" || typeof cumul.output_tokens !== "number") return undefined
    const ecrits = jetons(cumul.cache_creation_input_tokens)
    // Sans détail de durée, tout est compté au prix du cache le plus long.
    const courts = jetons(objetOuVide(cumul.cache_creation).ephemeral_5m_input_tokens)
    return verifier({
      entree: cumul.input_tokens,
      cacheLecture: jetons(cumul.cache_read_input_tokens),
      cacheEcriture: courts,
      cacheEcritureLongue: ecrits - courts,
      sortie: cumul.output_tokens,
    })
  }
}

const FINS_OPENAI = ["response.completed", "response.incomplete", "response.failed"]

function lireOpenai(evenement: Objet): Usage | undefined {
  const reponse = evenement.object === "response" ? evenement : objetOuVide(evenement.response)
  if (reponse !== evenement && !FINS_OPENAI.includes(String(evenement.type))) return undefined
  const usage = objetOuVide(reponse.usage)
  if (typeof usage.input_tokens !== "number" || typeof usage.output_tokens !== "number") return undefined
  const detail = objetOuVide(usage.input_tokens_details)
  const cacheLecture = jetons(detail.cached_tokens)
  const cacheEcriture = jetons(detail.cache_write_tokens)
  const entree = usage.input_tokens - cacheLecture - cacheEcriture
  return verifier({ entree, cacheLecture, cacheEcriture, cacheEcritureLongue: 0, sortie: usage.output_tokens })
}

/** La raison de fin et le dernier compte peuvent arriver dans deux événements différents. */
function lecteurGoogle(): Lecteur {
  let fini = false
  return (evenement) => {
    fini ||= listeOuVide(evenement.candidates).some(
      (candidat) => typeof objetOuVide(candidat).finishReason === "string",
    )
    // Demande bloquée avant toute réponse : l'usage reçu est complet.
    fini ||= typeof objetOuVide(evenement.promptFeedback).blockReason === "string"
    const usage = objetOuVide(evenement.usageMetadata)
    if (!fini || typeof usage.promptTokenCount !== "number") return undefined
    const cacheLecture = jetons(usage.cachedContentTokenCount)
    return verifier({
      entree: usage.promptTokenCount - cacheLecture,
      cacheLecture,
      cacheEcriture: 0,
      cacheEcritureLongue: 0,
      // La réflexion est facturée au prix de la sortie et comptée à part.
      sortie: jetons(usage.candidatesTokenCount) + jetons(usage.thoughtsTokenCount),
    })
  }
}

function lireChat(evenement: Objet): Usage | undefined {
  const choix = listeOuVide(evenement.choices)
  const usage = objetOuVide(evenement.usage)
  if (choix.length > 0 && !choix.some((un) => typeof objetOuVide(un).finish_reason === "string")) return undefined
  if (typeof usage.prompt_tokens !== "number" || typeof usage.completion_tokens !== "number") return undefined
  const detail = objetOuVide(usage.prompt_tokens_details)
  // DeepSeek nomme aussi ce compte `prompt_cache_hit_tokens`.
  const cacheLecture = jetons(detail.cached_tokens ?? usage.prompt_cache_hit_tokens)
  const cacheEcriture = jetons(detail.cache_creation_input_tokens)
  const entree = usage.prompt_tokens - cacheLecture - cacheEcriture
  return verifier({ entree, cacheLecture, cacheEcriture, cacheEcritureLongue: 0, sortie: usage.completion_tokens })
}

function creerLecteur(format: NomFormat): Lecteur {
  if (format === "anthropic") return lecteurAnthropic()
  if (format === "google") return lecteurGoogle()
  return format === "openai" ? lireOpenai : lireChat
}

export type Compteur = Decoupeur & { final(): Usage | undefined }

/** Observe une copie des octets relayés ; ce qu'il ne comprend pas, il l'ignore. */
export function creerCompteur(format: NomFormat, enFlux: boolean): Compteur {
  const lire = creerLecteur(format)
  let final: Usage | undefined
  const surDonnees = (donnees: string) => {
    let evenement: unknown
    try {
      evenement = JSON.parse(donnees)
    } catch {
      return // `[DONE]`, ou un événement qui n'est pas du JSON : pas d'usage à y lire
    }
    if (estObjet(evenement)) final = lire(evenement) ?? final
  }
  const decoupeur = enFlux ? creerDecoupeurSse(surDonnees) : creerDecoupeurJson(surDonnees)
  return { ...decoupeur, final: () => final }
}
