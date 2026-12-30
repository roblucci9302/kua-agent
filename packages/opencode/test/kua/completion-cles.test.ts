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
    const passe = ["motdepasse", "9"].join("")
    expect(partir(`db = "postgres://moi:${passe}@hote:5432/base"\n|`)).toBe(
      'db = "postgres://moi:[valeur de un secret masquée par Kua]@hote:5432/base"\n|',
    )
    for (const texte of ["http://localhost:3000/@vite/client", "https://${moi}:${passe1}@hote", "https://hote.example.com/a1b2"])
      expect([texte, vues(texte)]).toEqual([texte, []])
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
    const motifs = ["a", 'a="', "password='a1", `password=\\"`, "sk-", "a://b:c@", "a://b:", ";a", `${ENTETE}\n`, `${PIED}\n`, " "]
    motifs.push(`${LIGNE}\n${PIED}`, `${ENTETE}\n${LIGNE}\n`, "a:a a ", "\\", "\n", "password=`${", "http://x?", "%20sk-")
    const duree = (motif: string, long: number) => {
      const texte = motif.repeat(Math.ceil(long / motif.length))
      const essais = [1, 2, 3].map(() => {
        const depart = performance.now()
        zonesParLaForme(texte)
        return performance.now() - depart
      })
      return Math.min(...essais)
    }
    // Dix fois plus long : dix fois plus de temps, cent fois si la lecture se rejouait. Sous 20 ms, la mesure ne dit rien.
    for (const motif of motifs) {
      const plafond = Math.max(20, duree(motif, 10_000)) * 30
      expect([motif, duree(motif, 100_000) < plafond]).toEqual([motif, true])
    }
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

describe("kua completion cles", () => {
  test("rien ne part avant la fin du premier parcours ; ensuite les valeurs du projet sont masquées tout de suite", async () => {
    const projet = new SecretsDuProjet(creerProjet())
    expect(projet.pourLaFrappe()).toBeUndefined()
    await laisserLire(projet)
    expect(partir(`${CODE}|`, projet.pourLaFrappe())).toBe('const a = "[valeur de SESSION masquée par Kua]"\n|')
    expect(partir(`a = "${HASARD.slice(0, 12)}|"`, projet.pourLaFrappe())).toBeUndefined()
  })

  test("pendant la frappe, les dossiers ne se parcourent pas à chaque fois ; un fichier connu, changé, se relit", async () => {
    const racine = creerProjet()
    const projet = new SecretsDuProjet(racine)
    projet.pourLaFrappe()
    await laisserLire(projet)
    const neuve = [...HASARD].reverse().join("")
    writeFileSync(path.join(racine, ".env"), `SESSION=${neuve}\nAUTRE=1\n`)
    for (let fois = 0; fois < 5; fois++) {
      projet.pourLaFrappe()
      await laisserLire(projet)
    }
    expect(partir(`a = "${neuve}"\n|`, projet.pourLaFrappe())).not.toContain(neuve)
    expect(projet.parcours).toBe(1)
  })

  test("un parcours en échec : rien ne part, et la frappe suivante réessaie", async () => {
    const racine = creerProjet()
    const projet = new SecretsDuProjet(racine)
    const ailleurs = `${racine}-parti`
    renameSync(racine, ailleurs)
    for (let fois = 0; fois < 2; fois++) {
      expect(projet.pourLaFrappe()).toBeUndefined()
      await laisserLire(projet)
    }
    expect(projet.parcours).toBe(2)
    renameSync(ailleurs, racine)
    expect(projet.pourLaFrappe()).toBeUndefined()
    await laisserLire(projet)
    expect(partir(`${CODE}|`, projet.pourLaFrappe())).not.toContain(HASARD)
    // Un parcours qui échoue plus tard referme la porte.
    renameSync(racine, ailleurs)
    await projet.regarder(true)
    expect(projet.pourLaFrappe()).toBeUndefined()
  })

  test("un disque trop lent est un échec ; un projet trop grand sert avec ce qui est trouvé", async () => {
    const lent = new SecretsDuProjet(creerProjet(), { duree: 0 })
    lent.pourLaFrappe()
    await laisserLire(lent)
    expect(lent.pourLaFrappe()).toBeUndefined()
    const grand = new SecretsDuProjet(creerProjet(), { entrees: 0 })
    grand.pourLaFrappe()
    await laisserLire(grand)
    expect(partir(`${CODE}|`, grand.pourLaFrappe())).not.toContain(HASARD)
  })
})

describe("kua completion mesure", () => {
  const DEPOT = path.resolve(import.meta.dir, "../../../..")
  /** De vraies clés écrites dans ce dépôt, ou des modèles de clé : les masquer est juste. Fichier, puis nom. */
  const JUSTES = [
    // La clé publique de mesure d'audience de Kilo ; Kua ne l'utilise pas.
    ["packages/kilo-telemetry/src/client.ts", "POSTHOG_API_KEY"],
  ]
  const estJuste = (fichier: string, nom: string) => JUSTES.some(([ici, un]) => ici === fichier && un === nom)
  /** Fichier, ligne et nom ; jamais la valeur : ce journal est public. */
  const masques = (fichier: string, texte: string) =>
    zonesParLaForme(texte).map(({ de, valeur }) => ({
      nom: valeur.nom,
      ou: `${fichier}:${texte.slice(0, de).split("\n").length} [${valeur.nom}]`,
    }))

  test("sur le code de ce dépôt, au plus un masquage à tort pour mille fichiers", () => {
    const motifs = ["ts", "tsx"].map((fin) => `:(glob)packages/*/src/**/*.${fin}`)
    const sortie = execFileSync("git", ["-C", DEPOT, "ls-files", "-z", ...motifs], { encoding: "utf8", maxBuffer: 1e8 })
    const fichiers = sortie.split("\0").filter(Boolean)
    const trouves = fichiers.flatMap((fichier) =>
      masques(fichier, readFileSync(path.join(DEPOT, fichier), "utf8")).map((un) => ({ ...un, juste: estJuste(fichier, un.nom) })),
    )
    const aTort = trouves.filter(({ juste }) => !juste).map(({ ou }) => ou)
    console.log(`KUA_MESURE masquage : ${fichiers.length} fichiers, ${aTort.length} à tort, ${trouves.length - aTort.length} justes`)
    expect(fichiers.length).toBeGreaterThan(1_000)
    // La liste d'abord : un dépassement se lit alors dans le journal.
    expect(aTort.length > fichiers.length / 1_000 ? aTort : []).toEqual([])
    // La mesure sait dire non.
    expect(masques("a.ts", `\nconst apiKey = "${HASARD}"\n`).map(({ ou }) => ou)).toEqual(["a.ts:2 [apiKey]"])
  }, 120_000)
})
