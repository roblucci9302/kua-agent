// kua_change: fichier propre à Kua : l'onglet « Complétion » des Réglages. Il n'existe que si l'extension dit que la
// complétion est enregistrée ; chaque choix lui est envoyé, et la page montre ce qu'elle répond.
import { For, Show, createSignal, onCleanup, onMount } from "solid-js"
import type { Component } from "solid-js"
import { Button } from "@kilocode/kilo-ui/button"
import { Card } from "@kilocode/kilo-ui/card"
import { Switch } from "@kilocode/kilo-ui/switch"
import { TextField } from "@kilocode/kilo-ui/text-field"
import type { Avis, EtatCompletion, MessageCompletion } from "../../../src/kua/completion-reglages"
import SettingsRow from "../components/settings/SettingsRow"
import { useLanguage } from "../context/language"
import { useVSCode } from "../context/vscode"
import { apresGeste, heure, phraseAvis, phraseEtat } from "./completion-phrases"
import { textesCompletion } from "./completion-textes"
import type { Dire } from "./completion-textes"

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
  const dire: Dire = (cle, valeurs) => textesCompletion(language.locale())(cle, valeurs)
  const [saisie, setSaisie] = createSignal("")
  const [avis, setAvis] = createSignal<Avis>()
  const envoyer = (message: MessageCompletion) => vscode.postMessage(message)
  let racine: HTMLDivElement | undefined
  /** Le bouton cliqué disparaît avec la réponse : où reposer le focus. */
  let aViser: string[] = []
  const viser = (...reperes: string[]) => {
    aViser = reperes
  }
  const poser = () => {
    const cible = aViser
      .map((repere) => racine?.querySelector<HTMLElement>(`[data-focus="${repere}"] :is(button, input)`))
      .find((un) => un)
    aViser = []
    cible?.focus()
  }
  onCleanup(
    vscode.onMessage((message) => {
      if (message.type !== "kuaCompletionEtat") return
      const suite = apresGeste(message)
      if (!suite) return
      if (suite.vider) setSaisie("")
      setAvis(suite.avis)
      // Après que la page a redessiné.
      queueMicrotask(poser)
    }),
  )
  const lue = () => (props.etat?.presente ? props.etat : undefined)

  onMount(() => {
    const horloge = setInterval(() => envoyer({ type: "kuaCompletion", geste: "lire" }), RELECTURE_MS)
    onCleanup(() => clearInterval(horloge))
  })

  const ajouter = () => {
    if (!saisie().trim()) return
    envoyer({ type: "kuaCompletion", geste: "ecarter", valeur: saisie() })
  }

  const reprise = (jusqua: number | undefined) =>
    jusqua === undefined
      ? dire("kua.completion.pause.fermeture")
      : dire("kua.completion.pause.jusqua", { heure: heure(jusqua, language.locale()) })

  return (
    <Show when={lue()}>
      {(completion) => (
        <div data-component="kua-completion-settings" ref={racine}>
          {/* Présentes avant leur texte, pour que son arrivée soit annoncée. */}
          <div aria-live="polite">
            <Show when={phraseEtat(dire, language.locale(), completion().etat)}>
              {(phrase) => <Card>{phrase()}</Card>}
            </Show>
          </div>
          <div role="alert">
            <Show when={phraseAvis(dire, avis())}>{(phrase) => <Card>{phrase()}</Card>}</Show>
          </div>
          <Card>
            <SettingsRow
              title={dire("kua.completion.proposer.titre")}
              description={dire("kua.completion.proposer.aide")}
            >
              <Switch
                checked={completion().allumee}
                onChange={(valeur) => envoyer({ type: "kuaCompletion", geste: "allumer", valeur })}
                hideLabel
              >
                {dire("kua.completion.proposer.titre")}
              </Switch>
            </SettingsRow>
            <SettingsRow
              title={dire("kua.completion.pause.titre")}
              description={
                completion().pause ? reprise(completion().pause?.jusqua) : dire("kua.completion.pause.aide")
              }
              last
            >
              <div data-focus="pause">
                <Show
                  when={!completion().pause}
                  fallback={
                    <Button
                      variant="secondary"
                      size="small"
                      onClick={() => {
                        viser("pause")
                        envoyer({ type: "kuaCompletion", geste: "reprendre" })
                      }}
                    >
                      {dire("kua.completion.reprendre")}
                    </Button>
                  }
                >
                  <div style={{ display: "flex", "flex-wrap": "wrap", "justify-content": "flex-end", gap: "4px" }}>
                    <For each={DUREES}>
                      {(valeur) => (
                        <Button
                          variant="secondary"
                          size="small"
                          onClick={() => {
                            viser("pause")
                            envoyer({ type: "kuaCompletion", geste: "pause", valeur })
                          }}
                        >
                          {dire(`kua.completion.pause.${valeur}`)}
                        </Button>
                      )}
                    </For>
                  </div>
                </Show>
              </div>
            </SettingsRow>
          </Card>
          <h4 style={{ "margin-top": "16px", "margin-bottom": "8px" }}>{dire("kua.completion.ecartes.titre")}</h4>
          <Card>
            <SettingsRow
              title={dire("kua.completion.ecartes.ajouter")}
              description={dire(
                completion().ecartes.length >= 100 ? "kua.completion.avis.pleine" : "kua.completion.ecartes.aide",
              )}
              last={completion().ecartes.length === 0}
            >
              <div data-focus="ajout" style={{ display: "flex", gap: "4px", "align-items": "center" }}>
                <TextField
                  value={saisie()}
                  placeholder=".md"
                  onChange={(valeur) => {
                    // La frappe suivante efface l'explication.
                    if (valeur !== saisie()) setAvis(undefined)
                    setSaisie(valeur)
                  }}
                  onKeyDown={(touche: KeyboardEvent) => touche.key === "Enter" && ajouter()}
                  hideLabel
                  label={dire("kua.completion.ecartes.titre")}
                />
                <Button variant="secondary" size="small" onClick={ajouter}>
                  {dire("kua.completion.ecartes.ajouter")}
                </Button>
              </div>
            </SettingsRow>
            <For each={completion().ecartes}>
              {(nom, rang) => (
                <SettingsRow title={nom} last={rang() === completion().ecartes.length - 1}>
                  <div data-focus={`retirer-${rang()}`}>
                    <Button
                      variant="ghost"
                      size="small"
                      aria-label={dire("kua.completion.ecartes.retirerNom", { nom })}
                      onClick={() => {
                        // Le suivant, sinon le précédent, sinon le champ d'ajout.
                        viser(`retirer-${rang()}`, `retirer-${rang() - 1}`, "ajout")
                        envoyer({ type: "kuaCompletion", geste: "retirer", valeur: nom })
                      }}
                    >
                      {dire("kua.completion.ecartes.retirer")}
                    </Button>
                  </div>
                </SettingsRow>
              )}
            </For>
          </Card>
        </div>
      )}
    </Show>
  )
}
