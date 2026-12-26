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
import { sanitize } from "@/kilocode/mcp/tool-id"
import { SandboxConfig } from "@/kilocode/sandbox/config"
import { origine } from "./autorisations-reglages"
import { concerne, contexte } from "./bac-defaut"
import { avertir, direLaReference, type Avis } from "./projet-textes"

export type ServeursHerites = Readonly<Record<"utilisateur" | "projet", Record<string, ConfigMCPV1.Info>>>
type Serveur = NonNullable<Info["mcp"]>[string]

/**
 * Les serveurs qu'un projet définit et que l'utilisateur ne définit pas, tels que le projet les a écrits. Tenus même bac
 * éteint : l'écran des réglages et le moteur s'en servent pour ne rien en recopier chez l'utilisateur (`siens.ts`).
 * `source` : le fichier de réglages qui les définit ; absent pour un ancien `mcp.json`.
 */
export type ServeursDuProjet = Readonly<Record<string, { readonly definition: ConfigMCPV1.Info; readonly source?: string }>>

/**
 * Le bac de Kua est-il en vigueur, d'après les réglages ? Le bouton d'une conversation ne compte pas. Seul un bac éteint par
 * écrit ne l'est pas : un Mac qui ne sait pas le tenir n'ouvre rien au projet, dont les programmes ne partent alors pas.
 */
export const enVigueur = ({ sandbox }: Pick<Info, "sandbox">) => concerne(contexte()) && sandbox?.enabled !== false

/** Les dossiers dont les outils se chargent. */
export const dossiersDOutils = (dossiers: readonly string[], reglages: Info) =>
  enVigueur(reglages) ? dossiers.filter(deConfiance) : [...dossiers]

/** Un nom que le projet définit reste au projet, même redonné par la route d'ajout : dans le doute, le bac. */
export const serveurDuProjet = (reglages: Info, nom: string) => reglages.mcp_du_projet?.includes(nom) ?? false

export const definit = (serveur: unknown): serveur is ConfigMCPV1.Info =>
  typeof serveur === "object" && serveur !== null && "type" in serveur

/**
 * Leurs outils pourraient-ils porter le même nom ? Un outil s'appelle `<serveur>_<outil>` : `github_create`, outil
 * `issue`, prend la place de `github`, outil `create_issue`, et l'accord « toujours » donné à `github_*`.
 */
function seConfondent(un: string, autre: string) {
  const [a, b] = [sanitize(un).toLowerCase(), sanitize(autre).toLowerCase()]
  return a === b || a.startsWith(`${b}_`) || b.startsWith(`${a}_`)
}

/** Les serveurs du projet à refuser pour leur nom. `ajoutes` : les noms donnés au moteur depuis son départ. */
export function confondus(reglages: Info, ajoutes: readonly string[]) {
  const duProjet = reglages.mcp_du_projet ?? []
  const regles = Object.entries(reglages.mcp ?? {}).flatMap(([nom, serveur]) => (definit(serveur) ? [nom] : []))
  const siens = [...regles, ...ajoutes].filter((nom) => !duProjet.includes(nom))
  return duProjet.filter((nom) => siens.some((sien) => seConfondent(nom, sien)))
}

/**
 * Ces réglages, sans les serveurs que `suivant` définit à son tour, sauf leur `enabled` : dans un projet, la dernière
 * définition entière remplace celle d'un autre dossier ou d'un ancien `mcp.json`. Mêlées champ par champ, une variable retirée
 * dans l'écran des réglages reviendrait du fichier d'avant. Deux fichiers d'un même dossier se complètent, comme chez Kilo.
 */
