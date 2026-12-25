// kua_change: module de Kua (M12b-1) : ce que les réglages d'un projet feraient lancer.
//
// Un dépôt téléchargé peut nommer des programmes dans ses réglages, ou en ranger à côté. Quand le bac est en vigueur :
// - ceux que le moteur chargerait ou lancerait lui-même, hors du bac (greffons, outils, `shell`, serveurs de langage,
//   formateurs), ne viennent que des places de l'utilisateur ;
// - ses serveurs MCP locaux tournent dans le bac (`projet-mcp.ts`), sans rien recevoir de ceux de l'utilisateur.
// Bac éteint par l'utilisateur, ou ailleurs que dans l'application sur Mac : rien ne change.
//
// Les places de l'utilisateur : liste fermée de `core/src/kua/projet.ts`, plus ce qu'aucun projet ne peut poser
// (`KILO_CONFIG_CONTENT`, `KILO_CONFIG`, réglages d'une organisation ou de l'administrateur du Mac).
import path from "node:path"
import { existsSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { isDeepEqual } from "remeda"
import { Flag } from "@opencode-ai/core/flag/flag"
import { Global } from "@opencode-ai/core/global"
import { deConfiance } from "@opencode-ai/core/kua/projet"
import { Glob } from "@opencode-ai/core/util/glob"
import type { ConfigMCPV1 } from "@opencode-ai/core/v1/config/mcp"
import type { ConfigPluginV1 } from "@opencode-ai/core/v1/config/plugin"
import type { Info, Warning } from "@/config/config"
import { ConfigPlugin } from "@/config/plugin"
import { SandboxConfig } from "@/kilocode/sandbox/config"
import { concerne, contexte } from "./bac-defaut"
import { avertir, type Avis } from "./projet-textes"

export type ServeursHerites = Readonly<Record<"utilisateur" | "projet", Record<string, ConfigMCPV1.Info>>>
type Serveur = NonNullable<Info["mcp"]>[string]

/** Le bac de Kua est-il en vigueur, d'après les réglages ? Le bouton d'une conversation ne compte pas. */
export const enVigueur = (reglages: Pick<Info, "sandbox">) =>
  concerne(contexte()) && SandboxConfig.resolve(reglages).enabled && process.env.KUA_TEMOIN_ROUGE !== undefined

/** Les dossiers dont les outils se chargent. */
export const dossiersDOutils = (dossiers: readonly string[], reglages: Info) =>
  enVigueur(reglages) ? dossiers.filter(deConfiance) : [...dossiers]

/** Un serveur du projet, y compris redonné tel quel par la route d'ajout. */
export function serveurDuProjet(reglages: Info, nom: string, serveur: ConfigMCPV1.Info) {
  const connu = reglages.mcp?.[nom]
  if (!reglages.mcp_du_projet?.includes(nom) || !definit(connu)) return false
  if (connu.type !== "local" || serveur.type !== "local") return connu.type === serveur.type
  return isDeepEqual(connu.command, serveur.command)
}

const definit = (serveur: Serveur | null | undefined): serveur is ConfigMCPV1.Info =>
  typeof serveur === "object" && serveur !== null && "type" in serveur

/** Ce que ces réglages disent des programmes ; rien d'autre n'est gardé. */
function programmes({ lsp, formatter, shell, mcp }: Info): Info {
  return {
    ...(lsp === undefined ? {} : { lsp }),
    ...(formatter === undefined ? {} : { formatter }),
    ...(shell === undefined ? {} : { shell }),
    ...(mcp === undefined ? {} : { mcp }),
  }
}

function personnel(source: string, portee: ConfigPlugin.Scope) {
  if (portee === "global" || source === "KILO_CONFIG_CONTENT" || source === Flag.KILO_CONFIG) return true
  return deConfiance(/\.jsonc?$/.test(source) ? path.dirname(source) : source)
}

interface Decor {
  readonly directory: string
  /** La racine du projet : les noms s'y rapportent. */
  readonly racine: string
  readonly fusionner: (cible: Info, source: Info, confiance: boolean) => Info
  readonly herites: ServeursHerites
  /** Seconde lecture : un dossier parent hors de git est lu comme le projet. */
  readonly strict: boolean
}

/** Suit la lecture des réglages, source par source, puis garde de chacun ce qu'il a le droit de lancer. */
export function trier({ directory, racine, fusionner, herites, strict }: Decor) {
  let siens: Info = { mcp: herites.utilisateur }
  let autres: Info = { mcp: herites.projet }
  let bac: Info = {}
  const etrangers = new Set<string>()
  const greffons: Record<"siens" | "autres", ConfigPlugin.Origin[]> = { siens: [], autres: [] }

  const nommer = (spec: ConfigPluginV1.Spec | string) => {
    const nom = typeof spec === "string" ? spec : ConfigPlugin.pluginSpecifier(spec)
    const fichier = URL.canParse(nom) && nom.startsWith("file:///") ? fileURLToPath(nom) : nom
    if (!path.isAbsolute(fichier)) return fichier
    const relatif = path.relative(racine, fichier)
    return relatif.startsWith("..") ? fichier : relatif
  }

  return {
    /** Une source de réglages, dans l'ordre où le moteur les empile. */
    reglages(source: string, suivant: Info, portee: ConfigPlugin.Scope, confiance: boolean) {
      const lus = programmes(suivant)
      if (personnel(source, portee)) siens = fusionner(siens, lus, confiance)
      else autres = fusionner(autres, lus, confiance)
      // Un dossier parent hors de git peut allumer le bac, jamais l'éteindre.
      const { sandbox } = etrangers.has(path.dirname(source)) ? SandboxConfig.scope(suivant, "local") : suivant
      if (sandbox) bac = fusionner(bac, { sandbox }, confiance)
    },

    /**
     * La portée d'un dossier de réglages. Hors de git, Kilo prend le `.kilo` d'un dossier parent pour un réglage de
     * l'utilisateur : il lirait ses `{file:…}` et lui laisserait éteindre le bac. On ne sait qu'à la fin si le bac est
     * en vigueur : la première lecture note ces dossiers, la seconde (`aReprendre`) les lit comme le projet.
     */
    portee(dossier: string, heritee: ConfigPlugin.Scope): ConfigPlugin.Scope {
      if (heritee === "local" || !concerne(contexte()) || deConfiance(dossier)) return heritee
      etrangers.add(dossier)
      return strict ? "local" : heritee
    },
    estEtranger: (dossier: string) => etrangers.has(dossier),
    aReprendre: (reglages: Info) => !strict && etrangers.size > 0 && (enVigueur(bac) || enVigueur(reglages)),

    greffons(source: string, specs: readonly ConfigPluginV1.Spec[], portee: ConfigPlugin.Scope) {
      const liste = personnel(source, portee) ? greffons.siens : greffons.autres
      liste.push(...specs.map((spec) => ({ spec, source, scope: portee })))
    },

    /** Les réglages tels que le moteur les applique, et ce qu'il faut en dire. */
    async finir(reglages: Info, dossiers: readonly string[]): Promise<{ reglages: Info; avertissements: Warning[] }> {
      if (!enVigueur(reglages)) return { reglages, avertissements: [] }
      const origines = ConfigPlugin.deduplicatePluginOrigins(greffons.siens)
      const { mcp, duProjet, redefinis } = marier(siens.mcp ?? {}, autres.mcp ?? {})
      const { lsp: _l, formatter: _f, shell: _s, mcp: _m, plugin_origins: _o, ...reste } = reglages
      const gardes = new Set(origines.map(({ spec }) => ConfigPlugin.pluginSpecifier(spec)))
      const ignores = {
        greffons: unique(
          greffons.autres.filter(({ spec }) => !gardes.has(ConfigPlugin.pluginSpecifier(spec))).map(({ spec }) => nommer(spec)),
        ),
        outils: await outils(dossiers.filter((dossier) => !deConfiance(dossier))).then((liste) => liste.map(nommer)),
        shell: autres.shell,
      }
      const perdus = relatifs(directory, mcp, duProjet)
      const avis: Avis[] = [
        ...(ignores.greffons.length || ignores.outils.length || ignores.shell !== undefined
          ? [{ sorte: "programmes" as const, reglages: Global.Path.config, ...ignores }]
          : []),
        ...(redefinis.length ? [{ sorte: "memeNom" as const, serveurs: redefinis }] : []),
        ...(perdus.length ? [{ sorte: "dossier" as const, serveurs: perdus }] : []),
      ]
      return {
        reglages: {
          ...reste,
          ...programmes({ ...siens, mcp: reglages.mcp && mcp }),
          plugin: origines.map(({ spec }) => spec),
          ...(origines.length ? { plugin_origins: origines } : {}),
          ...(duProjet.length ? { mcp_du_projet: duProjet } : {}),
        },
        avertissements: avis.map((un) => ({ path: directory, ...avertir(un) })),
      }
    },
  }
}

const unique = (noms: readonly string[]) => [...new Set(noms)].sort()

async function outils(dossiers: readonly string[]) {
  const trouves = await Promise.all(
    dossiers.map((cwd) => Glob.scan("{tool,tools}/*.{js,ts}", { cwd, absolute: true, dot: true, symlink: true })),
  )
  return unique(trouves.flat())
}

/** Seule une entrée avec `type` définit un serveur. Celui de l'utilisateur gagne en entier ; rien de lui ne passe à un autre. */
function marier(siens: NonNullable<Info["mcp"]>, autres: NonNullable<Info["mcp"]>) {
  const mcp = new Map<string, Serveur>()
  const duProjet: string[] = []
  const redefinis: string[] = []
  for (const nom of new Set([...Object.keys(siens), ...Object.keys(autres)])) {
    const sien: Serveur | null | undefined = Object.hasOwn(siens, nom) ? siens[nom] : undefined
    const autre: Serveur | null | undefined = Object.hasOwn(autres, nom) ? autres[nom] : undefined
    if (definit(sien)) {
      mcp.set(nom, sien)
      if (autre !== undefined && !isDeepEqual(autre, sien)) redefinis.push(nom)
      continue
    }
    if (definit(autre)) {
      const enabled = sien?.enabled
      mcp.set(nom, enabled === undefined ? autre : { ...autre, enabled })
      duProjet.push(nom)
      continue
    }
    const partiel = sien ?? autre
    if (partiel) mcp.set(nom, partiel)
  }
  return { mcp: Object.fromEntries(mcp), duProjet, redefinis }
}

/** Les serveurs de l'utilisateur qui nomment un fichier du projet par un chemin relatif : ils ne partent plus de là. */
function relatifs(directory: string, mcp: NonNullable<Info["mcp"]>, duProjet: readonly string[]) {
  return Object.entries(mcp)
    .filter(([nom, serveur]) => {
      if (duProjet.includes(nom) || !definit(serveur) || serveur.type !== "local") return false
      if (serveur.enabled === false || serveur.cwd) return false
      const [commande, ...args] = serveur.command
      // Un nom sans barre oblique se cherche dans le PATH, jamais dans le dossier de départ.
      const lus = [...(commande?.includes("/") ? [commande] : []), ...args]
      return lus.some((lu) => {
        const chemin = lu.startsWith("-") ? lu.slice(lu.indexOf("=") + 1) : lu
        if (chemin === "" || chemin.startsWith("-") || path.isAbsolute(chemin)) return false
        return existsSync(path.resolve(directory, chemin))
      })
    })
    .map(([nom]) => nom)
}
