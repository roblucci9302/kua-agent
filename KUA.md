# Kua — agent

Ce dépôt privé porte notre version de l'agent de Kua : [Kilo Code](https://github.com/Kilo-Org/kilocode)
(licence MIT). La branche `kua` part du tag `v7.8.40` de Kilo (commit `c0b44ac`), historique
compris, et n'y ajoute que ce qui suit. Aucun fichier de Kilo n'est modifié.

## Branches

- `kua` (par défaut) : notre travail.
- `kilo-main` : copie de la branche `main` de Kilo, jamais modifiée ; elle ne sert qu'à recevoir
  l'amont. Ce nom plutôt que `main` : les automatisations de Kilo qui partent sur un push sont
  toutes filtrées sur `main` ou `dev` (relevé à v7.8.40), aucune ne part sur `kilo-main`. Celles
  qui partent sur une pull request, elles, n'ont souvent aucun filtre : **jamais de pull request
  vers `kilo-main`**, et une reprise de Kilo dans `kua` doit garder les automatisations de Kilo
  hors de `kua` (chantier 1.11).

## Ce qui diffère de Kilo 7.8.40

Ajouté :

- `.github/workflows/kua-extension.yml` : construit le moteur (toutes les cibles) puis
  l'extension sur Linux, comme les jobs `build-cli` et `build-vscode` du `publish.yml` de Kilo,
  sans publication, sans signature Windows, sans changeset ni version GitHub. Version
  `7.8.40-kua.1`, mode « release » (`KILO_RELEASE` non vide), canal `latest`, pas de
  pré-version. Dépose `kilo-vscode-darwin-x64.vsix` et sa somme SHA-256 (artefact
  `kua-agent-darwin-x64`, gardé 7 jours).
- `.github/workflows/kua-assembler.yml` : prend l'application sans agent construite par le dépôt
  public `roblucci9302/kua` (`kua-macos.yml`) et notre extension, vérifie la somme, intègre
  l'extension, signe ad hoc, vérifie que la signature n'a pas changé l'agent et dépose
  l'application (artefact `Kua-darwin-x64-assemble.zip`, gardé 2 jours).
- `.github/workflows/kua-mesure-moteur.yml` : sur un Mac de GitHub (Intel), mesure le temps
  entre le lancement de `kilo serve --port 0` et l'annonce du port, pour notre moteur (artefact
  d'un run de `kua-extension.yml`) et pour l'officiel 7.8.40 d'Open VSX (somme vérifiée), lancés
  avec l'environnement de `server-manager.ts` dans un petit dépôt git : premier lancement en
  quarantaine, cinq à chaud, réseau muet, mémoire saturée ; borne de 120 s par lancement.
  Dépose le tableau `mesure-moteur.tsv` (artefact `mesure-moteur`, gardé 7 jours) ; aucun seuil.
- `kua/integrer_agent.sh <Kua.app> <VSIX>` : dépose l'extension comme extension d'office ;
  refuse si elle est déjà présente ou si son identité n'est pas `kilocode.kilo-code@7.8.40-kua.1`.
- `KUA.md` : ce fichier.

Retiré, pour qu'aucune automatisation de Kilo ne tourne ici :

- tous les fichiers de `.github/workflows/` de Kilo (publication, essais, tickets, robots,
  planifications) ;
- `.github/dependabot.yml`.

Les actions locales de Kilo (`.github/actions/*`) restent, inchangées ; `kua-extension.yml`
utilise `setup-bun` et `setup-sbom`.

## Construire puis assembler

Les workflows `kua-*.yml` ne se lancent qu'à la main, depuis la branche par défaut `kua`.

```bash
gh workflow run kua-extension.yml -R roblucci9302/kua-agent --ref kua
gh run list -R roblucci9302/kua-agent --workflow kua-extension.yml --limit 3
# <editeur> : run réussi de kua-macos.yml du dépôt public ; <extension> : run réussi ci-dessus
gh workflow run kua-assembler.yml -R roblucci9302/kua-agent --ref kua \
  -f editeur_run=<editeur> -f extension_run=<extension>
```

Mesurer le démarrage du moteur (même `<extension>`) :

```bash
gh workflow run kua-mesure-moteur.yml -R roblucci9302/kua-agent --ref kua -f extension_run=<extension>
```

Récupérer l'application assemblée : **jamais `gh run download`**, qui perd les liens symboliques
et casse l'application. Prendre l'archive brute par l'API et la décompresser avec `ditto` :

```bash
ID=$(gh api repos/roblucci9302/kua-agent/actions/runs/<run>/artifacts --jq '.artifacts[] | select(.name | startswith("Kua-darwin-x64-assemble")) | .id')
gh api repos/roblucci9302/kua-agent/actions/artifacts/$ID/zip > Kua-darwin-x64.zip
ditto -x -k Kua-darwin-x64.zip . && codesign --verify --deep Kua.app
```

## Reprendre une mise à jour de Kilo

Mettre à jour `kilo-main` depuis `main` de Kilo, fusionner le tag retenu dans `kua`, retirer tout
nouveau fichier de `.github/workflows/` autre que `kua-*.yml` (et `.github/dependabot.yml` s'il
revient), comparer les jobs `build-cli` et `build-vscode` du `publish.yml` de Kilo avec
`kua-extension.yml`, changer la version dans `kua-extension.yml` (chaque `7.8.40-kua.1`) et dans
`kua/integrer_agent.sh`, puis reconstruire et réassembler.
