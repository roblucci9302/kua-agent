// Kua : le signe « en cours » (design-system § 4.12), à la place du tourniquet de l'amont.
// Réexporté sous le nom Spinner par ../components/spinner.tsx : tous les tourniquets du panneau
// deviennent ce signe. Mêmes propriétés que le Spinner de l'amont. Couleurs, rotation (1 tour par
// seconde) et mouvement réduit : ../styles/kua/kua-fil.css.
import type { ComponentProps } from "solid-js"

export function Spinner(props: {
  class?: string
  classList?: ComponentProps<"div">["classList"]
  style?: ComponentProps<"div">["style"]
}) {
  return (
    <svg
      {...props}
      width="12"
      height="12"
      viewBox="0 0 12 12"
      aria-hidden="true"
      data-component="spinner"
      data-kua="en-cours"
      classList={{
        ...props.classList,
        [props.class ?? ""]: !!props.class,
      }}
    >
      <circle data-slot="kua-en-cours-piste" cx="6" cy="6" r="4.9" fill="none" stroke-width="1.3" />
      <path
        data-slot="kua-en-cours-arc"
        d="M6 1.1A4.9 4.9 0 0 1 10.9 6"
        fill="none"
        stroke-width="1.3"
        stroke-linecap="round"
      />
    </svg>
  )
}
