// kua : les fichiers de secrets que l'agent reconnaît, chacun lu dans son format. Coutures : `lire` et la liste (purs), un
// projet ouvert (`SecretsDuProjet`), puis le vrai service de conversation et un faux modèle, dont les demandes sont regardées
// en entier. Les fausses clés sont fabriquées par morceaux, pour qu'aucune n'ait dans ce fichier la forme d'une vraie.
import { afterAll, afterEach, describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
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
import { ouvrirLaPorte, SecretsDuProjet } from "@/kua/secrets-projet"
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

/** Comme Go, donc Terraform et kubectl, écrit un JSON. */
const enGo = (contenu: object, indent = 2) =>
  JSON.stringify(contenu, null, indent).replace(/[&<>]/g, (signe) => `\\u00${signe.charCodeAt(0).toString(16)}`)
/** Les chiffres hexadécimaux en majuscules, comme .NET. */
const enMajuscules = (json: string) => json.replace(/\\u00(3[ce])/g, (_, code: string) => `\\u00${code.toUpperCase()}`)
/** Comme PHP. */
const enPhp = (contenu: object) => JSON.stringify(contenu).replaceAll("/", "\\/")

/** Le milieu d'une fausse valeur, propre à chaque endroit où elle est posée : ce qu'une fuite montrerait, quelle qu'en soit l'écriture. */
const coeur = (place: string) => createHash("sha256").update(place).digest("hex").slice(0, 24)
const SIGNES = "&<a>9"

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

  test("un JSON écrit `&`, `<`, `>` et `/` de plusieurs façons : la valeur y est masquée sous chacune", () => {
    const valeur = `${CLE}&<a>/${AUTRE}`
    const contenu = { client_secret: valeur }
    const masque = new Masque()
    masque.ajouter("credentials.json", lire("credentials.json", enGo(contenu)))
    const dit = JSON.stringify({ client_secret: marque("client_secret") })
    for (const ecrit of [enGo(contenu, 0), enMajuscules(enGo(contenu, 0)), enPhp(contenu), enGo(contenu, 0).replaceAll("/", "\\/")])
      expect(masque.masquer(ecrit)).toBe(dit)
    expect(masque.masquer(valeur)).toBe(marque("client_secret"))
    // Un JSON rangé dans une chaîne d'un autre : ses signes y sont protégés deux fois.
    expect(masque.masquer(enGo({ a: enGo(contenu, 0) }, 0))).toBe(JSON.stringify({ a: dit }))
  })

  test("un JSON rangé dans une chaîne se lit, sur un seul niveau ; ce qui n'en est pas est jugé comme une valeur", () => {
    const etat = (attributes: object) => JSON.stringify({ resources: [{ instances: [{ attributes }] }] })
    const dedans = JSON.stringify({ password: COURT, valeur: AUTRE.slice(0, 9), port: 5432 })
    expect(textes("terraform.tfstate", etat({ secret_string: dedans }))).toEqual([COURT, AUTRE.slice(0, 9)])
    expect(lire("terraform.tfstate", etat({ secret_string: dedans })).map(({ nom }) => nom)).toEqual(["password", "secret_string"])
    // Une machine ou un utilisateur y restent lisibles : l'agent en a besoin, et leur nom dit qu'ils ne sont pas le secret.
    const lisibles = { host: "db-prod-1.example.com", username: "equipe2026", dbname: "appli2026" }
    expect(textes("terraform.tfstate", etat({ secret_string: JSON.stringify({ ...lisibles, password: COURT }) }))).toEqual([COURT])
    // Sous un nom qui ne dit rien, il faut toujours un nom parlant dedans.
    expect(textes("terraform.tfstate", etat({ contenu: dedans }))).toEqual([COURT])
    for (const debut of ["[", "{"]) expect(textes("secrets.json", JSON.stringify({ password: debut + COURT }))).toEqual([debut + COURT])
    // Au-delà d'un niveau, le texte n'est plus ouvert : il est jugé d'un bloc.
    const profond = JSON.stringify({ password: JSON.stringify({ a: COURT }) })
    expect(textes("secrets.json", JSON.stringify({ a: profond }))).toEqual([JSON.stringify({ a: COURT })])
  })

  test("une sortie Terraform confidentielle : l'adresse entière, ou ce que range jsonencode", () => {
    const adresse = "https://crochets.example.com/services/equipe"
    const base = `postgres://appli:${COURT}@db1.example.com:5432/appli`
    const outputs = {
      crochet: { value: adresse, sensitive: true },
      base: { value: base, sensitive: true },
      reglages: { value: JSON.stringify({ rechange: CLE }), sensitive: true },
      site: { value: "https://www.example.com/equipe" },
    }
    expect(textes("terraform.tfstate", JSON.stringify({ outputs }))).toEqual([adresse, base, COURT, CLE])
  })

  test("le mot de passe tiré par Terraform est masqué ; le `result` d'une autre ressource, non", () => {
    const ressource = (type: string, result: string) => ({ mode: "managed", type, instances: [{ attributes: { length: 16, result } }] })
    const etat = { resources: [ressource("random_password", `{${COURT}&<`), ressource("random_pet", "equipe-2026-marmotte7x9y")] }
    expect(textes("terraform.tfstate", enGo(etat))).toEqual([`{${COURT}&<`])
  })

  test("un gros YAML, ou un YAML hostile de la taille maximale : lu ligne à ligne, sans lever", () => {
    const yaml = `liste:\n  - "${CLE}"\ncomptes:\n  - password: ${COURT}\n`
    expect(textes("secrets.yml", yaml).sort()).toEqual([CLE, COURT].sort())
    // Une valeur seule dans une liste n'est vue que par la lecture de l'arbre : son absence dit laquelle a servi.
    expect(textes("secrets.yml", `${yaml}${"# suite\n".repeat(5_000)}`)).toEqual([COURT])
    const taille = 256 * 1024 - yaml.length
    for (const motif of ["[", "{", "- ", "? ", "a: [\n", "\"\\\"", "&a [*a, ", "!<", "a: 'b\n", ": "])
      expect([motif, textes("secrets.yml", yaml + motif.repeat(taille / motif.length))]).toEqual([motif, [COURT]])
    // Assez petit pour l'arbre, trop imbriqué pour lui : la lecture ligne à ligne reste.
    expect(textes("secrets.yml", yaml + "[".repeat(30_000))).toContain(COURT)
  })

  test("des blancs ou des « # » à perte de vue, puis un retour chariot : la ligne suivante est lue, sans attendre", () => {
    // Mesuré : 46 s quand l'expression se rejoue depuis chaque blanc, 1 ms sinon. La limite est loin des deux.
    const depart = performance.now()
    const suite = `\rz\nAPI_KEY=${CLE}\n`
    for (const debut of [`a: ${" ".repeat(128 * 1024)}`, `a=x${" #".repeat(64 * 1024)}`, `a: ${" ".repeat(128 * 1024)}\u2028`])
      expect(textes("secrets.yml", debut + suite)).toEqual([CLE])
    expect(performance.now() - depart).toBeLessThan(5_000)
  })

  test("une clé privée rangée dans un JSON ne cache pas ses voisines", () => {
    const lot = { webhook_secret: COURT, private_key: bloc("ESSAI"), app_id: 123456 }
    const etat = { resources: [{ instances: [{ attributes: { secret_string: JSON.stringify(lot) } }] }] }
    const attendues = [COURT, ...LIGNES].sort()
    expect(textes("terraform.tfstate", JSON.stringify(etat)).sort()).toEqual(attendues)
    for (const ecrit of [JSON.stringify(lot), `'${JSON.stringify(lot)}'`, JSON.stringify(lot).slice(0, -1)])
      expect([ecrit, textes(".env", `CREDS=${ecrit}\n`).sort()]).toEqual([ecrit, attendues])
  })

  test("une valeur pleine de signes ne se garde pas sous toutes ses écritures : un fichier hostile en ferait des millions", () => {
    const masque = new Masque()
    masque.ajouter(".env", [{ nom: "API_KEY", texte: `${CLE}&<a>/${AUTRE}` }])
    expect(masque["valeurs"].size).toBe(1)
    masque.ajouter(".env", [{ nom: "API_KEY", texte: `${AUTRE}"\\&<a>/${CLE}` }])
    expect(masque["valeurs"].size).toBeLessThanOrEqual(4)
  })

  test("coupée n'importe où, sous n'importe quelle écriture : aucun morceau d'au moins huit caractères ne reste", () => {
    const valeur = `${CLE}&${AUTRE}\\<é${TROISIEME}>\\`
    const masque = new Masque()
    masque.ajouter(".env", [{ nom: "API_KEY", texte: valeur }])
    const morceaux = [CLE, AUTRE, TROISIEME].flatMap((un) => Array.from({ length: un.length - 7 }, (_, ici) => un.slice(ici, ici + 8)))
    const codeLesAccents = (json: string) => json.replaceAll("é", "\\u00e9")
    const simples = [JSON.stringify(valeur), enGo([valeur], 0), enMajuscules(enGo([valeur], 0)), enPhp([valeur])]
    const ecrites = [valeur, ...simples, ...simples.map(codeLesAccents), ...simples.map((une) => JSON.stringify(une)), enGo([enGo([valeur], 0)], 0)]
    const fuites = new Set<string>()
    const regarder = (texte: string) => {
      const reste = masque.masquer(texte)
      if (morceaux.some((un) => reste.includes(un))) fuites.add(`${texte} -> ${reste}`)
    }
    for (const ecrite of ecrites)
      for (let ici = 0; ici <= ecrite.length; ici++) {
        for (const fin of ["", "\n", "...", "\n…"]) regarder(`x: ${ecrite.slice(0, ici)}${fin}`)
        // Le rappel de git, coupé sans le dire.
        regarder(`@@ -4,3 +4,3 @@ x: ${ecrite.slice(0, ici)}\n suite\n`)
        for (const debut of ["", "...", "…\n"]) regarder(`${debut}${ecrite.slice(ici)}, fin`)
      }
    expect([...fuites]).toEqual([])
  })

  test("une valeur protégée autrement encore, ou trois fois : masquée, et rien autour ne bouge", () => {
    const valeur = `${CLE}é&"${AUTRE}`
    const masque = new Masque()
    masque.ajouter(".env", [{ nom: "API_KEY", texte: valeur }])
    const python = JSON.stringify(valeur).replace("é", "\\u00e9")
    const autour = (dedans: string) => `C:\\neuf\\tout ${dedans} \\ fin\\n`
    expect(masque.masquer(autour(python))).toBe(autour(`"${marque("API_KEY")}"`))
    const trois = JSON.stringify(JSON.stringify(python))
    expect(masque.masquer(trois)).toBe(trois.replace(/kq7.*Kf/, marque("API_KEY")))
    // Une valeur qui porte elle-même une barre, telle quelle puis dans un JSON.
    const barre = `${CLE}\\n${AUTRE}\\`
    masque.ajouter(".env", [{ nom: "AUTRE_KEY", texte: barre }])
    expect(masque.masquer(`x=${barre}`)).toBe(`x=${marque("AUTRE_KEY")}`)
    expect(masque.masquer(JSON.stringify({ x: barre }))).toBe(JSON.stringify({ x: marque("AUTRE_KEY") }))
  })

  it.live(
    "chaque sorte de fichier, telle que l'outil `read` la rend : aucune forme de la valeur, et les identifiants ordinaires",
    () =>
      provideTmpdirServer(
        ({ dir }) =>
          Effect.gen(function* () {
            const coeurs: string[] = []
            const nue = (place: string) => {
              coeurs.push(coeur(place))
              return `Kx${coeur(place)}`
            }
            const signee = (place: string) => nue(place) + SIGNES
            const cle = (place: string) => bloc("ESSAI", [nue(`${place} 1`), nue(`${place} 2`)])
            const etat = {
              version: 4,
              outputs: {
                acces: { value: signee("sortie"), type: "string", sensitive: true },
                adresse: { value: `https://a.example.com/${signee("adresse")}`, sensitive: true },
                reglages: { value: enGo({ rechange: signee("jsonencode") }, 0), sensitive: true },
                image: { value: AMI, type: "string" },
              },
              resources: [
                { type: "random_password", instances: [{ attributes: { result: signee("tire") } }] },
                {
                  type: "aws_secretsmanager_secret_version",
                  instances: [{ index_key: "eu-west-1a", attributes: { arn: ARN, secret_string: enGo({ password: signee("coffre") }, 0) } }],
                },
                { type: "aws_db_instance", instances: [{ attributes: { vpc_id: VPC, password: signee("base") } }] },
              ],
            }
            const compte = (place: string) => ({ project_id: "mon-projet-2026", private_key: cle(place), client_secret: signee(place) })
            // Une ligne par sorte : le fichier, son texte brut, ce qui doit y rester lisible.
            const lignes: readonly (readonly [string, string, ...string[]])[] = [
              [".env", `API_KEY=${signee(".env")}\nPORT=3000\n`, "PORT=3000"],
              ["prod.env", `API_KEY="${signee("prod.env")}"\nPORT=3000\n`, "PORT=3000"],
              [".dev.vars", `API_KEY=${signee(".dev.vars")}\nMODE=dev\n`, "MODE=dev"],
              ["serveur.pem", cle("pem"), "BEGIN ESSAI"],
              ["serveur.key.old", `${nue("key")}\n`],
              ["AuthKey_2X.p8", cle("p8"), "BEGIN ESSAI"],
              ["id_ed25519", cle("ssh"), "BEGIN ESSAI"],
              ["poste.ppk", `Comment: poste-2026\nPrivate-Lines: 1\n${nue("ppk")}\nPrivate-MAC: 00\n`, "poste-2026"],
              [".npmrc", `registry=https://registry.npmjs.org/\n//registry.npmjs.org/:_authToken=${signee("npm")}\n`, "registry="],
              [".netrc", `machine api.example.com login equipe2026 password ${signee("netrc")}\n`, "equipe2026"],
              [".pgpass", `db1.example.com:5432:appli:equipe2026:${signee("pgpass")}\n`, "db1.example.com:5432:appli:equipe2026"],
              [".git-credentials", `https://equipe:${nue("git")}%26@git.example.com\n`, "@git.example.com"],
              [".htpasswd", `equipe2026:$apr1$${nue("htpasswd")}\n`, "equipe2026:"],
              ["service.token", `${signee("token")}\n`],
              ["app.secret", `APP_SECRET=${signee("secret")}\n`, "APP_SECRET="],
              ["credentials", `[default]\naws_secret_access_key = ${nue("aws")}/${SIGNES}\nregion = eu-west-3\n`, "eu-west-3"],
              [".pypirc", `[pypi]\nusername = __token__\npassword = ${signee("pypi")}\n`, "__token__"],
              ["secrets.toml", `titre = "Appli 2026"\nbase = { password = "${signee("toml")}" }\ncles = ["${signee("toml liste")}"]\n`, "Appli 2026"],
              ["secret.yaml", `metadata:\n  name: appli-web-2026\ndata:\n  mot: ${signee("yaml")}\n  liste:\n    - ${enGo([signee("yaml cite")], 0).slice(1, -1)}\n`, "appli-web-2026"],
              ["prod.tfvars", `ami = "${AMI}"\nrole = "${ARN}"\ndb_password = "${signee("tfvars")}"\ncle = <<EOT\n${cle("tfvars cle")}\nEOT\n`, AMI, ARN],
              ["terraform.tfstate", enGo(etat), AMI, VPC, ARN, "eu-west-1a"],
              ["majuscules/terraform.tfstate.backup", enMajuscules(enGo({ outputs: { acces: { value: signee("majuscules"), sensitive: true } } })), "outputs"],
              ["serviceAccountKey.json", enGo(compte("compte")), "mon-projet-2026"],
              ["client_secret_1.json", enMajuscules(enGo(compte("client"))), "mon-projet-2026"],
              ["credentials.json", enPhp({ project_id: "mon-projet-2026", api_key: `${nue("php")}/a/${SIGNES}` }), "mon-projet-2026"],
              ["auth.json", enGo({ aide: "Il faut 8 caractères", accessToken: signee("auth"), username: "equipe2026" }), "8 caractères", "equipe2026"],
            ]
            for (const [fichier, texte] of lignes) poser(dir, { [fichier]: texte })
            const porte = yield* ouvrirLaPorte("message-de-la-table")
            for (const [fichier, texte, ...gardes] of lignes) {
              const rendu = yield* porte.finir("read", fichier, texte)
              expect([fichier, coeurs.filter((un) => rendu.includes(un))]).toEqual([fichier, []])
              expect([fichier, gardes.filter((un) => !rendu.includes(un))]).toEqual([fichier, []])
              expect([fichier, rendu.includes("masquée par Kua]")]).toEqual([fichier, true])
            }
            porte.fermer()
          }),
        { config },
      ),
    60_000,
  )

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
