// kua : les fichiers de secrets que l'agent reconnaît, chacun lu dans son format. Coutures : `lire` et la liste (purs), un
// projet ouvert (`SecretsDuProjet`), puis le vrai service de conversation et un faux modèle, dont les demandes sont regardées
// en entier. Les fausses clés sont fabriquées par morceaux, pour qu'aucune n'ait dans ce fichier la forme d'une vraie.
import { afterAll, afterEach, describe, expect, test } from "bun:test"
import path from "node:path"
import { Effect } from "effect"
import { CrossSpawnSpawner } from "@opencode-ai/core/cross-spawn-spawner"
import { Database } from "@opencode-ai/core/database/database"
import { LayerNode } from "@opencode-ai/core/effect/layer-node"
import { SessionProjector } from "@opencode-ai/core/session/projector"
import { MemoryService } from "@kilocode/kilo-memory/effect/service"
import { BackgroundJob } from "@/background/job"
import { Config } from "@/config/config"
import { AppRuntime } from "@/effect/app-runtime"
import { KiloSessions } from "@/kilo-sessions/kilo-sessions"
import { estFichierDeSecrets, lire, Masque, nomme } from "@/kua/secrets"
import { fichiersAcceptes } from "@/kua/secrets-accord"
import { SecretsDuProjet } from "@/kua/secrets-projet"
import { Permission } from "@/permission"
import { SessionPrompt } from "@/session/prompt"
import { Session } from "@/session/session"
import { SessionStatus } from "@/session/status"
import { disposeAllInstances, provideTmpdirServer, tmpdir } from "../fixture/fixture"
import { awaitWithTimeout, testEffect } from "../lib/effect"
import { TestLLMServer } from "../lib/llm-server"
import { poser } from "./decor-projet"

const CLE = ["kq7Zt2Xw", "9LmP4sVb", "R3nY"].join("")
const AUTRE = ["Hd5vQ8rT", "2bNc6yKf"].join("")
const TROISIEME = ["Wx3Rf8Ny", "5TgB1qHs"].join("")
/** Huit caractères : un secret seulement si son nom le dit. */
const COURT = ["vr4T", "9kLw"].join("")
const LIGNES = [CLE + AUTRE, AUTRE + CLE]
const bloc = (sorte: string, lignes = LIGNES) => [`-----BEGIN ${sorte}-----`, ...lignes, `-----END ${sorte}-----`].join("\n")
const decaler = (texte: string) => texte.replace(/^/gm, "    ")

const marque = (nom: string) => `[valeur de ${nom} masquée par Kua]`
const textes = (fichier: string, texte: string) => lire(fichier, texte).map((une) => une.texte)

const AMI = "ami-0abc1234def567890"
const VPC = "vpc-0a1b2c3d4e5f67890"
const ARN = "arn:aws:iam::123456789012:role/Equipe2026"

const it = testEffect(
  LayerNode.compile(
    LayerNode.group([
      SessionPrompt.node,
      SessionProjector.node,
      Session.node,
      SessionStatus.node,
      Permission.node,
      Config.node,
      BackgroundJob.node,
      Database.node,
      CrossSpawnSpawner.node,
      LayerNode.make({ service: TestLLMServer, layer: TestLLMServer.layer, deps: [] }),
      LayerNode.make({ service: MemoryService.Service, layer: MemoryService.layer, deps: [] }),
    ]),
    [[KiloSessions.node, KiloSessions.testLayer]],
  ),
)
afterEach(disposeAllInstances)
afterAll(async () => {
  await AppRuntime.dispose()
})

const config = (url: string) => ({
  model: "test/test-model",
  enabled_providers: ["test"],
  snapshot: false,
  provider: {
    test: {
      npm: "@ai-sdk/openai-compatible",
      models: { "test-model": { name: "Test", limit: { context: 100000, output: 10000 } } },
      options: { apiKey: "test-key", baseURL: url },
    },
  },
})

/** Ce que l'agent a reçu de ses outils, dans l'ordre, tel que la dernière demande le porte. */
function rendus(demande: Record<string, unknown> | undefined): string[] {
  const messages: unknown[] = Array.isArray(demande?.messages) ? demande.messages : []
  return messages.flatMap((un) =>
    typeof un === "object" && un !== null && "role" in un && un.role === "tool" && "content" in un
      ? [typeof un.content === "string" ? un.content : JSON.stringify(un.content)]
      : [],
  )
}

