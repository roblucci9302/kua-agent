// kua_change: SONDE PROVISOIRE (M12a), retirée dès qu'elle a répondu : que juge macOS quand une commande clone un dossier ?
import { test } from "bun:test"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"

test("sonde : l'opération de clone de macOS", () => {
  const base = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), "kua-sonde-")))
  const lignes: string[] = []
  const essayer = (nom: string, regles: string) => {
    const ici = path.join(base, nom)
    mkdirSync(path.join(ici, "src", "prive"), { recursive: true })
    mkdirSync(path.join(ici, "dst"))
    writeFileSync(path.join(ici, "src", "prive", "cle"), "x")
    writeFileSync(path.join(ici, "src", "f"), "x")
    const profil = `(version 1)(allow default)${regles.replaceAll("BASE", ici)}`
    const lancer = (code: string) =>
      spawnSync("/usr/bin/sandbox-exec", ["-p", profil, "/usr/bin/python3", "-c", code], { cwd: ici, encoding: "utf8" })
    const { stdout, stderr } = lancer(
      `import ctypes
l=ctypes.CDLL(None,use_errno=True)
def c(a,b):
  r=l.clonefile(a.encode(),b.encode(),0); return (r,ctypes.get_errno() if r else 0)
print("dossier",c("src","dst/d"),"fichier",c("src/f","dst/f"),"prive",c("src/prive","dst/p"))`,
    )
    lignes.push(`${nom} | ${regles} | ${stdout.trim()} ${stderr.trim().slice(0, 200)}`)
  }
  essayer("rien", "")
  essayer("clone", "(deny file-clone)")
  essayer("clone-garde", "(when (defined? 'file-clone) (deny file-clone))")
  essayer("clone-source", '(deny file-clone (literal "BASE/src"))')
  essayer("clone-cible", '(deny file-clone (literal "BASE/dst/d"))')
  essayer("clone-source-sous", '(deny file-clone (subpath "BASE/src"))')
  essayer("defaut-ecriture", "(deny default)(allow process*)(allow sysctl*)(allow mach*)(allow file-read*)(allow file-write*)")
  essayer("lecture-prive", '(deny file-read* (subpath "BASE/src/prive"))')
  essayer("lecture-source-literal", '(deny file-read-data (literal "BASE/src"))')
  essayer("creation-dossier", "(deny file-write-create (vnode-type DIRECTORY))")
  essayer("lien", "(deny file-link)")
  process.stdout.write(`\nSONDE CLONE ${spawnSync("sw_vers", { encoding: "utf8" }).stdout.replaceAll("\n", " ")}\n${lignes.join("\n")}\nFIN SONDE\n`)
})
