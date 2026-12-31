// kua_change: fichier propre à Kua (carnets Jupyter). La carte d'un carnet, modifié ou exécuté : le geste en une phrase, le vrai
// fichier si le chemin passe par un lien, où le code s'exécute, et le texte entier de la cellule. La lecture de la demande : `carnet-lecture.ts`.
import { Show } from "solid-js"
import { useLanguage } from "../context/language"
import { texteCarnet, titreDuCarnet, titreDuTexte, type Carnet } from "./carnet-lecture"

export function GesteDuCarnet(props: { carnet: Carnet }) {
  const language = useLanguage()
  return (
    <>
      <div data-slot="permission-hint" data-wrap data-kua="carnet-geste">
        {titreDuCarnet(language.locale(), props.carnet)}
      </div>
      <Show when={props.carnet.vrai}>
        {(vrai) => (
          <div data-slot="permission-hint" data-wrap data-kua="carnet-vrai">
            {texteCarnet(language.locale(), "vrai", { vrai: vrai() })}
          </div>
        )}
      </Show>
      <Show when={props.carnet.action === "execute"}>
        <div data-slot="permission-hint" data-wrap data-kua="carnet-avertissement">
          {texteCarnet(language.locale(), "avertissement")}
        </div>
      </Show>
      <Show when={props.carnet.texte}>
        {(texte) => (
          <div data-slot="permission-input" data-kua="carnet-texte">
            <div data-slot="permission-input-label" data-kua="carnet-lignes">
              {titreDuTexte(language.locale(), props.carnet)}
            </div>
            <div data-slot="permission-input-code">
              <code>{texte()}</code>
            </div>
          </div>
        )}
      </Show>
      <Show when={props.carnet.texte === ""}>
        <div data-slot="permission-hint" data-wrap data-kua="carnet-vide">
          {texteCarnet(language.locale(), "vide")}
        </div>
      </Show>
    </>
  )
}