/** Répond à toute carte, sans clic : une réponse automatique ne vaut pas accord. */
const repondre = Effect.gen(function* () {
  const permission = yield* Permission.Service
  yield* permission.list().pipe(
    Effect.flatMap((cartes) =>
      Effect.forEach(cartes, ({ id }) => permission.reply({ requestID: id, reply: "once" }).pipe(Effect.ignore)),
    ),
    Effect.andThen(Effect.sleep("20 millis")),
    Effect.forever,
    Effect.forkScoped,
  )
})

/** Un projet fait de ces fichiers, déjà regardé une fois. */
async function regarder(dossier: string, fichiers: Readonly<Record<string, string>>) {
  poser(dossier, fichiers)
  const projet = new SecretsDuProjet(dossier)
  await projet.regarder()
  return projet
}
const enSerie = (nom: string, contenu: string) =>
  Object.fromEntries(Array.from({ length: 60 }, (_, rang) => [`d${rang}/${nom}`, contenu]))

describe("kua secrets fichiers", () => {
  test("la liste : les sortes nouvelles et leurs copies en sont ; les illisibles, les modèles, le code et une clé publique, non", () => {
    const reconnus = ["prod.env", "base.env.local", ".dev.vars", "id_rsa", "id_ed25519_travail", "AuthKey_2X.p8", "poste.ppk"]
    reconnus.push("prod.tfvars", "prod.auto.tfvars.json", "terraform.tfstate", "terraform.tfstate.backup", "auth.json")
    reconnus.push(".git-credentials", "credentials", "credentials.yml", "serviceAccountKey.json", "client_secret_1.apps.json")
    reconnus.push("projet-firebase-adminsdk-ab1.json", ".netrc", "_netrc", ".pgpass", ".pypirc", ".htpasswd", "service.token")
    reconnus.push("Secrets.YAML", "secret.json", "secrets.toml", "app.secret", "cle.pem.old", "id_rsa~", "prod.env.bak")
    expect(reconnus.filter((nom) => !estFichierDeSecrets(nom))).toEqual([])
    const autres = ["a.p12", "a.pfx", "a.jks", "debug.keystore", "a.p12.bak", "id_rsa.pub", "id_rsa.pub.bak", "prod.env.example"]
    autres.push("prod.tfvars.example", "auth.ts", "secrets.ts", "secrets.md", "token.ts", "vite-env.d.ts", "config.json", "main.tf")
    expect(autres.filter(estFichierDeSecrets)).toEqual([])
  })

  test("un environnement nommé, et la copie d'un fichier : lus comme l'original", () => {
    expect(textes("prod.env", `API_KEY=${CLE}\nPORT=3000\n`)).toEqual([CLE])
    expect(textes("cle.pem.old", `${CLE}\n`)).toEqual([CLE])
    expect(textes("credentials.json.bak", JSON.stringify({ client_secret: CLE }))).toEqual([CLE])
    expect(textes("prod.tfvars~", `db_password = "${COURT}"\n`)).toEqual([COURT])
  })

  test("une clé privée, SSH, Apple ou PuTTY : chaque ligne ; une clé publique, jamais", () => {
    for (const nom of ["id_rsa", "id_ed25519.bak", "AuthKey_2X.p8"]) expect([nom, textes(nom, bloc("ESSAI"))]).toEqual([nom, LIGNES])
    const putty = [
      "PuTTY-User-Key-File-3: ssh-ed25519",
      "Encryption: none",
      "Comment: poste-2026",
      "Public-Lines: 1",
      "AAAAC3NzaC1lZDI1NTE5AAAAIPublique2026",
      "Private-Lines: 2",
      ...LIGNES,
      "Private-MAC: 0f1e2d3c4b5a69788796a5b4c3d2e1f0",
    ]
    expect(textes("poste.ppk", putty.join("\r\n"))).toEqual(LIGNES)
    expect(textes("serveur.pem", bloc("PUBLIC KEY"))).toEqual([])
    expect(textes("secret.yaml", `cle: |\n${decaler(bloc("PUBLIC KEY"))}\n`)).toEqual([])
  })

  test("une clé en bloc dans un YAML ou un Terraform", () => {
    expect(textes("secrets.yml", `tls:\n  cle: |\n${decaler(bloc("ESSAI"))}\n  port: 443\n`)).toEqual(LIGNES)
    expect(textes("prod.tfvars", `cle = <<EOT\n${bloc("ESSAI")}\nEOT\nregion = "eu-west-3"\n`)).toEqual(LIGNES)
  })

  test("netrc, pgpass, git et htpasswd : le mot de passe, pas la machine ni l'utilisateur", () => {
    const netrc = `machine api.example.com login equipe2026 password ${COURT}\nmachine b.example.com\n  password "${AUTRE}"\n`
    for (const nom of [".netrc", "_netrc"]) expect(textes(nom, netrc)).toEqual([COURT, AUTRE])
    const pgpass = `db1.example.com:5432:appli2026:equipe2026:${COURT}\n*:*:*:autre:${CLE}\\:fin\n`
    expect(textes(".pgpass", pgpass)).toEqual([COURT, `${CLE}\\:fin`, `${CLE}:fin`])
    const jeton = ["gh", "p_", CLE].join("")
    expect(textes(".git-credentials", `https://equipe:${AUTRE}%21@git.example.com\nhttps://${jeton}@git.example.com\n`)).toEqual([
      `${AUTRE}%21`,
      `${AUTRE}!`,
      jeton,
    ])
    expect(textes(".htpasswd", `equipe2026:$apr1$${CLE}\n`)).toEqual([`$apr1$${CLE}`])
    // Un mot ordinaire reste un mot, même là.
    expect(textes(".netrc", "machine a.example.com login b password correcthorse")).toEqual([])
  })

  test(".token et .secret : la ligne entière, ou la valeur seule derrière son nom", () => {
    expect(textes("service.token", `${CLE}==\n`)).toEqual([`${CLE}==`])
    expect(textes("app.secret", `${COURT}\n${AUTRE}\n`)).toEqual([COURT, AUTRE])
    expect(textes("app.secret", `APP_SECRET=${COURT}\r\n`)).toEqual([COURT])
    expect(textes("app.token", JSON.stringify({ access_token: COURT, expires: "2026-12-29" }))).toEqual([COURT])
  })

  test("un fichier INI : les identifiants d'AWS et de PyPI", () => {
    const acces = ["AK", "IA", "2X7QZ9WLMP4SVBR3"].join("")
    const aws = `[default]\naws_access_key_id = ${acces}\naws_secret_access_key = ${CLE}/${AUTRE}\nregion = eu-west-3\n`
    expect(textes("credentials", aws)).toEqual([acces, `${CLE}/${AUTRE}`])
    expect(textes(".pypirc", `[pypi]\nusername = __token__\npassword = pypi-${CLE}\n`)).toEqual([`pypi-${CLE}`])
  })

  test("un TOML : ses lignes, ses listes et ses tables écrites sur une ligne", () => {
    const toml = [
      'titre = "Mon application 2026"',
      "[base]",
      `password = "${COURT}"`,
      `acces = { utilisateur = "equipe2026", password = "${AUTRE}" }`,
      `cles = ["${CLE}"]`,
    ]
    expect(textes("secrets.toml", toml.join("\n")).sort()).toEqual([COURT, CLE, AUTRE].sort())
  })

  test("un YAML : à toute profondeur, dans une liste, une adresse, un second document ou un commentaire ; abîmé aussi", () => {
    const yaml = [
      "kind: Secret",
      "metadata:",
      "  name: appli-web-2026",
      "stringData:",
      `  db-password: ${COURT}`,
      `  url: postgres://appli:${AUTRE}@db1.example.com:5432/appli`,
      "---",
      "liste:",
      `  - "${CLE}"`,
      `# api_key: ${TROISIEME}`,
    ].join("\n")
    expect(textes("secret.yaml", yaml)).toEqual([COURT, AUTRE, CLE, TROISIEME])
    expect(lire("secret.yaml", yaml)[0]?.nom).toBe("db-password")
    expect(textes("secrets.yml", `base: [\n  oups\npassword: ${COURT}\n`)).toContain(COURT)
  })

  test("un YAML ordinaire : rien n'y est un secret", () => {
    const yaml = [
      "apiVersion: external-secrets.io/v1beta1",
      "kind: ExternalSecret",
      "metadata:",
      "  name: appli-web-2026",
      "  creationTimestamp: 2026-12-28T10:30:00Z",
      "  labels:",
      "    app.kubernetes.io/version: 1.24.3-beta.12",
      "spec:",
      "  secretStoreRef:",
      "    name: coffre-eu-west-3",
      "  image: ghcr.io/exemple/appli2:1.24.3",
      "  description: Les 12 mots de passe de l'équipe 2026",
      "  data:",
      "    - secretKey: db-password",
      "      remoteRef:",
      "        key: production/appli/db-password",
    ]
    expect(textes("secrets.yaml", yaml.join("\n"))).toEqual([])
  })

  test("un .tfvars : les secrets partent, les identifiants de ressources et une clé publique restent lisibles", () => {
    const tfvars = [
      `ami         = "${AMI}"`,
      `vpc_id      = "${VPC}"`,
      `kms_key_arn = "${ARN}"`,
      `public_key  = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIPublique2026 equipe@poste1"`,
      `db_password = "${COURT}"`,
      `api_keys    = ["${CLE}"]`,
      `url         = "postgres://appli:${AUTRE}@db1.example.com/appli"`,
      `acces       = { token = "${TROISIEME}" }`,
    ].join("\n")
    expect(textes("prod.tfvars", tfvars)).toEqual([COURT, CLE, AUTRE, TROISIEME])
    const masque = new Masque()
    masque.ajouter("prod.tfvars", lire("prod.tfvars", tfvars))
    expect(masque.masquer(`${AMI} ${VPC} ${ARN} ${COURT}`)).toBe(`${AMI} ${VPC} ${ARN} ${marque("db_password")}`)
  })

  test("un état Terraform : les sorties confidentielles aussi, quel que soit leur nom ; coupé, il se lit encore", () => {
    const etat = JSON.stringify({
      outputs: {
        acces: { value: COURT, type: "string", sensitive: true },
        db_password: { value: AUTRE, type: "string" },
        rechange: { value: [CLE], sensitive: true },
        role: { value: ARN, sensitive: true },
        image: { value: AMI, type: "string" },
      },
      resources: [
        {
          instances: [
            { index_key: "eu-west-1a", attributes: { id: VPC, etag: "9f86d081884c7d659a2feaa0c55ad015", password: TROISIEME } },
          ],
        },
      ],
    })
    expect(textes("terraform.tfstate.backup", etat)).toEqual([COURT, AUTRE, CLE, TROISIEME])
    expect(textes("terraform.tfstate", etat.slice(0, -5))).toEqual([TROISIEME])
  })

  test("auth.json : une traduction n'est pas un secret, un jeton si", () => {
    const traduction = {
      login: {
        password: "Mot de passe : 8 caractères au moins",
        tokenExpired: "Votre session a expiré après 30 minutes",
        passwordTooShort: "密码长度至少为8个字符",
      },
    }
    expect(textes("auth.json", JSON.stringify(traduction))).toEqual([])
    const jetons = { accessToken: CLE, "http-basic": { "depot.example.com": { username: "equipe2026", password: COURT } } }
    expect(textes("auth.json", JSON.stringify(jetons))).toEqual([CLE, COURT])
  })

  test("une règle écrite nomme les sortes nouvelles ; *.json n'en nomme toujours aucune", async () => {
    for (const [motif, fichier] of [
      ["cat *.tfvars", "prod.tfvars"],
      ["cat id_rsa*", "id_rsa"],
      ["*.p8", "AuthKey_2X.p8"],
      ["cat secrets*", "secrets.yml"],
    ] as const)
      expect([motif, nomme(motif, fichier)]).toEqual([motif, true])
    await using dossier = await tmpdir()
    poser(dossier.path, { "prod.tfvars": "a = 1\n", "serviceAccountKey.json": {} })
    const acceptes = (fichier: string, pattern: string) =>
      fichiersAcceptes({
        permission: "bash",
        motifs: [],
        commande: `cat ${fichier}`,
        depart: dossier.path,
        clic: false,
        regles: [{ permission: "bash", pattern, action: "allow" }],
      }).map((chemin) => path.basename(chemin))
    expect(acceptes("prod.tfvars", "cat *.tfvars")).toEqual(["prod.tfvars"])
    expect(acceptes("prod.tfvars", "cat *")).toEqual([])
    expect(acceptes("serviceAccountKey.json", "cat *.json")).toEqual([])
  })

  test("plus de fichiers que la borne : un .env profond passe avant les sortes nouvelles, et celles-ci avant auth.json", async () => {
    await using un = await tmpdir()
    const premier = await regarder(un.path, { ...enSerie("secrets.yml", "a: b\n"), "a/b/c/d/e/.env": `API_KEY=${CLE}\n` })
    expect(premier.masquer(CLE)).toBe(marque("API_KEY"))
    expect(premier.aDire()).toContain("too many")
    await using deux = await tmpdir()
    const second = await regarder(deux.path, { ...enSerie("auth.json", "{}"), "a/b/c/prod.env": `API_KEY=${AUTRE}\n` })
    expect(second.masquer(AUTRE)).toBe(marque("API_KEY"))
  })

  test("un fichier illisible comme du texte ne déclenche aucun avertissement ; une clé SSH qui n'en est pas un, si", async () => {
    await using un = await tmpdir()
    const binaires = ["a.p12", "a.pfx", "a.jks", "debug.keystore", "a.jks.bak", "presentation.key.bak"]
    const fichiers = Object.fromEntries(binaires.map((nom) => [nom, "K\0\n"]))
    const muet = await regarder(un.path, { ...fichiers, ".env": `API_KEY=${CLE}\n` })
    expect(muet.masquer(CLE)).toBe(marque("API_KEY"))
    expect(muet.aDire()).toBeUndefined()
    await using deux = await tmpdir()
    expect((await regarder(deux.path, { id_rsa: "K\0\n" })).aDire()).toContain("id_rsa")
  })

  it.live(
    "l'agent lit un environnement, une clé SSH, un compte de service et un secret YAML : aucune valeur n'arrive au modèle",
    () =>
      provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            const [premiere, seconde] = [`${TROISIEME}${AUTRE}`, `${AUTRE}${TROISIEME}`]
            poser(dir, {
              "prod.env": `API_KEY=${CLE}\nPORT=3000\n`,
              "cles/id_ed25519": `${bloc("ESSAI", [premiere])}\n`,
              "serviceAccountKey.json": {
                project_id: "mon-projet-2026",
                private_key: `${bloc("ESSAI", [seconde])}\n`,
                client_email: "robot@mon-projet-2026.iam.gserviceaccount.com",
              },
              "k8s/secret.yaml": `kind: Secret\nmetadata:\n  name: appli-web-2026\nstringData:\n  db-password: ${COURT}\n`,
            })
            const llm = yield* TestLLMServer
            yield* repondre
            const { id } = yield* (yield* Session.Service).create({ title: "Secrets" })
            yield* llm.tool("read", { filePath: path.join(dir, "prod.env") })
            for (const fichier of ["cles/id_ed25519", "serviceAccountKey.json", "k8s/secret.yaml"])
              yield* llm.tool("bash", { command: `cat ${fichier}`, description: "Essai" })
            yield* llm.text("fini")
            yield* awaitWithTimeout(
              (yield* SessionPrompt.Service).prompt({ sessionID: id, parts: [{ type: "text", text: "Au travail" }] }),
              "le tour n'a pas fini",
              "20 seconds",
            )
            const demandes = yield* llm.inputs
            for (const valeur of [CLE, premiere, seconde, COURT]) expect(JSON.stringify(demandes)).not.toContain(valeur)
            const recus = rendus(demandes.at(-1))
            expect(recus).toHaveLength(4)
            for (const [rang, attendus] of [
              ["PORT=3000", marque("API_KEY")],
              [marque("id_ed25519")],
              ["mon-projet-2026", "robot@mon-projet-2026.iam.gserviceaccount.com", marque("private_key")],
              ["appli-web-2026", marque("db-password")],
            ].entries())
              for (const attendu of attendus) expect(recus[rang]).toContain(attendu)
          }),
        { config },
      ),
    60_000,
  )
})
