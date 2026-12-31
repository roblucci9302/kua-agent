// kua_change: les clés écrites dans un fichier ordinaire, avant l'envoi de la complétion (src/kua/completion-cles.ts), sans moteur ;
// et la porte par où viennent les valeurs des fichiers de secrets (`SecretsDuProjet.pourLaFrappe`), sur un vrai dossier. Par la
// route, jusqu'à la fausse IA : completion-moteur.test.ts. Les fausses clés sont fabriquées par morceaux.
import { afterEach, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { DEBUT_MAX, FIN_MAX } from "@/kua/completion"
import { montreLaMarque, sansLesCles, zonesParLaForme } from "@/kua/completion-cles"
import { SecretsDuProjet } from "@/kua/secrets-projet"

const HASARD = ["kq7Zt2Xw", "9LmP4sVb", "R3nY"].join("")
const CLE = "sk" + "-" + HASARD
/** Choisi par quelqu'un : un mot et un chiffre. */
const PASSE = ["motdepasse", "9"].join("")
const TIRETS = "-".repeat(5)
const ENTETE = `${TIRETS}BEGIN PRIV${"ATE KEY"}${TIRETS}`
const PIED = `${TIRETS}END PRIV${"ATE KEY"}${TIRETS}`
const LIGNE = ["MIIEvQIBADANBgkq", "hkiG9w0BAQEFAASC"].join("").repeat(2)

const rien = () => []
/** `|` marque le curseur. */
const partir = (marque: string, connues: Parameters<typeof sansLesCles>[1] = rien) => {
  const rang = marque.indexOf("|")
  const montre = sansLesCles({ debut: marque.slice(0, rang), fin: marque.slice(rang + 1) }, connues)
  return montre && `${montre.debut}|${montre.fin}`
}
const vues = (texte: string) => zonesParLaForme(texte).map(({ de, a }) => texte.slice(de, a))

describe("kua completion cles", () => {
  test("un début connu est une clé, où qu'il soit ; pas des mots qui commencent pareil", () => {
    for (const [avant, apres] of [["x = ", ""], ['fetch("', '")'], ["KEY=a\\n", ""], ["?k=%20", "&b=1"], ["# ", " à retirer"]])
      expect(vues(`${avant}${CLE}${apres}`)).toEqual([CLE])
    for (const cle of ["AKIA" + "IOSFODNN7ZORGLUB", "ghp" + "_" + HASARD, "eyJ" + HASARD + "." + HASARD]) expect(vues(`"${cle}"`)).toEqual([cle])
    const mots = ["process.env.npm_package_version", "sk-fading-circle", "sk-fadingCircleDots", "ASIA_PACIFIC_REGION", `task-${HASARD}`]
    for (const mot of mots) expect([mot, vues(mot)]).toEqual([mot, []])
  })

  test("entre guillemets, un nom parlant dit le secret, dans chaque langage", () => {
    const formes = [
      `apiKey: '${HASARD}'`,
      `const apiKey: string = "${HASARD}"`,
      `"api_key": "${HASARD}"`,
      `{\\"apiKey\\":\\"${HASARD}\\"}`,
      `token := \`${HASARD}\``,
      `'password' => '${HASARD}'`,
      `process.env.ZORGLUB_KEY ?? "${HASARD}"`,
      `config["secret"] = b"${HASARD}"`,
      `Authorization: "Bearer ${HASARD}"`,
      `password="${HASARD}`,
    ]
    for (const forme of formes) expect([forme, vues(forme)]).toEqual([forme, [HASARD]])
    const passe = ["hunter", "22"].join("")
    expect(vues(`password = "${passe}"; b = "${passe}"`)).toEqual([passe])
    expect(vues(`password = "ab\\"${passe}"`)).toEqual([`ab\\"${passe}`])
  })

  /** `§` tient la place de la valeur : masquée, et tout le reste intact. */
  const masquee = (modele: string, valeur: string) => {
    const parti = sansLesCles({ debut: `${modele.replaceAll("§", valeur)}\n`, fin: "" }, rien)
    return parti?.debut.replace(/\[valeur de [^\]]+ masquée par Kua\]/g, "§")
  }
  const toutMasque = (modeles: readonly string[], valeurs: readonly string[]) => {
    for (const modele of modeles)
      for (const valeur of valeurs) expect(masquee(modele, valeur)).toBe(`${modele}\n`)
  }

  test("un mot suivi de « : » avant le nom ne cache rien : la ligne du dessus, une condition, un autre nom", () => {
    const formes = [
      'class Config:\n    password = "§"',
      "else:\n    password = '§'",
      'try:\n  password = "§"',
      'if debug: password = "§"',
      'case PROD: password = "§"',
      'const { key: password = "§" } = options',
    ]
    toutMasque(formes, [HASARD, PASSE])
    toutMasque(['class Config:\n    api_key = "§"', 'const { key: apiKey = "§" } = options'], [HASARD])
  })

  test("sans guillemets : docker-compose, INI, Dockerfile, shell, commentaire", () => {
    const formes = [
      "    environment:\n      POSTGRES_PASSWORD: §\n      POSTGRES_USER: moi",
      "      - POSTGRES_PASSWORD=§\n      - TZ=UTC",
      "[base]\npassword = §\nport = 5432",
      "spring.datasource.password=§\nspring.datasource.driver=pg",
      "ENV DB_PASSWORD §",
      "ENV DB_PASSWORD=§ PORT=3000",
      "export DB_PASSWORD=§;",
      "outil --password=§ --port=3000",
      "outil --password § --port 3000",
      "curl -u admin:§ http://hote.example.com/a",
      "# password: § à changer",
      "{ password: §, port: 3000 }",
      "password: §\r\nport: 3000",
    ]
    toutMasque(formes, [HASARD, PASSE])
    toutMasque(["API_KEY: § # à changer", "// api key: §", "export API_TOKEN=§", "ENV API_KEY §"], [HASARD, `${HASARD}==`])
    // La valeur d'une variable de configuration est du texte, même faite de mots.
    toutMasque(["DB_PASSWORD=§", "DB_PASSWORD: §"], [["Mon", "Chien", "2024"].join(""), ["ab:cd", "9ef;gh"].join("")])
  })

  test("entre guillemets sans être collée au nom : en-tête, chaîne de connexion, appel, balise, bloc", () => {
    const formes = [
      '"Server=hote;User Id=sa;Password=§;Database=base"',
      "define('DB_PASSWORD', '§')",
      'os.getenv("DB_PASSWORD", "§")',
      'client.setPassword("§")',
      "<password>§</password>",
      '<add key="DbPassword" value="§"/>',
      "- name: DB_PASSWORD\n  value: §",
      '- name: DB_PASSWORD\n  value: "§"',
      '{"name":"DB_PASSWORD","value":"§"}',
      'variable "db_password" { default = "§" }',
      'variable "db_password" {\n  type    = string\n  default = "§"\n}',
      "CREATE USER moi WITH PASSWORD '§';",
    ]
    toutMasque(formes, [HASARD, PASSE])
    const jetons = ['h = "Authorization: Bearer §"', "curl -H 'X-Api-Key: §' hote", 'os.getenv("API_KEY", "§")', '<add key="ApiKey" value="§"/>']
    toutMasque(jetons, [HASARD])
  })

  test("une ligne coupée par un formateur se poursuit : la valeur attendue est masquée sous son nom", () => {
    const formes = [
      'export const STRIPE_WEBHOOK_SECRET =\n  "§"',
      'const options = {\n  clientSecret:\n    "§",\n}',
      'const cle =\n  process.env.DB_PASSWORD ||\n  "§"',
      'const cle = process.env.DB_PASSWORD\n  ?? "§"',
      'private static final String DB_PASSWORD =\n        "§";',
      'password:\r\n  "§"',
      'password =\n\n  "§"',
      'define(\n  "DB_PASSWORD",\n  "§",\n)',
      'client.setPassword(\n  "§",\n)',
      "password: >-\n  §\nport: 3000",
      "password: |\n  §",
      "outil --password \\\n  § \\\n  --port 3000",
      "curl \\\n  -u admin:§ \\\n  hote",
    ]
    toutMasque(formes, [HASARD, PASSE])
    const code = [
      `const { password,\n  id = "550e8400-e29b-41d4-a716-446655440000" } = options`,
      "lire(token,\n  rang1234suivant5,\n  versionDuFichier2)",
      'token =\n  randomBytes(32).toString("base64url")',
      "password:\n  minLength: 8\n  modele: soleil12345",
    ]
    for (const texte of code) expect([texte, vues(texte)]).toEqual([texte, []])
  })

  test("d'un gabarit, la valeur par défaut est une valeur ; le nom de la variable reste", () => {
    const formes = [
      "DB_PASSWORD=${DB_PASSWORD:-§}",
      "spring.datasource.password=${DB_PASSWORD:§}",
      "password: ${PGPASS:-§}",
      'password: "${PGPASS:-§}"',
      "export DB_PASSWORD=${DB_PASSWORD:=§}",
      "url: ${DB_PASSWORD-§}/base",
      '@Value("${db.password:§}")',
    ]
    toutMasque(formes, [HASARD, PASSE])
    toutMasque(['@Value("${api.key:§}")', "API_KEY=${API_KEY:-§}"], [HASARD])
    for (const texte of ["DB_PASSWORD=${DB_PASSWORD1:-${AUTRE_VARIABLE1}}", "PORT=${PORT:-localhost1234}", "password: `${total1-compte2}`"])
      expect([texte, vues(texte)]).toEqual([texte, []])
  })

  test("la valeur d'un bloc se cherche jusqu'à sa fin, pas au-delà", () => {
    const formes = [
      'variable "db_password" {\n  description = "la base"\n  type        = string\n  sensitive   = true\n  nullable    = false\n  default     = "§"\n}',
      'variable "db_password" {\n  type = string\n  validation {\n    condition = true\n  }\n\n  default = "§"\n}',
      '- name: DB_PASSWORD\n  # à changer\n  # avant de livrer\n  # ou jamais\n  value: "§"',
      '{\n  "name": "DB_PASSWORD",\n  "type": "string",\n  "value": "§"\n}',
    ]
    toutMasque(formes, [HASARD, PASSE])
    const apres = [
      `variable "db_password" {\n  type = string\n}\nvariable "image" {\n  default = "${HASARD}"\n}`,
      `- name: DB_PASSWORD\n  valueFrom: ailleurs\n- name: IMAGE\n  value: "${HASARD}"`,
    ]
    for (const texte of apres) expect([texte, vues(texte)]).toEqual([texte, []])
  })

  test("le code qui suit un nom parlant reste entier : appels, propriétés, types, chemins, versions, nombres", () => {
    const code = [
      "token = sha256Hash(x)",
      "password = base64Decode",
      "password: string",
      "token = secret2",
      "const t = token.v1.value",
      "password = await bcrypt2.hash(motDePasse1)",
      "apiKey: process.env.API_KEY2,",
      "password: ${DB_PASSWORD1}",
      "API_KEY=$AUTRE_CLE1",
      "key: Uint8Array",
      "token = tokens[index1]",
      "secret: ./certs/v2/cle1.txt",
      "PASSWORD_FILE=/run/secrets/db1",
      "token version: 1.24.3-beta1",
      "max_tokens: 1048576000",
      "secret = 0x1f2e3d4c5b",
      "SECRET, expire: 2026-12-24T00:00:00.000Z",
      "tokenColor: #a1b2c3ff",
      `uses: actions/create-github-app-token@${"fee1f7d6".repeat(5)}`,
      "prompt.auth.busy=Connexion v2encours",
      'token = randomBytes(32).toString("base64url")',
      "t: (key: UiI18nKey, params: UiI18nParams)",
      "Set your API key, then use claude-sonnet-4-5-20250929",
      "class Token2Reader extends Secret1Base {",
      "import { token } from './v2/jeton1.ts'",
      'const headers = { authorization: `Basic ${Buffer.from(`moi:${password}`).toString("base64")}` }',
    ]
    for (const texte of code) expect([texte, vues(texte)]).toEqual([texte, []])
  })

  test("un nom ordinaire, une phrase, un libellé ou une variable ne sont pas des secrets", () => {
    const ordinaires = [
      `<li key="row-item-1">`,
      `key="${HASARD}"`,
      `id = "550e8400-e29b-41d4-a716-446655440000"`,
      `empreinte = "${"a1b2c3d4".repeat(5)}"`,
      `password: "Il faut 8 signes et 1 chiffre"`,
      `token: "panel-generation-1"`,
      `cacheKey = "liste-des-prix-2026"`,
      "password = `${passe1}`",
      `tokenUrl = "https://hote2.example.com/v1/jeton"`,
    ]
    for (const texte of ordinaires) expect([texte, vues(texte)]).toEqual([texte, []])
  })

  test("d'une adresse, seul le mot de passe est retiré", () => {
    expect(partir(`db = "postgres://moi:${PASSE}@hote:5432/base"\n|`)).toBe(
      'db = "postgres://moi:[valeur de un secret masquée par Kua]@hote:5432/base"\n|',
    )
    for (const texte of ["http://localhost:3000/@vite/client", "https://${moi}:${passe1}@hote", "https://hote.example.com/a1b2"])
      expect([texte, vues(texte)]).toEqual([texte, []])
  })

  test("d'une adresse sans son arobase : le curseur au bout, rien ne part ; plus loin, le mot de passe est masqué", () => {
    for (const texte of [`"postgres://moi:${PASSE}|"`, `redis://:${PASSE}|`, '"postgres://moi:motd|"', '"mysql://moi:${n}abc|"'])
      expect([texte, partir(texte)]).toEqual([texte, undefined])
    expect(partir(`"postgres://moi:${PASSE}"\n|`)).toBe('"postgres://moi:[valeur de un secret masquée par Kua]"\n|')
    for (const texte of ['"http://localhost:3000|"', '"http://localhost:|"', "`http://${hote}:${port1234}|`", "http://[::1]:80|", "x ? a : b|"])
      expect(partir(texte)).toBe(texte)
    // La ponctuation de la phrase qui cite l'adresse, ou une variable, ne fait pas d'un port un mot de passe.
    for (const suite of ["3000)", "3000,", "3000.", "3000).", "$PORT", "$port", "{port}"])
      expect(partir(`(http://localhost:${suite}|`)).toBe(`(http://localhost:${suite}|`)
  })

  test("d'autres débuts connus, pour la frappe seule", () => {
    for (const debut of ["GOCSPX-", "gsk_", "xai-", "xapp-", "sb_secret_", "dop_v1_"]) {
      expect(vues(`f("${debut}${HASARD}")`)).toEqual([debut + HASARD])
      expect([debut, partir(`a = "${debut}|"`)]).toEqual([debut, undefined])
    }
    expect(vues('model: "xai-grok-code-fast"')).toEqual([])
  })

  test("un bloc de clé privée : entier, écrit dans une chaîne, sans en-tête, sans fin", () => {
    const corps = `${LIGNE}\n${LIGNE}\nab12`
    const blocs = [`${ENTETE}\n${corps}\n${PIED}`, `${ENTETE}\\n${LIGNE}\\nabcd=\\n${PIED}`, `${ENTETE}${LIGNE}${PIED}`, `${corps}\n${PIED}`]
    blocs.push(`${ENTETE}\n${corps}`, `${ENTETE}" +\n  "${LIGNE}" +\n  "abc=" +\n  "${PIED}`)
    for (const bloc of blocs) expect(vues(bloc)).toEqual([bloc])
    expect(vues(`f(1)\n${corps}\n${PIED}\ng(2)`)).toEqual([`${corps}\n${PIED}`])
  })

  test("un en-tête jamais fermé n'avale pas le code qui suit ; deux constantes ne font pas un bloc", () => {
    expect(partir(`k = \`${ENTETE}\n${LIGNE}\n${LIGNE}\nreturn calculer(1)\n|`)).toBe(
      "k = `[valeur de un secret masquée par Kua]\nreturn calculer(1)\n|",
    )
    for (const texte of [`const A = "${ENTETE}"\nconst B = "${PIED}"`, `["${ENTETE}", "${PIED}"]`, `${ENTETE}\n\${corps}\n${PIED}`])
      expect(vues(texte)).toEqual([])
    const publique = `${TIRETS}BEGIN PUBLIC KEY${TIRETS}\n${LIGNE}\n${TIRETS}END PUBLIC KEY${TIRETS}`
    expect(vues(publique)).toEqual([])
  })

  test("le curseur dans une clé, juste après, ou collé à un début même court : rien ne part ; juste avant, si", () => {
    const muets = [`a = "${CLE.slice(0, 9)}|${CLE.slice(9)}"`, `a = "${CLE}|"`, 'a = "sk' + '-|"', 'a = "ghp' + '_ab|"', `password = "${HASARD}|`]
    for (const texte of muets) expect([texte, partir(texte)]).toEqual([texte, undefined])
    expect(partir(`a = "|${CLE}"`)).toBe('a = "|[valeur de un secret masquée par Kua]"')
    expect(partir(`a = "${CLE}"|`)).toBe('a = "[valeur de un secret masquée par Kua]"|')
    expect(partir("tas" + "k-|")).toBe("tas" + "k-|")
  })

  test("à cheval sur un bord de la fenêtre, une clé est masquée en entier", () => {
    for (const dedans of [1, 5, CLE.length - 1]) {
      const debut = `${CLE}\n${"a".repeat(DEBUT_MAX - dedans - 1)}`
      const fin = `${"b".repeat(FIN_MAX - dedans - 1)}\n${CLE}`
      const montre = sansLesCles({ debut, fin }, rien)
      expect(montre?.debut).toBe(`[valeur de un secret masquée par Kua]\n${debut.slice(CLE.length + 1)}`)
      expect(montre?.fin).toBe(`${fin.slice(0, -CLE.length)}[valeur de un secret masquée par Kua]`)
    }
  })

  test("la fenêtre se choisit sur le texte d'origine : une clé masquée ne la déplace pas", () => {
    // Plus longue que sa marque : retirée d'abord, elle ferait entrer ce qui est trop loin.
    const longue = CLE + HASARD.repeat(3)
    const debut = `LOIN\n${"a".repeat(DEBUT_MAX - longue.length - 1)}\n${longue}`
    const montre = sansLesCles({ debut: `${debut}\n`, fin: "" }, rien)
    expect(montre?.debut).not.toContain("LOIN")
    expect(montre?.debut).toStartWith("a")
  })

  test("la marque, même coupée, se reconnaît dans une réponse", () => {
    for (const texte of ["[valeur de apiK", "x = [valeur de a masquée par Kua]", "ret masquée par Kua]"]) expect(montreLaMarque(texte)).toBe(true)
    expect(montreLaMarque("valeurs.map((valeur) => valeur)")).toBe(false)
  })

  test("un très long texte, même fait pour cela, se lit en un temps qui suit sa longueur", () => {
    const duree = (lire: (texte: string) => unknown, texte: string) => {
      const depart = performance.now()
      lire(texte)
      return performance.now() - depart
    }
    /**
     * Combien de fois plus de temps pour le second texte ; sous 10 ms, la mesure ne dit rien. Le passage le plus court est le
     * vrai coût : une pause de la machine n'en ajoute qu'aux autres. Deux passages, et jusqu'à huit tant que le plafond
     * est atteint : une lecture qui se rejoue l'atteint à tous les passages.
     */
    const croissance = (lire: (texte: string) => unknown, court: string, long: string, plafond: number) => {
      let [petit, grand] = [Infinity, Infinity]
      const rapport = () => grand / Math.max(10, petit)
      for (let passage = 0; passage < 8 && (passage < 2 || rapport() >= plafond); passage++) {
        petit = Math.min(petit, duree(lire, court))
        grand = Math.min(grand, duree(lire, long))
      }
      return rapport()
    }
    // Quatre fois plus long : quatre fois plus de temps ; seize, si la lecture se rejouait.
    const PLAFOND = 8
    const COURT = 15_000
    const motifs = ["a", 'a="', "password='a1", `password=\\"`, "sk-", "a://b:c@", "a://b:", ";a", `${ENTETE}\n`, `${PIED}\n`, " "]
    motifs.push(`${LIGNE}\n${PIED}`, `${ENTETE}\n${LIGNE}\n`, "a:a a ", "\\", "\n", "password=`${", "http://x?", "%20sk-")
    motifs.push("password a1b2c3d4 ", "token ", "password=`a\n", `password "'\``, "x=1;", "password=a1b2c3d4&", "password;", "a.", ";", "password =\n", "password,\n", "${a:-b}", " password\n")
    motifs.push("password\n value: a1b2c3d4\n", "password (", "[({,", "api key ", "aA1", "a://a:a", `\\\\\\"'`, "&k=a1b2c3d4")
    for (const motif of motifs)
      for (const [avant, apres] of [["", ""], ["password=", "!"], ["a://b?", " "]]) {
        const texte = (long: number) => avant + motif.repeat(Math.ceil(long / motif.length)) + apres
        expect([avant + motif, croissance(zonesParLaForme, texte(COURT), texte(COURT * 4), PLAFOND) < PLAFOND]).toEqual([avant + motif, true])
      }
    // Une adresse est bornée : le même nombre de signes, en adresses courtes ou longues, doit coûter autant.
    for (const parametre of [() => "&token=a1b2c3d4", (rang: number) => `&token=a1b2c3d4${1000 + rang}`]) {
      const adresses = (combien: number) => {
        const une = `a://b?${Array.from({ length: combien }, (_, rang) => parametre(rang)).join("")} `
        return une.repeat(Math.ceil(100_000 / une.length))
      }
      expect(croissance(zonesParLaForme, adresses(10), adresses(100), 4)).toBeLessThan(4)
    }
    // La mesure sait dire non.
    const auCarre = (texte: string) => {
      let somme = 0
      for (let ici = 0; ici < texte.length; ici += 10) for (let la = 0; la < texte.length; la++) somme += texte.charCodeAt(la)
      return somme
    }
    expect(croissance(auCarre, "a".repeat(COURT), "a".repeat(COURT * 4), PLAFOND)).toBeGreaterThan(PLAFOND)
  }, 60_000)
})

