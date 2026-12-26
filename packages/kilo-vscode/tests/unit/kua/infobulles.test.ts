// kua_change: fichier propre à Kua. Le texte des info-bulles, des messages passagers et de l'explication de la
// protection se lit sur leur fond, en clair et en sombre : ils ont tous le fond --surface-float-base et un texte
// --text-invert-*. Les couleurs sont lues dans les vrais fichiers de style.
import { describe, expect, it } from "bun:test"
import { readFileSync } from "node:fs"
import path from "node:path"

const styles = path.resolve(import.meta.dir, "../../../../kilo-ui/src/styles/kua")
const lire = (nom: string) => readFileSync(path.join(styles, nom), "utf8")

const couleurs = (css: string) =>
  Object.fromEntries([...css.matchAll(/(--kua-[\w-]+):\s*(#[0-9a-f]{6})/g)].map(([, nom, valeur]) => [nom, valeur]))
const [enClair, enSombre] = lire("kua-tokens.css").split('\n[data-kua-theme="sombre"],')
const clair = couleurs(enClair ?? "")
const themes = { clair, sombre: { ...clair, ...couleurs(enSombre ?? "") } }

const jetons = Object.fromEntries(
  [...lire("kua-kilo-ui.css").matchAll(/(--(?:surface-float|text-invert)-[\w-]+):\s*var\((--kua-[\w-]+)\)/g)].map(
    ([, jeton, source]) => [jeton, source],
  ),
)

const luminance = (hexa: string) => {
  const [r = 0, v = 0, b = 0] = [1, 3, 5]
    .map((i) => Number.parseInt(hexa.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * v + 0.0722 * b
}
const contraste = (a: string, b: string) => {
  const [haut = 0, bas = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (haut + 0.05) / (bas + 0.05)
}

describe("kua infobulles", () => {
  for (const [theme, valeurs] of Object.entries(themes)) {
    for (const force of ["weaker", "weak", "base", "strong", "stronger"]) {
      it(`${theme} : le texte « ${force} » se lit sur le fond flottant`, () => {
        const fond = valeurs[jetons["--surface-float-base"] ?? ""]
        const texte = valeurs[jetons[`--text-invert-${force}`] ?? ""]
        if (!fond || !texte) throw new Error(`couleur absente : fond ${fond}, texte ${texte}`)
        expect(contraste(fond, texte)).toBeGreaterThanOrEqual(4.5)
      })
    }
  }
})
