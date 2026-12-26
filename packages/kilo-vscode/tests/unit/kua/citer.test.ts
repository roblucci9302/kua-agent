// kua_change: essais de Kua (« citer un passage ») : la mise en citation, ce qui est citable dans le fil, la place du
// bouton, puis le branchement sur le composeur réel (tests/fixtures/kua/citer.tsx).
import { afterAll, afterEach, describe, expect, it } from "bun:test"
import { readFileSync, rmSync } from "node:fs"
import path from "node:path"
import { build } from "esbuild"
import { solidPlugin } from "esbuild-plugin-solid"
import { Window } from "happy-dom"
import { installerCiter, mettreEnCitation, placer } from "../../../webview-ui/src/kua/citer"

const racine = path.resolve(import.meta.dir, "../../..")
const webview = path.join(racine, "webview-ui")

const FIL = `
<div class="chat-view">
  <div data-component="task-header"><span id="entete">Titre</span></div>
  <div class="message-list">
    <div data-component="user-message"><div data-slot="user-message-text" id="demande">Ma demande</div></div>
    <div data-component="tool-part-wrapper" data-part-type="text">
      <div data-component="text-part"><div data-slot="text-part-body" id="reponse"><p id="p1">Un</p><p id="p2">Deux</p></div></div>
    </div>
    <div data-component="tool-part-wrapper" data-part-type="tool">
      <div data-component="text-part"><div data-slot="text-part-body" id="sous">Sous-agent</div></div>
    </div>
    <div data-component="reasoning-part" id="reflexion">Réflexion</div>
    <div data-component="dock-prompt" id="accord">Accord</div>
  </div>
  <textarea id="saisie">brouillon</textarea>
</div>
<div id="dehors"><div data-component="text-part"><div data-slot="text-part-body" id="ailleurs">Ailleurs</div></div></div>`

const poses: (() => void)[] = []
afterEach(() => {
  for (const retirer of poses.splice(0)) retirer()
})

interface Borne {
  debut: string
  fin?: string
  finDecalage?: number
}

// Un fil et une sélection posée à la main : happy-dom ne sélectionne pas à la souris.
function panneau() {
  const window = new Window({ url: "http://localhost" })
  const document = window.document as unknown as Document // happy-dom suit le DOM, avec ses propres types
  document.body.innerHTML = FIL
  const element = (id: string) => document.getElementById(id)!
  let courante: { range: Range; texte: string } | undefined
  Object.defineProperty(document, "getSelection", {
    value: () => ({
      rangeCount: courante ? 1 : 0,
      isCollapsed: !courante,
      getRangeAt: () => courante!.range,
      toString: () => courante?.texte ?? "",
    }),
  })
  const envoyes: string[] = []
  const vue = document.querySelector<HTMLElement>(".chat-view")!
  const retirer = installerCiter(vue, () => ({ texte: "Citer", nom: "Citer ce passage" }), (texte) => envoyes.push(texte))
  poses.push(retirer)
  const evenement = (cible: EventTarget, type: string) => {
    const e = new window.Event(type, { bubbles: true, cancelable: true }) as unknown as Event // type de happy-dom
    cible.dispatchEvent(e)
    return e
  }
  const touche = (key: string) => {
    const e = new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }) as unknown as Event // idem
    document.activeElement?.dispatchEvent(e)
    return e
  }
  const bouton = () => document.querySelector<HTMLButtonElement>('button[data-kua="citer"]')
  const selectionner = (borne: Borne, texte: string) => {
    const range = document.createRange()
    range.setStart(element(borne.debut), 0)
    const fin = element(borne.fin ?? borne.debut)
    range.setEnd(fin, borne.finDecalage ?? fin.childNodes.length)
    courante = { range, texte }
    evenement(document, "selectionchange")
  }
  const vider = () => {
    courante = undefined
    evenement(document, "selectionchange")
  }
  const visible = () => bouton()?.hidden === false
  return { document, element, envoyes, evenement, touche, bouton, selectionner, vider, visible, retirer }
}

