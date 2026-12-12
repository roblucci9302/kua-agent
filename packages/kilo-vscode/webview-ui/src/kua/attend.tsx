// kua_change: fichier propre à Kua (N4, « la carte d'accord »).
// Pictogramme « Attend » du design system (§ 4.12, maquette Page-Agent-Etats, 4e colonne) : cercle et demi-disque
// gauche, 12 × 12. Sa couleur (`--kua-attend`) vient de kilo-ui/src/styles/kua/kua-accord.css.
export function IconeAttend() {
  return (
    <svg data-kua="attend" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <circle cx="6" cy="6" r="4.9" fill="none" stroke="currentColor" stroke-width="1.3" />
      <path d="M6 1.1A4.9 4.9 0 0 0 6 10.9Z" fill="currentColor" />
    </svg>
  )
}
