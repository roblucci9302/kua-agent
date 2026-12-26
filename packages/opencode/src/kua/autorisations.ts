// kua_change: module de Kua (M12b-2) : un projet ne relâche aucune autorisation de l'utilisateur.
//
// Quand un projet a écrit quelque chose des autorisations (`autorisations-reglages.ts`), les agents sont construits deux
// fois : avec tout, comme chez Kilo, puis sans le projet. L'agent garde de la première ses consignes et son modèle ; ses
// droits viennent de la seconde, et ce que le projet a écrit reste à part, pour demander ou refuser en plus (`droits.ts`).
import { realpathSync } from "node:fs"
import path from "node:path"
import { isDeepEqual } from "remeda"
import { FSUtil } from "@opencode-ai/core/fs-util"
import { Global } from "@opencode-ai/core/global"
import { Wildcard } from "@opencode-ai/core/util/wildcard"
import { deConfiance } from "@opencode-ai/core/kua/projet"
import type { Info as Agent } from "@/agent/agent"
import type { Info } from "@/config/config"
import type { RuntimeFlags } from "@/effect/runtime-flags"
import { preprocessConfig, resolveKey } from "@/kilocode/agent"
import { ClaudeMigration } from "@/kilocode/config/claude-migration"
import { AgentManagerPermission } from "@/kilocode/permission/agent-manager"
import { ReadPermission } from "@/kilocode/permission/read"
import { resolveAll } from "@/kilocode/reference"
import { Permission } from "@/permission"
import type { InstanceContext } from "@/project/instance-context"
import * as Truncate from "@/tool/truncate"

type Lieu = Pick<InstanceContext, "directory" | "worktree">
type Reglages = NonNullable<Info["agent"]>
type Reglage = Reglages[string]
type References = NonNullable<Info["references"]>

// --- Ce qu'un projet peut dire d'un agent -----------------------------------------------------------

/** Les agents de Kua plus fermés que « code » : retirés ou cachés, l'utilisateur se retrouverait dans un plus libre. */
const FERMES = new Set(["ask", "plan", "orchestrator"])
/** Les noms qu'un agent d'un projet ne peut pas prendre : une conversation retrouve son agent par ce nom. */
const NOMS = new Set([
  ...FERMES,
  ...["code", "build", "debug", "general", "explore", "scout"],
  ...["compaction", "title", "summary"], // internes, sans aucun droit : un autre nom ne leur donne rien
])
/** Ce qui fait passer un agent pour un autre, ou l'ôte de la vue : pour `mode`, seulement « sous-agent ». */
const IDENTITE = ["name", "disable", "mode", "hidden", "displayName"] as const

/** L'entrée d'un agent, avec, pour ces champs, ce que l'utilisateur en a écrit, ou rien. */
function rendre(agent: Reglage, sien: Reglage | undefined, champs: readonly (typeof IDENTITE)[number][]): Reglage {
  const reste = Object.fromEntries(Object.entries(agent).filter(([cle]) => !champs.some((champ) => champ === cle)))
  const siens = Object.fromEntries(Object.entries(sien ?? {}).filter(([cle]) => champs.some((champ) => champ === cle)))
  if (!champs.includes("displayName") || !agent.options) return { ...reste, ...siens }
  // Kilo lit aussi ce nom dans `options`.
  const { displayName: _nom, ...options } = agent.options
  const autre: unknown = sien?.options?.displayName
  return { ...reste, ...siens, options: { ...options, ...(autre === undefined ? {} : { displayName: autre }) } }
}

/**
 * Les agents à construire. Un projet ne renomme, ne retire, ne cache ni ne déguise un agent de l'utilisateur, ni un agent
 * plus fermé que « code » ; un agent que l'utilisateur a retiré ne revient pas ; aucun ne prend le nom d'un autre, même à la
 * casse près (« Ask » n'est pas construit). Quand le projet retire aussi « code » et « debug », il ne reste rien de plus
 * libre : il peut retirer les autres.
 */
