// kua_change: fichier propre à Kua (M12c-2, partie c). La carte d'une page d'un site inconnu : le moteur marque la demande
// (`opencode/src/kua/pages-lecture.ts`), la carte nomme le site et montre l'adresse, qui part telle quelle sur internet.
import { Show } from "solid-js"
import { displayText } from "../components/chat/permission-dock-utils"
import { useLanguage } from "../context/language"
import { resolveTemplate } from "../context/language-utils"
import type { PermissionRequest } from "../types/messages"
import { texteKua } from "./textes"

export interface PageWeb {
  readonly site: string
  readonly adresse: string
}

const SIGNES_COURTS = 160
const SIGNES_DU_DEBUT = 100
const SIGNES_DE_FIN = 40

/** La page que cette carte demande ; `undefined` pour toute autre, ou si l'adresse ne se lit pas : la carte ordinaire la montre. */
export function lirePageWeb({ toolName, args }: Pick<PermissionRequest, "toolName" | "args">): PageWeb | undefined {
  const url: unknown = args?.url
  if (toolName !== "webfetch" || args?.siteInconnu !== true || typeof url !== "string" || !URL.canParse(url)) return undefined
  return { site: displayText(new URL(url).host), adresse: displayText(url) }
}

export function titrePageWeb(langue: string, { site }: PageWeb) {
  return resolveTemplate(texteKua(langue, "kua.page.titre") ?? "", { site })
}

/** L'accord vaut pour le site jusqu'à la fin de la conversation : le bouton ne dit pas « une fois ». */
export const accepterPageWeb = (langue: string) => texteKua(langue, "kua.page.accepter")

/** Coupée au milieu quand elle est longue : ce qu'on y cache se met plutôt à la fin. */
const coupee = (adresse: string) => `${adresse.slice(0, SIGNES_DU_DEBUT)} … ${adresse.slice(-SIGNES_DE_FIN)}`

export function AdresseDeLaPage(props: { page: PageWeb }) {
  const language = useLanguage()
  const texte = (cle: "suite" | "entiere") => texteKua(language.locale(), `kua.page.${cle}`)
  const longue = () => props.page.adresse.length > SIGNES_COURTS
  return (
    <>
      <div data-slot="permission-hint" data-wrap>
        <code data-kua="page-adresse">{longue() ? coupee(props.page.adresse) : props.page.adresse}</code>
      </div>
      <Show when={longue()}>
        <details data-slot="permission-hint" data-wrap data-kua="page-entiere">
          <summary>{texte("entiere")}</summary>
          <code>{props.page.adresse}</code>
        </details>
      </Show>
      <div data-slot="permission-hint" data-wrap data-kua="page-suite">
        {texte("suite")}
      </div>
    </>
  )
}
