// kua_change: module de Kua, côté extension : « Envoyer maintenant ». La vue demande `kuaEnvoyerMaintenant`, on appelle
// notre route du moteur (contrat dans packages/opencode/src/kua/envoyer-maintenant.ts). Un « non » ne change rien : le
// message est déjà parti ou n'est plus le premier. Moteur injoignable ou en erreur : le message reste en attente, et
// l'erreur est dite.
import { z } from "zod"

const ATTENTE_MAX_MS = 10_000

const demande = z.object({ type: z.literal("kuaEnvoyerMaintenant"), sessionID: z.string(), messageID: z.string() })

export type Hote = {
  serveur: () => { baseUrl: string; password: string } | null | undefined
  /** Le dossier de cette conversation. */
  dossier: (sessionID: string) => string
  /** La phrase de l'échec, dans la langue de l'utilisateur. */
  dire: () => string
  repondre: (message: { type: "error"; sessionID: string; message: string }) => void
}

async function envoyer({ sessionID, messageID }: z.infer<typeof demande>, hote: Hote): Promise<true> {
  try {
    const serveur = hote.serveur()
    if (!serveur) throw new Error("moteur absent")
    const reponse = await fetch(`${serveur.baseUrl}/kua/envoyer-maintenant`, {
      method: "POST",
      headers: {
        authorization: `Basic ${Buffer.from(`kilo:${serveur.password}`).toString("base64")}`,
        "content-type": "application/json",
        "x-kilo-directory": encodeURIComponent(hote.dossier(sessionID)),
      },
      body: JSON.stringify({ sessionID, messageID }),
      redirect: "error",
      signal: AbortSignal.timeout(ATTENTE_MAX_MS),
    })
    if (!reponse.ok) throw new Error(`le moteur a répondu ${reponse.status}`)
  } catch (erreur) {
    console.warn("[Kua] envoyer maintenant :", erreur)
    hote.repondre({ type: "error", sessionID, message: hote.dire() })
  }
  return true
}

/** `false` : ce n'est pas notre message. */
export function routerEnvoi(message: unknown, hote: Hote): false | Promise<true> {
  const lu = demande.safeParse(message)
  return lu.success ? envoyer(lu.data, hote) : false
}