describe("kua citer", () => {
  it("met chaque ligne en citation, paragraphes compris", () => {
    expect(mettreEnCitation("Une ligne")).toBe("> Une ligne")
    expect(mettreEnCitation("Un\n\nDeux")).toBe("> Un\n>\n> Deux")
    expect(mettreEnCitation("\n\nUn\r\nDeux\n\n")).toBe("> Un\n> Deux")
  })

  it("cite un bloc de code tel quel, retraits compris", () => {
    expect(mettreEnCitation("    return prix\n\tfin")).toBe(">     return prix\n> \tfin")
  })

  it("ne coupe pas un long passage", () => {
    const passage = Array.from({ length: 5_000 }, (_, i) => `ligne ${i}`).join("\n")
    const cite = mettreEnCitation(passage).split("\n")
    expect(cite).toHaveLength(5_000)
    expect(cite.at(-1)).toBe("> ligne 4999")
  })

  it("ne cite rien d'une sélection blanche", () => {
    expect(mettreEnCitation("  \n\t\n ")).toBe("")
  })

  it("montre le bouton, nommé, dans une réponse et dans une demande", () => {
    const vue = panneau()
    vue.selectionner({ debut: "reponse" }, "Un\n\nDeux")
    expect(vue.visible()).toBe(true)
    expect(vue.bouton()?.textContent).toBe("Citer")
    expect(vue.bouton()?.getAttribute("aria-label")).toBe("Citer ce passage")
    vue.vider()
    expect(vue.visible()).toBe(false)
    vue.selectionner({ debut: "demande" }, "Ma demande")
    expect(vue.visible()).toBe(true)
  })

  it("ne montre rien pour l'en-tête, une carte d'outil ou d'accord, la réflexion, le composeur ni hors du panneau", () => {
    const vue = panneau()
    for (const id of ["entete", "sous", "reflexion", "accord", "saisie", "ailleurs"]) {
      vue.selectionner({ debut: id }, "texte")
      expect(`${id} ${vue.visible()}`).toBe(`${id} false`)
    }
  })

  it("ne montre rien quand la sélection déborde sur un autre message", () => {
    const vue = panneau()
    vue.selectionner({ debut: "demande", fin: "p1" }, "Ma demande\nUn")
    expect(vue.visible()).toBe(false)
  })

  it("accepte le triple clic, dont la fin touche le bloc suivant sans rien y prendre", () => {
    const vue = panneau()
    vue.selectionner({ debut: "demande", fin: "reponse", finDecalage: 0 }, "Ma demande\n")
    expect(vue.visible()).toBe(true)
  })

  it("attend que la souris soit relâchée", async () => {
    const vue = panneau()
    vue.evenement(vue.element("reponse"), "mousedown")
    vue.selectionner({ debut: "reponse" }, "Un")
    expect(vue.visible()).toBe(false)
    vue.evenement(vue.element("reponse"), "mouseup")
    await new Promise((fin) => setTimeout(fin, 10))
    expect(vue.visible()).toBe(true)
  })

  it("disparaît au défilement, et à Échap sans que la touche aille interrompre l'agent", () => {
    const vue = panneau()
    vue.selectionner({ debut: "reponse" }, "Un")
    vue.evenement(vue.document.querySelector(".message-list")!, "scroll")
    expect(vue.visible()).toBe(false)
    vue.selectionner({ debut: "reponse" }, "Un")
    expect(vue.touche("Escape").defaultPrevented).toBe(true)
    expect(vue.visible()).toBe(false)
    expect(vue.touche("Escape").defaultPrevented).toBe(false)
  })

  it("se rejoint au clavier par Tab et cite", () => {
    const vue = panneau()
    vue.selectionner({ debut: "reponse" }, "Un\nDeux")
    expect(vue.touche("Tab").defaultPrevented).toBe(true)
    expect(vue.document.activeElement).toBe(vue.bouton())
    vue.bouton()!.click()
    expect(vue.envoyes).toEqual(["> Un\n> Deux\n\n"])
    expect(vue.visible()).toBe(false)
  })

  it("garde la sélection au clic et laisse la copie tranquille", () => {
    const vue = panneau()
    vue.selectionner({ debut: "reponse" }, "Un")
    expect(vue.evenement(vue.bouton()!, "mousedown").defaultPrevented).toBe(true)
    expect(vue.visible()).toBe(true)
    expect(vue.touche("c").defaultPrevented).toBe(false)
    expect(vue.evenement(vue.document, "copy").defaultPrevented).toBe(false)
  })

  it("retiré, il ne laisse ni bouton ni écoute", () => {
    const vue = panneau()
    vue.retirer()
    vue.selectionner({ debut: "reponse" }, "Un")
    expect(vue.bouton()).toBeNull()
  })

  it("place le bouton sous la fin du passage, au-dessus s'il n'y a pas la place, toujours dans la fenêtre", () => {
    const bouton = { width: 60, height: 28 }
    const fenetre = { width: 300, height: 600 }
    const rect = (top: number, right: number) => ({ top, bottom: top + 20, right })
    expect(placer(rect(100, 200), rect(100, 200), bouton, fenetre)).toEqual({ left: 140, top: 126 })
    expect(placer(rect(560, 200), rect(570, 200), bouton, fenetre)).toEqual({ left: 140, top: 526 })
    expect(placer(rect(100, 20), rect(100, 20), bouton, fenetre).left).toBe(8)
    expect(placer(rect(100, 900), rect(100, 900), bouton, fenetre).left).toBe(232)
    expect(placer(rect(-500, 200), rect(900, 200), bouton, fenetre).top).toBe(8)
  })

  it("le chat le monte avec le composeur, jamais en lecture seule", () => {
    const chat = readFileSync(path.join(webview, "src/components/chat/ChatView.tsx"), "utf8")
    const bloc = chat.slice(chat.indexOf("<Show when={ownsPrompts() && !props.readonly}>"))
    expect(bloc.slice(0, bloc.indexOf("</Show>"))).toContain("<CiterKua />")
  })

  for (const [scenario, nom] of [
    ["ajout", "composeur réel : le passage s'ajoute au brouillon, curseur après, et rien ne part"],
    ["envoi", "composeur réel : deux citations puis une question partent ensemble à l'envoi"],
  ] as const) {
    it(nom, async () => {
      const fichier = await (paquet ??= construire())
      const joue = Bun.spawnSync(["bun", fichier, scenario], { cwd: webview, stdout: "pipe", stderr: "pipe" })
      expect(joue.exitCode, (joue.stdout.toString() + joue.stderr.toString()).slice(-4000)).toBe(0)
    }, 45_000)
  }
})

