// kua_change: ce que les consignes envoyées au modèle disent : Kua s'y présente une fois, Kilo n'y paraît pas.
//
// La couture : le vrai moteur face à la fausse passerelle (demande-kua.ts). La table du serveur reçoit un modèle inventé
// par famille de consignes : c'est son nom qui choisit le fichier dans `session/system.ts`, comme pour un vrai modèle.
// Les consignes qu'aucun nom ne choisit (`model.prompt`) passent par la fonction publique `SystemPrompt.provider`.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { IDENTITE, RETOUCHES, pourLeModele, propose, type Retouche } from "@/kua/consignes-modele"
import { BUILTIN_SKILLS } from "@/kilocode/skills/builtin"
import type { Provider } from "@/provider/provider"
import { SystemPrompt } from "@/session/system"
import { Corps, lire, monter, texteSysteme, toutFermer } from "./demande-kua"

const DELAI = 180_000
const KUA = "vscode"
const AILLEURS = "cli"

const CONSIGNES = "packages/opencode/src/session/prompt"
const AME = "packages/opencode/src/kilocode/soul.txt"
const OUTILS = "packages/opencode/src/kilocode/tool"

/** Les noms de Muse Spark et Muse Glimmer sont mis par `system.ts` dans meta.txt. */
const meta = (nom: string) => lire(`${CONSIGNES}/meta.txt`).replaceAll("{{MODEL_NAME}}", nom)

/** Les textes de Kilo, tels quels : ce que chaque retouche doit encore y trouver. */
function textesDeKilo(): Record<string, string[]> {
  const fichiers = [
    "anthropic.txt",
    "beast.txt",
    "codex.txt",
    "default.txt",
    "gemini.txt",
    "gpt.txt",
    "kilocode-gpt-5.5.txt",
    "kimi.txt",
    "ling.txt",
    "trinity.txt",
  ]
  return {
    ...Object.fromEntries(fichiers.map((nom) => [nom, [lire(`${CONSIGNES}/${nom}`)]])),
    "meta.txt": [meta("Muse Spark"), meta("Muse Glimmer")],
    "soul.txt": [lire(AME)],
    "agent-manager.txt": [lire(`${OUTILS}/agent-manager.txt`)],
    "agent-manager-models.txt": [lire(`${OUTILS}/agent-manager-models.txt`)],
    "skill kilo-config": [BUILTIN_SKILLS.find((skill) => skill.name === "kilo-config")?.description ?? ""],
  }
}

/** Les retouches dont le passage n'est plus dans le texte de Kilo, par leur nom. */
const manquants = (retouches: readonly Retouche[], textes: Record<string, string[]>) =>
  retouches
    .filter(({ source, de }) => !textes[source]?.some((texte) => texte.includes(de)))
    .map(({ source, de }) => `${source} : ${de.split("\n")[0]!.slice(0, 80)}`)

