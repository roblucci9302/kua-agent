// kua_change: fichier propre à Kua (M6a, « se connecter à Kua »).
// Les trois étapes de l'écran de connexion (maquettes Page-Connexion, Page-Connexion-Lien et Page-Connexion-Expire) : saisir
// son adresse, ouvrir le lien reçu, lien expiré. Le serveur répond pareil à une adresse non invitée : l'écran ne dit donc
// jamais que le lien est parti, seulement qu'il arrive si l'adresse est invitée.
import { Match, Show, Switch, createEffect, createMemo, createSignal, on, onCleanup, type Accessor } from "solid-js"
import type { EtapeConnexion, MessageConnexion } from "../../../src/kua/compte-etat"
import { texteKua } from "./textes"

const MINUTE_MS = 60_000
/** À quel rythme le bouton bloqué relit l'heure. */
const BATTEMENT_MS = 1_000

type Dire = (message: MessageConnexion) => void
type Etape = { etat: EtapeConnexion; langue: string; dire: Dire }

/** Dans la langue dite par l'extension : la vue n'apprend la sienne qu'une fois le moteur prêt. */
const lireTexte = (props: { langue: string }) => (cle: string) =>
  texteKua(props.langue, `kua.connexion.${cle}`) ?? ""

export function EcranConnexion(props: Etape) {
  const texte = lireTexte(props)
  const etape = createMemo(() => props.etat.etape)
  let titre!: HTMLHeadingElement
  // Le bouton cliqué disparaît avec son étape : sans cela, clavier et lecteur d'écran perdraient leur place.
  createEffect(
    on(
      etape,
      (nom) => {
        if (nom !== "adresse" && document.hasFocus()) titre.focus()
      },
      { defer: true },
    ),
  )
  return (
    <div data-kua="connexion" data-etape={etape()} lang={props.langue}>
      <main data-slot="kua-connexion-carte">
        <Logo />
        <h1 data-kua="connexion-titre" ref={titre} tabIndex={-1}>
          {texte(`${etape()}.titre`)}
        </h1>
        <Switch>
          <Match when={etape() === "adresse"}>
            <EtapeAdresse {...props} />
          </Match>
          <Match when={etape() === "lien"}>
            <EtapeLien {...props} />
          </Match>
          <Match when={etape() === "expire"}>
            <EtapeExpire {...props} />
          </Match>
        </Switch>
      </main>
    </div>
  )
}

function Logo() {
  const { classList } = document.body
  const clair = classList.contains("vscode-light") || classList.contains("vscode-high-contrast-light")
  const icones = (window as { ICONS_BASE_URI?: string }).ICONS_BASE_URI ?? "" // as : posé par la page (src/utils.ts)
  return <img data-slot="kua-connexion-logo" src={`${icones}/${clair ? "kilo-light" : "kilo-dark"}.svg`} alt="" />
}

function EtapeAdresse(props: Etape) {
  const texte = lireTexte(props)
  // Prérempli une fois ; ensuite, ce que l'utilisateur tape n'est jamais réécrit par une réponse.
  const [saisie, setSaisie] = createSignal(props.etat.adresse)
  let champ!: HTMLInputElement
  createEffect(() => {
    if (document.hasFocus()) champ.focus()
  })
  const envoyer = (evenement: SubmitEvent) => {
    evenement.preventDefault()
    if (!props.etat.occupe) props.dire({ type: "kuaConnexion", geste: "envoyer", adresse: saisie() })
  }
  return (
    <>
      <Show when={props.etat.raison}>
        {(raison) => (
          <p data-kua="connexion-raison" data-slot="kua-connexion-phrase" role="status">
            {texte(`raison.${raison()}`)}
          </p>
        )}
      </Show>
      <form data-slot="kua-connexion-actions" noValidate onSubmit={envoyer}>
        <label for="kua-connexion-adresse">{texte("adresse.champ")}</label>
        <input
          data-kua="connexion-adresse"
          id="kua-connexion-adresse"
          ref={champ}
          type="email"
          autocomplete="email"
          spellcheck={false}
          value={saisie()}
          onInput={(evenement) => setSaisie(evenement.currentTarget.value)}
          aria-invalid={props.etat.erreur === "adresse"}
          aria-describedby={props.etat.erreur ? ERREUR_ID : undefined}
        />
        <Erreur etat={props.etat} langue={props.langue} />
        <button data-kua="connexion-envoyer" data-variante="relief" type="submit" disabled={props.etat.occupe}>
          {texte("adresse.envoyer")}
        </button>
      </form>
      <p data-slot="kua-connexion-note">{texte("adresse.invitation")}</p>
    </>
  )
}

