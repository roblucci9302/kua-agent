// kua_change: module de Kua (M12b-2) : ce que l'utilisateur et le projet ont écrit des autorisations, chacun à part.
//
// Le moteur empile toutes les sources de réglages en une seule ; l'origine de chaque règle s'y perd. Ici, les mêmes
// sources, dans le même ordre et par les mêmes fusions, vont dans deux piles. `autorisations.ts` en tire les droits de
// chaque agent. Un projet qui n'écrit rien de cela ne laisse aucune trace : tout se passe comme sans ce module.
//
// Du projet : toute place hors de la liste fermée de `core/src/kua/projet.ts`, sauf ce qu'aucun projet ne peut poser
// (`KILO_CONFIG_CONTENT`, `KILO_CONFIG`, réglages d'une organisation ou de l'administrateur de la machine).
import os from "node:os"
import path from "node:path"
import { findNodeAtLocation, parseTree } from "jsonc-parser"
import { mergeDeep, unique } from "remeda"
import { Flag } from "@opencode-ai/core/flag/flag"
import { Global } from "@opencode-ai/core/global"
import { deConfiance } from "@opencode-ai/core/kua/projet"
import type { Info } from "@/config/config"
import { ConfigManaged } from "@/config/managed"
import { IgnoreMigrator } from "@/kilocode/ignore-migrator"
import { ModesMigrator } from "@/kilocode/modes-migrator"

const CLES = ["permission", "agent", "mode", "tools", "references", "reference", "skills"] as const
type Part = Pick<Info, (typeof CLES)[number]>
type Agents = NonNullable<Info["agent"]>
type Origine = "utilisateur" | "projet"

export type Autorisations = Readonly<Record<Origine, Part>>

/** Ces réglages, réduits à ce qui touche aux autorisations. */
function garder({ permission, agent, mode, tools, references, reference, skills }: Info): Part {
  return {
    ...(permission === undefined ? {} : { permission }),
    ...(agent === undefined ? {} : { agent }),
    ...(mode === undefined ? {} : { mode }),
    ...(tools === undefined ? {} : { tools }),
    ...(references === undefined ? {} : { references }),
    ...(reference === undefined ? {} : { reference }),
    ...(skills === undefined ? {} : { skills }),
  }
}

/** Cette source de réglages est-elle à l'utilisateur ? Un fichier, ou le nom que le moteur lui donne. */
function origine(source: string): Origine {
  if (source === "KILO_CONFIG_CONTENT" || source === Flag.KILO_CONFIG) return "utilisateur"
  if (/^(https?|mobileconfig):/.test(source)) return "utilisateur"
  const dossier = path.dirname(source)
  const sienne = source === Global.Path.config || dossier === ConfigManaged.managedConfigDir() || deConfiance(dossier)
  return sienne ? "utilisateur" : "projet"
}

type Serveurs = Pick<
  Parameters<typeof ModesMigrator.migrate>[0],
  "mcpServers" | "mcpAvailable" | "mcpSkippedGlobalServers"
>

/**
 * Les modes et le `.kilocodeignore` d'un ancien Kilo, lus une fois chez l'utilisateur et une fois dans le projet. Les
 * serveurs MCP sont ceux de la lecture commune : un mode de l'utilisateur ferme aussi ceux du projet.
 */
export async function heriter(projectDir: string, serveurs: Serveurs): Promise<Autorisations> {
  const lire = async (modes: { projectDir: string; skipGlobalPaths?: boolean }, ignores = modes.projectDir): Promise<Part> => {
    // Un fichier illisible est déjà signalé par la lecture commune.
    const lus = await ModesMigrator.migrate({ ...modes, ...serveurs }).catch(() => ({ agents: {} }))
    const permission = await IgnoreMigrator.loadIgnoreConfig(ignores, modes.skipGlobalPaths)
    return {
      ...(Object.keys(lus.agents).length ? { agent: lus.agents } : {}),
      ...(Object.keys(permission).length ? { permission } : {}),
    }
  }
  const maison = os.homedir()
  return {
    utilisateur: await lire({ projectDir: maison }, path.join(maison, ".kilocode")),
    projet: await lire({ projectDir, skipGlobalPaths: true }),
  }
}

/**
 * Où s'écrit une clé neuve (`getInsertionIndex` de jsonc-parser). Une règle générale, « * », passe devant les exceptions déjà
 * écrites quand la modification (`voisins`) les nomme toutes et la met en tête, comme le font les Réglages : à la fin, elle les
 * effacerait, car la dernière règle qui convient gagne. Sinon, un import par exemple, l'ordre reçu reste celui du fichier.
 */
export function placer(texte: string, chemin: readonly string[], voisins: object) {
  if (chemin.at(-1) !== "*" || chemin.at(-3) !== "permission" || Object.keys(voisins)[0] !== "*") return undefined
  const arbre = parseTree(texte)
  const regle = arbre && findNodeAtLocation(arbre, chemin.slice(0, -1))
  if (regle?.type !== "object") return undefined
  const connues = (regle.children ?? []).every((une) => Object.hasOwn(voisins, String(une.children?.[0]?.value)))
  return connues ? () => 0 : undefined
}

interface Decor {
  readonly herites: Autorisations
  readonly fusionner: (cible: Info, source: Info, confiance: boolean) => Info
  /** La fusion des agents en Markdown, qui respecte ce que les fichiers de réglages ont dit d'eux. */
  readonly fusionnerMarkdown: (existants: Agents, lus: Agents, regles: Agents) => Agents
}

const parle = (part: Part) =>
  CLES.some((cle) => {
    const valeur = part[cle]
    return typeof valeur === "object" && valeur !== null && Object.keys(valeur).length > 0
  })

/** Suit la lecture des réglages, source par source, dans l'ordre où le moteur les empile. */
export function cumuler({ herites, fusionner, fusionnerMarkdown }: Decor) {
  const piles: Record<Origine, Info> = { utilisateur: { ...herites.utilisateur }, projet: { ...herites.projet } }
  const regles: Record<Origine, Agents> = { utilisateur: { ...piles.utilisateur.agent }, projet: { ...piles.projet.agent } }
  const principaux: Partial<Record<Origine, readonly string[]>> = {}

  const ajouter = (a: Origine, suivant: Info, confiance: boolean) => {
    piles[a] = fusionner(piles[a], garder(suivant), confiance)
    if (suivant.agent) regles[a] = mergeDeep(regles[a], suivant.agent)
  }

  return {
    organisation: (agent: Agents) => ajouter("utilisateur", { agent }, true),
    reglages(source: string, suivant: Info, confiance: boolean) {
      const a = origine(source)
      ajouter(a, suivant, confiance)
      principaux[a] = suivant.experimental?.primary_tools ?? principaux[a]
    },
    markdown(dossier: string, agents: Agents) {
      const a = deConfiance(dossier) ? "utilisateur" : "projet"
      piles[a].agent = fusionnerMarkdown(piles[a].agent ?? {}, agents, regles[a])
    },
    /** Les outils refusés aux sous-agents (`primary_tools`) : le projet en ajoute, il n'en retire pas à l'utilisateur. */
    principaux: () => principaux.projet && unique([...(principaux.utilisateur ?? []), ...principaux.projet]),
    /** Les deux piles, encore à convertir comme la pile commune : `mode` devient `agent`, `tools` devient `permission`. */
    piles,
    finir: (): Autorisations | undefined => {
      const [utilisateur, projet] = [garder(piles.utilisateur), garder(piles.projet)]
      return parle(projet) ? { utilisateur, projet } : undefined
    },
  }
}
