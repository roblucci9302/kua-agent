// kua_change: fichier propre à Kua (« les balises dans le texte »). Une balise HTML écrite par l'IA dans son texte ou
// sa réflexion se voit comme du texte. Le réglage est passé à `marked.parse` : sans lui, rien ne change.
import type { MarkedExtension, MarkedOptions } from "marked"

export const BALISES_EN_TEXTE: MarkedOptions & { kuaBalisesEnTexte: true } = { kuaBalisesEnTexte: true }

const demande = (options: object) => "kuaBalisesEnTexte" in options && options.kuaBalisesEnTexte === true

// Les seules balises qui restent des éléments.
const GARDEE = String.raw`<\/?(?:br|details|summary|kbd|sub|sup)(?=[\s\/>])`
const AUTRE_CHEVRON = new RegExp(`(?!${GARDEE})<`, "gi")
const DEBUT_GARDE = new RegExp(`^ {0,3}${GARDEE}`, "i")

const enTexte = (html: string) => html.replace(AUTRE_CHEVRON, "&lt;")

export const balisesEnTexte: MarkedExtension = {
  tokenizer: {
    // Pas de bloc HTML pour une autre balise : la ligne devient un paragraphe, dont le markdown reste lu.
    html(src) {
      if (!demande(this.options) || DEBUT_GARDE.test(src)) return false
      return undefined
    },
    // Après <script>, <pre> ou <code>, marked n'échappe plus la suite : cet état n'est pas repris.
    tag(src) {
      if (!demande(this.options)) return false
      const trouve = this.rules.inline.tag.exec(src)
      if (!trouve) return false
      return {
        type: "html",
        raw: trouve[0],
        text: trouve[0],
        inLink: this.lexer.state.inLink,
        inRawBlock: false,
        block: false,
      }
    },
  },
  renderer: {
    html({ text }) {
      if (!demande(this.options)) return false
      return enTexte(text)
    },
  },
}

/** Le nom d'un lien est rendu tel qu'écrit par `context/marked.tsx`. */
export const nomDeLien = (nom: string, options: object) => (demande(options) ? enTexte(nom) : nom)
