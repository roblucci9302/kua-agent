// kua_change: module de Kua (M12b-1) : d'où part un serveur MCP local, et dans quel bac.
//
// Un serveur du projet tourne dans le bac des commandes, ou ne tourne pas. Un serveur de l'utilisateur tourne hors du
// bac, mais d'un dossier vide à nous : lancé depuis le projet, `npx` ou `bunx` prendrait `node_modules/.bin` avant le
// vrai programme. Bac éteint, ou ailleurs que dans l'application sur Mac : rien ne change.
import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Cause, Effect } from "effect"
import { Global } from "@opencode-ai/core/global"
import { run } from "@kilocode/sandbox"
import type { Info } from "@/config/config"
import { InstanceState } from "@/effect/instance-state"
import { SandboxConfig } from "@/kilocode/sandbox/config"
import { profilDuProjet } from "@/kilocode/sandbox/policy"
import { LieuxCourants } from "./bac"
import { bacDuProcessus, confiner, type Lancement } from "./bac-arriere-plan"
import { enVigueur } from "./projet"
import { REFUS } from "./projet-textes"

/**
 * Tout ce qu'un serveur, une ligne de commande du projet ou une commande sans clic (M12c-a) reçoit de l'environnement de
 * l'utilisateur : ils partent sans un accord, avec le réseau. Pour confier un jeton à un serveur, l'utilisateur le met dans
 * ses propres réglages.
 */
const ORDINAIRE = /^(PATH|HOME|USER|LOGNAME|SHELL|TERM|LANG|LC_[A-Z]+|TZ|TMPDIR)$/
export const ordinaires = () => Object.fromEntries(Object.entries(process.env).filter(([nom]) => ORDINAIRE.test(nom)))

const refuser = (refus: string): Reponse => ({ refus })

/** Un `package.json` vide : `npm` cherche sinon un projet dans les dossiers du dessus, jusqu'au dossier personnel. */
function dossierVide() {
  const dossier = path.join(Global.Path.state, "serveurs")
  mkdirSync(dossier, { recursive: true, mode: 0o700 })
  writeFileSync(path.join(dossier, "package.json"), "{}\n")
  return dossier
}

const raison = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause))

interface Demande {
  readonly reglages: Info
  readonly duProjet: boolean
  /** L'utilisateur a choisi le dossier de départ lui-même. */
  readonly dossierChoisi: boolean
  /** Avec toutes les variables de l'utilisateur : pour les siens. */
  readonly lancement: Lancement
  /** Les variables écrites dans le réglage du serveur. */
  readonly ecrites: Readonly<Record<string, string>>
}

/** Un serveur prêt à partir, ou la raison de son refus. `dire` : son erreur, telle que son état la montre. */
interface Pret {
  readonly refus?: undefined
  readonly commande: string
  readonly args: string[]
  readonly cwd: string
  /** Telles quelles : y remettre celles du moteur rendrait au serveur ce que le bac lui a retiré. */
  readonly variables: Record<string, string>
  readonly dire: (erreur: string) => string
}
type Reponse = Pret | { readonly refus: string }

const partir = ({ shell, args, cwd, env }: Lancement, dire: Pret["dire"]): Reponse => ({
  commande: shell,
  args: [...args],
  cwd,
  variables: Object.fromEntries(Object.entries(env).filter((une): une is [string, string] => une[1] !== undefined)),
  dire,
})

export const preparer = Effect.fn("KuaProjetMcp.preparer")(function* (demande: Demande) {
  const { reglages, duProjet, dossierChoisi, lancement, ecrites } = demande
  const libre = (cwd: string) => partir({ ...lancement, cwd }, (erreur) => erreur)
  if (!enVigueur(reglages)) return libre(lancement.cwd)
  if (!duProjet) return libre(dossierChoisi ? lancement.cwd : dossierVide())
  // Le relais d'un réseau filtré ne vit que le temps d'un outil : un serveur lui survivrait, sans filtre.
  if (SandboxConfig.resolve(reglages).mode === "proxy") return refuser(REFUS.reseau)
  const sien = { ...lancement, env: { ...ordinaires(), ...ecrites } }
  const projet = yield* InstanceState.context
  const lieux = yield* LieuxCourants
  return yield* Effect.suspend(() =>
    run(
      profilDuProjet(projet, reglages, lieux),
      Effect.gen(function* () {
        const bac = yield* bacDuProcessus
        if (!bac) return yield* Effect.fail(new Error("no sandbox"))
        return yield* Effect.tryPromise({ try: () => confiner(bac, sien), catch: (cause) => cause })
      }),
    ),
  ).pipe(
    Effect.map((confine) => partir(confine, (erreur) => REFUS.echec + erreur)),
    Effect.catchCause((cause) => Effect.succeed(refuser(REFUS.bac + raison(Cause.squash(cause))))),
  )
})
