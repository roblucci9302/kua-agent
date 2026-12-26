// kua_change: décor propre à Kua (M12b-2 ter). À la place des deux menus de choix (modèle, réflexion), un bouton : l'essai
// écrit son choix dans `value`, clique, et l'écran des Réglages reçoit ce que le vrai menu lui aurait donné.
type Clic = MouseEvent & { currentTarget: HTMLButtonElement }

export const ModelSelectorBase = (props: { label?: string; onSelect: (fournisseur: string, modele: string) => void }) => (
  <button
    data-modele={props.label}
    on:click={(e: Clic) => {
      const [fournisseur, modele] = e.currentTarget.value.split("/")
      props.onSelect(fournisseur!, modele!)
    }}
  />
)

export const ThinkingSelectorBase = (props: { value?: string; onSelect: (valeur: string) => void }) => (
  <button data-variante={props.value ?? ""} on:click={(e: Clic) => props.onSelect(e.currentTarget.value)} />
)
