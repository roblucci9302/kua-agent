// kua_change: décor des essais du registre des dossiers ouverts (M12c-b2) : un moteur neuf, dans son propre processus, qui
// ouvre des dossiers sans rien y lancer. Il garde en mémoire ce qu'il a lu : une perte ne se juge que dans le suivant.
// Lancé par `registre-dossiers.test.ts`.
import { execFileSync } from "node:child_process"
import path from "node:path"
import { Effect } from "effect"
import { FSUtil } from "@opencode-ai/core/fs-util"
import { current, run } from "@kilocode/sandbox"
import { LieuxCourants, noterProjet, profil, type Lieux } from "@/kua/bac"
import { suivreSansDetour } from "@/kua/bac-racines"
import type { Monde } from "./decor-bac"

export type Geste =
  /** L'application ouvre ce projet, tel qu'écrit ; `ajouts` : les dossiers ajoutés par l'utilisateur dans ses réglages. */
  | { readonly ouvrir: string; readonly ajouts?: readonly string[] }
  /** Ce que le bac fermé ferait de ce chemin (un outil de l'utilisateur, un dossier qu'il a choisi). */
  | { readonly suivre: string }
  /** Une ligne lancée hors du bac, comme l'utilisateur, pendant que ce moteur vit. */
  | { readonly dehors: string }

/** `ouverts` : les vrais dossiers où une commande écrirait ; `refus` : la raison lue par l'agent ; `suivi` : l'arrivée. */
export interface Rendu {
  readonly ouverts?: readonly string[]
  readonly refus?: string
  readonly suivi?: string | null
}

interface Demande {
  readonly lieux: Lieux
  readonly gestes: readonly Geste[]
}

const MARQUE = "RENDU DU REGISTRE : "
/** Où ce moteur-là range son état et ses données, sous la racine du monde. */
export const EXEMPLAIRES = ["etat", "donnees"] as const

export const rangement = (monde: Monde, exemplaire: string, registre: string) =>
  path.join(monde.racine, exemplaire, "kua", registre)

/** L'environnement d'un moteur dont le registre n'est qu'à ce monde. */
export const environnement = (monde: Monde) => ({
  ...process.env,
  HOME: monde.maison,
  XDG_STATE_HOME: path.join(monde.racine, EXEMPLAIRES[0]),
  XDG_DATA_HOME: path.join(monde.racine, EXEMPLAIRES[1]),
})

/** Kua redémarré : un moteur neuf fait ces gestes, dans l'ordre. */
export async function moteur(monde: Monde, ...gestes: Geste[]): Promise<Rendu[]> {
  const demande: Demande = { lieux: monde.lieux, gestes }
  const enfant = Bun.spawn([process.execPath, "run", import.meta.path, JSON.stringify(demande)], {
    cwd: path.join(import.meta.dir, "..", ".."),
    env: environnement(monde),
    stdout: "pipe",
    stderr: "pipe",
  })
  const [sortie, erreurs] = await Promise.all([new Response(enfant.stdout).text(), new Response(enfant.stderr).text()])
  await enfant.exited
  const ligne = sortie.split("\n").findLast((texte) => texte.startsWith(MARQUE))
  if (ligne === undefined) throw new Error(`le moteur n'a rien rendu : ${sortie.slice(-2000)}${erreurs.slice(-2000)}`)
  return JSON.parse(ligne.slice(MARQUE.length)) as Rendu[] // as : écrit plus bas, à ce type
}

async function ouvrir(chemin: string, ajouts: readonly string[], lieux: Lieux): Promise<Rendu> {
  try {
    await Effect.runPromise(noterProjet(chemin).pipe(Effect.provideService(LieuxCourants, lieux)))
    // Comme `InstanceStore` : le moteur ne garde ensuite que le vrai chemin.
    const projets = [FSUtil.resolve(chemin)]
    const reseau = { mode: "allow", allowedHosts: [] } as const
    const bac = profil({ projets, plansCommuns: false, reseau, supplement: ajouts, choix: [] }, lieux)
    if (!bac) throw new Error("aucun bac de Kua")
    const actif = await Effect.runPromise(run(bac, current))
    return { ouverts: (actif?.filesystem.allowWrite ?? []).map((regle) => regle.path) }
  } catch (refus) {
    return { refus: String(refus) }
  }
}

if (import.meta.main) {
  // as : écrit par `moteur`, au type ci-dessus.
  const { lieux, gestes } = JSON.parse(process.argv[2] ?? "") as Demande
  const rendus: Rendu[] = []
  for (const geste of gestes) {
    if ("ouvrir" in geste) rendus.push(await ouvrir(geste.ouvrir, geste.ajouts ?? [], lieux))
    else if ("suivre" in geste) rendus.push({ suivi: suivreSansDetour(lieux.maisons)(geste.suivre) ?? null })
    else {
      execFileSync("/bin/sh", ["-c", geste.dehors])
      rendus.push({})
    }
  }
  await Bun.write(Bun.stdout, `\n${MARQUE}${JSON.stringify(rendus)}\n`)
  process.exit(0)
}
