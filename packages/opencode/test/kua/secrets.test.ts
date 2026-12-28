// kua : ce qui est un secret, et comment un texte en est débarrassé. Pur : ni disque, ni moteur. Les fausses clés sont
// fabriquées par morceaux, pour qu'aucune n'ait dans ce fichier la forme d'une vraie.
import { describe, expect, test } from "bun:test"
import { estFichierDeSecrets, gardeDesMarques, lire, Masque, nomme } from "@/kua/secrets"

const CLE = ["kq7Zt2Xw", "9LmP4sVb", "R3nY"].join("")
const AUTRE = ["Hd5vQ8rT", "2bNc6yKf"].join("")
const marque = (nom: string) => `[valeur de ${nom} masquée par Kua]`

const textes = (fichier: string, texte: string) => lire(fichier, texte).map((une) => une.texte)
const masqueDe = (texte: string, fichier = ".env") => {
  const masque = new Masque()
  masque.ajouter(fichier, lire(fichier, texte))
  return masque
}

describe("kua secrets regles", () => {
  test("un .env se lit sous toutes ses formes : export, guillemets, commentaire, ligne en commentaire", () => {
    for (const ligne of [
      `API_KEY=${CLE}`,
      `export API_KEY = "${CLE}"`,
      `API_KEY='${CLE}' # la clé`,
      `API_KEY=${CLE} # la clé`,
      `  # API_KEY=${CLE}`,
      `API_KEY: ${CLE}`,
      `API_KEY=${CLE}\r`,
    ])
      expect(masqueDe(`PORT=3000\n${ligne}\nMODE=dev\n`).masquer(`>${CLE}<`)).toBe(`>${marque("API_KEY")}<`)
  })

  test("une valeur ordinaire n'est jamais un secret", () => {
    const ordinaires = [
      "PORT=3000",
      "POSTGRES_PASSWORD=postgres",
      "ADMIN_PASSWORD=changeme",
      "DB_PASS=password",
      "API_URL=https://api2.example.com/v1/users",
      "DATABASE_URL=postgres://postgres:postgres@localhost:5432/app_db1",
      "VITE_DEV=http://localhost:3000/@vite/client",
      "SSL_KEY=/etc/ssl/private/server1.pem",
      "DATA_DIR=./data/v2/cache-files",
      "AWS_REGION=ap-southeast-2",
      "IMAGE=ghcr.io/exemple/appli2:1.24.3",
      "APP_VERSION=1.24.3-beta.12",
      "NODE_VERSION=v22.11.0-alpine",
      "MODEL=claude-sonnet-4-5-20250929",
      "DEPUIS=2026-12-28T10:30:00Z",
      "HOTE=db1.interne.example.com:5432",
      "ORIGINE=localhost:3000",
      "MAIL_FROM=equipe2026@example.com",
      "TITRE=Mon application 2026 en ligne",
      "BUCKET=mon-appli-images-2026",
      "API_KEY=your-api-key-here-123",
      "API_KEY=${CLE_DU_SYSTEME_2}",
      "TOKENIZER=cl100k_base",
      "AUTH_USER=admin2026",
      "IMAGE_E2E=mon-agent-de-test:e2e",
      "CLUSTER=mon-appli-k8s-prod",
      "HOOK_SECRET=v1,whsec_<base64_secret>",
      "CAPTCHA_SECRET_KEY=0x0000000000000000000000000000000000000000",
    ]
    for (const ligne of ordinaires) expect([ligne, textes(".env", ligne)]).toEqual([ligne, []])
  })

  test("sans nom parlant, douze caractères mêlés ; un nom parlant suffit à huit, jamais sans chiffre", () => {
    expect(textes(".env", `DIVERS=${CLE}`)).toEqual([CLE])
    expect(textes(".env", `DIVERS=${CLE.slice(0, 9)}`)).toEqual([])
    expect(textes(".env", `DB_PASSWORD=${CLE.slice(0, 9)}`)).toEqual([CLE.slice(0, 9)])
    expect(textes(".env", `dbPassword=${CLE.slice(0, 8)}`)).toEqual([CLE.slice(0, 8)])
    expect(textes(".env", `DB_PASSWORD=${CLE.slice(0, 7)}`)).toEqual([])
    expect(textes(".env", "DB_PASSWORD=correcthorsebattery")).toEqual([])
    // Un début connu se passe de nom et de chiffres.
    const connue = ["sk", "abcdefGHIJKLmnop"].join("-")
    expect(textes(".env", `DIVERS=${connue}`)).toEqual([connue])
  })

  test("le dernier mot du nom décide : une machine, un modèle ou une version ne sont pas des secrets", () => {
    for (const ligne of [
      "AUTH_DOMAIN=auth2.example.com",
      "authDomain=auth2.example.com",
      "AUTH_HOST=auth2.example.com:8443",
      "AUTH_PROVIDER=oauth2-proxy",
      "TOKEN_MODEL=gpt-4o-mini",
      "KEY_VERSION=v2.10.4-rc1",
      "SECRET_NAME=prod-db2",
      "AUTH_REGION=eu-west-3",
    ])
      expect([ligne, textes(".env", ligne)]).toEqual([ligne, []])
    // Le nom ne protège pas une valeur qui a tout l'air d'une clé, et un vrai nom de secret compte toujours.
    for (const nom of ["AUTH_TOKEN", "DB_PASSWORD", "DB_PASSWORD_PROD"])
      expect(textes(".env", `${nom}=${CLE.slice(0, 9)}`)).toEqual([CLE.slice(0, 9)])
    expect(textes(".env", `AUTH_DOMAIN=${CLE}`)).toEqual([CLE])
  })

  test("dans une adresse, le mot de passe seul, tel qu'écrit et tel que lu", () => {
    const masque = masqueDe(`DATABASE_URL=postgres://appli:${CLE}%21@db1.example.com:5432/appli\n`)
    const dit = marque("DATABASE_URL")
    expect(masque.masquer(`postgres://appli:${CLE}%21@db1.example.com:5432/appli`)).toBe(
      `postgres://appli:${dit}@db1.example.com:5432/appli`,
    )
    expect(masque.masquer(`mot : ${CLE}!`)).toBe(`mot : ${dit}`)
    expect(masque.masquer("db1.example.com")).toBe("db1.example.com")
  })

  test("une clé sur plusieurs lignes : chaque ligne, dans un fichier de clé comme dans une variable ; un certificat, non", () => {
    const lignes = [CLE + AUTRE, AUTRE + CLE, "abcdefghijklmnopQRST"]
    const bloc = (sorte: string) => [`-----BEGIN ${sorte}-----`, ...lignes, `-----END ${sorte}-----`].join("\n")
    expect(textes("serveur.key", bloc("ESSAI"))).toEqual(lignes)
    expect(textes(".env", `CLE_PRIVEE="${bloc("ESSAI")}"\nPORT=3000\n`)).toEqual(lignes)
    expect(textes(".env", `CLE_PRIVEE="${bloc("ESSAI").replaceAll("\n", "\\n")}"\n`)).toEqual(lignes)
    expect(textes("chaine.pem", bloc("CERTIFICATE"))).toEqual([])
    expect(masqueDe(bloc("ESSAI"), "serveur.key").masquer(bloc("ESSAI"))).toBe(
      ["-----BEGIN ESSAI-----", ...lignes.map(() => marque("serveur.key")), "-----END ESSAI-----"].join("\n"),
    )
  })

  test("un fichier JSON, même abîmé, et un .npmrc", () => {
    const json = JSON.stringify({ compte: { client_secret: CLE, project_id: "mon-projet-2026" }, liste: [AUTRE] })
    expect(textes("credentials.json", json)).toEqual([CLE, AUTRE])
    expect(textes("credentials.json", `{"client_secret": "${CLE}", "suite`)).toEqual([CLE])
    const npmrc = `registry=https://registry.npmjs.org/\n//registry.npmjs.org/:_authToken=${CLE}\n`
    expect(masqueDe(npmrc, ".npmrc").masquer(npmrc)).toContain(`:_authToken=${marque("_authToken")}`)
  })

  test("la plus longue d'abord ; deux noms pour une valeur : le premier ; deux valeurs qui se chevauchent ne laissent rien", () => {
    const masque = masqueDe(`COURTE_KEY=${CLE}\nLONGUE_KEY=${CLE}${AUTRE}\nBIS_KEY=${CLE}\nCROISEE_KEY=${AUTRE}${CLE}\n`)
    expect(masque.masquer(`${CLE}${AUTRE} ${CLE}`)).toBe(`${marque("LONGUE_KEY")} ${marque("COURTE_KEY")}`)
    expect(masque.masquer(`${CLE}${AUTRE}${CLE}`)).toBe(marque("LONGUE_KEY"))
  })

  test("une valeur coupée au bord d'un texte, ou contre une marque de coupure, est masquée aussi", () => {
    const masque = masqueDe(`API_KEY=${CLE}\n`)
    const dit = marque("API_KEY")
    for (const [coupe, attendu] of [
      [`cle : ${CLE.slice(0, 12)}`, `cle : ${dit}`],
      [`cle : ${CLE.slice(0, 12)}\n`, `cle : ${dit}\n`],
      [`${CLE.slice(9)} suite`, `${dit} suite`],
      [`+a\n@@ -1,4 +1,5 @@ cle ${CLE.slice(0, 12)}\n b`, `+a\n@@ -1,4 +1,5 @@ cle ${dit}\n b`],
      [`...\n\n${CLE.slice(9)} suite`, `...\n\n${dit} suite`],
      [`cle : ${CLE.slice(0, 12)}\n\n...42 bytes truncated...\n\nfin`, `cle : ${dit}\n\n...42 bytes truncated...\n\nfin`],
      [`1: ${CLE.slice(0, 12)}... (line truncated to 2000 chars)\n2: b`, `1: ${dit}... (line truncated to 2000 chars)\n2: b`],
      [
        `...output truncated...\n\nFull output saved to: /tmp/x\n\n${CLE.slice(9)} suite`,
        `...output truncated...\n\nFull output saved to: /tmp/x\n\n${dit} suite`,
      ],
    ])
      expect(masque.masquer(coupe!)).toBe(attendu!)
    // Loin d'un bord, ou trop court, ce n'est pas la valeur.
    for (const libre of [`a ${CLE.slice(0, 12)} b`, `a ${CLE.slice(0, 12)}\nb`, `a ${CLE.slice(0, 7)}`]) expect(masque.masquer(libre)).toBe(libre)
    // Un mot ordinaire par lequel commence une valeur reste un mot.
    expect(masqueDe("DB_PASSWORD=postgres-Prod-2026x\n").masquer("postgres")).toBe("postgres")
  })

  test("un début que toutes les clés de cette sorte partagent n'est pas la valeur ; un caractère de plus, si", () => {
    const publiable = `sb_publishable_${CLE}`
    const jeton = `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${CLE}.${AUTRE}`
    const masque = masqueDe(`A_KEY=${publiable}\nB_KEY=${jeton}\n`)
    for (const libre of ["'sb_publishable_...'", 'let jeton = "eyJhbGci..."', `en-tête ${jeton.split(".")[0]}...`])
      expect(masque.masquer(libre)).toBe(libre)
    expect(masque.masquer(`${publiable.slice(0, 16)}...`)).toBe(`${marque("A_KEY")}...`)
    expect(masque.masquer(`${jeton.slice(0, 40)}...`)).toBe(`${marque("B_KEY")}...`)
    expect(masque.masquer(`${publiable} ${jeton}`)).toBe(`${marque("A_KEY")} ${marque("B_KEY")}`)
  })

  test("un corpus ordinaire face à un .env rempli : rien n'est masqué à tort", () => {
    const masque = masqueDe(
      [
        "NODE_ENV=development",
        "POSTGRES_PASSWORD=postgres",
        "AWS_REGION=eu-central-1",
        "MODEL=gpt-4o-mini-2024-07-18",
        "SMTP_HOST=smtp2.example.com",
        `SESSION_SECRET=${CLE}`,
      ].join("\n"),
    )
    const corpus = [
      'import { readFile } from "node:fs/promises"',
      "const url = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/app'",
      'const client = new S3Client({ region: "eu-central-1" })',
      'const model = "gpt-4o-mini-2024-07-18"',
      "export const f = (...args: string[]) => args.map((un) => un.trim())",
      "sha512-9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
      "SESSION_SECRET=",
      "smtp2.example.com:587 // développement (development)",
    ].join("\n")
    expect(masque.masquer(corpus)).toBe(corpus)
  })

  test("les fichiers concernés, et les motifs qui en nomment un", () => {
    for (const nom of [".env", ".env.local", ".envrc", "credentials.json", "service-account-prod.json", "a.pem", "B.KEY", ".npmrc"])
      expect([nom, estFichierDeSecrets(nom)]).toEqual([nom, true])
    for (const nom of [".env.example", ".env.local.sample", ".env.template", "package.json", "env.ts", "key.ts"])
      expect([nom, estFichierDeSecrets(nom)]).toEqual([nom, false])
    for (const motif of [".env", "apps/web/.env", "cat .env", 'cat "./.env" | head', "*.env", "cat .env*", "cat *.env*"])
      expect([motif, nomme(motif, ".env")]).toEqual([motif, true])
    for (const motif of ["*", "cat *", "cat x", "cat .env.example", "*.env.example", "cat .environment", "node process.js"])
      expect([motif, nomme(motif, ".env")]).toEqual([motif, false])
    expect(nomme("cat *.json", "credentials.json")).toBe(false)
  })

  test("ajouter la marque est refusé, sans dire aucune valeur ; un fichier qui la contenait déjà s'édite", () => {
    const avec = `API_KEY=${marque("API_KEY")}\n`
    expect(() => gardeDesMarques("API_KEY=\n", avec)).toThrow("placeholder")
    expect(() => gardeDesMarques(avec, avec + avec)).toThrow("placeholder")
    expect(() => gardeDesMarques(avec, `${avec}PORT=3000\n`)).not.toThrow()
    expect(() => gardeDesMarques("a\n", "b\n")).not.toThrow()
  })

  test("un appel qui contient la marque est refusé s'il lance, écrit un carnet ou part chez un outil MCP ; ailleurs, elle se cite", async () => {
    // Chargé ici : sans la fonction, les autres essais tournent encore.
    const { gardeDeLAppel } = await import("@/kua/secrets")
    const args = { source: `cle = "${marque("API_KEY")}"` }
    for (const outil of ["bash", "background_process", "execute", "notebook_edit", "notebook_execute", undefined]) {
      expect(() => gardeDeLAppel(args, outil)).toThrow("placeholder")
      expect(() => gardeDeLAppel({ source: "a = 1" }, outil)).not.toThrow()
    }
    for (const outil of ["question", "task", "notebook_read"]) expect(() => gardeDeLAppel(args, outil)).not.toThrow()
  })
})
