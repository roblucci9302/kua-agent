// kua_change: fichier propre à Kua : l'onglet « Complétion » des Réglages. Il n'existe que si l'extension dit que la
// complétion est enregistrée ; chaque choix lui est envoyé, et la page montre ce qu'elle répond.
import { For, Show, createSignal, onCleanup, onMount } from "solid-js"
import type { Component } from "solid-js"
import { Button } from "@kilocode/kilo-ui/button"
import { Card } from "@kilocode/kilo-ui/card"
import { Switch } from "@kilocode/kilo-ui/switch"
import { TextField } from "@kilocode/kilo-ui/text-field"
import type { EtatCompletion, MessageCompletion } from "../../../src/kua/completion-reglages"
import SettingsRow from "../components/settings/SettingsRow"
import { useLanguage } from "../context/language"
import { useVSCode } from "../context/vscode"
import { heure, phraseEtat } from "./completion-phrases"

/** Tant que l'onglet est à l'écran : une limite, une pause finie ou un choix fait dans une autre fenêtre s'y voient. */
const RELECTURE_MS = 5_000

/** Ce que l'extension dit de la complétion ; `undefined` : pas encore de réponse. */
export function useCompletionKua() {
  const vscode = useVSCode()
  const [etat, setEtat] = createSignal<EtatCompletion>()
  onCleanup(
    vscode.onMessage((message) => {
      if (message.type === "kuaCompletionEtat") setEtat(message.completion)
    }),
  )
  onMount(() => vscode.postMessage({ type: "kuaCompletion", geste: "lire" }))
  return etat
}

const DUREES = ["10min", "1h", "fenetre"] as const

export const CompletionTab: Component<{ etat: EtatCompletion | undefined }> = (props) => {
  const vscode = useVSCode()
  const language = useLanguage()
  const [saisie, setSaisie] = createSignal("")
  const envoyer = (message: MessageCompletion) => vscode.postMessage(message)
  const lue = () => (props.etat?.presente ? props.etat : undefined)

  onMount(() => {
    const horloge = setInterval(() => envoyer({ type: "kuaCompletion", geste: "lire" }), RELECTURE_MS)
    onCleanup(() => clearInterval(horloge))
  })

  const ajouter = () => {
    if (!saisie().trim()) return
    envoyer({ type: "kuaCompletion", geste: "ecarter", valeur: saisie() })
    setSaisie("")
  }

  const reprise = (jusqua: number | undefined) =>
    jusqua === undefined
      ? language.t("kua.completion.pause.fermeture")
      : language.t("kua.completion.pause.jusqua", { heure: heure(jusqua, language.locale()) })

  return (
    <Show when={lue()}>
      {(completion) => (
        <div data-component="kua-completion-settings">
          <Show when={phraseEtat(language.t, language.locale(), completion().etat)}>
            {(phrase) => (
              <Card>
                <span role="status">{phrase()}</span>
              </Card>
            )}
          </Show>
          <Card>
            <SettingsRow
              title={language.t("kua.completion.proposer.titre")}
              description={language.t("kua.completion.proposer.aide")}
            >
              <Switch
                checked={completion().allumee}
                onChange={(valeur) => envoyer({ type: "kuaCompletion", geste: "allumer", valeur })}
                hideLabel
              >
                {language.t("kua.completion.proposer.titre")}
              </Switch>
            </SettingsRow>
            <SettingsRow
              title={language.t("kua.completion.pause.titre")}
              description={
                completion().pause ? reprise(completion().pause?.jusqua) : language.t("kua.completion.pause.aide")
              }
              last
            >
              <Show
                when={!completion().pause}
                fallback={
                  <Button
                    variant="secondary"
                    size="small"
                    onClick={() => envoyer({ type: "kuaCompletion", geste: "reprendre" })}
                  >
                    {language.t("kua.completion.reprendre")}
                  </Button>
                }
              >
                <div style={{ display: "flex", "flex-wrap": "wrap", gap: "4px" }}>
                  <For each={DUREES}>
                    {(valeur) => (
                      <Button
                        variant="secondary"
                        size="small"
                        onClick={() => envoyer({ type: "kuaCompletion", geste: "pause", valeur })}
                      >
                        {language.t(`kua.completion.pause.${valeur}`)}
                      </Button>
                    )}
                  </For>
                </div>
              </Show>
            </SettingsRow>
          </Card>
          <h4>{language.t("kua.completion.ecartes.titre")}</h4>
          <Card>
            <SettingsRow
              title={language.t("kua.completion.ecartes.ajouter")}
              description={language.t(
                completion().refus ? "kua.completion.ecartes.refus" : "kua.completion.ecartes.aide",
              )}
              last={completion().ecartes.length === 0}
            >
              <div style={{ display: "flex", gap: "4px", "align-items": "center" }}>
                <TextField
                  value={saisie()}
                  placeholder=".md"
                  onChange={setSaisie}
                  onKeyDown={(touche: KeyboardEvent) => touche.key === "Enter" && ajouter()}
                  hideLabel
                  label={language.t("kua.completion.ecartes.titre")}
                />
                <Button variant="secondary" size="small" onClick={ajouter}>
                  {language.t("kua.completion.ecartes.ajouter")}
                </Button>
              </div>
            </SettingsRow>
            <For each={completion().ecartes}>
              {(nom, rang) => (
                <SettingsRow title={nom} last={rang() === completion().ecartes.length - 1}>
                  <Button
                    variant="ghost"
                    size="small"
                    aria-label={language.t("kua.completion.ecartes.retirerNom", { nom })}
                    onClick={() => envoyer({ type: "kuaCompletion", geste: "retirer", valeur: nom })}
                  >
                    {language.t("kua.completion.ecartes.retirer")}
                  </Button>
                </SettingsRow>
              )}
            </For>
          </Card>
        </div>
      )}
    </Show>
  )
}
