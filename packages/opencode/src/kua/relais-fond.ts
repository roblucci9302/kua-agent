// kua_change: module de Kua (M12c-2, « réseau filtré ») : un seul relais pour tous les programmes en arrière-plan. Celui d'une
// commande se ferme avec elle ; un serveur, lui, survit à l'outil qui le lance. Ouvert au premier besoin, fermé avec le moteur.
import type { ProxyFactory } from "@kilocode/sandbox"
import { KiloShutdown } from "@/kilocode/cli/shutdown"

type Relais = Awaited<ReturnType<ProxyFactory>>

let commun: Promise<Relais> | undefined

async function ouvrir(fabrique: ProxyFactory, adresses: readonly string[]): Promise<Relais> {
  const relais = await fabrique(adresses)
  KiloShutdown.register(async () => {
    commun = undefined
    await relais.close()
  })
  return relais
}

/** Ce que le relais commun a refusé, tous programmes confondus ; rien s'il n'y en a pas : le demander n'en ouvre pas un. */
export async function refuseesEnFond(): Promise<readonly string[]> {
  // Un relais qui n'a pas démarré n'a rien refusé ; le lancement qui l'attendait dit sa panne.
  const relais = await commun?.catch(() => undefined)
  return relais?.refused?.() ?? []
}

/**
 * La même fabrique, qui prête le relais commun au lieu d'en ouvrir un : le rendre ne le ferme pas. Un relais qui n'a pas
 * démarré ne se garde pas, le lancement suivant réessaie. Une autre liste que la sienne serait refusée au départ du programme
 * (`assertProcessNetwork`), jamais acceptée.
 */
export function partager(fabrique: ProxyFactory): ProxyFactory {
  return async (adresses) => {
    const demande = (commun ??= ouvrir(fabrique, adresses))
    try {
      return { ...(await demande), close: async () => undefined }
    } catch (cause) {
      if (commun === demande) commun = undefined
      throw cause
    }
  }
}