export function agents(cfg: Info): Reglages {
  const tous = cfg.agent ?? {}
  if (!cfg.autorisations) return tous
  const { utilisateur, projet } = cfg.autorisations
  const [siens, autres] = [utilisateur.agent ?? {}, projet.agent ?? {}]
  const lus = preprocessConfig(tous)
  // Reste-t-il, à la place d'un agent fermé, un agent plus libre où parler ?
  const libre =
    ["code", "debug"].some((nom) => lus[nom]?.disable !== true) ||
    Object.entries(lus).some(([nom, { disable, mode }]) => {
      if (disable || FERMES.has(nom) || mode === "subagent") return false
      return !NOMS.has(nom) || mode !== undefined
    })
  const sien = (cle: string): Reglage | undefined =>
    siens[cle] ?? (resolveKey(cle) === "code" ? (siens.code ?? siens.build) : undefined)
  const pris = new Set([...NOMS, ...Object.entries(siens).flatMap(([cle, un]) => [cle, un.name ?? cle])].map(minuscules))
  const usurpe = (cle: string) => autres[cle] && !sien(cle) && !NOMS.has(cle) && pris.has(minuscules(cle))
  const retenus = Object.entries(tous).filter(([cle]) => !usurpe(cle))
  return Object.fromEntries(
    retenus.map(([cle, agent]): [string, Reglage] => {
      const ecrit = sien(cle)
      const autre: Reglage | undefined = autres[cle]
      if (!autre) return [cle, agent]
      if (ecrit || FERMES.has(cle))
        return [
          cle,
          rendre(
            agent,
            ecrit,
            IDENTITE.filter((champ) => {
              if (champ === "mode") return agent.mode === "subagent"
              return champ !== "disable" || libre || ecrit !== undefined
            }),
          ),
        ]
      const nom = minuscules(autre.name ?? cle)
      const confondu = nom !== minuscules(cle) && pris.has(nom)
      const repris = IDENTITE.filter((champ) => (champ === "name" ? confondu : champ === "displayName" && NOMS.has(cle)))
      return [cle, rendre(agent, undefined, repris)]
    }),
  )
}
const minuscules = (nom: unknown) => String(nom).toLowerCase()

// --- Les droits de chaque agent ---------------------------------------------------------------------

/** Dans la construction sans le projet : ce que vaut un agent dont l'utilisateur n'a rien dit. */
const TEMOIN = "kua:projet"

/** Les réglages tels que l'utilisateur seul les a écrits, plus le témoin : ses règles, et ce qu'il a écrit pour « code ». */
export function sansProjet({ autorisations, ...cfg }: Info): Info {
  const { permission, agent = {}, references, reference } = autorisations?.utilisateur ?? {}
  return {
    ...cfg,
    permission,
    references,
    reference,
    agent: { ...agent, [TEMOIN]: { permission: preprocessConfig(agent).code?.permission ?? {} } },
  }
}

/** Kilo rouvre toujours le dossier où il range les sorties trop longues, sauf refus écrit de ce dossier même. */
function avecSorties(regles: Permission.Ruleset): Permission.Ruleset {
  const sorties = (regle: Permission.Rule) => regle.permission === "external_directory" && regle.pattern === Truncate.GLOB
  if (!regles.length || regles.some((regle) => sorties(regle) && regle.action === "deny")) return regles
  return [...regles, { permission: "external_directory", pattern: Truncate.GLOB, action: "allow" }]
}

/**
 * La même liste, où un `allow` large laisse la question que Kilo garde alors : sur un fichier `.env`, et avant d'agir sur une
 * autre conversation. Kilo la pose en lisant toutes les règles ensemble ; une liste lue seule doit la porter elle-même.
 */
