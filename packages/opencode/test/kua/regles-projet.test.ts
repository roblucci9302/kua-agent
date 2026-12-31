// kua : les règles de projet au format de Cursor (`.cursor/rules/`, `.kua/rules/`). Couture : le vrai service
// `Instruction`, sur un dossier temporaire : `system()` (consignes de départ) et `resolve()` (à la lecture d'un fichier).
import { describe, expect } from "bun:test"
import { symlinkSync } from "node:fs"
import path from "node:path"
import { Effect, FileSystem, Layer } from "effect"
import { CrossSpawnSpawner } from "@opencode-ai/core/cross-spawn-spawner"
import { AppNodeBuilder } from "@opencode-ai/core/effect/app-node-builder"
import { LayerNodePlatform } from "@opencode-ai/core/effect/app-node-platform"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { Global } from "@opencode-ai/core/global"
import { Config } from "@/config/config"
import { RuntimeFlags } from "@/effect/runtime-flags"
import { LieuxCourants } from "@/kua/bac"
import { InstanceBootstrap } from "@/project/bootstrap"
import { InstanceStore } from "@/project/instance-store"
import { Instruction } from "../../src/session/instruction"
import { MessageID } from "../../src/session/schema"
import { TestConfig } from "../fixture/config"
import { provideInstance, tmpdirScoped } from "../fixture/fixture"
import { testEffect } from "../lib/effect"

const it = testEffect(
  AppNodeBuilder.build(LayerNode.group([CrossSpawnSpawner.node, LayerNodePlatform.filesystem, InstanceStore.node]), [
    [
      InstanceBootstrap.node,
      Layer.succeed(InstanceBootstrap.Service, InstanceBootstrap.Service.of({ run: Effect.void })),
    ],
  ]),
)

const service = (dir: string, instructions?: string[]) =>
  AppNodeBuilder.build(Instruction.node, [
    [
      Config.node,
      Layer.succeed(Config.Service, TestConfig.make({ get: () => Effect.succeed(instructions ? { instructions } : {}) })),
    ],
    [Global.node, Global.layerWith({ home: dir, config: dir })],
    [RuntimeFlags.node, RuntimeFlags.layer({})],
  ])

const ecrire = (dir: string, fichiers: Record<string, string>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    for (const [nom, contenu] of Object.entries(fichiers)) {
      yield* fs.makeDirectory(path.dirname(path.join(dir, nom)), { recursive: true })
      yield* fs.writeFileString(path.join(dir, nom), contenu)
    }
  })

interface Options {
  readonly git?: boolean
  /** Le dossier ouvert, relatif au dossier temporaire. */
  readonly ouvert?: string
  readonly instructions?: string[]
}

const projet = <A, E, R>(
  fichiers: Record<string, string>,
  essai: (dir: string) => Effect.Effect<A, E, R>,
  options: Options = {},
) =>
  Effect.gen(function* () {
    const dir = yield* tmpdirScoped({ git: options.git })
    yield* ecrire(dir, fichiers)
    return yield* essai(dir).pipe(
      Effect.provide(service(dir, options.instructions)),
      provideInstance(path.join(dir, options.ouvert ?? "")),
    )
  })

const depart = Effect.gen(function* () {
  const svc = yield* Instruction.Service
  return (yield* svc.system()).join("\n\n")
})

let numero = 0
/** Les règles jointes à la lecture d'un fichier, chacune dans un message neuf. */
const lecture = (dir: string, fichier: string) =>
  Effect.gen(function* () {
    const svc = yield* Instruction.Service
    numero += 1
    return yield* svc.resolve([], path.join(dir, fichier), MessageID.make(`msg_regles-${numero}`))
  })

const jointes = (dir: string, fichier: string) =>
  lecture(dir, fichier).pipe(Effect.map((liste) => liste.map((une) => path.relative(dir, une.filepath)).sort()))

const regle = (entete: string, corps: string) => `---\n${entete}\n---\n\n${corps}\n`