// Comme composeur.test.ts : la fixture est construite une fois, puis jouée dans un processus Bun à part.
let paquet: Promise<string> | undefined
async function construire() {
  const solid = path.dirname(Bun.resolveSync("solid-js/package.json", webview))
  const aliases: Record<string, string> = {
    "solid-js": path.join(solid, "dist/solid.js"),
    "solid-js/web": path.join(solid, "web/dist/web.js"),
    "solid-js/store": path.join(solid, "store/dist/store.js"),
  }
  const commeEsbuild = {
    name: "solid-dedupe",
    setup(ctx: Parameters<NonNullable<Parameters<typeof build>[0]["plugins"]>[number]["setup"]>[0]) {
      ctx.onResolve({ filter: /^solid-js(\/web|\/store)?$/ }, (args) => ({ path: aliases[args.path] }))
      ctx.onResolve({ filter: /\?worker&url$/ }, (args) => ({ path: args.path, namespace: "worker-url" }))
      ctx.onLoad({ filter: /.*/, namespace: "worker-url" }, () => ({
        contents: "export default undefined",
        loader: "js",
      }))
    },
  }
  const result = await build({
    entryPoints: [path.join(racine, "tests/fixtures/kua/citer.tsx")],
    bundle: true,
    conditions: ["browser"],
    external: ["happy-dom"],
    format: "esm",
    logLevel: "silent",
    loader: { ".css": "empty", ".svg": "dataurl" },
    platform: "node",
    plugins: [commeEsbuild, solidPlugin()],
    target: "es2022",
    write: false,
  })
  const fichier = path.join(racine, `.citer-${crypto.randomUUID()}.mjs`)
  await Bun.write(fichier, result.outputFiles[0]!.contents)
  return fichier
}
afterAll(async () => {
  if (paquet) await paquet.then((fichier) => rmSync(fichier, { force: true }))
})
