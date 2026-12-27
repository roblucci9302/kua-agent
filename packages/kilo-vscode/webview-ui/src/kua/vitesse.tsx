// kua_change: fichier propre à Kua (M4b-2, « vitesse et panne »).
// À quelle vitesse un modèle consomme la limite, à droite de son nom dans les deux menus des modèles
// (components/shared/ModelSelector.tsx et agent-manager/MultiModelSelector.tsx) : « ×2,8 », ou « ×1 » pour le plus léger ;
// une phrase au survol, et pour un lecteur d'écran. La table vient de notre serveur (`vitesses` du message
// `providersLoaded`, src/kua/acces.ts) ; un modèle qui n'y est pas ne montre rien.
import { Show } from "solid-js"
import { Tooltip } from "@kilocode/kilo-ui/tooltip"
import { useLanguage } from "../context/language"
import { useProvider } from "../context/provider"
import { FOURNISSEUR_KUA } from "./fournisseur"
import { texteKua } from "./textes"

/** Le signe et sa phrase, dans la langue de Kua : au dixième, et sans « ,0 ». */
function texteVitesse(langue: string, vitesse: number): { signe: string; phrase: string } {
  const fois = new Intl.NumberFormat(langue === "fr" ? "fr" : "en", { maximumFractionDigits: 1 }).format(vitesse)
  const phrase = texteKua(langue, fois === "1" ? "kua.vitesse.leger" : "kua.vitesse.fois") ?? ""
  return { signe: `×${fois}`, phrase: phrase.replace("{{fois}}", fois) }
}

export function VitesseKua(props: { model: { providerID: string; id: string } }) {
  const provider = useProvider()
  const language = useLanguage()
  const texte = () => {
    const vitesse = props.model.providerID === FOURNISSEUR_KUA ? provider.vitesses()[props.model.id] : undefined
    return vitesse === undefined ? undefined : texteVitesse(language.locale(), vitesse)
  }
  return (
    <Show when={texte()}>
      {(vu) => (
        <Tooltip value={vu().phrase} placement="top">
          <span data-kua="vitesse" role="img" aria-label={vu().phrase}>
            {vu().signe}
          </span>
        </Tooltip>
      )}
    </Show>
  )
}