function EtapeLien(props: Etape) {
  const texte = lireTexte(props)
  return (
    <>
      <p data-slot="kua-connexion-phrase">
        {texte("lien.arrive")}
        <br />
        <Destinataire etat={props.etat} />
      </p>
      <p data-slot="kua-connexion-suite">
        {texte("lien.ouvre")}
        <strong>{texte("lien.ici")}</strong>
        {texte("lien.connecte")}
      </p>
      <Show when={!props.etat.erreur}>
        <span data-slot="kua-connexion-attente">
          <IconeAttente />
          {texte("lien.attente")}
        </span>
      </Show>
      <Erreur etat={props.etat} langue={props.langue} />
      <div data-slot="kua-connexion-actions">
        <Show when={props.etat.reessayer}>
          <button
            data-kua="connexion-reessayer"
            data-variante="principal"
            type="button"
            disabled={props.etat.occupe}
            onClick={() => props.dire({ type: "kuaConnexion", geste: "reessayer" })}
          >
            {texte("reessayer")}
          </button>
        </Show>
        <Renvoyer {...props} variante="filet" />
        <Changer {...props} />
      </div>
      <p data-slot="kua-connexion-aide">{texte("lien.rien")}</p>
    </>
  )
}

function EtapeExpire(props: Etape) {
  const texte = lireTexte(props)
  return (
    <>
      <p data-slot="kua-connexion-phrase">{texte("expire.phrase")}</p>
      <p data-slot="kua-connexion-suite">
        {texte("expire.nouveau")}
        <br />
        <Destinataire etat={props.etat} />
      </p>
      <Erreur etat={props.etat} langue={props.langue} />
      <div data-slot="kua-connexion-actions">
        <Renvoyer {...props} variante="principal" />
        <Changer {...props} />
      </div>
    </>
  )
}

const Destinataire = (props: { etat: EtapeConnexion }) => (
  <span data-kua="connexion-destinataire">{props.etat.adresse}</span>
)

const ERREUR_ID = "kua-connexion-erreur"

function Erreur(props: { etat: EtapeConnexion; langue: string }) {
  const texte = lireTexte(props)
  return (
    <Show when={props.etat.erreur}>
      {(cause) => (
        <p data-kua="connexion-erreur" data-cause={cause()} id={ERREUR_ID} role="alert">
          {texte(`erreur.${cause()}`)}
        </p>
      )}
    </Show>
  )
}

/** Combien de minutes, arrondies au-dessus, avant qu'un nouveau lien puisse partir ; 0 : tout de suite. */
function utiliserMinutes(renvoiLe: Accessor<number | undefined>): Accessor<number> {
  const [maintenant, setMaintenant] = createSignal(Date.now())
  createEffect(() => {
    if (renvoiLe() === undefined) return
    setMaintenant(Date.now())
    const battement = setInterval(() => setMaintenant(Date.now()), BATTEMENT_MS)
    onCleanup(() => clearInterval(battement))
  })
  return () => Math.max(0, Math.ceil(((renvoiLe() ?? 0) - maintenant()) / MINUTE_MS))
}

function Renvoyer(props: Etape & { variante: "filet" | "principal" }) {
  const texte = lireTexte(props)
  const minutes = utiliserMinutes(() => props.etat.renvoiLe)
  const libelle = () =>
    minutes() > 0 ? texte("renvoyer.bloque").replace("{{minutes}}", String(minutes())) : texte("renvoyer")
  return (
    <button
      data-kua="connexion-renvoyer"
      data-variante={props.variante}
      type="button"
      disabled={props.etat.occupe || minutes() > 0}
      onClick={() => props.dire({ type: "kuaConnexion", geste: "renvoyer" })}
    >
      {libelle()}
    </button>
  )
}

function Changer(props: Etape) {
  const texte = lireTexte(props)
  return (
    <button
      data-kua="connexion-changer"
      data-variante="lien"
      type="button"
      disabled={props.etat.occupe}
      onClick={() => props.dire({ type: "kuaConnexion", geste: "changer" })}
    >
      {texte("changer")}
    </button>
  )
}

/** Pictogramme « En cours » du design system (§ 4.12) : cercle de filet et arc d'encre, 12 × 12. */
const IconeAttente = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
    <circle cx="6" cy="6" r="4.9" fill="none" stroke="var(--kua-filet)" stroke-width="1.3" />
    <path
      d="M6 1.1A4.9 4.9 0 0 1 10.9 6"
      fill="none"
      stroke="var(--kua-en-cours)"
      stroke-width="1.3"
      stroke-linecap="round"
    />
  </svg>
)
