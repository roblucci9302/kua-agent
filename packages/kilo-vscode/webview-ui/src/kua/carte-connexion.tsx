// kua_change: fichier propre à Kua (N6, « la connexion perdue »).
// Carte de la panne A (maquette Page-Pannes), rendue par MessageList à la suite du fil tant que la session courante
// attend le retour de la connexion au modèle (état « offline » du moteur, session/network.ts) : pictogramme Refusé,
// « Kua ne joint pas ses modèles », « Vérifie ta connexion. Ta demande est gardée. » et Réessayer, qui répond tout de
// suite à l'attente du moteur (message kuaReessayerConnexion, src/kua/connexion.ts). Le moteur reprend seul dès que
// sa sonde joint le fournisseur ; la carte part avec l'état « offline ». Modèle encore injoignable après Réessayer :
// nouvelle attente, la carte reste. Le texte brut du moteur part au journal de la vue, jamais à l'écran. Même forme
// que la carte d'erreur (kilo-ui/src/styles/kua/kua-carte-erreur.css), cas « connexion ».
import { Show, createEffect } from "solid-js"
import { useSession } from "../context/session"
import { useLanguage } from "../context/language"
import { useVSCode } from "../context/vscode"
import { IconeRefuse } from "./carte-erreur"
import { texteKua } from "./textes"

export function CarteConnexionKua() {
  const session = useSession()
  const language = useLanguage()
  const vscode = useVSCode()
  const texte = (cle: string) => texteKua(language.locale(), `kua.erreur.connexion.${cle}`) ?? ""
  const horsLigne = () => {
    const info = session.statusInfo()
    return info.type === "offline" ? session.currentSessionID() : undefined
  }

  // Le détail technique, pour qui lit le journal de la vue ; jamais à l'écran.
  createEffect(() => {
    const info = session.statusInfo()
    if (info.type === "offline") console.warn("[Kua] carte de connexion :", info.message)
  })

  return (
    <Show when={horsLigne()}>
      {(id) => (
        <div data-kua="carte-erreur" data-cas="connexion" role="alert">
          <span data-slot="kua-erreur-titre">
            <IconeRefuse />
            {texte("titre")}
          </span>
          <p data-slot="kua-erreur-phrase">{texte("phrase")}</p>
          <div data-slot="kua-erreur-actions">
            <button
              type="button"
              data-kua="reessayer"
              data-variante="principal"
              onClick={() => vscode.postMessage({ type: "kuaReessayerConnexion", sessionID: id() })}
            >
              {language.t("common.retry")}
            </button>
          </div>
        </div>
      )}
    </Show>
  )
}
