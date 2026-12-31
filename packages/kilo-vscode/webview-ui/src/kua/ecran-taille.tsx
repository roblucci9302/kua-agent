// kua_change: fichier propre à Kua. Le menu des tailles d'écran du navigateur intégré, et le cadre réduit de la page.
import { createSignal, For, onCleanup, onMount, type Component, type JSX, type ParentComponent } from "solid-js"
import { DropdownMenu } from "@kilocode/kilo-ui/dropdown-menu"
import { Icon } from "@kilocode/kilo-ui/icon"
import { IconButton } from "@kilocode/kilo-ui/icon-button"
import { cadre, lireChoix, NOMS_TAILLES, VOLET, type NomTaille, type Taille } from "./tailles-ecran"
import { texteKua } from "./textes"

export const MenuTailles: Component<{
  choix: NomTaille | undefined
  choisir: (nom: NomTaille | undefined) => void
  langue: string
  disabled: boolean
  /** `false` : le menu se dessine sur place (essais). */
  portal?: boolean
}> = (props) => {
  const texte = (cle: string) => texteKua(props.langue, `kua.tailles.${cle}`) ?? ""
  const contenu = () => (
    <DropdownMenu.Content>
      <DropdownMenu.RadioGroup value={props.choix ?? VOLET} onChange={(valeur) => props.choisir(lireChoix(valeur))}>
        <For each={[VOLET, ...NOMS_TAILLES]}>
          {(valeur) => (
            <DropdownMenu.RadioItem value={valeur} closeOnSelect>
              <span style={{ display: "inline-flex", width: "16px" }} aria-hidden="true">
                <DropdownMenu.ItemIndicator>
                  <Icon name="check-small" size="small" />
                </DropdownMenu.ItemIndicator>
              </span>
              <DropdownMenu.ItemLabel>{texte(valeur)}</DropdownMenu.ItemLabel>
            </DropdownMenu.RadioItem>
          )}
        </For>
      </DropdownMenu.RadioGroup>
    </DropdownMenu.Content>
  )
  return (
    <DropdownMenu gutter={4} placement="bottom-end">
      <DropdownMenu.Trigger
        as={IconButton}
        icon="expand"
        size="small"
        variant={props.choix ? "secondary" : "ghost"}
        aria-label={texte("bouton")}
        title={texte("bouton")}
        disabled={props.disabled}
      />
      {props.portal === false ? contenu() : <DropdownMenu.Portal>{contenu()}</DropdownMenu.Portal>}
    </DropdownMenu>
  )
}

/**
 * Le cadre à la taille réduite, centré par le volet qui le contient. Sans taille il n'a pas de boîte
 * (`display: contents`) : la page se place comme avant.
 */
export const CadreEcran: ParentComponent<{ taille: Taille | undefined }> = (props) => {
  let element!: HTMLDivElement
  const [volet, setVolet] = createSignal<Taille>({ width: 0, height: 0 })

  onMount(() => {
    const parent = element.parentElement
    if (!parent) return
    const mesurer = () => {
      const bornes = parent.getBoundingClientRect()
      setVolet({ width: bornes.width, height: bornes.height })
    }
    const observateur = new ResizeObserver(mesurer)
    observateur.observe(parent)
    mesurer()
    onCleanup(() => observateur.disconnect())
  })

  const style = (): JSX.CSSProperties => {
    if (!props.taille) return { display: "contents" }
    const place = cadre(props.taille, volet())
    return { position: "relative", "flex-shrink": "0", width: `${place.width}px`, height: `${place.height}px` }
  }

  return (
    <div ref={element} class="kua-cadre-ecran" style={style()}>
      {props.children}
    </div>
  )
}
