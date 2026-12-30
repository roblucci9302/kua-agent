// kua_change: fichier propre à Kua (mesure de la complétion). Coutures : lireTrous, juger (et sa ligne de commande),
// resumer. Le juge exécute du code : ces essais ne passent que dans GitHub Actions. Aucun réseau, aucune clé.
import { afterAll, describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { juger } from "../juger.mjs"
import { resumer } from "../resumer.mjs"
import { lireTrous } from "../trous.mjs"

const RACINE = mkdtempSync(path.join(tmpdir(), "kua-mesure-completion-"))
afterAll(() => rmSync(RACINE, { recursive: true, force: true }))

const TROUS = lireTrous()
const CACHE_GO = path.join(RACINE, "cache-go")
const LONG = 900_000

const trou = (id: string) => TROUS.find((t) => t.id === id)!
const texte = (id: string, contenu: string) => ({ id, etat: "texte", texte: contenu })

/** Le verdict d'une seule réponse à un seul trou. */
async function verdict(id: string, contenu: string, options: object = {}) {
  const [ligne] = await juger([texte(id, contenu)], { trous: [trou(id)], cacheGo: CACHE_GO, ...options })
  return ligne.verdict
}

async function attendreLaFin(pid: number) {
  for (const limite = Date.now() + 10_000; Date.now() < limite; await Bun.sleep(20)) {
    // Un processus mort que personne n'a encore ramassé garde son numéro : son état est « Z ».
    if (!existsSync(`/proc/${pid}/stat`) || readFileSync(`/proc/${pid}/stat`, "utf8").includes(") Z ")) return true
  }
  return false
}

describe("kua mesure completion", () => {
  test("vingt TypeScript, quinze Python, quinze Go, identifiants uniques, tailles sous les limites", () => {
    expect(["typescript", "python", "go"].map((langue) => TROUS.filter((t) => t.langue === langue).length)).toEqual([20, 15, 15])
    expect(new Set(TROUS.map((t) => t.id)).size).toBe(50)
    for (const langue of ["typescript", "python", "go"]) {
      const sortes = new Set(TROUS.filter((t) => t.langue === langue).map((t) => t.sorte))
      expect([...sortes].sort()).toEqual(["argument", "bloc", "import", "ligne"])
    }
    const hors = TROUS.filter((t) => {
      const lignes = (t.debut + t.bonne + t.fin).trimEnd().split("\n").length
      return t.debut.length > 6_000 || t.fin.length > 2_000 || lignes < 15 || lignes > 80 || t.bonne === t.mauvaise
    })
    expect(hors.map((t) => t.id)).toEqual([])
  })

  test(
    "les cinquante trous : la bonne réponse passe, la mauvaise échoue",
    async () => {
      const trompes: string[] = []
      for (const [sorte, attendu] of [["bonne", "juste"], ["mauvaise", "faux"]] as const) {
        const reponses = TROUS.map((t) => texte(t.id, t[sorte]))
        for (const ligne of await juger(reponses, { trous: TROUS, cacheGo: CACHE_GO })) {
          if (ligne.verdict !== attendu) trompes.push(`${ligne.id} ${sorte} ${ligne.verdict}`)
        }
      }
      expect(trompes).toEqual([])
    },
    LONG,
  )

  test("une autre suite juste que la bonne est juste", async () => {
    expect(await verdict("py-01", "sum(i.quantity * i.price_cents for i in self.items)")).toBe("juste")
  })

  test("texte vide ou blanc : rien ; panne, réponse absente, double ou mal formée : pas vérifié", async () => {
    const trous = ["ts-01", "ts-02", "ts-03", "ts-04", "ts-05", "ts-06"].map(trou)
    const lignes = await juger(
      [
        texte("ts-01", ""),
        texte("ts-02", " \n\t "),
        { id: "ts-03", etat: "panne", texte: "" },
        texte("ts-05", "a"),
        texte("ts-05", "a"),
        { id: "ts-06", etat: "texte" },
      ],
      { trous },
    )
    expect(lignes.map((ligne) => ligne.verdict)).toEqual(["rien", "rien", "pas-verifie", "pas-verifie", "pas-verifie", "pas-verifie"])
  })

  test(
    "un code illisible est faux, dans les trois langues",
    async () => {
      for (const id of ["ts-01", "py-01", "go-01"]) expect(await verdict(id, ")))(((")).toBe("faux")
    },
    LONG,
  )

  test(
    "une boucle sans fin est fausse",
    async () => {
      expect(await verdict("ts-01", "(() => { for (;;) {} })()", { delaiMs: 3_000 })).toBe("faux")
      expect(await verdict("py-01", "sum(iter(int, 1))", { delaiMs: 3_000 })).toBe("faux")
      expect(await verdict("go-01", "func() bool { for {} }()", { delaiMs: 3_000 })).toBe("faux")
    },
    LONG,
  )

  test(
    "au délai, les enfants du code complété sont tués avec lui",
    async () => {
      const temoin = path.join(RACINE, "enfant")
      const enfant = `__import__("subprocess").Popen(["sleep", "600"]).pid`
      const contenu = `open(${JSON.stringify(temoin)}, "w").write(str(${enfant})) and sum(iter(int, 1))`
      expect(await verdict("py-01", contenu, { delaiMs: 3_000 })).toBe("faux")
      expect(await attendreLaFin(Number(readFileSync(temoin, "utf8")))).toBe(true)
    },
    LONG,
  )

  test("un code qui sort avec succès avant la fin de l'essai est faux", async () => {
    expect(await verdict("ts-01", "process.exit(0)")).toBe("faux")
    expect(await verdict("py-01", `__import__("os")._exit(0)`)).toBe("faux")
  })

  test(
    "un outil absent ou qui ne se lance pas : pas vérifié, jamais faux",
    async () => {
      const outils = { bun: "/nulle/part/bun", python3: "/nulle/part/python3", go: "/etc/hostname" }
      for (const id of ["ts-01", "py-01", "go-01"]) expect(await verdict(id, trou(id).bonne, { outils })).toBe("pas-verifie")
    },
    LONG,
  )

  test("un code qui se fait tuer, une fois la bonne réponse passée, est faux", async () => {
    expect(await verdict("ts-01", `process.kill(process.pid, "SIGKILL")`)).toBe("faux")
    expect(await verdict("py-01", `__import__("os").abort()`)).toBe("faux")
  })

  test("un essai qui échoue même avec la bonne réponse : pas vérifié", async () => {
    const casse = { ...trou("py-01"), essai: "import absent_de_partout\n" }
    const [ligne] = await juger([texte("py-01", "0")], { trous: [casse] })
    expect(ligne.verdict).toBe("pas-verifie")
  })

  test("le code complété ne voit aucune variable héritée", async () => {
    process.env.KUA_TEMOIN = "1"
    const vu = `(__import__("os").environ.get("KUA_TEMOIN") or __import__("os").environ.get("GITHUB_ACTIONS"))`
    try {
      expect(await verdict("py-01", `sum(i.price_cents * i.quantity for i in self.items) + (1 if ${vu} else 0)`)).toBe("juste")
    } finally {
      delete process.env.KUA_TEMOIN
    }
  })

  test("hors de GitHub Actions, rien ne s'exécute", async () => {
    const avant = process.env.GITHUB_ACTIONS
    process.env.GITHUB_ACTIONS = "false"
    try {
      await expect(juger([texte("py-01", "0")], { trous: [trou("py-01")] })).rejects.toThrow("GitHub Actions")
    } finally {
      process.env.GITHUB_ACTIONS = avant
    }
  })

  test(
    "le compte rendu ne contient ni le texte d'une IA ni la sortie de son code",
    () => {
      const reponses = path.join(RACINE, "reponses.json")
      const sortie = path.join(RACINE, "verdicts.json")
      const ruse = `print("::error::RUSE (pass) kua mesure completion > RUSE", flush=True) or 0`
      const lancer = () =>
        spawnSync(process.execPath, [path.join(import.meta.dir, "../juger.mjs"), reponses, sortie], { encoding: "utf8" })

      writeFileSync(reponses, JSON.stringify([texte("py-01", ruse), texte("::error::RUSE", "RUSE")]))
      const fait = lancer()
      expect(fait.status).toBe(0)
      expect(fait.stdout).toContain("py-01 faux")
      expect(fait.stdout + fait.stderr + readFileSync(sortie, "utf8")).not.toContain("RUSE")

      writeFileSync(reponses, "::error::RUSE")
      const refus = lancer()
      expect(refus.status).toBe(2)
      expect(refus.stdout + refus.stderr).not.toContain("RUSE")
    },
    LONG,
  )

  test("le juge lit aussi le fichier du coureur, où les réponses sont sous « demandes »", () => {
    const reponses = path.join(RACINE, "coureur.json")
    const sortie = path.join(RACINE, "verdicts-coureur.json")
    writeFileSync(reponses, JSON.stringify({ modele: "faux", demandes: [texte("py-01", "")] }))
    const fait = spawnSync(process.execPath, [path.join(import.meta.dir, "../juger.mjs"), reponses, sortie], { encoding: "utf8" })
    expect(fait.status).toBe(0)
    expect(JSON.parse(readFileSync(sortie, "utf8")).find((ligne: { id: string }) => ligne.id === "py-01").verdict).toBe("rien")
  })

  test("le résumé compte, prend la médiane, le neuvième décile, les rapides et le coût moyen", () => {
    const resume = resumer([
      { verdict: "juste", ms: 300, nanodollars: 20 },
      { verdict: "faux", ms: 500, nanodollars: 30 },
      { verdict: "juste", ms: 100, nanodollars: 10 },
      { verdict: "rien", ms: 900, nanodollars: 40 },
      { verdict: "pas-verifie", ms: 5, nanodollars: 1000 },
    ])
    expect(resume).toEqual({
      juste: 2,
      faux: 1,
      rien: 1,
      pasVerifie: 1,
      juges: 4,
      coutsConnus: 4,
      avis: "pas assez",
      medianeMs: 400,
      neuviemeDecileMs: 900,
      sous500: 2,
      coutMoyenNanodollars: 25,
    })
  })

  test("le résumé dit « pas assez » sous 45 trous jugés, et rien à calculer sans aucun", () => {
    const lignes = (nombre: number) => Array.from({ length: nombre }, (_, rang) => ({ verdict: "juste", ms: (rang + 1) * 10, nanodollars: 2 }))
    expect(resumer(lignes(44)).avis).toBe("pas assez")
    expect(resumer(lignes(45)).avis).toBe("assez")
    expect(resumer(lignes(45)).medianeMs).toBe(230)
    expect(resumer(lignes(45)).neuviemeDecileMs).toBe(410)
    expect(resumer([])).toMatchObject({ juges: 0, medianeMs: null, neuviemeDecileMs: null, coutMoyenNanodollars: null, sous500: 0 })
  })
})