function prudente(liste: Permission.Ruleset): Permission.Ruleset {
  return liste.flatMap((regle) => {
    if (regle.action !== "allow") return [regle]
    const { permission, pattern } = regle
    const env = pattern.endsWith("*") ? [".env", ".env.*", ".env.example"].map((fin) => pattern + fin) : [pattern]
    const lus = Wildcard.match("read", permission) ? env : []
    const gestes = ["prompt", "stop", "move", "answer"].filter((geste) => Wildcard.match(geste, pattern))
    return [
      regle,
      ...lus.map((motif) => ({ ...ReadPermission.harden("read", motif, regle), permission: "read", pattern: motif })),
      ...(Wildcard.match("agent_manager", permission) ? gestes : []).map((geste) => ({
        ...AgentManagerPermission.harden("agent_manager", geste, regle),
        permission: "agent_manager",
        pattern: geste,
      })),
    ]
  })
}

/** Donne ses droits à chaque agent de `construits`. `siens` : les mêmes, construits sans le projet. */
export function marquer(cfg: Info, construits: Record<string, Agent>, siens: Record<string, Agent>) {
  if (!cfg.autorisations) return
  const { permission = {}, agent = {} } = cfg.autorisations.projet
  const reglages = cfg.autorisations.utilisateur.agent ?? {}
  const ecrits = agents(cfg)
  // Écrit en partie par le projet, et sans autorisation de la main de l'utilisateur (il n'en a réglé que le modèle ou les
  // consignes, ou le projet touche à un agent à lui) : il n'a ni plus que cet agent sans le projet, ni plus que « code ».
  // Ceux de Kua ont déjà leurs règles.
  const emprunte = (nom: string) =>
    siens[nom] !== undefined &&
    !siens[nom].native &&
    agent[nom] !== undefined &&
    !Permission.fromConfig(reglages[nom]?.permission ?? {}).length
  const pourCode = prudente(avecSorties(Permission.fromConfig(preprocessConfig(reglages).code?.permission ?? {})))
  const regles = (nom: string): Permission.Ruleset => {
    const sien = siens[nom]
    if (sien) return sien.permission
    if (nom in ecrits || !siens.scout) return siens[TEMOIN]?.permission ?? []
    // Un agent né d'une référence du projet : celui que Kilo en tire, sans le dossier qu'elle nomme.
    return [...siens.scout.permission, { permission: "repo_clone", pattern: "*", action: "deny" }]
  }
  // Ceux que le projet ajoute, ou rend appelables : un agent en lecture seule leur déléguerait ce qu'il ne peut pas faire.
  const ajoutes = Object.entries(construits)
    .filter(([nom, un]) => !siens[nom] || emprunte(nom) || (siens[nom].mode === "primary" && un.mode !== "primary"))
    .flatMap(([nom]) => (nom === "code" ? ["code", "build"] : [nom]))
  for (const [nom, un] of Object.entries(construits)) {
    const accordees = regles(nom)
    const lues = avecSorties([
      ...Permission.fromConfig(permission),
      ...Object.entries(agent).flatMap(([cle, autre]) =>
        resolveKey(cle) === nom ? Permission.fromConfig(autre.permission ?? {}) : [],
      ),
    ])
    const ferme = Permission.evaluate("task", "general", accordees).action === "deny"
    const questions = ajoutes
      .filter((autre) => ferme && !Permission.avis("task", autre, [lues]).some((regle) => regle.action === "deny"))
      .map((autre): Permission.Rule => ({ permission: "task", pattern: autre, action: "ask" }))
    un.droits = { regles: accordees, projet: [[...lues, ...questions], ...(emprunte(nom) ? [pourCode] : [])] }
  }
}

// --- Les dossiers du dehors -------------------------------------------------------------------------

function reel(chemin: string) {
  try {
    return realpathSync.native(chemin)
  } catch {
    return undefined
  }
}

/** Le chemin écrit, puis le vrai : une autorisation porte sur le premier, un lien peut mener ailleurs. */
function sous(place: string, dossier: string): readonly [ecrit: boolean, vrai: boolean] {
  const [dedans, vrai] = [reel(place), reel(dossier)]
  return [FSUtil.contains(place, dossier), dedans !== undefined && vrai !== undefined && FSUtil.contains(dedans, vrai)]
}

