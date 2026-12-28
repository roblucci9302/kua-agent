# Atelier de réparation

Petit électroménager : devis, stock de pièces, rendez-vous, factures, droits et export comptable. Les règles sont dans
`CAHIER.md`.

- `src/` : le code, en TypeScript, que Node exécute tel quel (aucune dépendance, imports avec `.ts`, `import type` pour les
  types, ni `enum` ni propriété déclarée dans un constructeur). `src/atelier.ts` réexporte ce que le reste du code offre ;
  chaque autre fichier a une responsabilité.
- `tests/` : les essais, joués par `npm test`.
