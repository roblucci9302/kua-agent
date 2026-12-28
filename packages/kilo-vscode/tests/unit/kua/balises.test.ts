// kua_change: essais de Kua (« les balises dans le texte ») : une balise HTML écrite par l'IA dans son texte ou sa
// réflexion se voit comme du texte. Les autres emplois de l'affichage (commentaires, descriptions) ne changent pas.
import { describe, expect, it } from "bun:test"
import { createMarkedParser } from "../../../../ui/src/context/marked"
import { project } from "../../../../ui/src/components/markdown-stream"
import { fixture } from "../../fixtures/run"

const parser = createMarkedParser({}) as { parse(markdown: string, options?: object): string | Promise<string> }
const agent = async (texte: string) => String(await parser.parse(texte, { kuaBalisesEnTexte: true }))
const autre = async (texte: string) => String(await parser.parse(texte))

describe("kua balises", () => {
  it("une balise et ses attributs se voient comme du texte", async () => {
    const html = await agent('Ajoute <p role="alert"> dans la page.')
    expect(html).toContain('&lt;p role="alert">')
    expect(html).not.toContain("<p role")
  })

  it("une balise en début de ligne se voit, et le markdown autour reste lu", async () => {
    const html = await agent('<div class="x">\nbonjour **gras**\n</div>')
    expect(html).toContain('&lt;div class="x">')
    expect(html).toContain("&lt;/div>")
    expect(html).toContain("<strong>gras</strong>")
    expect(html).not.toContain("<div")
  })

  it("br, details, summary, kbd, sub et sup restent des éléments", async () => {
    for (const texte of [
      "un<br>deux, <kbd>Ctrl</kbd>, H<sub>2</sub>O, x<sup>2</sup>",
      "<details>\n<summary>Voir</summary>\ncontenu\n</details>",
    ])
      expect(await agent(texte), texte).toBe(await autre(texte))
  })

  it("code, math, liens et tableaux ne changent pas", async () => {
    for (const texte of [
      'Le code `<p role="alert">` reste.',
      "```html\n<div><script>a()</script></div>\n```",
      "Math : $$a<b$$ et \\(c<d\\)",
      "[doc](https://exemple.fr/a) et <https://exemple.fr>",
      "| a | b |\n| - | - |\n| 1<br>2 | `<i>` |",
      "```mermaid\nflowchart TD\n  A[\"a<br/>b\"] --> B\n```",
    ])
      expect(await agent(texte), texte).toBe(await autre(texte))
  })

  it("après <script>, <pre> ou <code> écrits en plein texte, les balises restent visibles", async () => {
    for (const ouvrante of ["<script>", "<pre>", "<code>"]) {
      const html = await agent(`Avec ${ouvrante} puis <b>gras</b> ensuite`)
      expect(html, ouvrante).toContain(`&lt;${ouvrante.slice(1)}`)
      expect(html, ouvrante).toContain("&lt;b>gras&lt;/b>")
    }
  })

  it("une balise script se voit comme du texte", async () => {
    const html = await agent("<script>\nalert(1)\n</script>")
    expect(html).toContain("&lt;script>")
    expect(html).not.toContain("<script")
  })

  it("une balise écrite dans le nom d'un lien se voit", async () => {
    const html = await agent("[<img src=x>](https://exemple.fr)")
    expect(html).toContain("&lt;img src=x>")
    expect(html).not.toContain("<img")
  })

  it("une balise à moitié arrivée reste dans le texte", async () => {
    for (const texte of ['Voici <p role="al', "Voici\n\n<div", "Voici <scr"]) {
      const blocs = project(undefined, texte, true, true).blocks
      const html = (await Promise.all(blocs.map((bloc) => agent(bloc.src)))).join("").replaceAll("&quot;", '"') // même affichage
      expect(html, texte).toContain(`&lt;${texte.split("<")[1]}`)
    }
  })

  it("sans le réglage de l'agent (commentaire, description), rien ne change", async () => {
    expect(await autre('Ajoute <p role="alert">ici</p>')).toContain('<p role="alert">')
  })

  it("le résultat d'un sous-agent est aussi écrit par une IA", async () => {
    const source = await Bun.file(new URL("../../../webview-ui/src/components/chat/TaskToolExpanded.tsx", import.meta.url)).text()
    const emplois = source.match(/<Markdown [^>]*>/g) ?? []
    expect(emplois.length).toBeGreaterThan(0)
    expect(emplois.filter((emploi) => !emploi.includes("balisesEnTexte"))).toEqual([])
  })

  it("à l'écran : texte et réflexion de l'agent montrent les balises, un commentaire les interprète", async () => {
    await fixture("kua/balises")
  }, 30_000)
})
