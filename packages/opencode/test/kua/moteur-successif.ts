// kua_change: décor des essais du bac à sable (M12a) : un moteur neuf, dans son propre processus, qui ouvre un dossier et
// y lance une commande par le vrai outil `bash`. Deux lancements de suite, c'est Kua qui redémarre : seul reste ce qui est
// sur le disque. Lancé par `bac-reel.test.ts` (« deux moteurs successifs »).
import { execFileSync } from "node:child_process"
import { Effect } from "effect"
import { run } from "@kilocode/sandbox"
import { InstanceState } from "@/effect/instance-state"
import { profile } from "@/kilocode/sandbox/policy"
import { LieuxCourants, type Lieux } from "@/kua/bac"
import { MessageID, SessionID } from "@/session/schema"
import { ShellTool } from "@/tool/shell"
import { provideInstance } from "../fixture/fixture"
import { couche } from "./decor-outils"

export interface Demande {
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
export const MARQUE = "RENDU DU MOTEUR : "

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
