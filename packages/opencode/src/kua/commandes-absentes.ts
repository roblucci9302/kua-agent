// kua_change: module de Kua (voie stricte) : les commandes de l'amont qui n'existent que par ses services.
//
// `upgrade` installerait le programme de l'amont à la place de Kua ; `cloud` et `github` passent par ses serveurs. Aucune
// variable ne les coupe toutes (coupures-moteur.ts) : elles sont remplacées à leur inscription (src/index.ts,
// kilocode/cli/setup.ts, kilocode/commands.ts). Elles gardent leur nom : sans lui, « kua upgrade » ouvrirait un dossier
// nommé « upgrade ». Cachées de l'aide, elles disent ce qu'il en est, sortent en erreur et ne joignent rien.
import type { Argv, CommandModule } from "yargs"
import { markLazyCommandSelection } from "@/kilocode/cli/lazy-commands"

const absente = (nom: string, suite = ""): CommandModule => ({
  command: `${nom} [reste..]`,
  describe: false,
  builder: (yargs: Argv) => {
    markLazyCommandSelection()
    return yargs.strict(false)
  },
  handler: () => {
    process.stderr.write(`"${nom}" is not part of Kua.${suite}\n`)
    process.exitCode = 1
  },
})

export const UpgradeCommand = absente("upgrade", " The engine is updated with the Kua app.")
export const GithubCommand = absente("github")
export const CloudCommand = absente("cloud")
