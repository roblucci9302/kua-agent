# Kua — agent

Ce dépôt privé porte notre version de l'agent de Kua : [Kilo Code](https://github.com/Kilo-Org/kilocode)
(licence MIT). La branche `kua` part du tag `v7.8.40` de Kilo (commit `c0b44ac`), historique
compris, et n'y ajoute que ce qui suit. Un seul fichier de Kilo est modifié (voir « Modifié »),
chaque endroit marqué `kua_change`.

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
  `7.8.40-kua.2`, mode « release » (`KILO_RELEASE` non vide), canal `latest`, pas de
  pré-version. Ajoute à la VSIX darwin-x64 `extension/bin/rg` (ripgrep 15.1.0 pour Mac Intel,
  archive vérifiée par son SHA-256 écrit dans le workflow, mode 755) et sa licence
  `extension/bin/ripgrep-LICENSE-MIT`, puis dépose `kilo-vscode-darwin-x64.vsix` et sa somme
  SHA-256 calculée après cet ajout (artefact `kua-agent-darwin-x64`, gardé 7 jours).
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
- `.github/workflows/kua-essais.yml` : joue les essais des fichiers que Kua touche dans
  l'extension (`bun test` de `tests/unit/kua/demarrage.test.ts` et des essais de Kilo sur
  `server-manager.ts`, `tests/unit/kua/coupures.test.ts` et `tests/unit/kua/coupures-hote.test.ts`), vérifie que les essais de Kua ont
  tous tourné (nombre attendu par fichier), puis le typage du paquet
  (`bun run check-types`). Job `essais`, lancement à la main.
- `packages/kilo-vscode/src/kua/demarrage.ts` : décide combien de temps l'extension attend que le
  moteur annonce son port (horloge injectable). Kilo abandonnait à 30 s ; ici on attend tant que
  le processus vit, on n'attend pas un processus sorti, et un moteur vivant mais muet est arrêté
  à 5 minutes (dernier recours, message `server.startupTimeout` de Kilo). Ses essais :
  `packages/kilo-vscode/tests/unit/kua/demarrage.test.ts`.
- `packages/kilo-vscode/src/kua/coupures-hote.ts` : premier module chargé par `extension.ts` ;
  coupe les adresses de Kilo dans l'hôte d'extensions (`couperAdressesDuProcessus`) avant que
  `@kilocode/kilo-gateway` ne les fige (le panneau joignait `ai-gateway.kilo.ai`).
- `packages/kilo-vscode/src/kua/coupures.ts` : l'environnement du moteur avec les services de
  Kilo coupés (télémétrie, présence, partage et ingestion des sessions, catalogue en ligne,
  mise à jour du moteur, téléchargements de serveurs de langage et d'extensions du moteur ;
  adresses de Kilo envoyées vers `127.0.0.1:9`), `KILO_CONFIG_CONTENT` fusionné avec celui de
  l'utilisateur (`disabled_providers` + `kilo`, `share: "disabled"`, `autoupdate: false`,
  `experimental.openTelemetry: false`), et le dossier `bin/` de l'extension (où est `rg`) en fin
  de PATH. Raison de chaque coupure : en-tête du fichier. Ses essais :
  `packages/kilo-vscode/tests/unit/kua/coupures.test.ts`.
- `.github/workflows/kua-observer-reseau.yml` et `kua/observer/` : sur un Mac de GitHub, la
  séance type de Kua (application d'un run de `kua-assembler.yml`, profil et dossier jetables,
  faux modèle local `faux_modele.py`, extension d'essai `extension-pilote/` qui pose la question
  par la commande « Explain » de l'agent) relevée par `tcpdump` sur les interfaces non-boucle,
  plus `lsof` sur l'arbre de processus de Kua (`echantillonneur.py`) ; un témoin de même durée
  sans Kua est retiré par `analyser.py` (noms DNS, SNI TLS, SYN sans nom). Dépose
  `domaines-kua.txt`, `domaines-seance-bruts.txt`, `version-agent.txt` (version de l'agent de
  l'application observée) et les captures brutes (artefact `observation-reseau`, gardé
  30 jours).
  Essais sans réseau : `kua/observer/essais/test_*.py`.
- `kua/integrer_agent.sh <Kua.app> <VSIX>` : dépose l'extension comme extension d'office ;
  refuse si elle est déjà présente ou si son identité n'est pas `kilocode.kilo-code@7.8.40-kua.2`.
- `KUA.md` : ce fichier.

Modifié :

- `packages/kilo-vscode/src/extension.ts` : un import en tête, `./kua/coupures-hote`
  (`kua_change`), avant tout module de Kilo.

- `packages/kilo-vscode/src/services/cli-backend/server-manager.ts` : l'import de nos deux
  modules, la constante `STARTUP_TIMEOUT_SECONDS` retirée, et dans `startServer` le `setTimeout`
  fixe remplacé par `surveillerDemarrage` (même message `server.startupTimeout`, même arrêt du
  processus) ; l'environnement du moteur passé par `appliquerCoupures(path.dirname(cliPath), …)`,
  en dernier, sans rien changer à l'intérieur de l'objet de Kilo.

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

Observer ce que Kua joint (`<assembler>` : run réussi de `kua-assembler.yml`, artefact gardé 2 jours) :

```bash
gh workflow run kua-observer-reseau.yml -R roblucci9302/kua-agent --ref kua -f assembler_run=<assembler>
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
`kua-extension.yml`, changer la version dans `kua-extension.yml` (chaque `7.8.40-kua.2`), dans
`kua/integrer_agent.sh` et dans `kua-mesure-moteur.yml`, vérifier que la version de ripgrep de
`core/src/ripgrep/binary.ts` est celle de `RG_VERSION` (sinon changer version et empreinte), puis
reconstruire et réassembler.