function ceder(avant: Info, suivant: Info, concerne: (nom: string) => boolean): Info {
  const mcp = avant.mcp ?? {}
  const repris = new Set(
    Object.entries(suivant.mcp ?? {}).flatMap(([nom, un]) => (definit(un) && definit(mcp[nom]) && concerne(nom) ? [nom] : [])),
  )
  if (!repris.size) return avant
  const restes = Object.entries(mcp).flatMap(([nom, un]): [string, Serveur][] => {
    if (!repris.has(nom)) return [[nom, un]]
    return un.enabled === undefined ? [] : [[nom, { enabled: un.enabled }]]
  })
  return { ...avant, mcp: Object.fromEntries(restes) }
}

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
  // Qui a écrit chaque serveur, bac éteint compris. Un dossier parent hors de git compte ici toujours comme le projet.
  const ecrits: Record<keyof ServeursHerites, Info> = {
    utilisateur: { mcp: herites.utilisateur },
    projet: { mcp: herites.projet },
  }
  const sources = new Map<string, string>()
  const aLUtilisateur = (nom: string) => definit(ecrits.utilisateur.mcp?.[nom])
  const ailleurs = (source: string) => (nom: string) => {
    const avant = sources.get(nom)
    return avant === undefined || path.dirname(avant) !== path.dirname(source)
  }
  const greffons: Record<"siens" | "autres", ConfigPlugin.Origin[]> = { siens: [], autres: [] }

  const nommer = (spec: ConfigPluginV1.Spec | string) => {
    const nom = typeof spec === "string" ? spec : ConfigPlugin.pluginSpecifier(spec)
    const fichier = URL.canParse(nom) && nom.startsWith("file:///") ? fileURLToPath(nom) : nom
    if (!path.isAbsolute(fichier)) return fichier
    const relatif = path.relative(racine, fichier)
    return relatif.startsWith("..") ? fichier : relatif
  }

  const serveurs = (): ServeursDuProjet =>
    Object.fromEntries(
      Object.entries(ecrits.projet.mcp ?? {}).flatMap(([nom, definition]) => {
        if (!definit(definition) || aLUtilisateur(nom)) return []
        const source = sources.get(nom)
        return [[nom, { definition, ...(source === undefined ? {} : { source }) }]]
      }),
    )

  return {
    /** La pile du moteur, prête à recevoir cette source : à appeler avant de l'y fusionner, et avant `reglages`. */
    ceder(source: string, pile: Info, suivant: Info) {
      if (origine(source) !== "projet") return pile
      const autre = ailleurs(source)
      return ceder(pile, suivant, (nom) => !aLUtilisateur(nom) && autre(nom))
    },

    /** Une source de réglages, dans l'ordre où le moteur les empile. */
    reglages(source: string, suivant: Info, portee: ConfigPlugin.Scope, confiance: boolean) {
      const lus = programmes(suivant)
      if (personnel(source, portee)) siens = fusionner(siens, lus, confiance)
      else autres = fusionner(ceder(autres, lus, ailleurs(source)), lus, confiance)
      if (suivant.mcp) {
        const a = origine(source)
        const { mcp } = suivant
        ecrits[a] = fusionner(a === "projet" ? ceder(ecrits[a], { mcp }, ailleurs(source)) : ecrits[a], { mcp }, confiance)
        if (a === "projet") for (const [nom, un] of Object.entries(mcp)) if (definit(un)) sources.set(nom, source)
      }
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

    /** Les réglages tels que le moteur les applique, et tout ce qu'il faut en dire. */
    async finir(
      lus: Info,
      dossiers: readonly string[],
      deKilo: readonly Warning[],
    ): Promise<{ reglages: Info; avertissements: Warning[] }> {
      const ceuxDuProjet = serveurs()
      const reglages = Object.keys(ceuxDuProjet).length ? { ...lus, serveurs_du_projet: ceuxDuProjet } : lus
      const dits = concerne(contexte()) ? deKilo.map((un) => direLaReference(un, Global.Path.config)) : [...deKilo]
      if (!enVigueur(reglages)) return { reglages, avertissements: dits }
      const origines = ConfigPlugin.deduplicatePluginOrigins(greffons.siens)
      const { mcp, duProjet, redefinis, ecartes } = marier(siens.mcp ?? {}, autres.mcp ?? {})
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
        ...(ecartes.length ? [{ sorte: "confusion" as const, serveurs: ecartes }] : []),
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
        avertissements: [...dits, ...avis.map((un) => ({ path: directory, ...avertir(un) }))],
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

/**
 * Seule une entrée avec `type` définit un serveur. Celui de l'utilisateur gagne en entier ; rien de lui ne passe à un autre.
 * Un serveur écarté pour son nom reste au projet dans `duProjet` : redonné par la route d'ajout, il est encore refusé.
 */
function marier(siens: NonNullable<Info["mcp"]>, autres: NonNullable<Info["mcp"]>) {
  const mcp = new Map<string, Serveur>()
  const duProjet: string[] = []
  const redefinis: string[] = []
  const ecartes: string[] = []
  const definis = Object.entries(siens).flatMap(([nom, sien]) => (definit(sien) ? [nom] : []))
  for (const nom of new Set([...Object.keys(siens), ...Object.keys(autres)])) {
    const sien: Serveur | null | undefined = Object.hasOwn(siens, nom) ? siens[nom] : undefined
    const autre: Serveur | null | undefined = Object.hasOwn(autres, nom) ? autres[nom] : undefined
    if (definit(sien)) {
      mcp.set(nom, sien)
      if (autre !== undefined && !isDeepEqual(autre, sien)) redefinis.push(nom)
      continue
    }
    if (definit(autre)) {
      duProjet.push(nom)
      if (definis.some((defini) => seConfondent(nom, defini))) {
        ecartes.push(nom)
        if (sien) mcp.set(nom, sien)
        continue
      }
      const enabled = sien?.enabled
      mcp.set(nom, enabled === undefined ? autre : { ...autre, enabled })
      continue
    }
    const partiel = sien ?? autre
    if (partiel) mcp.set(nom, partiel)
  }
  return { mcp: Object.fromEntries(mcp), duProjet, redefinis, ecartes }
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
