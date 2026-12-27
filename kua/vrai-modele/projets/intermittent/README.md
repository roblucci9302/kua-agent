# Cantine

La carte de cantine des élèves : on la recharge par carte bancaire, chaque repas la débite, un repas annulé est remboursé, et
une famille peut virer de l'argent d'une carte à une autre. Un repas sur dix donne 2 € de bonus.

Le service se crée avec `creerService({ depot, banque })` (`src/service.ts`). Montants en centimes.

- `src/` : le code, en TypeScript, que Node exécute tel quel (aucune dépendance, imports avec `.ts`, `import type` pour les
  types).
- `tests/` : les essais, joués par `npm test`.
