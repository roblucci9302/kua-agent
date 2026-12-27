// kua_change: décor des essais du bac à sable (M12a) : un moteur neuf, dans son propre processus, qui ouvre un dossier et
// y lance une commande par le vrai outil `bash`. Deux lancements de suite, c'est Kua qui redémarre : seul reste ce qui est
// sur le disque. Lancé par `bac-reel.test.ts` (« deux moteurs successifs ») et `registre-dossiers-reel.test.ts`.
import { execFileSync, spawnSync } from "node:child_process"
import path from "node:path"
import { Effect } from "effect"
import { run } from "@kilocode/sandbox"
import { InstanceState } from "@/effect/instance-state"
import { profile } from "@/kilocode/sandbox/policy"
import { LieuxCourants, type Lieux } from "@/kua/bac"
import { MessageID, SessionID } from "@/session/schema"
import { ShellTool } from "@/tool/shell"
import { provideInstance } from "../fixture/fixture"
import type { Monde } from "./decor-bac"
import { couche } from "./decor-outils"

interface Demande {
  /** Le dossier tel que l'application le donne au moteur : lien compris. */
  readonly dossier: string
  readonly commande: string
  readonly lieux: Lieux
  /** Les dossiers ajoutés par l'utilisateur dans ses réglages. */
  readonly ajouts?: readonly string[]
  /** Fait hors du bac, comme l'utilisateur, avant de relancer la même commande dans le même moteur. */
  readonly pendant?: string
}

/** Ce qui précède le rendu sur sa ligne : les journaux du moteur sortent au même endroit. */
const MARQUE = "RENDU DU MOTEUR : "
/** Un moteur neuf écrit ses journaux avec son rendu. */
const SORTIE_MAX = 64 * 1024 * 1024

/** Kua redémarré : un moteur neuf ouvre `dossier` et y lance une commande. Rend sa sortie, ou la raison du refus. */
export function moteurNeuf(monde: Monde, dossier: string, commande: string, ajouts: string[] = [], env = process.env): string {
  return moteurQuiVit(monde, { dossier, commande, ajouts }, env)[0] ?? ""
}

/** Le même, qui relance la commande après `pendant` sans redémarrer. Rend ce qu'a donné chaque lancement. */
export function moteurQuiVit(monde: Monde, options: Omit<Demande, "lieux">, env = process.env): string[] {
  const demande: Demande = { ...options, lieux: monde.lieux }
  const { stdout, stderr } = spawnSync(process.execPath, ["run", import.meta.path, JSON.stringify(demande)], {
    cwd: path.join(import.meta.dir, "..", ".."),
    env: { ...env, HOME: monde.maison },
    encoding: "utf8",
    maxBuffer: SORTIE_MAX,
  })
  const ligne = stdout.split("\n").findLast((texte) => texte.startsWith(MARQUE))
  if (ligne === undefined) throw new Error(`le moteur n'a rien rendu : ${stdout.slice(-2000)}${stderr.slice(-2000)}`)
  return JSON.parse(ligne.slice(MARQUE.length)) as string[] // as : écrit plus bas
}

if (import.meta.main) {
  // as : écrit par l'essai, au type ci-dessus.
  const { dossier, commande, lieux, ajouts = [], pendant } = JSON.parse(process.argv[2] ?? "") as Demande
  const lancer = () =>
    Effect.runPromise(
      provideInstance(dossier)(
        Effect.gen(function* () {
          const bac = profile(yield* InstanceState.context, "allow", ajouts, [], lieux)
          const outil = yield* (yield* ShellTool).init()
          return yield* run(
            bac,
            outil.execute(
              { command: commande, description: "essai" },
              {
                sessionID: SessionID.make("ses_kua_bac_successif"),
                messageID: MessageID.make("msg_kua_bac_successif"),
                callID: "appel",
                agent: "code",
                abort: new AbortController().signal,
                messages: [],
                metadata: () => Effect.void,
                extra: { sandboxed: true, sandboxEscalation: false },
                ask: () => Effect.void,
              },
            ),
          )
        }),
      ).pipe(Effect.provideService(LieuxCourants, lieux), Effect.provide(couche)),
    ).then(
      (resultat) => resultat.output,
      (refus: unknown) => `refus : ${String(refus)}`,
    )
  const rendus = [await lancer()]
  if (pendant !== undefined) {
    execFileSync("/bin/sh", ["-c", pendant])
    rendus.push(await lancer())
  }
  await Bun.write(Bun.stdout, `\n${MARQUE}${JSON.stringify(rendus)}\n`)
  process.exit(0)
}