const dossiers: string[] = []
afterEach(() => {
  for (const dossier of dossiers.splice(0)) rmSync(dossier, { recursive: true, force: true })
})

/** Un projet dont le fichier de secrets porte cette valeur, que rien d'autre ne trahit. */
function creerProjet() {
  const base = realpathSync(mkdtempSync(path.join(tmpdir(), "kua-cles-")))
  dossiers.push(base)
  const racine = path.join(base, "projet")
  mkdirSync(path.join(racine, "src"), { recursive: true })
  writeFileSync(path.join(racine, ".env"), `SESSION=${HASARD}\n`)
  return racine
}
/** Fini quand toute lecture déjà demandée l'est : elles se suivent. */
const laisserLire = (projet: SecretsDuProjet) => projet.regarder(false)
const CODE = `const a = "${HASARD}"\n`
const MASQUE = 'const a = "[valeur de SESSION masquée par Kua]"\n|'

describe("kua completion cles", () => {
  test("la première demande attend la fin du parcours et des lectures ; les valeurs du projet sont masquées dès elle", async () => {
    const projet = new SecretsDuProjet(creerProjet())
    const porte = await projet.pourLaFrappe()
    expect([projet.parcours, projet.lectures]).toEqual([1, 1])
    expect(partir(`${CODE}|`, porte)).toBe(MASQUE)
    expect(partir(`a = "${HASARD.slice(0, 12)}|"`, await projet.pourLaFrappe())).toBeUndefined()
  })

  test("pendant la frappe, les dossiers ne se parcourent pas à chaque fois ; un fichier connu, changé, se relit", async () => {
    const racine = creerProjet()
    const projet = new SecretsDuProjet(racine)
    await projet.pourLaFrappe()
    const neuve = [...HASARD].reverse().join("")
    writeFileSync(path.join(racine, ".env"), `SESSION=${neuve}\nAUTRE=1\n`)
    for (let fois = 0; fois < 5; fois++) {
      await projet.pourLaFrappe()
      await laisserLire(projet)
    }
    expect(partir(`a = "${neuve}"\n|`, await projet.pourLaFrappe())).not.toContain(neuve)
    expect(projet.parcours).toBe(1)
  })

  test("un parcours en échec : rien ne part, et la frappe suivante réessaie", async () => {
    const racine = creerProjet()
    const projet = new SecretsDuProjet(racine)
    const ailleurs = `${racine}-parti`
    renameSync(racine, ailleurs)
    for (let fois = 0; fois < 2; fois++) expect(await projet.pourLaFrappe()).toBeUndefined()
    expect(projet.parcours).toBe(2)
    renameSync(ailleurs, racine)
    expect(partir(`${CODE}|`, await projet.pourLaFrappe())).toBe(MASQUE)
    // Un parcours qui échoue plus tard referme la porte.
    renameSync(racine, ailleurs)
    await projet.regarder(true)
    expect(await projet.pourLaFrappe()).toBeUndefined()
  })

  test("un disque trop lent est un échec ; un projet trop grand sert avec ce qui est trouvé", async () => {
    const lent = new SecretsDuProjet(creerProjet(), { duree: 0 })
    for (let fois = 0; fois < 2; fois++) {
      expect(await lent.pourLaFrappe()).toBeUndefined()
      await laisserLire(lent)
    }
    const grand = new SecretsDuProjet(creerProjet(), { entrees: 0 })
    expect(partir(`${CODE}|`, await grand.pourLaFrappe())).toBe(MASQUE)
  })
})

