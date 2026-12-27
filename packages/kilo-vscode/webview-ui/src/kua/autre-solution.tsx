// kua_change: fichier propre à Kua (« après un refus, le panneau parle »).
// Un refus sans message arrête l'agent sans un mot. Sous le fil, quand le tour est fini et que le refus est dans le
// dernier message : une phrase et « Une autre solution », qui envoie une demande ordinaire et visible par le chemin du
// composeur (session.sendMessage, avec le modèle et l'agent choisis). Aucun appel au modèle sans ce clic ; rien chez un
// sous-agent, en lecture seule ou en mission. La forme : kilo-ui/src/styles/kua/kua-carte-erreur.css.
import { createMemo, Show } from "solid-js"
import { formeDuRefus } from "../../../../kilo-ui/src/kua/refus"
import { useSession } from "../context/session"
import { useLanguage } from "../context/language"

export function AutreSolution(props: { readonly?: boolean }) {
  const session = useSession()
  const language = useLanguage()

  // Un tour de mission (/goal) n'a aucun texte écrit par l'utilisateur dans sa demande (même règle que kua/reprise.ts).
  const enMission = () => {
    if (session.currentSession()?.goal?.active) return true
    const demande = session.messages().findLast((message) => message.role === "user")
    return !demande || !session.getParts(demande.id).some((part) => part.type === "text" && !part.synthetic)
  }

  /** Ce que Kua dit sous le refus : « commande » (elle n'a pas été lancée), « outil », ou rien. */
  const refus = createMemo(() => {
    if (props.readonly || session.currentSession()?.parentID) return
    if (session.status() !== "idle" || session.submitting() || session.revert()) return
    const dernier = session.messages().at(-1)
    if (dernier?.role !== "assistant" || enMission()) return
    const outils = session.getParts(dernier.id).flatMap((part) => (part.type === "tool" ? [part] : []))
    const formes = outils.map((part) => (part.state.status === "error" ? formeDuRefus(part.state.error) : undefined))
    // Un refus avec un message dit déjà quoi faire : l'agent l'a reçu.
    if (formes.includes("message") || !formes.includes("seul")) return
    const rienLance = outils.every((part, rang) => part.tool === "bash" && formes[rang] === "seul")
    return rienLance ? "commande" : "outil"
  })

  // Le second clic d'un double clic trouve le message déjà parti.
  const demander = () => {
    if (refus()) session.sendMessage(language.t("kua.apresRefus.demande"))
  }

  return (
    <Show when={refus()}>
      {(cas) => (
        <div data-kua="apres-refus">
          <p>{language.t(`kua.apresRefus.${cas()}`)}</p>
          <button type="button" data-kua="autre-solution" data-variante="secondaire" onClick={demander}>
            {language.t("kua.apresRefus.bouton")}
          </button>
        </div>
      )}
    </Show>
  )
}
