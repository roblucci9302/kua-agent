// kua_change: décor des essais « reprendre mes réglages » : un faux dossier de maison et un faux profil de Kua, de vrais
// fichiers dans un dossier jetable.
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"

const crees: string[] = []

export function ecrire(chemin: string, contenu: unknown) {
  fs.mkdirSync(path.dirname(chemin), { recursive: true })
  fs.writeFileSync(chemin, typeof contenu === "string" ? contenu : JSON.stringify(contenu, null, 2))
  return chemin
}

export const lire = (chemin: string) => fs.readFileSync(chemin, "utf8")

/** Un dossier de maison vide, et le dossier utilisateur de Kua à côté. */
export function decor() {
  const racine = fs.mkdtempSync(path.join(os.tmpdir(), "kua-reprise-"))
  crees.push(racine)
  const maison = path.join(racine, "maison")
  const kua = path.join(racine, "Kua", "User")
  fs.mkdirSync(maison, { recursive: true })
  fs.mkdirSync(kua, { recursive: true })
  return { racine, maison, kua }
}

/** Une extension comme l'éditeur d'origine la range : un dossier et son package.json. */
export function extension(dossier: string, id: string, contributes: Record<string, unknown> = {}) {
  const [publisher, name] = id.split(".")
  ecrire(path.join(dossier, `${id}-1.0.0`, "package.json"), { publisher, name, version: "1.0.0", contributes })
}

export function ranger() {
  for (const racine of crees.splice(0)) fs.rmSync(racine, { recursive: true, force: true })
}