describe("kua completion premiere", () => {
  test("deux demandes ensemble dans un projet qui s'ouvre : servies toutes les deux, par un seul parcours", async () => {
    const projet = new SecretsDuProjet(creerProjet())
    const portes = await Promise.all([projet.pourLaFrappe(), projet.pourLaFrappe()])
    expect(portes.map((porte) => partir(`${CODE}|`, porte))).toEqual([MASQUE, MASQUE])
    await laisserLire(projet)
    expect([projet.parcours, projet.lectures]).toEqual([1, 1])
  })

  test("un fichier dont la lecture ne finit pas : l'attente s'arrête et rien ne part ; lu enfin, la suite revient", async () => {
    const projet = new SecretsDuProjet(creerProjet(), { duree: 500 })
    const disque = Promise.withResolvers<void>()
    const atteint = Promise.withResolvers<void>()
    // Aucun système de fichiers ne se fige sur commande : la lecture d'un fichier est retenue ici.
    const relireUn: (chemin: string) => Promise<void> = Reflect.get(projet, "relireUn").bind(projet)
    Reflect.set(projet, "relireUn", async (chemin: string) => {
      atteint.resolve()
      await disque.promise
      await relireUn(chemin)
    })
    const porte = projet.pourLaFrappe()
    await atteint.promise
    expect(await porte).toBeUndefined()
    // La même lecture est encore en route : la demande suivante n'en lance pas une autre, et ne reste pas bloquée non plus.
    expect(await projet.pourLaFrappe()).toBeUndefined()
    expect([projet.parcours, projet.lectures]).toEqual([1, 0])
    disque.resolve()
    expect(partir(`${CODE}|`, await projet.pourLaFrappe())).toBe(MASQUE)
  })

  test("une fois le projet lu, la réponse n'attend pas une relecture, même si elle ne finit jamais", async () => {
    const projet = new SecretsDuProjet(creerProjet(), { duree: 60_000 })
    await projet.regarder()
    let relectures = 0
    projet.regarder = () => {
      relectures++
      return new Promise(() => {})
    }
    const tropTard = new Promise<string>((finir) => setImmediate(() => finir("a attendu")))
    const rendu = await Promise.race([projet.pourLaFrappe(), tropTard])
    expect(relectures).toBe(1)
    expect(typeof rendu === "function" ? partir(`${CODE}|`, rendu) : rendu).toBe(MASQUE)
  })
})

