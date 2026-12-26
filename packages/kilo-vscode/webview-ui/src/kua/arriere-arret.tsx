// kua_change: fichier propre à Kua : « Arrêter » sur la carte d'une commande en arrière-plan, et son état lu au moteur.
import { Button } from "@kilocode/kilo-ui/button"
import { type Accessor, type Component, createEffect, createMemo, createSignal, on, onCleanup, Show } from "solid-js"
import { useLanguage } from "../context/language"
import { useSession } from "../context/session"
import { useVSCode } from "../context/vscode"
import { aSurveiller, cliquer, derniereCarte, ligneArret, recevoir, type SuiviArret, SUIVI_VIDE } from "./arriere"
import { texteKua } from "./textes"

const RELECTURE_MS = 2_000

interface Carte {
  sessionID?: string
  partID?: string
  status?: string
}

export function suivreArriere(props: Carte, processus: Accessor<string | undefined>) {
  const vscode = useVSCode()
  const session = useSession()
  const [suivi, setSuivi] = createSignal<SuiviArret>(SUIVI_VIDE)
  const derniere = createMemo(() => {
    const [sid, id] = [props.sessionID, processus()]
    return !!sid && !!id && derniereCarte(session.getSessionToolParts(sid), id) === props.partID
  })
  const demander = (geste: "etat" | "arreter") => {
    const [sessionID, processID] = [props.sessionID, processus()]
    if (sessionID && processID) vscode.postMessage({ type: "kuaArriere", geste, sessionID, processID })
  }

  // Les réponses d'une autre carte de la même commande valent aussi pour celle-ci.
  onCleanup(
    vscode.onMessage((message) => {
      if (message.type !== "kuaArriere") return
      if (message.sessionID !== props.sessionID || message.processID !== processus()) return
      setSuivi((avant) => recevoir(avant, message))
    }),
  )
  createEffect(on([processus, () => props.sessionID, () => props.status, derniere], () => demander("etat")))
  const surveiller = createMemo(() => aSurveiller(suivi(), derniere()))
  createEffect(() => {
    if (!surveiller()) return
    const horloge = setInterval(() => demander("etat"), RELECTURE_MS)
    onCleanup(() => clearInterval(horloge))
  })

  return {
    etat: () => suivi().etat,
    ligne: createMemo(() => ligneArret(suivi(), derniere())),
    arreter: () => {
      setSuivi(cliquer)
      demander("arreter")
    },
  }
}

export const ArretArriere: Component<{ suivi: ReturnType<typeof suivreArriere>; commande?: string }> = (props) => {
  const language = useLanguage()
  const texte = (cle: string) => texteKua(language.locale(), cle) ?? ""
  const ligne = () => props.suivi.ligne()
  const note = () => {
    const cle = ligne().note
    if (!cle) return undefined
    return cle.startsWith("kua.arriere.etat.") ? `${texte("kua.arriere.arret.note")} ${texte(cle)}` : texte(cle)
  }
  return (
    <Show when={ligne().bouton || ligne().note}>
      <div
        data-slot="kua-arriere-arret"
        style={{ display: "flex", "align-items": "center", gap: "8px", padding: "4px 0" }}
      >
        <Show when={ligne().bouton}>
          {(bouton) => (
            <Button
              data-slot="kua-arriere-arreter"
              variant="secondary"
              size="small"
              disabled={bouton() === "encours"}
              aria-label={
                bouton() === "encours"
                  ? texte("kua.arriere.arret.encours")
                  : [texte("kua.arriere.arret.nom"), props.commande].filter(Boolean).join(" : ")
              }
              onClick={props.suivi.arreter}
            >
              {texte(bouton() === "encours" ? "kua.arriere.arret.encours" : "kua.arriere.arret.bouton")}
            </Button>
          )}
        </Show>
        <span role="status" class="text-12-regular text-text-weak">
          {note()}
        </span>
      </div>
    </Show>
  )
}
