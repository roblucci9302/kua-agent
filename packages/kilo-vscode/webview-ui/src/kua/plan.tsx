// kua_change: fichier propre à Kua (« le plan dans la conversation »). Sous le lien de la carte de fin de plan : le plan en
// entier, replié quand il est long, tenu à jour par l'application (src/kua/plan-affiche.ts), et le bouton « Modifier ».
// Écrit par une IA : ses balises s'affichent en texte, jamais interprétées.
import { Show, createEffect, createSignal, onCleanup } from "solid-js"
import { Markdown } from "@kilocode/kilo-ui/markdown"
import { useVSCode } from "../context/vscode"
import { useLanguage } from "../context/language"
import { texteKua } from "./textes"

/** La hauteur, en pixels, au-delà de laquelle le plan est replié. */
const HAUTEUR_REPLIEE = 260

export function PlanAffiche(props: { chemin: string; sessionID: string }) {
  const vscode = useVSCode()
  const language = useLanguage()
  // undefined : pas encore de réponse ; null : le plan ne peut pas être montré.
  const [texte, setTexte] = createSignal<string | null>()
  const [deborde, setDeborde] = createSignal(false)
  const [tout, setTout] = createSignal(false)
  const dire = (cle: string) => texteKua(language.locale(), `kua.plan.${cle}`)

  onCleanup(
    vscode.onMessage((message) => {
      if (message.type !== "kuaPlan") return
      if (message.chemin !== props.chemin || message.sessionID !== props.sessionID) return
      setTexte(message.texte)
    }),
  )
  const demander = (type: "kuaPlanSuivre" | "kuaPlanModifier") =>
    vscode.postMessage({ type, chemin: props.chemin, sessionID: props.sessionID })
  createEffect(() => demander("kuaPlanSuivre"))

  // Le Markdown se dessine après coup et le panneau change de largeur : on mesure à chaque changement de taille.
  const mesurer = (corps: HTMLDivElement) => {
    const observateur = new ResizeObserver(() => setDeborde(corps.offsetHeight > HAUTEUR_REPLIEE))
    observateur.observe(corps)
    onCleanup(() => observateur.disconnect())
  }
  const replie = () => deborde() && !tout()

  return (
    <div data-kua="plan">
      <Show when={texte() === null}>
        <p data-kua="plan-absent">{dire("absent")}</p>
      </Show>
      <Show when={typeof texte() === "string"}>
        <div
          data-kua="plan-cadre"
          data-replie={replie()}
          style={{ "max-height": replie() ? `${HAUTEUR_REPLIEE}px` : "none" }}
        >
          <div data-kua="plan-corps" ref={mesurer}>
            <Markdown text={texte() ?? ""} balisesEnTexte />
          </div>
        </div>
        <div data-kua="plan-actions">
          <Show when={deborde()}>
            <button type="button" data-kua="plan-plier" aria-expanded={tout()} onClick={() => setTout((avant) => !avant)}>
              {dire(tout() ? "replier" : "tout")}
            </button>
          </Show>
          <button type="button" data-kua="plan-modifier" onClick={() => demander("kuaPlanModifier")}>
            {dire("modifier")}
          </button>
        </div>
      </Show>
    </div>
  )
}