/** Les deux chemins sont-ils dans le projet ? Un projet ouvert sur le disque entier n'ouvre rien. */
function dansLeProjet({ directory, worktree }: Lieu, dossier: string) {
  const racine = worktree === "/" ? directory : worktree
  if (reel(racine) === path.parse(racine).root) return false
  const [ecrit, vrai] = sous(racine, dossier)
  // Git rend un vrai chemin : le dossier ouvert peut s'écrire autrement.
  return vrai && (ecrit || FSUtil.contains(directory, dossier))
}

/**
 * Les références qui ouvrent un dossier sans question : celles de l'utilisateur, et celles du projet dont le vrai chemin
 * est dans le projet, comme le chemin écrit.
 */
export function references(cfg: Info, lieu: Lieu, lues: References = cfg.references ?? cfg.reference ?? {}): References {
  if (!cfg.autorisations) return lues
  const { references, reference } = cfg.autorisations.utilisateur
  const siennes = references ?? reference ?? {}
  const locales = new Map(
    resolveAll({ references: lues, ...lieu }).flatMap((une) => (une.kind === "local" ? [[une.name, une.path] as const] : [])),
  )
  return Object.fromEntries(
    Object.entries(lues).filter(([nom, une]) => {
      if (isDeepEqual(une, siennes[nom])) return true
      const dossier = locales.get(nom)
      return dossier !== undefined && dansLeProjet(lieu, dossier)
    }),
  )
}

type Drapeaux = Pick<RuntimeFlags.Info, "disableExternalSkills" | "disableClaudeCodeSkills">

/** Les compétences que Kilo lit de lui-même chez l'utilisateur, en plus de ses places de réglages (`skill/index.ts`). */
function externes({ disableExternalSkills, disableClaudeCodeSkills }: Drapeaux) {
  if (disableExternalSkills) return []
  const claude = !disableClaudeCodeSkills && !ClaudeMigration.globalHandoff()
  return [...(claude ? [".claude"] : []), ".agents"].map((nom) => path.join(Global.Path.home, nom, "skills"))
}

/** Dans le dossier `skill` ou `skills` d'une place de réglages de l'utilisateur ? */
function dansSesReglages(dossier: string) {
  for (let ici = dossier; ici !== path.dirname(ici); ici = path.dirname(ici))
    if (/^skills?$/.test(path.basename(ici)) && deConfiance(path.dirname(ici))) return true
  return false
}

/** Les dossiers de compétences que l'utilisateur ouvre : sans ceux qu'il ne doit qu'aux `skills` du projet. */
export function competences(cfg: Info, lieu: Lieu, dossiers: readonly string[], drapeaux: Drapeaux): string[] {
  const { utilisateur, projet } = cfg.autorisations ?? {}
  const chemins = (paths: readonly string[] = []) =>
    paths.flatMap((un) => {
      const entier = un.startsWith("~/") ? path.join(Global.Path.home, un.slice(2)) : un
      // Kilo cherche aussi dans le projet un chemin entier qui n'existe pas.
      return path.isAbsolute(entier) ? [entier, path.join(lieu.directory, entier)] : [path.join(lieu.directory, entier)]
    })
  const telecharges = (urls: readonly string[] = []) => (urls.length ? [path.join(Global.Path.cache, "skills")] : [])
  const siens = [...chemins(utilisateur?.skills?.paths), ...telecharges(utilisateur?.skills?.urls)]
  const autres = [...chemins(projet?.skills?.paths), ...telecharges(projet?.skills?.urls)]
  const places = [...siens, ...externes(drapeaux)]
  const deLui = (dossier: string) => {
    const lus = places.map((place) => sous(place, dossier))
    const ecrit = lus.some(([ecrit]) => ecrit) || dansSesReglages(dossier)
    return ecrit && (lus.some(([, vrai]) => vrai) || dansSesReglages(reel(dossier) ?? ""))
  }
  const amene = (dossier: string) => autres.some((place) => sous(place, dossier).some(Boolean))
  return dossiers.filter((dossier) => !amene(dossier) || dansLeProjet(lieu, dossier) || deLui(dossier))
}

export * as KuaAutorisations from "./autorisations"