/** Chemins et noms techniques encore réels : ils restent, et eux seuls. */
const NOMS_REELS = [
  /\.kilo(?:code)?(?![\w-])/g,
  /\bkilo\.jsonc?\b/g,
  /\bkilo_(?:local_recall|memory_\w+)\b/g,
  /\bkilo-config\b/g,
  /\bkilo-agent-manager-metadata\.json\b/g,
  /(?<=[\w~}]\/)kilo(?=\/|\s|`|"|$)/g,
]

/**
 * `background_process` et `task` nomment encore Kilo : leurs textes ne sont pas retouchés dans ce lot. Chaque passage doit
 * encore être chez son outil : quand il part, on le retire d'ici.
 */
const PROCHAIN_LOT = [
  { outil: "background_process", passage: "the user switches session groups, or Kilo exits." },
  { outil: "background_process", passage: "both session closure and Kilo shutdown." },
  { outil: "background_process", passage: "including after Kilo starts again." },
  { outil: "background_process", passage: "after the session or Kilo exits" },
  { outil: "task", passage: "prefer the current turn's provider, then Kilo Gateway." },
]

function nomsDeKilo(texte: string) {
  const sans = [...NOMS_REELS, ...PROCHAIN_LOT.map(({ passage }) => passage)].reduce<string>((reste, nom) => reste.replaceAll(nom, ""), texte)
  return [...sans.matchAll(/.{0,60}(?:kilo|opencode(?![\w/.-])).{0,60}/gi)].map(([extrait]) => extrait)
}

const fois = (texte: string, morceau: string) => texte.split(morceau).length - 1

const DESTRUCTIF = "**NEVER** use destructive commands"
const ADRESSES = "NEVER generate or guess URLs"

/** Une famille par fichier de consignes que `system.ts` choisit, et les règles de sécurité qu'il porte. */
const FAMILLES: { modele: string; fichier: string; securite: string[] }[] = [
  { modele: "claude-haiku", fichier: "anthropic.txt", securite: [ADRESSES] },
  { modele: "zz-gpt-4", fichier: "beast.txt", securite: ["You are NEVER allowed to stage and commit files automatically."] },
  { modele: "zz-gpt-codex", fichier: "codex.txt", securite: [DESTRUCTIF] },
  { modele: "zz-gpt-7", fichier: "gpt.txt", securite: [DESTRUCTIF] },
  { modele: "zz-gemini-7", fichier: "gemini.txt", securite: ["**Security First:** Always apply security best practices."] },
  { modele: "zz-trinity", fichier: "trinity.txt", securite: ["Never introduce code that exposes or logs secrets and keys."] },
  {
    modele: "zz-kimi",
    fichier: "kimi.txt",
    securite: ["you should never access (read/write/execute) files outside of the working directory."],
  },
  { modele: "zz-ling-7", fichier: "ling.txt", securite: [ADRESSES, "Never expose or commit secrets and keys."] },
  { modele: "zz-muse-glimmer", fichier: "meta.txt", securite: [ADRESSES] },
  { modele: "zz-inconnu", fichier: "default.txt", securite: [ADRESSES, "Never commit secrets or keys to the repository."] },
]

const INVENTES = FAMILLES.map(({ modele }) => modele).filter((modele) => modele.startsWith("zz-"))

let tenu: Awaited<ReturnType<typeof monter>>

beforeAll(async () => {
  tenu = await monter({ inventes: INVENTES })
}, DELAI)

afterAll(toutFermer, 30_000)

async function demande(modele: string) {
  const dossier = tenu.projet(modele)
  const haiku = modele.startsWith("claude-") ? undefined : modele
  const brut = await tenu.envoyer(dossier, await tenu.session(dossier), "Bonjour", haiku)
  return Corps.parse(JSON.parse(brut))
}

describe("kua consignes du modele", () => {
  test("nominal : chaque passage retouché est encore dans le texte de Kilo", () => {
    expect(RETOUCHES.length).toBeGreaterThan(0)
    expect(manquants(RETOUCHES, textesDeKilo())).toEqual([])
  })

  test("échec : un passage disparu de chez Kilo est nommé", () => {
    const textes = { "soul.txt": ["un texte réécrit par Kilo"] }
    const retouche = { source: "soul.txt", de: "You are Kilo, a highly skilled software engineer", par: "" }
    expect(manquants([retouche], textes)).toEqual(["soul.txt : You are Kilo, a highly skilled software engineer"])
  })

  test("échec : un texte que Kilo a réécrit part quand même, tel quel", () => {
    const reecrit = "You are a brand new prompt.\nIMPORTANT: keep it."
    expect(pourLeModele(reecrit, KUA)).toBe(reecrit)
  })

  test("limite : hors de l'application, les textes de Kilo ne bougent pas et suggest reste proposé", () => {
    for (const texte of Object.values(textesDeKilo()).flat()) expect(pourLeModele(texte, AILLEURS)).toBe(texte)
    expect(propose("suggest", AILLEURS)).toBe(true)
    expect(propose("suggest", KUA)).toBe(false)
    expect(propose("todowrite", KUA)).toBe(true)
  })

  test.each(FAMILLES)(
    "nominal : $fichier ($modele) : Kua une seule fois, sans Kilo, règles de sécurité gardées",
    async ({ modele, fichier, securite }) => {
      const corps = await demande(modele)
      const systeme = texteSysteme(corps)
      const consigne = fichier === "meta.txt" ? meta("Muse Glimmer") : lire(`${CONSIGNES}/${fichier}`)
      // Le bon fichier, entier : ce que Kua en envoie, et rien n'y manque d'autre.
      expect(systeme).toContain(pourLeModele(consigne, KUA))
      expect(fois(systeme, IDENTITE)).toBe(1)
      expect(fois(systeme, "You are Kua")).toBe(1)
      for (const regle of securite) expect(systeme).toContain(regle)
      expect(nomsDeKilo(systeme)).toEqual([])
      expect(corps.tools.map(({ name }) => name)).not.toContain("suggest")
      const outils = corps.tools.map((outil) => `${outil.name}\n${outil.description}\n${JSON.stringify(outil.input_schema)}`)
      expect(outils.flatMap(nomsDeKilo)).toEqual([])
    },
    DELAI,
  )

  test(
    "nominal : claude : la liste des tâches seulement à plusieurs étapes, les passages du prochain lot encore là",
    async () => {
      const corps = await demande("claude-haiku")
      const systeme = texteSysteme(corps)
      expect(systeme).not.toContain("Always use the TodoWrite tool")
      expect(systeme).not.toContain("Use these tools VERY frequently")
      expect(systeme).toContain("only when the task has several steps")
      for (const { outil, passage } of PROCHAIN_LOT) {
        const lu = corps.tools.find(({ name }) => name === outil)
        expect(`${lu?.description}\n${JSON.stringify(lu?.input_schema)}`).toContain(passage)
      }
    },
    DELAI,
  )

  test("limite : les consignes qu'aucun nom de modèle ne choisit (gpt55) passent par la même porte", () => {
    const avant = process.env.KILO_CLIENT
    process.env.KILO_CLIENT = KUA
    try {
      const texte = [SystemPrompt.soul(), ...SystemPrompt.provider({ prompt: "gpt55" } as Provider.Model)].join("\n") // as : seul `prompt` est lu
      expect(fois(texte, IDENTITE)).toBe(1)
      expect(texte).toContain(DESTRUCTIF)
      expect(nomsDeKilo(texte)).toEqual([])
    } finally {
      if (avant === undefined) delete process.env.KILO_CLIENT
      else process.env.KILO_CLIENT = avant
    }
  })
})