describe("kua completion mesure", () => {
  const DEPOT = path.resolve(import.meta.dir, "../../../..")
  /** Tout ce qui se tape dans un éditeur : code, réglages, textes, scripts, et les fichiers sans extension (`Dockerfile`). */
  const TEXTE =
    /\.(?:[cm]?[jt]sx?|jsonc?|ya?ml|toml|xml|properties|md|txt|html|css|sh|py|rs|nix|kts?|sql|scm|example)$|(?:^|\/)(?:Dockerfile[^/]*|[^/.]+)$/
  const ECARTES = [
    // Les essais et leurs données : ils portent de fausses clés exprès.
    /(?:^|\/)(?:tests?|e2e|essais|__tests__|androidTest|fixtures?|__snapshots__)\/|\.(?:test|spec)\./,
    // Écrits par un outil et jamais tapés : des empreintes par milliers.
    /(?:^|\/)(?:package-lock\.json|[^/]+\.lock(?:\.txt)?)$/,
  ]
  /** De vraies clés publiques, ou de fausses clés écrites comme des vraies : les masquer est juste. Fichier, puis nom. */
  const JUSTES = [
    // Les clés publiques de Kilo, mesure d'audience et recherche dans sa documentation ; Kua ne s'en sert pas.
    ["packages/kilo-telemetry/src/client.ts", "POSTHOG_API_KEY"],
    ["packages/kilo-docs/components/TopNav.tsx", "NEXT_PUBLIC_ALGOLIA_API_KEY"],
    // De fausses clés, pour un contrôle, un banc ou une vitrine de composants.
    [".github/docs-sync/selftest.mjs", "secret"],
    ["kua/ecran/reprise-reglages.mjs", "SECRET"],
    ["kua/observer/faux_modele.py", "MORCEAUX_SECRET"],
    ["packages/kilo-ui/src/stories/text-field.stories.tsx", "Token"],
    ["packages/kilo-vscode/webview-ui/src/stories/settings.stories.tsx", "API_KEY"],
  ]
  const estJuste = (fichier: string, nom: string) => JUSTES.some(([ici, un]) => ici === fichier && un === nom)
  /** Ce que git suit et qu'on peut lire comme du texte ; un lien n'est pas un fichier. */
  const suivis = () =>
    execFileSync("git", ["-C", DEPOT, "ls-files", "-s", "-z"], { encoding: "utf8", maxBuffer: 1e8 })
      .split("\0")
      .flatMap((ligne) => /^100\d+ \S+ \d\t(.+)$/s.exec(ligne)?.[1] ?? [])
      .filter((fichier) => TEXTE.test(fichier) && !ECARTES.some((motif) => motif.test(fichier)))

  test("sur tout le texte de ce dépôt, au plus un masquage à tort pour mille fichiers", () => {
    const lus = suivis()
      .map((fichier) => ({ fichier, texte: readFileSync(path.join(DEPOT, fichier), "utf8") }))
      .filter(({ texte }) => !texte.includes("\0"))
    const trouves = lus.flatMap(({ fichier, texte }) =>
      zonesParLaForme(texte).map(({ valeur }) => ({ fichier, juste: estJuste(fichier, valeur.nom) })),
    )
    const aTort = trouves.filter(({ juste }) => !juste).map(({ fichier }) => fichier)
    // Le nom du fichier seulement, jamais la valeur : ce journal est public.
    console.log(`KUA_MESURE masquage : ${lus.length} fichiers, ${aTort.length} à tort, ${trouves.length - aTort.length} justes`)
    for (const { fichier, juste } of trouves) console.log(`KUA_MESURE masquage ${juste ? "juste" : "à tort"} : ${fichier}`)
    expect(lus.length).toBeGreaterThan(5_000)
    expect(aTort.length > lus.length / 1_000 ? aTort : []).toEqual([])
    // La mesure sait dire non.
    expect(zonesParLaForme(`\nconst apiKey = "${HASARD}"\n`).map(({ valeur }) => valeur.nom)).toEqual(["apiKey"])
  }, 120_000)
})