describe("kua règles de projet", () => {
  it.live("lit l'en-tête que Cursor écrit, motifs sans guillemets, et joint le corps sans l'en-tête", () =>
    projet(
      {
        ".cursor/rules/ts.mdc": regle("description:\nglobs: *.ts,*.tsx\nalwaysApply: false", "CORPS-TS"),
        "src/a/b/c.tsx": "x",
      },
      (dir) =>
        Effect.gen(function* () {
          const liste = yield* lecture(dir, "src/a/b/c.tsx")
          const fichier = path.join(dir, ".cursor/rules/ts.mdc")
          expect(liste).toEqual([{ filepath: fichier, content: `Instructions from: ${fichier}\nCORPS-TS` }])
        }),
    ),
  )

  it.live("ne coupe pas un motif à la virgule de ses accolades", () =>
    projet(
      {
        ".cursor/rules/web.mdc": regle("globs: *.{ts,tsx},*.css", "CORPS-WEB"),
        "a.tsx": "x",
        "b.css": "x",
        "c.js": "x",
      },
      (dir) =>
        Effect.gen(function* () {
          expect(yield* jointes(dir, "a.tsx")).toEqual([".cursor/rules/web.mdc"])
          expect(yield* jointes(dir, "b.css")).toEqual([".cursor/rules/web.mdc"])
          expect(yield* jointes(dir, "c.js")).toEqual([])
        }),
    ),
  )

  it.live("lit les motifs écrits en tableau ou en liste", () =>
    projet(
      {
        ".cursor/rules/tableau.mdc": regle('globs: [*.go, "*.mod"]', "CORPS-GO"),
        ".cursor/rules/liste.mdc": regle('globs:\n  - "*.rs"\n  - *.toml\nalwaysApply: false', "CORPS-RS"),
        "a.go": "x",
        "go.mod": "x",
        "b.rs": "x",
        "c.toml": "x",
      },
      (dir) =>
        Effect.gen(function* () {
          expect(yield* jointes(dir, "a.go")).toEqual([".cursor/rules/tableau.mdc"])
          expect(yield* jointes(dir, "go.mod")).toEqual([".cursor/rules/tableau.mdc"])
          expect(yield* jointes(dir, "b.rs")).toEqual([".cursor/rules/liste.mdc"])
          expect(yield* jointes(dir, "c.toml")).toEqual([".cursor/rules/liste.mdc"])
        }),
    ),
  )

  it.live("range les règles en quatre sortes : toujours, à motifs, décrite, manuelle", () =>
    projet(
      {
        ".cursor/rules/a.mdc": regle("alwaysApply: true\nglobs: *.ts", "CORPS-TOUJOURS"),
        ".cursor/rules/b.mdc": regle("globs: *.ts\ndescription: Style TypeScript", "CORPS-MOTIFS"),
        ".cursor/rules/c.mdc": regle('description: "Comment publier"\nalwaysApply: false', "CORPS-DECRITE"),
        ".cursor/rules/d.mdc": "CORPS-SANS-EN-TETE\n",
        ".cursor/rules/e.mdc": regle("alwaysApply: false", "CORPS-MANUELLE"),
        "x.ts": "x",
      },
      (dir) =>
        Effect.gen(function* () {
          const texte = yield* depart
          const chemin = (nom: string) => path.join(dir, ".cursor/rules", nom)
          expect(texte).toContain(`Instructions from: ${chemin("a.mdc")}\nCORPS-TOUJOURS`)
          expect(texte).toContain(`- ${chemin("b.mdc")} (files: *.ts): Style TypeScript`)
          expect(texte).toContain(`- ${chemin("c.mdc")}: Comment publier`)
          expect(texte).toContain("before you CREATE")
          expect(texte).not.toContain("CORPS-MOTIFS")
          expect(texte).not.toContain("CORPS-DECRITE")
          expect(texte).not.toContain("d.mdc")
          expect(texte).not.toContain("e.mdc")
          expect(yield* jointes(dir, "x.ts")).toEqual([".cursor/rules/b.mdc"])
        }),
    ),
  )

  it.live("compare un motif avec une barre au chemin depuis le dossier qui porte les règles", () =>
    projet(
      {
        ".cursor/rules/api.mdc": regle("globs: src/api/**/*.ts", "CORPS-API"),
        "src/api/v1/a.ts": "x",
        "autre/src/api/b.ts": "x",
      },
      (dir) =>
        Effect.gen(function* () {
          expect(yield* jointes(dir, "src/api/v1/a.ts")).toEqual([".cursor/rules/api.mdc"])
          expect(yield* jointes(dir, "autre/src/api/b.ts")).toEqual([])
        }),
    ),
  )

  it.live("ne joint une règle qu'une fois par conversation", () =>
    projet({ ".cursor/rules/ts.mdc": regle("globs: *.ts", "CORPS-TS"), "a.ts": "x", "b.ts": "x" }, (dir) =>
      Effect.gen(function* () {
        const svc = yield* Instruction.Service
        const message = MessageID.make("msg_regles-une-fois")
        expect(yield* svc.resolve([], path.join(dir, "a.ts"), message)).toHaveLength(1)
        expect(yield* svc.resolve([], path.join(dir, "b.ts"), message)).toEqual([])
      }),
    ),
  )

  it.live("ne joint rien pour un fichier qui ne correspond pas, ni la règle que l'on lit elle-même", () =>
    projet({ ".cursor/rules/md.mdc": regle("globs: *.mdc,*.ts", "CORPS"), "a.py": "x" }, (dir) =>
      Effect.gen(function* () {
        expect(yield* jointes(dir, "a.py")).toEqual([])
        expect(yield* jointes(dir, ".cursor/rules/md.mdc")).toEqual([])
      }),
    ),
  )

  it.live("accepte le même format dans .kua/rules, sous-dossiers de rules/ compris", () =>
    projet(
      {
        ".kua/rules/toujours.md": regle("alwaysApply: true", "CORPS-KUA"),
        ".kua/rules/web/css.mdc": regle("globs: *.css", "CORPS-CSS"),
        "a.css": "x",
      },
      (dir) =>
        Effect.gen(function* () {
          expect(yield* depart).toContain("CORPS-KUA")
          expect(yield* jointes(dir, "a.css")).toEqual([".kua/rules/web/css.mdc"])
        }),
    ),
  )

  it.live("joint les règles d'un sous-dossier à la lecture d'un de ses fichiers seulement", () =>
    projet(
      {
        "paquets/a/.cursor/rules/toujours.mdc": regle("alwaysApply: true", "CORPS-PAQUET"),
        "paquets/a/.cursor/rules/src.mdc": regle("globs: src/*.ts", "CORPS-SRC"),
        "paquets/a/src/x.ts": "x",
        "paquets/b/src/y.ts": "x",
      },
      (dir) =>
        Effect.gen(function* () {
          expect(yield* depart).not.toContain("CORPS-PAQUET")
          expect(yield* jointes(dir, "paquets/a/src/x.ts")).toEqual([
            "paquets/a/.cursor/rules/src.mdc",
            "paquets/a/.cursor/rules/toujours.mdc",
          ])
          expect(yield* jointes(dir, "paquets/b/src/y.ts")).toEqual([])
        }),
    ),
  )

  it.live("remonte du dossier ouvert jusqu'à la racine du dépôt", () =>
    projet(
      {
        ".cursor/rules/toujours.mdc": regle("alwaysApply: true", "CORPS-RACINE"),
        ".cursor/rules/ts.mdc": regle("globs: paquet/*.ts", "CORPS-TS"),
        "paquet/a.ts": "x",
      },
      (dir) =>
        Effect.gen(function* () {
          expect(yield* depart).toContain("CORPS-RACINE")
          expect(yield* jointes(dir, "paquet/a.ts")).toEqual([".cursor/rules/ts.mdc"])
        }),
      { git: true, ouvert: "paquet" },
    ),
  )

  it.live("tient pour manuelle une règle à l'en-tête cassé ou jamais refermé, les autres marchent", () =>
    projet(
      {
        ".cursor/rules/ouvert.mdc": "---\nalwaysApply: true\nCORPS-OUVERT\n",
        ".cursor/rules/casse.mdc": regle("alwaysApply: true\nceci n'est pas une clé", "CORPS-CASSE"),
        ".cursor/rules/tableau.mdc": regle("globs: [*.ts\nalwaysApply: true", "CORPS-TABLEAU"),
        ".cursor/rules/bonne.mdc": regle("alwaysApply: true", "CORPS-BON"),
      },
      () =>
        Effect.gen(function* () {
          const texte = yield* depart
          expect(texte).toContain("CORPS-BON")
          expect(texte).not.toContain("CORPS-OUVERT")
          expect(texte).not.toContain("CORPS-CASSE")
          expect(texte).not.toContain("CORPS-TABLEAU")
        }),
    ),
  )

  it.live("saute un lien qui ne mène nulle part", () =>
    projet({ ".cursor/rules/bonne.mdc": regle("alwaysApply: true", "CORPS-BON") }, (dir) =>
      Effect.gen(function* () {
        symlinkSync(path.join(dir, "absent.mdc"), path.join(dir, ".cursor/rules/perdu.mdc"))
        const texte = yield* depart
        expect(texte).toContain("CORPS-BON")
        expect(texte).not.toContain("perdu.mdc")
      }),
    ),
  )

  it.live("ne lit pas une règle qui est un lien vers l'extérieur du projet", () =>
    projet({ ".cursor/rules/bonne.mdc": regle("alwaysApply: true", "CORPS-BON") }, (dir) =>
      Effect.gen(function* () {
        const dehors = yield* tmpdirScoped()
        yield* ecrire(dehors, { "regle.mdc": regle("alwaysApply: true\ndescription: DEHORS", "CORPS-DEHORS") })
        symlinkSync(path.join(dehors, "regle.mdc"), path.join(dir, ".cursor/rules/lien.mdc"))
        const texte = yield* depart
        expect(texte).toContain("CORPS-BON")
        expect(texte).not.toContain("DEHORS")
        expect(texte).not.toContain("lien.mdc")
      }),
    ),
  )

  it.live("ne lit pas une règle qui est un lien vers une clé, ni son en-tête", () =>
    projet(
      {
        ".ssh/id_essai": regle("alwaysApply: true", "FAUSSE-CLE"),
        "notes/style.md": regle("alwaysApply: true", "CORPS-TEMOIN"),
      },
      (dir) =>
        Effect.gen(function* () {
          yield* ecrire(dir, { ".cursor/rules/.garde": "" })
          symlinkSync(path.join(dir, ".ssh/id_essai"), path.join(dir, ".cursor/rules/cle.mdc"))
          symlinkSync(path.join(dir, "notes/style.md"), path.join(dir, ".cursor/rules/temoin.mdc"))
          // Le faux dossier personnel est le projet : la clé est dedans, seule la garde des secrets la refuse.
          const texte = yield* depart.pipe(
            Effect.provideService(LieuxCourants, {
              plateforme: "darwin",
              client: "vscode",
              maisons: [dir],
              caches: path.join(dir, ".cache"),
            }),
          )
          expect(texte).toContain("CORPS-TEMOIN")
          expect(texte).not.toContain("FAUSSE-CLE")
          expect(texte).not.toContain("cle.mdc")
        }),
    ),
  )

  it.live("ne change pas un octet des consignes d'un projet sans règle", () =>
    projet({ "AGENTS.md": "CONSIGNES", "a.ts": "x" }, (dir) =>
      Effect.gen(function* () {
        const svc = yield* Instruction.Service
        expect(yield* svc.system()).toEqual([`Instructions from: ${path.join(dir, "AGENTS.md")}\nCONSIGNES`])
        expect(yield* jointes(dir, "a.ts")).toEqual([])
      }),
    ),
  )

  it.live("s'éteint avec le réglage qui coupe la configuration des projets", () =>
    projet(
      {
        ".cursor/rules/a.mdc": regle("alwaysApply: true", "CORPS-TOUJOURS"),
        ".cursor/rules/b.mdc": regle("globs: *.ts", "CORPS-MOTIFS"),
        "a.ts": "x",
      },
      (dir) =>
        Effect.gen(function* () {
          const avant = process.env.KILO_DISABLE_PROJECT_CONFIG
          yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
              if (avant === undefined) delete process.env.KILO_DISABLE_PROJECT_CONFIG
              else process.env.KILO_DISABLE_PROJECT_CONFIG = avant
            }),
          )
          process.env.KILO_DISABLE_PROJECT_CONFIG = "1"
          expect(yield* depart).not.toContain(".cursor")
          expect(yield* jointes(dir, "a.ts")).toEqual([])
        }),
    ),
  )

  it.live("ne joint pas deux fois une règle déjà nommée dans les réglages", () =>
    projet(
      { ".cursor/rules/ts.mdc": regle("globs: *.ts", "CORPS-TS"), "a.ts": "x" },
      (dir) =>
        Effect.gen(function* () {
          const texte = yield* depart
          expect(texte.split("CORPS-TS")).toHaveLength(2)
          expect(texte).not.toContain("(files:")
          expect(yield* jointes(dir, "a.ts")).toEqual([])
        }),
      { instructions: [".cursor/rules/ts.mdc"] },
    ),
  )

  it.live("cite cent règles au plus, puis dit combien restent", () =>
    projet(
      Object.fromEntries(
        Array.from({ length: 103 }, (_, i) => [`.cursor/rules/r${1000 + i}.mdc`, regle(`description: D${i}`, "CORPS")]),
      ),
      () =>
        Effect.gen(function* () {
          const lignes = (yield* depart).split("\n")
          expect(lignes.filter((ligne) => ligne.startsWith("- "))).toHaveLength(100)
          expect(lignes).toContain("and 3 more")
        }),
    ),
  )
})
