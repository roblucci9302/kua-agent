# Kua — agent

Ce dépôt, public depuis le 18/12/2026, porte notre version de l'agent de Kua : [Kilo Code](https://github.com/Kilo-Org/kilocode)
(licence MIT). La branche `kua` part du tag `v7.8.40` de Kilo (commit `c0b44ac`), historique
compris, et n'y ajoute que ce qui suit. Les fichiers de Kilo modifiés sont listés sous
« Modifié », chaque endroit marqué `kua_change`.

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
  `7.8.40-kua.4`, mode « release » (`KILO_RELEASE` non vide), canal `latest`, pas de
  pré-version. Ajoute à la VSIX darwin-x64 `extension/bin/rg` (ripgrep 15.1.0 pour Mac Intel,
  archive vérifiée par son SHA-256 écrit dans `kua/construire-extension.sh` (`RG_SHA256`), mode 755) et sa licence
  `extension/bin/ripgrep-LICENSE-MIT`, puis dépose `kilo-vscode-darwin-x64.vsix` et sa somme
  SHA-256 calculée après cet ajout (artefact `kua-agent-darwin-x64`, gardé 7 jours). Le travail
  est dans `kua/construire-extension.sh` (Zig 0.14.0, Syft 1.52.0 et ripgrep vérifiés par leur
  empreinte, `@vscode/vsce@4.1.1`), jouable aussi dans un codespace ; le workflow n'installe
  que Bun et ses dépendances (`setup-bun`) et Node 24, puis l'appelle.
- `.github/workflows/kua-editeur.yml` : construit l'éditeur public `roblucci9302/kua` à un commit donné, en appelant sa
  propre recette (`kua-macos.yml`, épinglée par empreinte). Il part d'ici parce que GitHub ne donne plus de Mac à l'autre
  dépôt depuis le 27/12/2026 ; le commit construit se lit dans le nom du run.
- `.github/workflows/kua-assembler.yml` : prend l'application sans agent construite par
  `kua-editeur.yml` (run réussi, lancé sur `kua`) et notre extension, vérifie la somme, intègre
  l'extension, signe ad hoc, vérifie que la signature n'a pas changé l'agent et dépose
  l'application (artefact `Kua-darwin-x64-assemble.zip`, gardé 2 jours), avec à côté de
  `Kua.app` un `assemblage.json` qui nomme les runs assemblés (`editeur_run`, `extension_run`,
  `assembler_run`). Tourne sur Linux (minute dix fois moins chère que macOS). Le travail est
  dans `kua/assembler.sh`, jouable aussi dans un codespace (`assemblage.json` porte alors
  `codespace`, et `extension_commit`, l'empreinte git de la version construite, quand
  `EXTENSION_COMMIT` remplace `EXTENSION_RUN` : exactement un des deux) : `unzip`/`zip -y` au lieu de `ditto` (liens comptés), signature ad hoc par
  `rcodesign` 0.29.0 (empreintes x86_64 et aarch64 épinglées), binaires de `Contents/Resources`
  exclus comme le fait `codesign --deep` ; la signature se vérifie sur Mac. Seul écart avec
  l'assemblage macOS : `CFBundleExecutable` est écrit dans l'`Info.plist` des quatre applications
  d'aide d'Electron (modèle d'Electron sans la clé ; `codesign` la déduit du nom, `rcodesign` non).
- Travaux `demarrage` et `resumer` de `kua-mesure-moteur.yml` et `kua/ecran/mesurer-demarrage.mjs` : sur des Mac de
  GitHub (Intel), date chaque étape entre le lancement et le champ de saisie utilisable (premier
  lancement, deuxième, sans l'agent, profil neuf, application déplacée ; avec quarantaine, moteur
  préchauffé, système en français, éditeur public seul). Médianes par `resumer-demarrage.mjs`.
  `chaud+<variante>+…`, `froid+…`, `pages+…` et `premier+…` comparent des variantes tour à tour sur la même machine (application déjà
  ouverte, ou copie neuve) ; les variantes changent la copie mesurée, jamais ce qui est livré.
  `avant-sans-fichier` pose la page d'un autre run de `kua-extension.yml` (entrée `avant_run`), pour un avant/après.
  Chaque lancement relève aussi la plus longue pause de la page dans les 5 s qui suivent la saisie.
  L'indexation de Spotlight est coupée avant de mesurer : elle prenait jusqu'aux trois quarts du processeur de ces Mac neufs.
  Une mesure : aucun seuil.
- `.github/workflows/kua-mesure-moteur.yml` : sur un Mac de GitHub (Intel), mesure le temps
  entre le lancement de `<moteur> serve --port 0` (`bin/kua` pour le nôtre depuis M1, `bin/kilo` pour
  l'officiel) et l'annonce du port, pour notre moteur (artefact
  d'un run de `kua-extension.yml`) et pour l'officiel 7.8.40 d'Open VSX (somme vérifiée), lancés
  avec l'environnement de `server-manager.ts` dans un petit dépôt git : premier lancement en
  quarantaine, cinq à chaud, réseau muet, mémoire saturée ; borne de 120 s par lancement.
  Dépose le tableau `mesure-moteur.tsv` (artefact `mesure-moteur`, gardé 7 jours) ; aucun seuil.
- Chaque workflow `kua-*.yml` règle `defaults: run: shell: bash` : GitHub ajoute alors `pipefail`, et un échec avant un
  tuyau rend l'étape rouge. Tenu par `kua/essais/workflows-bash.test.mjs`.
- `.github/workflows/kua-essais.yml` : lancement à la main, quatre travaux en parallèle.
  `extension` : toute la suite de l'extension (`tests/unit/`), le typage de l'extension et du
  panneau, et les essais rangés sous `src/` (`kua/essais-src.sh`).
  `essais` : dans le moteur, `test/kua/*.test.ts` et les essais de Kilo des fichiers que Kua
  touche, un processus par fichier comme `script/test-runner.ts` de Kilo, deux à la fois ; les essais touchés par
  les noms du moteur (M1) dans le cœur (`packages/core`) et le bac à sable
  (`packages/kilo-sandbox`) ; le typage de chacun.
  `essais-outils` : sous Node 22, les essais et le typage de la passerelle (`kua/passerelle/`), et les essais des outils de
  Kua (banc d'écran, vrai modèle, qualité, banc public, complétion, faux modèle, observation du réseau).
  `kua/compter-essais.sh` vérifie que les essais de Kua ont tous tourné (nombre attendu par motif,
  nombre de fichiers lus) ; `kua/essais/aucun-oublie.test.mjs` refuse un fichier d'essais que la suite ne joue pas.
  `essais-mac` : le bac à sable tenu par un vrai macOS (`kua/essais-mac.sh`), dont https devant une autorité d'essai
  (`kua/autorite-mac.sh`), sans joindre aucun site ; puis, dans une étape à part (`kua/essais-mac.sh <journal> internet`),
  le réseau filtré devant de vrais sites.
  Essai de Kilo adapté : `test/kilocode/snapshot-track-timeout.test.ts`. Il exigeait qu'un nettoyage en arrière-plan ne soit pas
  encore fini, ce qui dépendait de la machine ; le nettoyage attend maintenant l'essai. À proposer à Kilo.
- `packages/kilo-vscode/src/kua/demarrage.ts` : décide combien de temps l'extension attend que le
  moteur annonce son port (horloge injectable). Kilo abandonnait à 30 s ; ici on attend tant que
  le processus vit, on n'attend pas un processus sorti, et un moteur vivant mais muet est arrêté
  à 5 minutes (dernier recours, message `server.startupTimeout` de Kilo). Ses essais :
  `packages/kilo-vscode/tests/unit/kua/demarrage.test.ts`.
- `packages/kilo-vscode/src/kua/liste-copies.ts` : une lecture ratée de `git worktree list` n'est pas une réponse. Une
  relecture, les échecs au journal. Écarts (`kua_change`) dans `agent-manager/pool/pool.ts` (la copie préparée est
  gardée) et `agent-manager/WorktreeManager.ts` (copie créée malgré un crochet en échec, relevé, branches prises).
  Essais : `tests/unit/kua/copie-oubliee.test.ts` (« kua copie oubliee »).
- `packages/kilo-vscode/src/kua/reprise-reglages/` et `reprise-reglages-hote.ts` (« reprendre mes réglages ») : réglages,
  raccourcis, extraits, thème et extensions d'un autre éditeur, ajoutés sans rien écraser, avec copie d'avant et
  « Annuler la reprise » (les extensions installées restent). Écarts (`kua_change`) : deux lignes dans `extension.ts`,
  la commande dans `package.json` (titre français posé par `kua/barre-agent.ts`), le double de l'éditeur des essais.
  Le détecteur de secrets est recopié en partie de `packages/opencode/src/kua/secrets-formats.ts`. Non couvert : les profils
  autres que celui par défaut, les installations portables, un dossier déplacé par `XDG_CONFIG_HOME` ou `APPDATA`.
  Essais : « kua reprise reglages » et « kua reprise reglages hote ».
- `packages/kilo-vscode/src/kua/coupures-hote.ts` : premier module chargé par `extension.ts` ;
  coupe les adresses de Kilo dans l'hôte d'extensions (`couperAdressesDuProcessus`) avant que
  `@kilocode/kilo-gateway` ne les fige (le panneau joignait `ai-gateway.kilo.ai`).
- `packages/kilo-vscode/src/kua/coupures.ts` : l'environnement du moteur avec les services de
  Kilo coupés (télémétrie, présence, partage et ingestion des sessions, catalogue en ligne,
  mise à jour du moteur, téléchargements de serveurs de langage et d'extensions du moteur ;
  adresses de Kilo envoyées vers `127.0.0.1:9`), `KILO_CONFIG_CONTENT` fusionné avec celui de
  l'utilisateur (`disabled_providers` + `kilo`, `share: "disabled"`, `autoupdate: false`,
  `experimental.openTelemetry: false`), et le dossier `bin/` de l'extension (où est `rg`) en fin
  de PATH, plus `KUA_SANS_NPM=1` et `KUA_SONDE_LOCALE=1` pour nos modules du moteur. Depuis M4b-1, `provider`,
  `enabled_providers`, `model` et `small_model` de l'utilisateur sont remplacés par les nôtres (`modeles.ts`), `kua` ne
  peut pas être désactivé, `KUA_PASSERELLE_URL` est l'adresse contrôlée ou rien, `KUA_JETON*` et
  `BUN_CONFIG_VERBOSE_FETCH` sont retirées, et un serveur sur cette machine est joint sans proxy (`NO_PROXY`). Raison de
  chaque coupure : en-tête du fichier. Ses essais :
  `packages/kilo-vscode/tests/unit/kua/coupures.test.ts`.
- `packages/opencode/src/kua/coupures-moteur.ts` (voie stricte) : le moteur pose lui-même les mêmes interrupteurs et les
  mêmes adresses coupées, une variable contraire écrasée, même lancé à la main (`…/bin/kua run`). Premier import
  (`kua_change`) de ses quatre programmes construits : `src/index.ts`, `src/cli/tui/worker.ts`,
  `src/kilocode/session-export/worker.ts`, `src/kilocode/indexing-worker.ts`. Ni `KILO_CONFIG_CONTENT` ni fournisseur
  n'est touché : à la main, ceux de l'utilisateur restent, par les SDK livrés seulement. Trois listes tenues égales : ce
  module, `coupures.ts`, `kua/banc-public/coupures.json`. Essais : « kua coupures du moteur ».
  Ce que ces variables ne couvrent pas est retiré : `src/kua/commandes-absentes.ts` remplace `upgrade`, `cloud` et `github`
  (`src/index.ts`, `src/kilocode/cli/setup.ts`, `src/kilocode/commands.ts`), qui répondent « is not part of Kua » ;
  `models --refresh` et `auth login` ne rechargent plus models.dev (`src/cli/cmd/models.ts`, `providers.ts`) ; `rg` est pris
  à côté du moteur avant tout téléchargement (`packages/core/src/ripgrep/binary.ts`).
  Ne marchent plus, par choix : les outils de Kilo qui visent un serveur local de Kilo par ces variables
  (`script/dev-local.ts`, `packages/kilo-e2e`, essais « RealCli » de `packages/kilo-jetbrains`), que Kua n'utilise pas.
- `.github/workflows/kua-observer-reseau.yml` et `kua/observer/` : sur un Mac de GitHub, qui joint quoi pendant une
  séance type de Kua (application d'un run de `kua-assembler.yml`). `seance.mjs` la joue avec les outils du banc
  `kua/ecran/mesurer-coque.mjs` : profil jetable, passerelle locale de `kua/passerelle/`, faux modèle `faux_modele.py`
  derrière elle, connexion d'une personne invitée, une demande, fermeture ; Kua n'a aucun réglage propre à l'outil.
  Puis, capture ouverte, `moteur-a-la-main.mjs` lance le moteur de l'application par son chemin complet, sans aucune
  coupure dans son environnement : il doit répondre et avoir été relevé comme programme de Kua (`moteur_a_la_main`).
  L'étape « Verdict » écrit alors `(pass) kua moteur lancé à la main > …`, et `(fail) …` dans tout autre cas.
  `observer.sh` capture sur `pktap` (chaque paquet porte son programme), entre deux sentinelles (un `curl` vers
  `example.org`, qui doit paraître dans la capture avec son pid) ; `echantillonneur.py` relève les programmes et dit
  lesquels sont à Kua : l'arbre de processus, la variable jetable de la séance dans l'environnement (un orphelin passé
  sous launchd la garde ; aucun environnement n'est écrit), le groupe de processus mené par un programme de Kua.
  `analyser.py` attribue chaque nom DNS et chaque connexion (y compris le port 53 hors des résolveurs de la machine) et
  rend un verdict (`verdict.txt`) : rien d'autre joint pendant cette séance ; un site inattendu, avec son programme ; pas
  pu vérifier (agent qui n'a pas travaillé, capture sans programmes, sentinelle absente, paquets perdus par la capture,
  paquet d'un programme de Kua non lu, programme jamais relevé ou que rien ne rattache, hors services de macOS, runner
  et outil). La passerelle est sur la boucle locale, non capturée : seuls sont permis les deux sites gardés par le
  porteur (`open-vsx.org`, `raw.githubusercontent.com`, magasin d'extensions), aux seuls programmes de l'éditeur (ni le
  moteur, ni une commande de l'agent), et toujours listés.
  Séances témoins, bac à sable allumé comme chez l'utilisateur : `temoin_inattendu=true` (`temoin_inattendu.py`, lancé
  par l'agent, joint `example.com` ; le run doit sortir rouge en le nommant) et `temoin_detache=true`
  (`temoin_detache.py`, parent mort tout de suite ; rouge ou « pas pu vérifier », ce que rend aussi un `curl` qui échoue).
  Ne voit pas : le contenu des envois, le nom TLS de QUIC, un site joint par un service de macOS pour Kua sans que la
  capture le dise, un programme détaché qui s'exécuterait depuis un dossier du système (`/System`, `/usr/libexec`,
  `/usr/sbin`), les gestes hors de la séance (magasin ouvert, partage).
  Dépose `domaines-kua.txt`, `domaines-seance-bruts.txt` (7e colonne : d'où vient la demande), `version-agent.txt`,
  `assemblage.json`, `tcpdump.log`, les journaux et le relevé des programmes (artefact `observation-reseau`, 30 jours) ;
  la capture brute n'est pas déposée.
  Aucune clé : un vrai modèle se joue par `kua-vrai-modele.yml` (plus bas).
  `faux_modele.py` note l'empreinte de l'autorisation reçue ; `--usage-sur-demande` (essais de la
  passerelle) ne rend l'usage d'un flux que s'il est demandé.
  Essais sans réseau : `kua/observer/essais/` (aussi dans `kua-essais.yml`).
- `.github/workflows/kua-ecran.yml` et `kua/ecran/` : ouvre l'application d'un run de
  `kua-assembler.yml` sur un Mac de GitHub, joue un scénario de deux à cinq parcours du banc
  `mesurer-coque.mjs` (passerelle locale de `kua/passerelle/`, faux modèle de `kua/observer/` à la place du
  fabricant, comptes d'essai neufs à chaque lancement) et dépose un compte rendu avec images, même
  rouge (artefact `ecran-kua`, 14 jours). Le run échoue sur ROUGE et sur INDÉTERMINÉ. L'étape qui
  ouvre Kua n'a ni clé ni jeton ; les commits de l'application sont résolus avant elle
  (`resoudre-versions.mjs`) puis comparés à ceux demandés ; le scénario est du JSON, jamais exécuté.
  Commande qui enchaîne tout depuis un poste : `verifier-sur-github.sh` (plus bas).
  Le compte rendu donne à chaque échec sa cause (travail jugé, outil, machine, non classé ; « outil » et « machine »
  seulement sur une panne que Kua n'a pas pu causer) ; `bilan-solidite.sh [n]
  [branche]` compte, sur les derniers runs, les échecs qui ne venaient pas du travail jugé.
  Un réglage sans effet (« langue » sur un parcours qui ne regarde pas l'agent, « theme » sur un parcours qui choisit
  le sien) est refusé avant tout lancement, par le contrôle des scénarios et par le banc (`reglages-sans-effet.mjs`). Parcours
  `agent-extension` (M2) : dans la liste des extensions intégrées, l'agent s'appelle « Kua Agent »,
  identifiant `kua.agent` ; scénario `kua/ecran/scenarios/identifiant-agent.json`. Parcours
  `agent-textes` (1.6) : à l'accueil, après une réponse et après un refus, tous les textes affichés du panneau et de
  la barre d'état sont lus (avec `title`, `aria-label`, `alt`, `placeholder`) ; un « kilo » ou « opencode » échoue, sauf
  dans ce que l'utilisateur ou le modèle a écrit (`TEXTES_ECRITS`, à revoir si Kilo renomme ces repères) ; le logo est
  jugé sur le contenu du fichier, le refus sur sa phrase ; scénario `kua/ecran/scenarios/logo-et-textes.json`. Parcours
  `agent-passerelle` (M4b-1) : la demande passe par la passerelle, le faux modèle ne voit que la clé du serveur, le jeton
  n'est ni dans le résultat d'une commande, ni dans l'environnement du moteur, ni dans un fichier du profil, et le menu
  ne montre que les modèles annoncés, chacun avec sa vitesse (M4b-2) ; scénarios `passerelle.json` et
  `passerelle-parcours.json`. Parcours `agent-sans-serveur` (M4b-2) : Kua ouvert deux fois, passerelle arrêtée ; la carte
  est à l'accueil, la demande reste dans le composeur, puis part une seule fois quand la passerelle revient, sans geste
  puis par « Réessayer », le même moteur du début à la fin. La vue est écoutée pour savoir si c'est le clic qui a fait
  relire la liste, ou la redemande automatique de la carte ; scénario `passerelle.json`. Parcours `agent-compte` et
  `agent-compte-refus` (M6a, scénario `connexion.json`) : connexion par un lien, du champ au chat, puis liens faux ou
  déjà servis. Les autres parcours qui ont besoin du chat se connectent d'abord par l'écran (invitation d'essai par
  `admin.ts`) ; un chat utilisable sans connexion au lancement est un écart. Parcours `agent-compte-retrait` (M6b,
  scénario `compte.json`) : page « Compte », « Se déconnecter », reconnexion et réponse, puis compte coupé par
  `admin.ts` et retour à l'écran qui dit pourquoi ; repères de la page : « CONTRAT DE LA PAGE COMPTE ». Parcours
  `langue` (scénario `langue.json`) : sur le Mac de GitHub seulement, la langue du système réglée puis remise ; en
  français, la coque, l'éditeur et l'extension Git en français dès le premier lancement ; application copiée, copie
  lancée, original supprimé, copie relancée deux fois ; application déplacée ; témoin en anglais ; les menus de macOS
  quand System Events répond. À chaque lancement, le temps d'affichage du panneau de l'agent est noté (90 s au plus),
  hors verdict. Parcours
  `agent-dossier` (M6c, scénario `dossier.json`), le seul qui lance Kua sans `--disable-workspace-trust` : le dossier neuf
  s'ouvre en « Restricted Mode », sans question (`security.workspace.trust.startupPrompt` vaut `never` par défaut) ; la
  vue d'explication, aucun moteur ni demande ; approbation par le bouton ; la même barre montre l'agent sans relancer
  Kua ; connexion, question, réponse. Parcours
  `agent-bac` (M12a, scénario `bac.json`), sur un Mac hébergé par GitHub seulement (il pose une fausse clé dans `~/.ssh`
  et la retire) : sans aucun réglage du bac, la commande autorisée écrit dans le dossier, pas à côté, et ne lit pas la
  fausse clé ; la carte de sortie dit la protection, la commande entière et la raison de l'agent ; refusée, rien n'est
  écrit ; redemandée et acceptée, le fichier l'est. Parcours
  `agent-plafond` (M6b-2, scénario `plafond.json`) : au plafond normal, une longue question et son titre (demandé après la limite,
  il ferait un second refus), une demande servie dont le faux modèle annonce
  une grosse dépense (`kua-scenario:plafond`), la suivante refusée ; la carte dit la limite et l'heure, sans bouton, ni
  couverte ni coupée, et rien de plus ne part au faux modèle. Kua y tourne à l'heure de Kolkata, résumé automatique
  coupé pour ce seul mode. Parcours
  `agent-page-web` (M12c-2, scénario `page-web.json`, témoin `temoin-page-web.json`, qui doit sortir rouge) : le faux
  modèle demande une page à son propre serveur par `0.0.0.0`, site inconnu pour la règle ; la carte nomme le site et
  montre l'adresse entière, rien n'est parti ; refusée, rien ne part ; redemandée et acceptée, la page est lue une fois,
  puis une autre adresse du même site sans carte. Parcours
  `agent-sites` (M12c-2, scénario `sites.json`, témoin `temoin-sites.json`, qui doit sortir rouge) : malgré `bash: "allow"`,
  une commande qui demande un site nommé montre sa carte ; le banc en lit les textes et le site, refuse, et vérifie que le
  fichier que la commande écrit n'existe pas. Accepter n'y est pas joué. Parcours
  `agent-erreurs-de-code` (M12b-3c, scénario `erreurs-de-code.json`, témoin `temoin-erreurs-de-code.json`, qui doit sortir
  rouge) : le faux modèle écrit une faute de type dans un fichier neuf, jamais ouvert, et la réécrit tant que l'erreur ne
  lui revient pas (vingt fois au plus : à froid, la première réponse peut manquer) ; reçue avec sa ligne et son fichier, il
  la corrige et le retour n'en dit plus rien ; aucune carte, aucun onglet. Le témoin fait de même dans un `.txt`. Parcours
  `agent-secrets` (scénario `secrets.json`, témoin `temoin-secrets.json`, qui doit sortir rouge) : le faux modèle copie le
  `.env` du projet et lit la copie ; il reçoit la marque de Kua et le reste du fichier, jamais la valeur, qui reste sur le
  disque et ne paraît pas dans le fil. Le témoin fait de même avec un fichier ordinaire. Parcours
  `agent-refus-famille` (décision 33, scénario `refus-famille.json`, témoin `temoin-refus-famille.json`, qui doit sortir
  rouge) : de deux agents secondaires, l'un demande une commande, l'autre lit sans fin ; refusée d'un clic, la commande
  n'est pas lancée, tout est au repos, et jusqu'à la réponse au message suivant le faux serveur ne reçoit plus rien de
  l'ancien travail. Le témoin pose `experimental.continue_loop_on_deny`. Repères de
  l'écran, seule liste :
  « CONTRAT DE L'ÉCRAN DE CONNEXION » dans `mesurer-coque.mjs`. Kua joint la passerelle par un relais du banc : le
  fermer simule la coupure sans perdre les comptes, qui sont en mémoire. Une étape de la connexion manquée écrit aussi les
  dernières lignes de l'extension (`decrireHote`), sans aucun secret. Essais sans réseau extérieur ni Kua : `node --test kua/ecran/essais/*.test.mjs`.
  Essayer le banc d'une branche avant de le réunir : lancer `kua-ecran.yml` avec `--ref <branche>`, sur un assemblage
  de `kua` (`verifier-sur-github.sh` prend toujours le banc de `kua`).
  Script de préparation d'un projet (M12b-2 bis, modes `agent-script` et `agent-script-tache`, scénario `script.json`,
  essais `script.test.mjs`) : projet git d'essai avec `.kilo/setup-script`, copies de travail demandées à la souris dans le
  gestionnaire d'agents ; avant la réponse aucun témoin, Entrée et Échap ne lancent rien (copie et conversation
  existent), « Lancer le script » écrit le témoin une fois au caractère près, et un script changé pendant la question ne
  part pas (l'ancien contenu part). `-tache` : par le terminal de l'éditeur. La question est dessinée par l'éditeur
  (`window.dialogStyle: custom`, profil jetable) : la fenêtre native de macOS n'est pas prouvée par ce parcours.
  Dans cette fenêtre dessinée, le panneau reprend parfois le clavier : Entrée ne fait alors rien. Le parcours le dit, et exige de voir
  Entrée fermer la question au moins une fois sans rien lancer.
  Commandes « / » d'un projet (M12b-3a, mode `agent-commande-projet`, scénario `commande-projet.json`, essais
  `commande-projet.test.mjs`), sur un Mac hébergé par GitHub seulement, avec la fausse clé d'`agent-bac` : une commande honnête
  rend `git status` ; une piégée laisse ses témoins dans le projet, n'écrit rien à côté, ne lit pas la clé, et la demande reçue
  par le faux modèle dit le refus et sa raison. Témoin : le même parcours, protection éteinte par l'utilisateur.
  Capacités comparées à Cursor (bloc à part de `mesurer-coque.mjs`, scénario `capacites.json`, essais `capacites.test.mjs`) :
  `agent-commandes` (deux commandes de `.kilo/command/`, proposées à « / », texte lu chez le faux modèle), `agent-copie`
  (export relu sur le disque, copie par message et copie de session jugées sur les messages reçus par le faux modèle),
  `versions` (préparer, valider et pousser vers un distant nu jetable, jugé par son `git log`). Le banc règle le profil
  jetable pour que la boîte « enregistrer » et les confirmations soient dessinées par l'éditeur. Chaque mode a son témoin
  `-temoin` qui doit sortir rouge (un scénario chacun, `temoin-*.json` : le compte rendu s'arrête à la première étape rouge).
  Deuxième série (`kua/ecran/capacites-2.mjs`, que `mesurer-coque.mjs` importe ; scénario `capacites-2.json`, essais
  `capacites-2.test.mjs`) : `agent-diagrammes` (diagramme Mermaid et équations en clair puis en sombre, diagramme
  invalide), `agent-contexte` (jauge, détail, compactage, jauge qui baisse ; le faux modèle annonce un usage
  proportionnel à ce qu'il reçoit), `agent-arriere-plan` (commande longue lancée, lue, arrêtée par l'agent, puis relancée et arrêtée
  par le bouton « Arrêter » de sa carte ; processus comptés par `ps`), `agent-equipe` (deux sous-agents et le tableau partagé ; témoin : `shared_agent_board: false`). Un témoin et un
  scénario `temoin-*.json` par mode.
  `agent-citer` (même fichier, scénario `citer.json`) : vraie sélection à la souris, vrai clic, composeur relu, rien reçu par
  le faux modèle avant l'envoi puis la citation reçue, clair et sombre ; témoin : le bouton n'a plus d'écoute.
  Copie dans la fenêtre à plusieurs agents (`agent-copie-gestionnaire`, bloc à part, scénario `copie-gestionnaire.json`,
  essai `copie-gestionnaire.test.mjs`) : au repos puis pendant une réponse lente, jugée à l'écran et sur ce que le faux
  modèle reçoit.
  Clics du banc (`kua/ecran/viser.mjs`, essai `viser.test.mjs`) : la page note qui a reçu le clic ; manqué parce que la cible a
  bougé (fil qui défile), il est refait ; reçu, jamais ; une cible qui bouge sans arrêt donne « pas pu vérifier ».
  Réglages de l'éditeur (`kua/ecran/reglages-editeur.mjs`, que `mesurer-coque.mjs` importe ; scénario
  `reglages-editeur.json`, essais `reglages-editeur.test.mjs`) : `agent-reglages-editeur`, jugé sur le disque et sur ce
  que reçoit le faux modèle (carte à chaque fois malgré `edit: "allow"`, commande arrêtée devant `.vscode`).
  Vérificateurs de code (`kua/ecran/verificateurs.mjs`, même principe ; scénario `verificateur.json`, essais
  `verificateurs.test.mjs`) : `agent-verificateur-normal`, un serveur sert dans le bac, sans avis ; `agent-verificateur`, un
  second ne démarre pas, et un avis lisible en entier le nomme.
  Sans clic (`kua/ecran/sans-clic.mjs`, même principe ; scénario `sans-clic.json`, essais `sans-clic.test.mjs`) :
  `agent-sans-clic`, `bash: "allow"` et la même copie d'un fichier factice du dossier personnel, refusée sans clic, faite
  après un clic. Seulement sur un Mac de GitHub ; fichier factice disparu : le banc se dit en panne, il ne conclut pas.
  Le même fichier, pour un serveur en arrière-plan (`kua/ecran/arriere-sans-clic.mjs` ; scénario `arriere-plan.json`, essais
  `arriere-sans-clic.test.mjs`) : `agent-arriere-sans-clic`, lancé sans clic, relancé d'un clic, relancé sans clic.
  Pages de Réglages de l'agent (`kua/ecran/reglages-agent.mjs` ; scénarios `reglages-pages.json` et `reglages-projet.json`,
  essais `reglages-agent.test.mjs`) : `agent-reglages-pages` et `agent-reglages-projet`. Page « Serveurs MCP »
  (`kua/ecran/reglages-serveurs.mjs` ; scénario `reglages-serveurs.json`, essais `reglages-serveurs.test.mjs`) :
  `agent-reglages-serveurs`, en deux lancements (un fichier de réglages du projet cassé ; puis le serveur de
  l'utilisateur modifié et relu sur le disque, celui de l'ancien `.kilo/mcp.json` en lecture seule, éteint puis rallumé).
  Témoin `agent-reglages-serveurs-temoin` (`temoin-reglages-serveurs.json`), qui doit sortir rouge.
  Réglages abîmés sans version correcte (`kua/ecran/reglages-perdus.mjs`, essais `reglages-perdus.test.mjs`, scénario
  `reglages-abimes.json`, après le cas avec version correcte) : `agent-reglages-perdus`, une faute est écrite pendant que
  Kua tourne, sans « Recharger », puis l'agent veut écrire et lancer une commande ; l'avis paraît, rien n'est fait, sans
  carte, et l'écran dit pourquoi. Registre des dossiers ouverts abîmé (`kua/ecran/registre-abime.mjs`, essais
  `registre-abime.test.mjs`, scénario `registre-abime.json`) : `agent-registre-abime`, Kua fermé puis rouvert deux fois
  sur le même profil (`rouvrirKua`), la même commande à chaque ouverture ; `agent-registre-raccourci`, le projet ouvert par
  un raccourci, refusé, puis le vrai dossier ouvert dans la même fenêtre (`ouvrirDansLaFenetre`). Une commande ordinaire
  sans carte (`kua/ecran/sans-carte.mjs`, essais `sans-carte.test.mjs`, scénario `sans-carte.json`), avec des réglages qui
  ne disent rien des commandes, relus à la fin : `agent-sans-carte`, un petit travail entier (lire, chercher, lancer les
  essais) ; `agent-efface-refus`, une commande ordinaire puis `rm`, refusé, redemandé et accepté ; tous
  deux attendent, dans la fenêtre, que la liste des fichiers suive ce que l'agent a écrit ou effacé, et disent en combien de
  temps. L'info-bulle du débit sous une
  réponse a les textes de Kua (`textes.ts`, essai `tests/unit/kua/debit.test.ts`).
- Bouton plein et interrupteur allumé (`packages/kilo-ui/src/components/button.css`, `switch.css`, `kua_change`) :
  leur blanc écrit en dur devient `--text-on-brand-base`, illisible sinon en thème sombre.
- Réglages propres (`kua_change` dans `webview-ui/src/components/settings/`) : `AboutKiloCodeTab.tsx` (carte de
  télémétrie non affichée, export sous `kua-reglages.json` / `kua-settings.json` ; l'import lit tout fichier JSON),
  `settings-search.ts` (la télémétrie n'est plus cherchable), `AgentBehaviourTab.tsx` (boutons du catalogue non
  affichés, « Défaut (agent réellement employé) », « orchestrator » listé seulement s'il est choisi ou réglé,
  descriptions des agents fournis traduites à l'affichage), `ModelsTab.tsx` (même règle pour « orchestrator »),
  `PermissionEditor.tsx` (titres des outils par `kua.outil.*`), `ContextTab.tsx` et `ExperimentalTab.tsx` (« ex. »),
  `CheckpointsTab.tsx` et `styles/settings.css` (`data-kua="entier"` : libellé long non rogné). Le code neuf :
  `webview-ui/src/kua/agents-fournis.ts` et `textes-reglages.ts` (textes des pages ; en français, « paramètre » devient
  « réglage » partout). `kua/barre-agent.ts` retire le bouton Marketplace de la barre de l'agent, cache ses
  commandes et traduit les info-bulles de la barre (`package.nls.json`, `package.nls.fr.json`, retirés du dépôt après
  la construction par `kua/construire-extension.sh`). Essais : `tests/unit/kua/reglages-pages.test.ts`.
- Jauge du contexte et commandes en arrière-plan : `ContextProgress.tsx`, `TaskHeader.tsx` et
  `VscodeToolOverrides.tsx` (`packages/kilo-vscode/webview-ui/src/components/chat/`, `kua_change`) lisent leurs textes
  par `texteKua` (`kua.contexte.*`, `kua.arriere.*`), que Kilo écrivait en dur en anglais. `styles/task-header.css`
  (`kua_change`) : la barre de la jauge, de largeur nulle chez Kilo, prend sa place. `context/session.tsx` et
  `ContextProgress.tsx` (`kua_change`) : après un résumé, la jauge n'annonce pas l'ancienne taille, elle attend la
  demande suivante. `VscodeUserMessage.tsx`
  (`kua_change`) : le message de compactage montre un repère (`kua/compactage-repere.tsx`), qui dit le
  résumé en cours, fait ou raté d'après le message de résumé (`kua/compactage.ts`). Un résumé refusé par le modèle
  n'est plus retenté à la place de la demande suivante, qui restait sans réponse
  (`opencode/src/session/prompt.ts`, `opencode/src/kilocode/session/prompt.ts` ; essai : `opencode/test/kua/reprise.test.ts`). Les états des commandes en
  arrière-plan sont traduits et leur durée de vie n'est pas montrée (`kua/arriere.ts`). Comptes à la française
  (`kua/compte.ts`), « Jetons » (`TaskUsage.tsx`), lignes du tableau dans la carte d'un sous-agent
  (`kua/tableau.ts`, `TaskToolExpanded.tsx`), « Commande » et message d'échec d'un diagramme (`kua/textes.ts` ; le
  message du moteur de dessin va au journal, `packages/ui/.../markdown-mermaid.ts`).
  Le même fichier redessine les diagrammes affichés quand le thème change. Essais :
  `tests/unit/kua/capacites.test.ts` et `capacites-etats.test.ts`.
- « Arrêter » sur la carte d'une commande en arrière-plan : `webview-ui/src/kua/arriere-arret.tsx` (bouton, lecture de
  l'état), `kua/arriere.ts` (ce que la carte montre ; seule la plus récente d'une commande porte le bouton),
  `src/kua/arriere.ts` (l'extension vérifie que la commande est celle de la conversation avant d'appeler le moteur ; la
  page ne transmet que la conversation et l'identifiant). `VscodeToolOverrides.tsx`, `KiloProvider.ts`,
  `kilo-provider/early-message.ts` et les types de messages (`kua_change`) les appellent. L'état lu au moteur remplace
  celui écrit dans chaque carte, et la carte la plus récente le relit toutes les 2 s tant que la commande tourne.
  `packages/opencode/src/kilocode/tool/background-process.ts` (`kua_change`) donne l'identifiant dès le début d'une
  surveillance. Limite : une commande qu'un sous-agent laisse à sa conversation d'origine (`inherit`) n'a de bouton
  qu'une fois relue par l'agent de celle-ci.
  Essais : `tests/unit/kua/arret.test.ts`, `packages/opencode/test/kua/arriere-surveillance.test.ts`.
- Carte d'un sous-agent : « Agent général » au lieu de « Agent general » (`webview-ui/src/kua/agent.ts`, appelé par
  `TaskToolExpanded.tsx`, `kua_change`). Seuls les agents fournis par Kua qui ont un nom (`general`, `code`) sont
  renommés ; un agent de l'utilisateur garde le sien. Essai : `tests/unit/kua/noms-agents.test.ts`.
- Résumé d'une conversation : ses huit titres sont en français à l'affichage (`webview-ui/src/kua/resume.ts`, appelé
  par `AssistantMessage.tsx`, `kua_change`), dans le seul message de résumé. La consigne du modèle
  (`packages/core/src/session/compaction.ts`) et le message gardé restent en anglais : le moteur les relit. Essai :
  `tests/unit/kua/resume-titres.test.ts`.
- Ligne « Approuvé automatiquement » d'une carte : la règle se dit en une phrase (`webview-ui/src/kua/regle.ts`, appelé
  par `context/language.tsx`, `kua_change`, à la place de `ui.approval.rule`). Motif « * » d'une action connue : « toute
  modification de fichier » ; autre motif : il reste affiché. Essai : `tests/unit/kua/regle-accord.test.ts`.
- `packages/opencode/src/kua/sans-npm.ts` : npm coupé (`KUA_SANS_NPM=1`, posée par
  `coupures.ts`) pour le SDK d'un fournisseur non embarqué et pour les extensions de l'agent
  (décision 13 du plan ; npm reste permis pour les formateurs et les serveurs de langage). Le
  refus a lieu avant tout accès réseau : erreur `RefusNpm`, message « Kua n'installe pas de
  paquets depuis npm : le fournisseur <id> (<paquet>) n'est pas embarqué. » (ou « l'extension
  <nom> n'est pas embarquée. »). Ses essais : `packages/opencode/test/kua/sans-npm.test.ts`.
- `packages/kilo-vscode/src/kua/modeles.ts` (M4b-1) : de `GET /v1/modeles` à la configuration du moteur, en fonction
  pure (`configurerModeles(adresse, reponse)`). Un seul fournisseur, `kua` ; chaque modèle porte son paquet
  (`@ai-sdk/anthropic`, `openai`, `google` ou `openai-compatible`) et son chemin sur notre serveur, donc un modèle
  inconnu du moteur marche. `enabled_providers` et `whitelist`, posés même sans liste, écartent les fournisseurs et les
  modèles qu'ajouteraient l'environnement, une clé enregistrée ou un projet. `limit.input` fait résumer à
  « contexte moins sortie ». Une réponse illisible donne une configuration sans modèle, jamais une erreur.
  Le modèle par défaut (`model`) sert quand l'utilisateur n'a rien choisi, ou quand ses choix ne sont plus annoncés
  (`tests/unit/kua/choix-modele.test.ts`). Essais : `tests/unit/kua/modeles.test.ts`, et le vrai
  moteur dans `packages/opencode/test/kua/fournisseur-unique.test.ts` (décor : `moteur-kua.ts`).
- `packages/opencode/src/kua/choix-modele.ts` (M4b-1, voie stricte) : `KILO_CONFIG_CONTENT` est fusionné en dernier ; le
  `model` et le `small_model` de la configuration GLOBALE (Réglages > Modèles) y remplacent les nôtres, chacun à part,
  s'ils sont dans la `whitelist` de `kua`. Ceux d'un projet ne comptent jamais. Fonction pure, appelée en un seul endroit
  de `packages/opencode/src/config/config.ts` (`kua_change`). Essais : `test/kua/fournisseur-unique.test.ts`.
- `packages/kilo-vscode/src/kua/acces.ts` (M4b-1, voie stricte) : ce que l'extension fait à chaque démarrage du moteur.
  Avant le lancement, elle lit `GET /v1/modeles` (jeton en `Authorization`, 3 s et 256 Ko au plus, corps compris, aucune
  redirection suivie, certificat vérifié même si `NODE_TLS_REJECT_UNAUTHORIZED=0`) ; sans adresse, sans jeton ou sans
  réponse valable, le moteur démarre sans modèle. Le port connu, elle remet le jeton au moteur, qui n'est dit prêt
  qu'ensuite ; remise refusée : le moteur est arrêté et le démarrage échoue (`kua.modeles.refus`).
  Adresse : `KUA_PASSERELLE_URL`, sinon une constante, vide jusqu'à M13. M4b-2 : `relire()` relit la liste et la donne au
  moteur parti SANS modèle (`PUT /kua/modeles`), sans le relancer ; les appels simultanés n'en font qu'un, et rien n'est
  relu quand le moteur a ses modèles. `etat()` : la vitesse de chaque modèle, et la raison de la panne (`reseau` : le
  serveur n'a pas répondu ; `acces` : pas d'adresse, refus, ou réponse inutilisable ; `connexion` : pas encore de jeton).
  M6a : le jeton vient de la connexion (`compte.ts`, ci-dessous) ; arrivé après le démarrage, ou changé, il est remis au
  moteur même s'il a déjà ses modèles. L'appel protégé est dans `reseau.ts`, commun aux demandes à notre serveur.
  M6b : le jeton peut s'en aller. `accorder` met le moteur d'accord avec le jeton du moment, un envoi à la fois : `PUT`, ou
  `DELETE /kua/jeton`, deux essais. Un moteur qui n'oublie pas est arrêté (`connection-service.ts`) et repart sans accès,
  ou au jeton suivant. `verifierSession` : après un 401 dans le fil, l'extension demande elle-même `/v1/modeles` ; seul un
  401 qui porte notre en-tête `x-kua-erreur: kua_session` déconnecte.
  Essais (vrai `ServerManager`, faux moteur, faux serveur) : `tests/unit/kua/acces.test.ts` et `serveur-absent.test.ts`.
- `packages/kilo-vscode/src/kua/compte*.ts` (M6a, voie stricte) : la connexion par un lien reçu par e-mail, contre
  `kua/passerelle/connexion.ts`. `compte.ts` : où en est la fenêtre, et ce qui la fait avancer, une opération à la fois.
  `compte-serveur.ts` : demander un lien, échanger le code ; le vérificateur (32 octets) ne part qu'à l'échange.
  `compte-coffre.ts` : dans les secrets de l'éditeur seulement, le jeton AVEC le serveur qui l'a délivré (il n'est envoyé
  à aucun autre), et trois liens en attente au plus, un quart d'heure ; le code du lien n'est gardé qu'en mémoire.
  `compte-lien.ts` : la seule adresse `kua://` écoutée, `/kua/connexion` ; une tentative que ce Mac n'a pas demandée n'a
  aucun effet. `compte-panneau.ts` et `compte-etat.ts` : ce que le panneau envoie et reçoit, ni tentative, ni code, ni
  vérificateur, ni jeton. Les autres fenêtres suivent par `onDidChange`. Sans adresse de serveur, rien de tout cela.
  Essais, contre la vraie passerelle : `tests/unit/kua/compte-connexion.test.ts` et `compte-refus.test.ts`.
  M6b, se déconnecter : `retirer` (`compte.ts`), seul endroit d'où l'accès s'en va, sur un geste, sur une session fermée par
  notre serveur (l'écran le dit) ou parce qu'une autre fenêtre l'a fait. Écran, moteur et coffre tout de suite ; notre
  serveur en parallèle (`POST /compte/deconnexion`). Un jeton retiré n'est jamais repris du coffre. Le contrat de la page
  « Compte » est en tête de `compte-etat.ts`. Essais : `compte-retrait.test.ts` (décor : `decor-moteur.ts`).
  **Limites connues.** Trousseau qui refuse d'écrire : la connexion ne vaut que pour la fenêtre. Trousseau qui refuse
  d'effacer ET d'écrire : le jeton y reste, mais fermé chez nous si le serveur a répondu. Hors ligne : le jeton reste
  valable chez nous, alors que plus rien ici ne l'a. Session fermée : seule la fenêtre qui l'a vu dit pourquoi, les autres
  montrent l'écran de connexion sans la phrase.
- `packages/opencode/src/kua/jeton.ts` et `jeton-route.ts` (M4b-1, voie stricte) : le jeton d'accès à notre serveur,
  remis par `PUT /kua/jeton`, corps `{"jeton": "..."}` (`true` ; 400 si le corps contient autre chose ; 401 sans le mot
  de passe du serveur du moteur, ou si ce serveur n'en a pas). Il reste en mémoire, n'est jamais rendu, et un nouveau
  remplace l'ancien dès la demande suivante. À chaque demande de `kua` : adresse vérifiée contre
  `KUA_PASSERELLE_URL`, lue une fois au démarrage ; clé factice du SDK remplacée par le jeton ; redirection refusée ;
  certificat vérifié même si l'utilisateur a coupé cette vérification ; `fetch` pris avant le chargement des
  extensions du moteur. Tout paquet hors des quatre est refusé avant d'être importé, fichier `file://` compris.
  M6b : `DELETE /kua/jeton`, mêmes contrôles, oublie le jeton puis arrête le travail en cours de tous les projets ouverts,
  sous-agents compris, sans fermer les projets (`packages/opencode/src/kua/arret.ts`).
  Essais : `packages/opencode/test/kua/jeton.test.ts`.
  **Limites connues.** Ces barrières arrêtent la configuration d'un projet et les commandes ordinaires, pas du code
  chargé dans le moteur : une extension ou un outil déposé dans un dossier de configuration (`.kilo/plugin/`,
  `.kilo/tool/`) s'exécute dans le même processus et peut lire sa mémoire, donc le jeton. Et une commande de l'agent
  peut lire l'environnement de départ du moteur (`ps eww`), où se trouve le mot de passe de son serveur : le jeton n'y
  est pas, mais elle peut alors appeler toutes les routes du moteur, celle qui remplace le jeton comprise.
- `packages/opencode/src/kua/liste.ts`, servi par `jeton-route.ts` (M4b-2, voie stricte) : `PUT /kua/modeles`, la liste
  donnée à un moteur parti sans modèle. Corps : la configuration de `configurerModeles`, rien d'autre (256 Ko au plus,
  aucune référence `{file:…}` ni `{env:…}`). Elle prend la place de la liste VIDE dans `KILO_CONFIG_CONTENT`, puis
  chaque projet ouvert relit sa configuration et tous les panneaux sont prévenus. Réponses : `true` ; `false` si le
  moteur a déjà ses modèles, que rien ne remplace (l'extension sait alors qu'il est pourvu, même si la réponse à son premier
  envoi s'est perdue) ; 401 sans le mot de passe, ou si le serveur du moteur n'en a pas ; 400 si le corps est autre chose ;
  409 si une session travaille dans n'importe quel projet (la relecture l'arrêterait). La limite ci-dessus vaut
  aussi pour elle, mais une fois seulement, et l'adresse de chaque modèle reste jugée à chaque demande par `jeton.ts`.
  Essais : `packages/opencode/test/kua/liste.test.ts`.
- « Envoyer maintenant » sur le premier message en attente (voie stricte) : `POST /kua/envoyer-maintenant`
  (`packages/opencode/src/kua/envoyer-maintenant.ts`, contrat en tête) arrête la seule réponse en cours, la file reste.
  `kua/envoi-marque.ts` la fait finir sans erreur ni avertissement, avec sa propre fin (`kua/envoi-fin.ts`) : ni complète, ni
  échouée (écarts : `session/prompt.ts`, `session/processor.ts`, `session/message-v2.ts`, `httpapi/server.ts`). Extension : `src/kua/envoyer-maintenant.ts`, accroché à `KiloProvider.acknowledge`. Vue :
  `webview-ui/src/kua/envoyer-maintenant.ts` (écarts : `VscodeUserMessage.tsx`, `TranscriptRow.tsx`, `MessageList.tsx`,
  `webview-messages.ts`, `kilo-ui/src/components/message-part.tsx`). Une mission (`/goal`) reprend après le message
  (`kilocode/session/goal/runner.ts`). Pas de bouton pendant un résumé demandé à la main. Essais : « kua envoyer
  maintenant » (moteur, mission et extension).
- Recherche dans le contenu des conversations (voie stricte) : `POST /kua/recherche-conversations`
  (`packages/opencode/src/kua/recherche-conversations-route.ts`, contrat en tête), qui réutilise `RecallSearch` (un paramètre
  `sessions` ajouté sous `kua_change`) sur les seules conversations que l'historique liste pour le dossier : ce dossier
  exactement, archivées comprises, sans les sous-agents. Côté extension `src/kua/recherche-conversations.ts`, accroché à
  `KiloProvider.acknowledge` ; côté vue `webview-ui/src/kua/recherche-contenu.ts` et `history/SessionList.tsx` (à partir de
  3 signes, sous les résultats par titre). La casse et les accents sont
  ignorés (option `sansAccents` de `RecallSearch`, que l'outil de l'agent ne demande pas). Une conversation pas encore
  chargée l'est avant de s'ouvrir (`kuaCharger`) ; la ligne choisie au clavier reste (`keepActive`,
  `packages/ui/src/hooks/use-filtered-list.tsx`). Limite : une conversation créée avant le `git init` de son dossier peut
  être listée sans être trouvée par son contenu. Essais : `test/kua/recherche-accents.test.ts` : `test/kua/recherche-conversations.test.ts`
  (moteur), `tests/unit/kua/recherche-contenu.test.ts` (groupes « kua historique contenu »).
- Une phrase donne une commande posée dans le terminal, jamais lancée par Kua (voie stricte) : `POST /kua/commande-terminal`
  (`packages/opencode/src/kua/commande-terminal-route.ts`, contrat en tête ; partie pure `commande-terminal.ts`), l'IA rapide,
  sinon celle choisie, sans outil, clés masquées. Côté extension `src/kua/commande-terminal.ts` (la règle de pose est en tête)
  et `commande-sure.ts`, qui rejuge la commande sans croire le moteur. Écarts (`kua_change`) : deux lignes dans `extension.ts`
  à la place de l'envoi à l'agent, deux dans `server.ts`, les textes de `services/commit-message/index.ts`, deux titres dans
  `kua/barre-agent.ts`. Limites : une ligne déjà commencée par l'utilisateur se retrouve devant la commande posée ; un
  programme qu'un raccourci du shell ouvre sans commande n'est pas vu ; sans intégration du shell, la commande se copie.
  Essais : « kua commande de terminal, moteur » et « kua commande de terminal, pose » ; à l'écran, `agent-terminal-phrase`.
- **Menu des modes** (`webview-ui/src/components/shared/ModeSwitcher.tsx`, `kua_change`) : son infobulle se désactive au lieu de changer
  de forme. Au démarrage, les raccourcis arrivent après l'écran : le bouton était reconstruit et son menu, ouvert, se refermait seul.
  Ses descriptions passent par `descriptionAgent` ; les boutons d'un message écrit par Kua (`chat/VscodeUserMessage.tsx`) sont traduits.
  Essai : `tests/unit/kua/menu-modes.test.ts`.
- **Liste ouverte par « @ »** : noms et détails traduits, et trouvés par leurs mots français (`webview-ui/src/kua/mentions.ts`), appelés
  dans `components/chat/PromptInput.tsx` et `hooks/file-mention-utils.ts` (`kua_change`). Essai : `tests/unit/kua/mentions.test.ts`.
- `packages/opencode/src/kua/completion.ts` et `completion-route.ts` (voie stricte) : la suite du code au curseur, `POST /kua/completion`,
  avec un modèle de Kua qui ne réfléchit pas ou dont la réflexion se coupe, 128 jetons et une seule tentative ; rien ne part d'un fichier de secrets
  (`estCheminDeSecrets`, `secrets.ts`). Elle se dit complétion à la passerelle (`x-kua-usage`), qui ne sert alors qu'un modèle économique. Contrat en tête de la route ; appelée par `src/kua/completion.ts` (extension).
  Les clés écrites dans un fichier ordinaire sont masquées avant l'envoi (`completion-cles.ts`, pur) : à leur début connu, par
  voisinage, mot de passe d'une adresse (même sans son arobase), bloc de clé privée, et valeurs déjà lues dans les fichiers de
  secrets du projet (`porteDeLaFrappe`, `secrets-projet.ts`). Curseur dans une clé, ou réponse qui montre la marque : rien à
  proposer. La première demande d'un projet attend que ses fichiers de secrets soient lus, 2 s au plus, puis part masquée ; ensuite, la
  relecture se fait en fond. Rien ne part avant la fin d'une première lecture réussie, ni après une lecture en panne ou trop
  lente : la réponse le dit (`pasLu`), l'éditeur ne la garde pas, et la frappe suivante réessaie.
  Le parcours se refait au plus toutes les 30 s, un fichier connu se relit à chaque demande. L'agent garde son masquage à lui.
  Le voisinage est la même règle dans tous les langages : un nom parlant rend suspect ce qui le suit sur sa ligne, même coupée
  par un formateur (six lignes au plus), et la ligne `value` ou `default` qui suit dans son bloc ou un bloc voisin (quarante au plus). La valeur par défaut
  d'un gabarit (`${NOM:-…}`) se juge comme une valeur. Entre guillemets et donnée à ce nom, la valeur est masquée si elle a
  l'air d'un secret ; sinon il en faut plus, pour laisser les identifiants, propriétés, chemins, versions et nombres du code.
  **Limites connues** : passent un mot de passe court ou sans chiffre ; un secret de forme inconnue, ou dont aucun nom parlant
  n'est sur la ligne (nom dans une autre langue) ; une clé à peine commencée ; sans guillemets, une valeur qui se lit comme un
  identifiant ou du code, ou qui porte des parenthèses, crochets ou barres inverses ; un mot de passe fait d'un mot, donné à
  travers un appel ou une condition ; dans un gabarit, une valeur par défaut faite d'une expression ;
  les éléments d'une liste écrite sur plusieurs lignes, après le premier ; une condition coupée avant son signe ; un commentaire
  entre le nom et sa valeur ; une valeur écrite avant son nom. Les bornes du parcours
  sont celles de l'agent (« Secrets masqués »). À tort : 3 fichiers sur 6 736 au 30/12/2026, un libellé comparé à un jeton et un pseudonyme.
  Essais : `completion.test.ts`, `completion-cles.test.ts` (dont la mesure des masquages à tort sur ce dépôt), `completion-moteur.test.ts`.
- `packages/opencode/test/kua/premiere-demande.test.ts` : pèse, partie par partie, la première demande d'une conversation
  (vrai moteur, environnement de l'extension, Claude Haiku de la table, faux fournisseur) et la tient sous un plafond par
  système, à baisser, jamais à relever sans raison. Ses lignes `KUA_MESURE` du journal donnent le détail. Joué par les
  travaux `essais` et `essais-mac` (le bac ajoute du texte sur Mac seulement).
- `packages/opencode/src/kua/demande-legere.ts` et `src/kua/courts/` : la description des outils lourds, et au besoin les
  textes de leurs champs, partent en version courte, pour que la première demande pèse moins. Les champs, types, valeurs
  et obligatoires restent ; les textes de sécurité restent mot pour mot (section Git de `bash`, consignes du bac,
  `outside_sandbox`, `personal_files`, accords, messages des pairs). Un seul appel (`kua_change`, `tool/registry.ts`), dans
  l'application seulement. Un texte entier ou un champ se reconnaît à son empreinte, un passage à sa lettre : changé par
  Kilo, il part en entier et `test/kua/demande-legere.test.ts` rougit en nommant l'outil (pour une description
  entière, le message donne l'empreinte reçue ; pour un champ, l'ancienne seulement). Une famille d'outils par fichier de `courts/` : en retirer une, c'est annuler son commit.
  Les consignes du tableau partagé partent aussi en court (`kua_change`, `session/prompt.ts`).
- `packages/opencode/src/kua/texte-commun.ts` : pour la bibliothèque d'Anthropic (dont notre passerelle vers Claude), le
  texte système part en deux blocs, le commun à tous les projets (âme, consignes de l'agent ou du modèle) puis le reste,
  pour que la mémoire du fournisseur relise le premier d'un projet à l'autre ; les autres IA gardent un seul bloc. Un appel
  (`kua_change`, `session/llm/request.ts`). Essai : `test/kua/texte-commun.test.ts`.
- `packages/opencode/src/kua/consignes-modele.ts` : ce que le moteur envoie au modèle, dans l'application seulement
  (`KILO_CLIENT=vscode`). Kua s'y présente une fois, ni Kilo ni ses adresses n'y paraissent, la liste des tâches n'est
  demandée qu'à plusieurs étapes et l'outil `suggest` n'est pas proposé. Les fichiers de Kilo ne sont pas réécrits (ils
  reviendraient à chaque reprise, et un marqueur dans un `.txt` partirait au modèle) : le module remplace ou retire des
  passages exacts. Modifiés (`kua_change`), dans le moteur : `session/system.ts` (âme, consignes par famille, liste des
  skills), `tool/registry.ts` (descriptions, `suggest`, résultats de la mémoire), `skill/index.ts` (contenu du skill `kilo-config`),
  `command/index.ts` (`/init`), et sous `kilocode/` : `review/command.ts` (`/review`), `session/prompt.ts` (mode plan),
  `system-prompt.ts` (consignes de la mémoire), `memory/ports.ts` (résumé et tri de la mémoire), `tool/task.ts` et
  `tool/background-process.ts` (champs de schéma), `tool/agent-manager.ts` (résultat d'une ouverture de session).
  Les chemins et noms de fichiers vrais restent (`kilo.json`, `.kilo/`, `kilo_local_recall`, variables `KILO_…`).
  Les consignes de Claude (`anthropic.txt`) partent aussi sans leurs deux longs exemples de liste de tâches ni les redites
  des descriptions d'outils (appels en parallèle, outils dédiés, exploration par `task`), pour peser moins.
  Deux consignes fausses dans Kua sont aussi retirées : `kimi.txt` disait au modèle qu'il n'est pas dans un bac ;
  `beast.txt` imposait des recherches web à chaque demande et la création d'un fichier `.env`.
  Pour toutes les IA, l'âme dit comment ranger un projet neuf (une responsabilité par fichier) et ce que doit vérifier un
  essai ; le « jamais de fichier neuf » de Kilo (`anthropic.txt`, `meta.txt`, `ling.txt`, outils `edit` et `write`) est
  remplacé : une application entière finissait dans un seul fichier.
  Essai : `test/kua/consignes-modele.test.ts`, une demande par famille de modèles et par chemin ; décor partagé avec la
  pesée : `test/kua/demande-kua.ts`.
  Les titres et résultats des outils de mémoire (lus dans le fil, envoyés au modèle) disent « Project memory » :
  `tool/registry.ts` retouche l'en-tête de ce que ces deux outils rendent, jamais la suite, où viennent les souvenirs et
  la demande de l'utilisateur. `packages/kilo-memory` ne change pas.
  Restent : les descriptions des outils que Kua ne propose pas (`notify_user`, `send_file`, `generate_image`).
  À chaque reprise de Kilo : l'essai rouge nomme le passage changé (`<fichier> : <début>`) ; relire le texte neuf et
  ajuster sa ligne. Lire aussi les fichiers de consignes neufs ou modifiés (un nouveau nom de Kilo n'est vu que dans ceux
  que l'essai choisit) et ajouter une famille à l'essai si `system.ts` choisit un fichier de plus.
- `packages/opencode/src/kua/sonde-reseau.ts` : après une coupure, le retour du réseau se lit sur
  les interfaces de la machine (`KUA_SONDE_LOCALE=1`, posée par `coupures.ts`) au lieu de joindre
  kilo.ai, example.com et cloudflare.com. Ses essais : `packages/opencode/test/kua/sonde-reseau.test.ts`.
- `packages/kilo-vscode/tests/unit/kua/avatar.test.ts` : essais de la coupure de l'avatar.
- `packages/kilo-vscode/tests/unit/kua/premier-envoi.test.ts` et sa fixture
  `tests/fixtures/kua/premier-envoi.tsx` (vrai composeur dans les vrais contextes, sous
  happy-dom) : un message ou une commande envoyé avant la liste des modèles part seul, une fois,
  quand elle arrive ; liste sans modèle utilisable : rien ne part, le brouillon reste.
- `kua/essais-src.sh <dossier>` : joue les essais que Kilo garde sous `src/`, hors de sa suite ; huit étaient déjà rouges
  chez lui sur notre base commune, et doivent garder les mêmes échecs, nommés dans `kua/essais-src-rouges.txt`, et le
  même bilan (code de sortie, nombre d'essais, d'échecs et d'erreurs). Liste à relever de nouveau à chaque mise à jour
  de Kilo. Essais : `kua/essais/essais-src.test.mjs`.
- `kua/compter-essais.sh <journal> <fichiers>` : lit sur l'entrée des lignes `<motif>=<nombre>`
  et échoue si le journal de `bun test` n'a pas exactement ce nombre de lignes par motif ou n'a
  pas lu le nombre de fichiers attendu, additionné quand le journal réunit plusieurs lancements
  (utilisé par `kua-essais.yml`).
- `kua/passerelle/` : la passerelle de modèles (M3, voie stricte), notre petit serveur entre l'agent et
  cinq fournisseurs : clé du serveur jamais donnée à l'agent, corps reconstruit par liste permise,
  maximum réservé avant l'appel sur le plafond de l'ensemble, qui tient tant que ce maximum est vrai (exceptions
  dans son `README.md`) ; un compte s'arrête quand sa limite est
  atteinte, que ses dernières demandes peuvent dépasser. TypeScript sans dépendance, lancé
  par Node 22 (`lancer.ts`). L'agent et la complétion ont chacun leur limite et leurs places par compte, sous le même ensemble : la
  complétion s'annonce par `x-kua-usage`, posé par sa seule route, et la passerelle en vérifie la forme (`demande/completion.ts`).
  Mode d'emploi : son `README.md`. Essais : `kua/passerelle/essais/` et
  `packages/opencode/test/kua/passerelle.test.ts` (les vrais SDK et la vraie décision de réessai du moteur).
  Depuis M5, elle tient aussi les comptes sur invitation (`comptes.ts`, `connexion.ts`, `service.ts`, `admin.ts`) : lien de
  connexion en deux moitiés, jeton révocable ; en mémoire, avec un faux service d'e-mails (voir son README).
- `kua/integrer_agent.sh <Kua.app> <VSIX>` : dépose l'extension comme extension d'office ;
  refuse si `kua.agent` y est déjà, ou si l'identité lue dans la VSIX n'est pas `kua.agent`
  en version `7.8.40-kua.<nombre>`.
- `packages/kilo-vscode/kua/dossier-a-approuver/` (M6c, voie stricte) : une extension intégrée SANS PROGRAMME
  (`kua.dossier`, un manifeste et deux icônes), qui reste donc active dans un dossier non approuvé, où l'agent est éteint.
  Dans la barre latérale droite, une vue « Agent » dit pourquoi et porte un bouton qui pose la question d'approbation
  (`kua.approuverDossier`, commande de notre éditeur), en français si `kilo-code.new.language` vaut `fr`, en anglais sinon. Aucun réglage de
  confiance n'est changé. Elle voyage dans la VSIX de l'agent (`construire-extension.sh` le vérifie) ;
  `integrer_agent.sh` la copie dans `extensions/kua.dossier` et la refuse si elle manque, porte autre chose que
  `package.json` et `icons/*.png`, ou un champ de manifeste hors de sa courte liste (ni programme, ni activation, ni
  commande, ni dépendance) ; `assembler.sh` la compare après la signature. Essais :
  `packages/kilo-vscode/tests/unit/kua/dossier-a-approuver.test.ts` (« kua dossier a approuver »).
- `kua/identite.json` : l'identité de l'extension (`kua.agent`, « Kua Agent ») et l'adresse de notre dépôt
  (`repository`, à la place de celle de Kilo). `construire-extension.sh`
  l'écrit dans `packages/kilo-vscode/package.json` le temps de la construction, après l'installation gelée :
  les sources et `bun.lock` gardent le nom de Kilo. Le code la lit par `ID_EXTENSION`
  (`packages/kilo-vscode/src/kua/noms.ts`), égale au fichier (essai « kua identifiant agent ») ; écarts
  `kua_change` dans `KiloProvider.ts`, `MarketplacePanelProvider.ts`, `kilo-provider/shortcut-context.ts`,
  et `cli-resources.ts` (cache Linux du bac à sable sous `kua/bwrap`).
- `kua/identite_agent.sh` : écriture de cette identité, et sa lecture par `integrer_agent.sh`, `assembler.sh` et
  `observer/observer.sh`. Le banc `kua/ecran/mesurer-coque.mjs` fait la même dans l'application.
- `KUA.md` : ce fichier.

- `packages/kilo-ui/src/styles/kua/` : l'apparence de Kua dans le panneau de l'agent.
  `kua-tokens.css` est la copie conforme des jetons du design system de Kua (produite par
  `design/tokens/generer.mjs` du projet, ne pas la modifier ici) ; `kua-kilo-ui.css` donne aux
  jetons de kilo-ui (`--text-*`, `--surface-*`, `--border-*`, `--icon-*`, rayons, ombres,
  polices) les valeurs `--kua-*`, sur `body` (le sombre de Kua s'applique à partir de `body`),
  les `--text-invert-*` prenant l'encre et non le texte sur encre, car leur fond (`--surface-float-base`) est clair en clair,
  et neutralise les encadrés colorés et fonds teintés de Kilo (bandeaux, dock d'autorisation,
  question « warning », carte d'erreur) par des règles préfixées de `body`, sans toucher aux
  feuilles de Kilo. Sur `body` aussi : `font-family`, `--vscode-font-family` (Geist) et
  `--vscode-editor-font-family` (Geist Mono), que `globals.css` et une quinzaine de feuilles de
  kilo-ui lisent. `kua-polices.css` déclare Geist et Geist Mono (`@font-face`, graisses 100 à
  900) depuis `polices/` (WOFF2 variables du paquet npm `geist` 1.9.2, licence SIL OFL 1.1 dans
  `polices/LICENSE.txt`) ; l'esbuild de l'extension copie les `.woff2` dans `dist/` (chargeur
  `file`), la webview les charge sous sa CSP `font-src`, et le texte se lit
  dans la police du système en attendant (`swap`). `kua-fil.css` donne au fil de conversation
  la forme de la maquette `Page-Agent-Etats` (2e colonne) : bulle de l'utilisateur (`--kua-relief`,
  rayon 16 16 6 16, 10 × 13, 272 px au plus, 13 px, interligne 1,45, sans bord), réponse
  (`--kua-texte-2`, 13 px, interligne 1,5, 14 px entre paragraphes), code en ligne (Geist Mono
  12 px sur `--kua-selection`, rayon 5), ligne d'activité (libellé fixe en 12,5 px sans reflet
  animé, 6 px d'écart, chrono masqué ; elle garde sa place), et les couleurs et la rotation du
  signe « en cours » (1 tour par seconde, fixe en mouvement réduit). `kua-composeur.css` donne au
  composeur la forme des maquettes `Page-Agent-Etats` et `Page-Composeur-Menus` : carte
  `--kua-surface`, rayon 20, 14 10 10 16, `--kua-ombre-carte`, anneau `--kua-anneau` de 2 px à
  l'intérieur quand la zone d'écriture a le focus ; zone en 13,5 px, interligne 1,5, 40 px au moins,
  invite `--kua-attenue` ; rangée du bas à 10 px de la zone, écart 6 ; mode en pilule de 30 px
  `--kua-relief` avec le chevron de Kua, modèle en texte discret (`--kua-attenue`, 12,5 px, sans
  chevron), sans séparateur ; envoi et « Arrêter » ronds de 32 px en `--kua-encre`, envoi à vide en
  `--kua-relief` sans opacité réduite. La taille du texte de la rangée (11 px de Kilo) ne change
  pas : le menu replié de Kilo en tire sa réserve. `kua-accord.css` donne à la carte d'accord (N4) la forme
  de la maquette `Page-Agent-Etats` (4e colonne) : carte `--kua-surface`, rayon 16, 14 px autour, 12 px entre
  ses blocs, `--kua-ombre-carte`, sans bord ; titre 12,5 px graisse 500 en `--kua-encre` après le
  pictogramme « Attend » (`--kua-attend`), 6 px d'écart ; bloc de commande en Geist Mono 12,5 sur
  `--kua-fond`, rayon 10, 9 × 12, `--kua-ombre-filet`, « $ » en `--kua-attenue` devant la commande en
  encre (coloration syntaxique neutralisée) ; deux boutons empilés pleine largeur de 32 px, ronds, 6 px
  d'écart, « Autoriser une fois » en `--kua-encre` et « Refuser » transparent en `--kua-texte-2`.
  `kua-carte-erreur.css` donne à la carte d'erreur de Kua (N5b) la forme des maquettes `Page-Pannes` (panneau
  A) et `Page-Agent-Etats` (5e colonne) : carte `--kua-surface`, rayon 16, 14 px autour, colonne à 10 px
  d'écart, `--kua-ombre-carte`, sans bord ; titre en ligne (inline-flex, 6 px d'écart) 13,5 px graisse 500,
  -0.01em, interligne 1,5, en `--kua-encre`, après le pictogramme « Refusé » (`--kua-refuse`) ; phrase en
  12,5 px, interligne 1,5, `--kua-texte-2`, sans marge ; rangée de boutons à 6 px d'écart, 2 px au-dessus,
  pilules de 32 px, 0 14, 12,5 px : principal en `--kua-encre` sur `--kua-sur-encre`, secondaire
  `--kua-surface` en `--kua-encre` avec `--kua-ombre-filet`. `index.css` importe les sept.
- `packages/kilo-vscode/webview-ui/src/kua/` : le code de Kua dans la vue de l'agent. `textes.ts`,
  le dictionnaire de Kua, lu avant celui de Kilo par `t` (`context/language.tsx`) : français pour
  « fr », anglais pour toute autre langue (sauf les phrases réécrites du chantier 1.6, limitées au
  français et à l'anglais) ; aujourd'hui l'invite du composeur (« Demande à Kua, @
  pour un fichier, / pour une commande », « Ask Kua, @ for a file, / for a command »), sans touche
  de raccourci, pour `prompt.placeholder.default` et `.hint`. `modes.ts`, les noms des modes chez
  Kua (`code` → « Agent ») ; un mode absent garde le nom de Kilo. `composeur.ts`, les boutons de
  Kilo masqués dans le composeur (variante de raisonnement, indexation, « améliorer la demande »,
  décision 23 ; le bouclier d'auto-approbation depuis N4). `textes.ts` porte aussi les textes de la carte
  d'accord (« Attend ton accord », « Autoriser une fois », « Refuser » ; « Waiting for your approval »,
  « Allow once », « Deny ») et `CLES_KILO_GARDEES`, les trois clés de Kilo que le refus en un clic n'emploie
  plus (gardées dans ses dictionnaires, nommées pour son essai des clés sans usage). `attend.tsx`, le
  pictogramme « Attend » (12 × 12) du titre de la carte. Essais de la carte :
  `tests/unit/kua/carte-accord.test.ts` (`kua refus en un clic`) et sa fixture
  `tests/fixtures/kua/carte-accord.tsx` (vraie carte sous happy-dom). Leurs essais : `packages/kilo-vscode/tests/unit/kua/composeur.test.ts` et sa
  fixture `tests/fixtures/kua/composeur.tsx` (vrai composeur et vrai `LanguageProvider` sous
  happy-dom, en français, en anglais et en allemand).
- L'historique (`history/HistoryView.tsx`, `utils/date.ts`, `kilocode/session/title.ts`) : l'onglet et l'import du service de
  sessions en ligne de l'amont sont retirés (leurs deux composants restent dans l'arbre, plus rien ne les appelle) ; les dates
  relatives suivent la langue affichée, l'anglais inchangé ; une conversation reçoit son titre dès une première demande de
  vingt signes, au lieu de deux cents. `tests/history-accessibility.spec.ts` (hors de notre suite) cherche encore l'onglet retiré ;
  `tests/unit/i18n-unused-keys.test.ts` laisse leurs deux textes sans écran.
  Essais : `tests/unit/kua/historique-propre.test.ts`, `packages/opencode/test/kua/titre-premier-message.test.ts`, écran `agent-historique`.
- Titre de session par défaut (`webview-ui/src/kua/titre.ts`) : « New session - <date> » et « Child session - <date> »
  s'affichent « Nouvelle session » (clé `command.session.new`, `kua.session.nouvelle` côté hôte) ; le moteur et la
  donnée ne changent pas. Appelé, sous `kua_change`, par l'en-tête, l'historique, l'accueil, les onglets, l'éditeur
  de nom, les mentions, le gestionnaire d'agents (`tab-order.ts` : jamais la date en nom de copie isolée) et la
  notification (`extension.ts`). `i18n/fr.ts` : « Nouvelle session » sans majuscule. Essais :
  `tests/unit/kua/noms.test.ts` (`kua textes titres de session`). La recherche (historique, mentions, gestionnaire
  d'agents) porte sur le titre affiché (`kua/recherche.ts`, `filterSessions`).
- Textes écrits en dur : `noms.test.ts` lit toutes les chaînes de `src/`, `webview-ui/` et `packages/kilo-ui/src`
  avec l'analyseur de TypeScript ; chaque exception est écrite et motivée dans `MARQUES_ECRITES`. `marque.ts` filtre
  aussi le génitif « VS Codes ». Les robots GitHub de Kilo n'ont plus de logo (`PRAvatar.tsx`). Essais de Kilo
  adaptés : `kilo-provider-memory`, `browser-broker`, `injected-prompt`, `git-executable`, `notebook-bridge`,
  `agent-project-clone`, `worktree-diagnostics`, et les fixtures `pr-comments-render`,
  `browser-network`.
- Réponse coupée par sa longueur maximale : `packages/opencode/src/kua/reponse-coupee.ts`, appelé par `session/prompt.ts`
  (essais `test/kua/reponse-coupee.test.ts`). Kilo arrêtait le tour ; Kua redemande la suite, trois fois de suite au plus,
  sans message au nom de l'utilisateur, et retire l'avertissement de Kilo. Il reste si tout échoue, traduit à l'affichage
  (`kilo-ui/src/kua/coupure.ts`).
- Réponse perdue en route (connexion coupée, flux fini sans raison, fin « error » ou `insufficient_system_resource`, erreur
  passagère après un début de réponse) : même module, même compteur de trois reprises. Kilo prenait cette fin pour une fin
  normale, sans rien dire, ou affichait l'erreur. Kua garde ce qui est affiché, attend comme `session/retry.ts` (état
  « retry », coupé par Stop) et demande la suite ; à la quatrième de suite, une erreur visible. Avant tout début de réponse,
  les tentatives de Kilo restent seules : les deux ne se multiplient pas. Jamais repris : refus définitif, plafond, contexte
  trop long, autre raison annoncée, dernier pas. Écarts (`kua_change`) : `session/llm/ai-sdk.ts` marque la fin d'après la
  raison brute (`src/kua/fin-annoncee.ts`) ; `session/processor.ts` retient l'erreur au lieu de l'afficher si la boucle peut
  reprendre (`reprendre`, `perdue`) et retire du fil un appel d'outil à moitié reçu ; `session/prompt.ts` décide et attend.
  Un outil qui a rendu son résultat fait continuer la boucle comme chez Kilo, sans compter. Un modèle qui n'annonce jamais ses
  fins paie au plus une reprise, puis ses fins muettes sont acceptées tant que le moteur tourne ; une réponse vide ne l'est
  jamais. Reste : deux vraies coupures muettes de suite, dès les premières réponses d'un modèle, passent pour sa façon de
  faire. Essais : « kua reprise coupee » et « kua reprise bornee » ; `test/session/prompt.test.ts`, « loop continues when finish
  is unknown », affirmait l'arrêt muet et attend maintenant la reprise. Deux essais de Kilo, hors de notre suite, attendent encore l'arrêt muet après une connexion coupée :
  `test/cli/run/run-process.test.ts`, « unknown stream finish ».
- Longs travaux : Kilo arrêtait un tour au quatrième résumé de mémoire, même quand le travail avançait. Dans
  `session/prompt.ts`, un pas fini qui a réussi un geste jamais fait dans ce tour (`src/kua/avance.ts`) remet ce compte à
  zéro : seuls trois résumés de suite sans avance (rien de libéré, ou les mêmes gestes refaits, une liste reformulée, le même fichier relu ailleurs) arrêtent le tour (essais
  `test/kua/longs-travaux.test.ts`).
- Résumé coupé en route : une moitié de résumé était gardée comme mémoire entière de la conversation. Dans
  `session/processor.ts` (`kua_change`), un résumé perdu (`src/kua/reponse-coupee.ts`) est refait depuis le début, par la reprise
  des réponses vides de Kilo et dans ses deux essais ; ensuite une erreur se voit et la conversation reste entière. Essais :
  « kua resume coupe ».
- Résumé fidèle : une sortie coupée pour le résumé le dit exactement, et l'IA qui résume apprend quelles étapes sont gardées
  après lui, avec leurs appels (`src/kua/resume-fidele.ts`, appelé par `session/compaction.ts`, `session/message-v2.ts` et
  `kilocode/session/compaction-chunks.ts`). Essai de Kilo adapté : `session/message-v2.test.ts` (texte de la coupure).
  Essais : `test/kua/resume-fidele.test.ts`.
- Réessayer (N5a) : `packages/kilo-vscode/webview-ui/src/kua/reprise.ts` et
  `packages/opencode/src/kua/reprise.ts`, la même règle des deux côtés : un tour fini sur une erreur
  `APIError` marquée réessayable ou de statut 5xx (ce que `session/retry.ts` réessaie), ses
  tentatives épuisées, se reprend comme un tour abandonné ; un accès refusé (401, 403) aussi (M6b-2) : une session
  fermée ramène à l'écran de connexion, ce qui reste est passager. Jamais un 402, un `ProviderAuthError`, une autre 4xx
  non réessayable, ni un tour de mission (demande sans texte écrit par l'utilisateur, comme ceux de
  `/goal`). `webview-ui/src/kua/reessayer.tsx`, le bouton « Réessayer »/« Retry » (`common.retry` dans
  `textes.ts`) de la carte d'erreur, montré pour l'erreur du dernier message quand la reprise est
  possible. Essais (même table) : `packages/kilo-vscode/tests/unit/kua/reprise.test.ts`
  (`kua reprise panneau`, avec la fixture `tests/fixtures/kua/reprise.tsx` : vraie carte et vrai
  `SessionProvider` sous happy-dom) et `packages/opencode/test/kua/reprise.test.ts`
  (`kua reprise moteur`, dont la vraie boucle du moteur reprise face au faux fournisseur).
  Un refus sans message arrête l'agent : le tour dont le dernier message de l'assistant en porte un ne se reprend pas, même
  après Stop (`arreteParUnRefus`, des deux côtés ; le moteur compare au texte de `PermissionV1.RejectedError`, le panneau
  lit `formeDuRefus`). Donc ni « Continuer », ni Entrée à vide : l'utilisateur écrit ce qu'il veut. Un refus avec message
  ou une question écartée se reprennent comme avant. Essais, des deux côtés : `kua refus arrete`.
- Carte d'erreur (N5b) : `packages/kilo-vscode/webview-ui/src/kua/erreur.ts` classe l'erreur d'un tour
  (accès refusé, cas `cle` : `APIError` 401 ou 403, ou `ProviderAuthError` ; limite du jour, `plafond` : 402 qui porte
  `x-kua-erreur: kua_plafond`, jamais reconnu à son texte ; modèle très demandé, `sature` : tout 429 ; panne :
  `panneDuModele` de `reprise.ts`, la règle de N5a ; sinon autre erreur). `kua/phrases-erreur.ts` (M6b-2) donne le titre
  et la phrase : sans bouton, aucune phrase ne dit de réessayer (clés `.phrase.seule`) ; la limite du jour dit l'heure
  locale de minuit UTC après la date du message, et parle au passé une fois ce moment passé. `kua/carte-erreur.tsx`, la carte rendue par `ErrorDisplay` hors des cas propres à Kilo :
  `role="alert"`, pictogramme « Refusé », titre et phrase du cas (clés `kua.erreur.*` de `textes.ts`, en
  français et en anglais, lues par `texteKua`), puis Réessayer en bouton principal (très demandé, panne ou accès
  refusé dont la reprise est possible, `reessayerPossible`) ou rien ; jamais pour la limite du jour.
  Aucun bouton vers les réglages : il n'y a ni clé ni fournisseur à ajouter (M4b-3). Le texte brut de l'erreur part au
  journal de la vue (`console.warn`), jamais à l'écran. `CLES_KILO_GARDEES` nomme aussi `error.details.show`
  et `ui.sessionTurn.cancel`. Essais : `tests/unit/kua/carte-erreur.test.ts` (`kua carte erreur`) et sa
  fixture `tests/fixtures/kua/carte-erreur.tsx` (vraie carte, vrai `SessionProvider` et vraie ligne
  d'activité sous happy-dom, en français et en anglais). M6b-2 : `tests/unit/kua/limite-du-jour.test.ts`
  (`kua limite du jour`) et `pannes.test.ts` (`kua pannes`), leur fixture `tests/fixtures/kua/pannes.tsx` et leur décor
  `decor-carte.ts` ; contre la vraie passerelle et le vrai moteur, `packages/opencode/test/kua/limite.test.ts`
  (`kua limite moteur` : l'en-tête arrive dans l'erreur du message, aucune nouvelle tentative).
- Connexion perdue (N6, voie stricte) : `packages/opencode/src/kua/sonde-fournisseur.ts` : pendant l'attente
  du retour de la connexion (`SessionNetwork.ask`), la sonde de `watch` (toutes les 3 s) est, dans Kua
  (`KUA_SONDE_LOCALE=1`), une connexion TCP vers l'hôte du point d'accès du fournisseur de la session (le `dial`
  de `network.ts` : ni fetch, ni TLS, ni HTTP), sans repli sur la machine ; sans adresse connue, repli sur la
  sonde d'aujourd'hui (`sonde-reseau.ts`). Aucun autre hôte n'est joint. Plus de relance vouée à l'échec toutes
  les 3 s quand une interface est active mais le modèle injoignable. `packages/kilo-vscode/webview-ui/src/kua/carte-connexion.tsx` :
  la carte de la panne A (`data-kua="carte-erreur"`, `data-cas="connexion"`, forme de `kua-carte-erreur.css`),
  rendue dans le fil tant que la session courante est « offline » : « Kua ne joint pas ses modèles » / « Vérifie
  ta connexion. Ta demande est gardée. » (« Kua can't reach its models » / « Check your connection. Your request
  is kept. »), Réessayer (message `kuaReessayerConnexion`). `packages/kilo-vscode/src/kua/connexion.ts` :
  `reessayerConnexion` lit les attentes du moteur (`network.list`) et répond à celles de la session
  (`network.reply`) ; la reprise seule reste celle de `kilo-provider/network.ts` (réponse à `restored`).
  `CLES_KILO_GARDEES` nomme aussi `session.status.offline`. Essais : `packages/opencode/test/kua/connexion.test.ts`
  (`kua connexion moteur`, `kua connexion isolement`) et `packages/kilo-vscode/tests/unit/kua/connexion.test.ts`
  (`kua connexion panneau`) avec sa fixture `tests/fixtures/kua/connexion.tsx`.
- `packages/kilo-ui/src/kua/en-cours.tsx` : le signe « en cours » de Kua (design-system § 4.12),
  SVG 12 × 12 marqué `data-kua="en-cours"`, mêmes propriétés que le `Spinner` de l'amont.
- `packages/kilo-vscode/THIRD_PARTY_LICENSES/geist.txt` : la licence OFL des polices Geist
  (copie de `kilo-ui/src/styles/kua/polices/LICENSE.txt`), livrée dans la VSIX comme
  `continue.txt` de Kilo.

Modifié :

- `packages/kilo-vscode/package.json` (JSON, sans marqueur possible) : le conteneur
  `kilo-code-ActivityBar` passe de `contributes.viewsContainers.activitybar` à
  `contributes.viewsContainers.secondarySidebar` (même id, même icône), titre « Agent » au lieu
  de « Kilo Code » ; la vue `kilo-code.SidebarProvider` est nommée « Agent » (sinon le titre
  affiché serait « Agent: Kilo Code »). L'éditeur de Kua ouvre ce conteneur à droite au premier
  lancement (`contrib/kua` du dépôt public, qui l'appelle
  `workbench.view.extension.kilo-code-ActivityBar`) : garder l'id.

- `packages/kilo-ui/src/styles/index.css` : en dernier, l'import de `./kua/index.css`
  (`kua_change`), après le pont `vscode-bridge.css`.

- Les textes affichés (chantier 1.6) : un filtre, `packages/kilo-vscode/src/kua/marque.ts` (`nomsKua`),
  remplace « Kilo Code », « Kilo », « OpenCode » et « VS Code » par « Kua » au moment de lire un texte,
  avant l'insertion des paramètres ; un service de Kilo perd sa marque (« Kilo Gateway » → « Gateway »).
  Les noms techniques (`kilo.jsonc`, `.kilo`, `KILO_CONFIG`, commandes, adresses, identifiants) restent.
  Aucun dictionnaire de Kilo n'est réécrit. Les phrases que le filtre rendrait fausses sont réécrites en
  français et en anglais dans `webview-ui/src/kua/textes.ts` (panneau) et `src/kua/textes-hote.ts`
  (extension) ; les autres langues gardent leur texte, filtré. Fichiers de Kilo, trois points de
  lecture (`kua_change`) : `webview-ui/src/context/language.tsx`, `src/services/i18n/index.ts`,
  `src/services/cli-backend/i18n/index.ts`. Essais : `kua textes` dans
  `tests/unit/kua/noms.test.ts` ; essais de Kilo adaptés : `tests/unit/attention.test.ts`,
  `tests/unit/language-cache.test.ts`.
- Le tutoiement : Kua tutoie toujours. Les textes français de Kilo qui vouvoyaient sont réécrits un par un dans
  `webview-ui/src/kua/tutoiement.ts` et `src/kua/tutoiement-hote.ts`, lus par `textes.ts` et `textes-hote.ts` ; la carte de
  commande muette dit « (aucune sortie) » (`kilo-ui/src/kua/sortie-vide.ts`, `kua_change` dans `message-part.tsx`). Essai :
  `tests/unit/kua/tutoiement.test.ts` (`kua tutoiement`), qui nomme tout « vous » rapporté par une reprise de Kilo.
- La langue dès l'ouverture : `buildWebviewHtml` (`src/utils.ts`) écrit la langue dans la page (`KUA_LANGUE`), et
  `webview-ui/src/context/server.tsx` en part (`webview-ui/src/kua/langue.ts`). Sans elle, chaque vue paraissait en
  anglais jusqu'à la réponse du moteur. `tests/unit/kua/langue-ouverture.test.ts` (`kua langue a l'ouverture`).
- Une demande de fusion trouvée par son commit (sa branche a un autre nom que celle de la copie) restait « ouverte » une fois
  fusionnée : elle est relue par son adresse. `kua_change` dans `src/agent-manager/PRStatusPoller.ts` et
  `pr-status-bridge.ts`. Essai : `tests/unit/kua/demande-suivie.test.ts`.
- Les mots de la fenêtre : en français, « copie de travail » (le worktree de git), « conversation » (la session de
  Kilo) et « demande de fusion » pour « pull request », réécrits un par un dans `webview-ui/src/kua/vocabulaire.ts`, lu avant ceux de Kilo et après les textes de Kua par
  `textes.ts` ; `src/kua/textes-hote.ts` fait de même pour l'extension. La fenêtre à plusieurs agents s'appelle
  « Agents » dans toutes les langues : `nomAgents` (`src/kua/marque.ts`) remplace « Agent Manager » aux mêmes points de
  lecture que le filtre des noms et dans `kua/filtrer-manifeste.ts`. Fichiers de Kilo (`kua_change`) dans
  `src/agent-manager/` : `vscode-host.ts` (onglet, dialogues), `AgentManagerProvider.ts`, `worktree-doctor.ts` et
  `worktree-diagnostics.ts` (canal « Kua Agents »), `task-runner.ts` (tâche « Préparation (…) » ; la définition de la
  tâche ne change pas), `setup-script-template.ts` (le script proposé ne nomme plus Kilo). Essai :
  `tests/unit/kua/vocabulaire.test.ts` (`kua vocabulaire` ; le double `tests/setup/vscode-mock.ts` porte des
  tâches vides, `kua_change`), qui nomme tout « worktree » ou « session » (conversation)
  qu'une reprise de Kilo ferait paraître en français. Restent en anglais, écrits en dur par Kilo : descriptions de
  commandes, quelques libellés d'accessibilité et messages d'erreur.
- Les finitions du panneau (essai `tests/unit/kua/finitions.test.ts`, `kua finitions`) :
  - « La protection » remplace « sandbox » et « bac à sable » dans tout texte affiché, en français et en anglais
    (`webview-ui/src/kua/textes.ts`, `src/kua/textes-hote.ts`) ; `kua/filtrer-manifeste.ts` fait de même pour la seule
    description du manifeste qui le disait. La commande reste `/sandbox` ; « /protection » la trouve.
  - Menu « / » : `webview-ui/src/kua/commandes.ts` traduit les descriptions que Kilo et le moteur écrivent, reconnues à
    leur anglais exact (une commande de l'utilisateur reste telle quelle), et ne propose pas le guide intégré
    `kilo-config`, qui marche tapé en entier et reste lu par l'agent. Fichiers de Kilo (`kua_change`) : `hooks/useSlashCommand.ts` (paramètre
    `langue`), `components/chat/PromptInput.tsx` (langue passée au menu, titres et menu vide),
    `components/settings/AgentBehaviourTab.tsx` (le guide n'est pas dans la liste des compétences).
  - En-tête « Envoyé par Kua » (`libelleInjecte`, `components/chat/VscodeUserMessage.tsx`).
  - Export (`src/kilo-provider/export-transcript.ts`, `src/KiloProvider.ts`, `kua_change`) : avis, titres et dates du
    fichier dans la langue de Kua, même format Markdown.
  - Copies : « Repartir d'ici dans une copie » et « Dupliquer la conversation », dans la barre latérale comme dans la
    fenêtre à plusieurs agents. Partie d'un message, la copie s'arrête avant lui et il l'attend dans la zone de saisie,
    avec ses images et ses fichiers, sans partir. `src/kua/copie.ts` (`copierConversation`), appelé par
    `src/kilo-provider/fork-session.ts` et `src/agent-manager/AgentManagerProvider.ts`, fait la copie par le
    `forkSession` de Kilo, inchangé. Pendant une réponse (moteur inchangé : sa copie ne fait que lire l'original), la
    coupe est au début de la réponse en cours et la demande en cours revient dans la zone de saisie de la copie ; les
    messages en attente ne sont pas copiés. Une copie qui échoue se dit par un avis d'une phrase ;
    pendant une réponse, si l'historique ne se lit pas, rien n'est copié et l'avis demande d'attendre la fin. La copie est renommée
    « (copie) », « (copie 2) »… d'après les titres pris, une à la fois. Côté panneau : `webview-ui/src/kua/copie.ts`,
    appelé par `App.tsx` ; `context/session.tsx` (`restorePrompt`, qui appelle `remettreMessage`, sorti du retour en
    arrière) ; `agent-manager/AgentManagerApp.tsx` (le même `restorePrompt`) ; `src/KiloProvider.ts`,
    `src/agent-manager/types.ts` et `types/messages/extension-messages.ts` portent le message (`kua_change`).
  - Avis de l'éditeur en bas à gauche par défaut, pour ne pas couvrir la zone de saisie de l'agent :
    `contributes.configurationDefaults` de `package.json` (`workbench.notifications.position`, fichier de Kilo sans
    commentaire possible). L'utilisateur garde le choix dans ses réglages ; l'éditeur n'est pas reconstruit.
  - Une seule conversation dans la barre latérale : la copie entière est dans la rangée d'actions
    (`components/chat/ChatView.tsx`), et `App.tsx` la branche à la barre latérale (`kua_change`).
- Les textes écrits en dur et le manifeste (chantier 1.6, `kua_change`). `package.json` n'est pas modifié
  pour les noms : `kua/filtrer-manifeste.ts`, appelé par `kua/construire-extension.sh` après l'identité,
  filtre les champs affichés (description, titres, catégories, libellés, descriptions de réglages, noms de
  vues) et aucun identifiant ni valeur ; les mots-clés d'un autre produit tombent. La construction relit ensuite le
  `package.json` DANS la VSIX (`filtrer-manifeste.ts --verifier`) et échoue si un texte affiché, un mot-clé ou le
  dépôt nomme encore Kilo, OpenCode, VS Code ou Microsoft ; règle et exceptions : `kua/noms-interdits.ts`, la même
  liste que `noms.test.ts` (`kua textes manifeste livré`). Reste le champ `author` de Kilo, que l'éditeur ne montre pas. Dans `src/` et `webview-ui/`, les phrases qui nommaient Kilo ou VS
  Code disent Kua (actions de code, titres de panneaux et d'onglet, canaux de sortie, messages, notifications,
  modèle de script d'installation) ; les plus visibles sont traduites (clés `kua.*` de `textes-hote.ts` et
  `textes.ts`). L'onglet « À propos » n'affiche plus les liens de Kilo (GitHub, Reddit, Discord, support).
  Le panneau non plus (`kua_change`, `<Show when={false}>`) : bouton d'avis, liens de documentation et de blog
  (place de marché, fournisseurs, Agent Manager), renvois au catalogue de Kilo, commande `/help` ; restent les
  liens de compte et de crédits.
  Essais de Kilo adaptés : `code-action-provider`, `native-tab-title`, `attention-os`, `auto-approve`,
  `speech-to-text-source`, `commit-message/__tests__/index.spec.ts`, `browser-broker`, `git-executable`,
  `injected-prompt`, `kilo-provider-memory`, `notebook-bridge`, `worktree-diagnostics`, `agent-project-clone`,
  `language-cache`, `prompt-send-contract` (envoi réuni, N1) et les décors `browser-network`, `diff-comment-form`,
  `pr-comments-render`, et le double de vscode `tests/setup/vscode-mock.ts` (`MarkdownString`, et `ExtensionMode` depuis M4b-1). Restent : ce qui est envoyé au modèle,
  les écrans de compte, d'abonnement et de nuage, le fournisseur « Kilo Gateway », et les textes venus du moteur (le refus excepté, ci-dessous).
- Les logos (chantier 1.6). Logo « Relais, version Verre » (design-system § 4.17), dans des fichiers à nous :
  `packages/kilo-vscode/assets/icons/kua-light|dark.svg|png` et `kua-icone.png` (icône de l'extension, grille de 128).
  Leur contenu est recopié tel quel sous les noms que Kilo charge (`kilo-light|dark.svg|png`,
  `logo-outline-black.png`) : manifeste, onglets et panneaux changent sans qu'une ligne de Kilo soit touchée.
  Après une reprise de Kilo, recopier les fichiers de Kua (l'essai compare les octets). Modifiés (`kua_change`) :
  `WelcomeEmptyState.tsx` (animation Lottie plus montée) et `welcome.css` (plus de rotation au survol),
  `diff-viewer/DiffEndMarker.tsx` (mascotte masquée), `settings/provider-catalog.ts` (pictogramme générique pour le
  fournisseur de Kilo), `src/services/i18n/index.ts` (`$(kilo-logo)` devient « Kua · » dans la barre d'état). Restent,
  livrés mais jamais affichés : `kilo-icon-font.woff2` (encore déclarée par `contributes.icons`),
  `kilo-yellow.lottie` et `AnimatedKiloLogo.tsx`.
- Le refus d'une action (chantier 1.6). La carte d'un outil traduit à l'affichage les deux phrases de refus du moteur
  (`core/src/v1/permission.ts`, non modifié) : `packages/kilo-ui/src/kua/refus.ts`, textes `kua.refus.*` de
  `webview-ui/src/kua/textes.ts`, appel dans `kilo-ui/src/components/message-part.tsx` (`kua_change`).
  `kilo-ui/src/styles/kua/kua-carte-erreur.css` : le message d'une carte sans titre se replie au lieu d'être coupé.
  `QuestionDock.tsx` : la flèche se dit dans la langue affichée ; une action interdite par une règle tient en une phrase, sans les règles.
  Un outil que l'agent n'a pas dans ce mode (« edit » en mode Ask) se dit aussi dans la langue de l'utilisateur, au lieu de la phrase
  de la bibliothèque ; le modèle, lui, lit toujours celle-ci, avec la liste de ses outils.
- Le composeur (N3) : `packages/kilo-vscode/webview-ui/src/context/language.tsx`, l'import de
  `../kua/textes`, lu en premier par `t` (`modeleKua`, `kua_change`).
  `webview-ui/src/components/shared/ModeSwitcher.tsx` : `formatAgentLabel` et le repli « Code » du
  bouton passent par `libelleMode` ; chevron de Kua (trait de 1,4, vers le bas) au lieu du
  triangle (`kua_change`). `webview-ui/src/components/chat/PromptInput.tsx` : `showIndexing`,
  l'entrée « enhance » du menu replié, le bouton « améliorer la demande » et le sélecteur de
  variante passent par `montre` de `kua/composeur.ts` ; `keycaps` ne dessine rien quand l'invite
  n'a pas de place pour une touche ; envoi et « Arrêter » prennent les icônes `kua-envoi` et
  `kua-arreter` (`kua_change`). `packages/kilo-ui/src/components/icon.tsx` : ces deux icônes en
  tête de la table (`kua_change`). Les boutons masqués restent dans le code de Kilo.

- La carte d'accord (N4, voie stricte) : `webview-ui/src/components/chat/PermissionDock.tsx` refuse en un
  clic (décision 23) : « Deny » et Échap envoient `reject` sans raison au premier geste ; le champ de raison,
  le bouton « Reject » de confirmation et leur état sont retirés ; Entrée n'autorise plus depuis le document
  (la carte vit dans le fil défilant, peut-être hors de vue) : « Autoriser une fois » se donne au clic, ou par
  Entrée/Espace quand ce bouton a le focus ; `context/permission-queue.ts` garde la carte quand l'extension
  redonne la même demande (elle la recréait, et un clic commencé était perdu) ;
  propriété `showRules` (règles d'auto-approbation non rendues quand elle vaut `false`) ; pictogramme
  « Attend » au lieu de l'avertissement (`kua_change`). `webview-ui/src/components/chat/ChatView.tsx` :
  la carte quitte `.chat-input` et passe à `MessageList` (propriété `permission`) avec `showRules={false}`
  (décision 17) ; `MessageList.tsx` la rend à la suite du fil, avant les questions, sous la même condition
  `interactivePrompts` (`kua_change`). `webview-ui/src/components/chat/PromptInput.tsx` : le bouclier et
  l'entrée « approve » du menu replié passent par `montre("approbation")` (`kua_change`).
  `webview-ui/src/styles/chat-layout.css` : les règles qui plaçaient la carte au-dessus du composeur et lui
  réservaient sa hauteur sont retirées ; `webview-ui/src/styles/permission-dock.css` : celles du champ de
  raison et du bouton « Reject » aussi (`kua_change`). `tests/fixtures/permission-dock-rules.tsx` (essai
  de Kilo) : les cas qui refusaient en deux temps avec une raison refusent en un clic, sans raison (Échap
  pour le cas clavier) ; les cas qui autorisaient par une Entrée tapée sur la page cliquent « Allow once » ;
  les cas des règles ne changent pas (la carte seule les rend encore, `showRules`
  vaut vrai par défaut). Les captures de Kilo `tests/permission-dock-dropdown.spec.ts` (Storybook, règles
  dépliées) ne sont pas touchées.

- Réessayer (N5a) : `packages/kilo-vscode/webview-ui/src/context/session-continuation.ts` et
  `packages/opencode/src/kilocode/session/continuation.ts` acceptent aussi la panne épuisée
  (`repriseApresPanne`, `KuaReprise.apresPanne`) après l'abandon ; `webview-ui/src/context/session.tsx` :
  `resume()` cache les erreurs de la session (`hideErrors`) ; `webview-ui/src/components/chat/ErrorDisplay.tsx` :
  propriété `messageID` et `ReessayerErreur` dans la carte ; `TranscriptRow.tsx` lui passe le message
  (`kua_change`). La reprise passe donc aussi par le bouton « Continuer » et Entrée à vide, comme après
  un abandon. Les fichiers de `/goal` ne sont pas touchés. Les deux fichiers écartent d'abord un tour arrêté par un refus
  (`arreteParUnRefus`, `kua_change`).

- Un refus en conversation pleine : `packages/opencode/src/session/processor.ts`, à la fin de `process` (`kua_change`).
  Un tour bloqué sans erreur (refus, question ou proposition écartée) rend « stop » avant de regarder si la conversation est
  pleine : ni résumé, ni suite du même tour. Le résumé se fait au message suivant, par le chemin ordinaire de Kilo.

- **Secrets masqués** (voie stricte) : dans ce que l'agent reçoit, la valeur d'un secret du projet devient
  `[valeur de API_KEY masquée par Kua]`. Le but, exactement : la valeur ne part pas chez le fabricant du modèle ; le fil et la
  base, sur l'ordinateur de l'utilisateur, ne sont pas masqués pour eux-mêmes. Modules : `packages/opencode/src/kua/secrets.ts`
  (quels fichiers, le masque, pur), `secrets-formats.ts` (ce qui est un secret, format par format, pur), `secrets-projet.ts`
  (lecture des fichiers, portes) et `secrets-accord.ts` (ce que l'utilisateur accepte de laisser voir).
  - Deux portes : ce qu'un outil rend (`session/processor.ts`), et ce qu'un message apporte sans que l'utilisateur l'ait tapé,
    collé ou joint (`session/prompt.ts`) : fichier nommé par un agent dans la consigne d'un autre, lignes « ! » et fichiers
    d'une commande « / » ou d'une compétence. La provenance « utilisateur » est donnée par les routes de l'application ; sans
    elle, on masque. Un fichier ajouté à une commande « / » confiée à un agent secondaire perd cette provenance : il est masqué.
    Une conversation importée d'un autre outil (`/resume-claude`, `/resume-codex`) est masquée en entier.
    Une conversation citée avec « @ » l'est aussi, titre compris (`conversation-masquee.ts`).
    Le bouton « message de commit » (`kilocode/commit-message/generate.ts`) passe par le même masque, avec les
    secrets du dossier ouvert quand le dépôt n'en est qu'une partie ; d'un fichier de secrets modifié, il n'envoie que le nom.
    Une valeur tapée dans l'objectif de `/goal` est masquée quand le moteur répète cet objectif.
  - Les valeurs viennent des fichiers que nomme `TEXTES` (`secrets.ts`), leurs copies (`.bak`, `.old`, `~`…) comprises et les
    modèles à remplir exceptés : `.env*`, `*.env`, clés (`*.pem`, `*.key`, `*.p8`, `*.ppk`, `id_rsa`…), Terraform (`.tfvars`,
    `.tfstate`), `credentials*`, comptes de service et Firebase, `auth.json`, `secret(s).{yml,json,toml}`, `*.secret`, `*.token`,
    `.npmrc`, `.netrc`, `.pgpass`, `.pypirc`, `.htpasswd`, `.git-credentials`. La complétion refuse les mêmes, plus les fichiers
    illisibles comme du texte (`*.p12`, `*.pfx`, `*.jks`, `*.keystore`) et des dossiers entiers. Chaque format a sa lecture :
    le contenu d'abord (JSON, clé en bloc), puis le nom. Ils sont cherchés sous la racine du projet et le dossier de la
    conversation, à toute profondeur : 50 fichiers (les sortes courantes d'abord, `auth.json` en dernier),
    256 Ko chacun, 50 000 entrées et deux secondes par parcours. Ce qui dépasse, un dossier qui ne se liste pas et un fichier
    qui ne se lit pas ou n'est pas un texte (sauf `*.key`) se disent une fois à l'agent et à l'utilisateur ; ce qui est déjà
    connu reste masqué. Les dossiers sont parcourus avant chaque demande au modèle et après un outil qui a pu écrire ou lancer
    un programme ; après les autres, seuls les fichiers connus sont regardés.
  - Un secret se reconnaît à son air : douze caractères qui mêlent lettres et chiffres (huit si le nom le dit, et si son dernier
    mot n'est pas une machine, un modèle, une version ou semblable), ni mots, ni version, ni adresse, ni chemin. Une valeur vue
    reste masquée jusqu'à la fermeture de Kua. Coupée en fin de texte, ou par git dans l'en-tête
    d'un bloc de diff, elle l'est aussi, sauf si seul paraît le début que toutes
    les clés de cette sorte partagent (`sb_publishable_`). Dans Terraform, il faut un nom parlant, un début connu, une clé, le mot
    de passe d'une adresse, une sortie `sensitive` (son adresse entière comprise) ou le mot de passe d'un `random_password` :
    `ami-…`, `vpc-…` et `arn:…` restent lisibles. Un JSON rangé dans une chaîne JSON se lit sur un niveau, et une valeur est
    cherchée telle quelle, puis dans le texte lu comme le lirait un programme (`\u0026`, `\u003c`, `\/`). Dans `auth.json`, souvent
    une traduction, une valeur qui porte une espace ou des lettres hors ASCII n'est jamais un secret.
  - Elle passe, pour un seul appel, après un clic sur la carte `read` ou `bash` qui nomme son fichier, ou par une règle écrite
    qui le nomme. L'accord vaut pour ce fichier, à sa vraie place : un chemin qui ne se résout pas, ou qui peut désigner deux
    fichiers, ne laisse rien passer.
  - `edit`, `write` et `apply_patch` refusent d'ajouter la marque ; une commande, un carnet ou un outil MCP dont l'appel la
    contient est refusé, sans carte. Une commande qui écrit autrement que par la marque n'est pas couverte.
  - Modifié (`kua_change`) : `session/{processor,prompt,tools}.ts`, `kilocode/session/prompt.ts`, `kilocode/session-resume/import.ts`, `kilocode/commit-message/generate.ts` et `permission/index.ts`
    (l'accord, la provenance), `server/routes/instance/httpapi/handlers/session.ts` et `kilo-sessions/remote-sender.ts` (la
    provenance), `tool/{edit,write,apply_patch}.ts`, `config/config.ts` (l'avis), côté extension `src/kua/projet.ts`.
  - Ce que cela ne promet pas : une valeur transformée (base64, lettre par lettre), une image, un PDF, une ancienne valeur dans
    l'historique git, un fichier dont le nom n'est pas dans la liste, un mot de passe sans chiffre ou de moins de huit
    caractères, la suite d'un fichier au-delà de 256 Ko. Un `.tfstate` de plus de 256 Ko est signalé, mais presque tout y passe
    en clair : la suite entière, et dans le début lu, toutes les sorties (`sensitive` comprises, sauf une clé au début connu et le
    mot de passe d'une adresse), les mots de passe de `random_password` et les listes ; seules y sont masquées les valeurs
    écrites derrière un nom parlant. Formes non lues : une liste TOML ou `.tfvars` sur plusieurs lignes, un texte `"""` TOML,
    `{ password : "…" }` écrit avec deux-points dans un `.tfvars`, un texte YAML replié par `>-` ou dont une apostrophe est
    doublée, une valeur seule dans une liste ou entre accolades d'un YAML de plus de 32 Ko (lu ligne à ligne), une chaîne de
    connexion `…;Password=…`.
    Ce que l'utilisateur donne lui-même reste en clair : ligne « ! » tapée dans la conversation, fichier joint par `@`, texte collé. C'est une protection contre l'accident ; contre un programme hostile, la barrière est le bac et le
    réseau filtré.
  - Essais : `kua secrets regles`, `kua secrets fichiers`, `kua secrets projet`, `kua projet : verificateurs`.

- Une demande d'accord ne survit pas au travail qui l'a posée (voie stricte) : quand un travail est arrêté, ses cartes se
  ferment, celles des agents qu'il a envoyés aussi, et plus aucune réponse ne le fait repartir ; il ne peut plus en poser de
  nouvelle. Les autres conversations gardent les leurs. Module : `packages/opencode/src/kua/accord-coupe.ts`. Modifié
  (`kua_change`) : `permission/index.ts` (`signal`), `session/tools.ts` (le signal du tour). Essais :
  `test/kua/accord-coupe.test.ts` (`kua accord d'un travail arrêté`).
- La recherche de l'agent dans les anciennes conversations suit les autorisations (voie stricte) : `tool/recall.ts` joue ses
  demandes ; d'origine, libre dans ce projet, sur demande pour lire celle d'un autre (`kilocode/agent/index.ts`). Essais :
  `test/kua/recall-accord.test.ts`.
- Une tâche répétée (`cron_create` avec un calendrier) demande l'accord (voie stricte) : chacun de ses départs dépense, des
  jours durant. L'accord ne vaut que pour elle, jamais « toujours ». Un départ unique reste libre. `kilocode/tool/cron.ts`, règle d'origine dans `kilocode/agent/index.ts`,
  libellés de la carte dans `webview-ui/src/kua/accord-libelles.ts`, qui donne aussi à la carte de la mémoire le texte à retenir.

- Un refus arrête tout (voie stricte) : refuser une carte d'un clic, sans message, vaut Stop pour toute la famille, l'agent
  refusé, celui qui l'a envoyé et ses frères, à toute profondeur. Module : `packages/opencode/src/kua/refus-famille.ts`. La
  pause est posée sur la famille avant que l'agent n'apprenne le refus : un message ou une commande « / » envoyés juste après
  partent, une fois l'arrêt fini. L'agent refusé range le refus et finit son tour de lui-même (jamais « interrompu ») ; le reste est arrêté par le Stop
  de Kilo, et les cartes encore ouvertes se ferment. Résultat d'arrière-plan, réveil et cron ne relancent rien jusqu'au
  prochain message, comme après Stop. Modifié (`kua_change`) : `permission/index.ts` (l'annonce de la réponse porte la
  marque), `session/processor.ts` (le clic arrête aussi un agent secondaire ; un outil encore en marche n'est plus attendu),
  `session/prompt.ts` (l'écoute, le suivi d'un tour, aucune demande au modèle pour une conversation en pause). Inchangés : un
  refus avec un message, une règle qui interdit, `continue_loop_on_deny`, une question écartée, et une réponse automatique
  (`interactive` absent : `kilo run`), après laquelle un agent secondaire continue comme chez Kilo. Essais :
  `test/kua/refus-arrete-tout.test.ts` (`kua refus famille`).
  **Limites connues.** Comme avec Stop, un message mis en file avant le refus reste dans le fil sans être traité, et un réveil
  unique qui sonne pendant la pause est perdu. Les frères sont arrêtés une fois fini le tour de l'agent refusé : un outil qui
  tarderait à rendre la main après un refus les retient d'autant ; Stop y met fin.

- Carte d'erreur (N5b) : `webview-ui/src/components/chat/ErrorDisplay.tsx` rend `CarteErreurKua` comme carte
  de repli, à la place de la carte de Kilo (texte brut, repli « Détails ») ; les cas propres à Kilo (`Match`,
  dont `ProviderAuthError` avec `canAuth()`) ne changent pas. Ses imports devenus inutiles (`Card`,
  `Collapsible`, `ErrorDetails`, `Icon`, `unwrapError`) et `errorText` restent, pour garder l'écart petit.
  `webview-ui/src/components/shared/WorkingIndicator.tsx` : pendant une nouvelle tentative, le libellé est
  `session.status.retry` (« Nouvelle tentative… », « Retrying… »), jamais le texte brut du fournisseur ; le
  compte à rebours et le bouton rouge d'annulation sont retirés (le composeur garde « Arrêter »), et
  `useVSCode` avec eux (`kua_change`).

- Connexion perdue (N6, voie stricte) : `packages/opencode/src/session/network.ts` : `ask` et `watch` prennent
  `adresse` (le point d'accès du fournisseur, lu à la demande), et `watch` sonde par
  `KuaSondeFournisseur.sonder` au lieu de `probe()` (`kua_change`). `packages/opencode/src/kilocode/session/processor.ts` :
  `handleOffline` et `retryOpts` prennent `providerID` et `apiUrl` et passent à `ask` l'adresse résolue comme
  pour `offlineGuard` (`providerBaseURL`, une fois par attente) ; `packages/opencode/src/session/processor.ts`
  les donne à `retryOpts` (`kua_change`). `webview-ui/src/components/shared/WorkingIndicator.tsx` : hors ligne,
  la ligne d'activité n'a plus de texte (ni le message brut du moteur ni `session.status.offline`), le signe
  « en cours » seul ; `MessageList.tsx` rend `CarteConnexionKua` à la suite du fil, après la carte d'accord ;
  `webview-ui/src/types/messages/webview-messages.ts` : le message `kuaReessayerConnexion` ;
  `src/kilo-provider/early-message.ts` le route dans `routeBackgroundMessage` (une ligne vers
  `routerReessayerConnexion` de `src/kua/connexion.ts`, rappel `kuaReessayerConnexion` du contexte ; ni le grand
  aiguillage de `KiloProvider` ni `routeEarlyMessage`, déjà à la complexité maximale du lint) et
  `src/KiloProvider.ts` donne ce rappel, qui appelle `reessayerConnexion` (`kua_change`).

- Après un refus, le panneau parle : `webview-ui/src/components/chat/MessageList.tsx` monte `AutreSolution`
  (`webview-ui/src/kua/autre-solution.tsx`) à la suite du fil, après la carte de connexion (`kua_change`) : sous un
  refus sans message qui a arrêté l'agent, une phrase et « Une autre solution », qui envoie un message ordinaire.
  Aucun appel au modèle sans ce clic.

- `packages/kilo-ui/src/components/spinner.tsx` : réexporte le `Spinner` de `../kua/en-cours`
  au lieu de celui de `@opencode-ai/ui` (`kua_change`) : tous les tourniquets importés de
  `@kilocode/kilo-ui/spinner` deviennent le signe « en cours » de Kua. Le tourniquet de l'amont
  reste dans `packages/ui`, pour les composants de l'amont qui l'importent directement.

- Le premier envoi (N1) : un envoi fait avant la liste des modèles était refusé (toast « Select
  model ») et restait dans le composeur ; il est retenu puis part seul quand la liste arrive.
  Il attend aussi les réglages (`loading` de `useConfig`), qui arrivent dans un autre message et portent le modèle par
  défaut et le choix de l'utilisateur ; le modèle est relu au moment du départ. Vu à l'écran le 24/12/2026 : liste
  arrivée la première, envoi refusé, texte rendu au composeur.
  `packages/kilo-vscode/webview-ui/src/context/provider.tsx` : accesseur `loaded` (une liste est
  arrivée depuis le dernier `providersLoading` ou `providersReset`, quel que soit son contenu).
  `webview-ui/src/components/chat/PromptInput.tsx` : dans `handleSend`, l'envoi (commande ou
  message) devient une fonction `send` ; sans liste, elle est mise en attente et le composeur
  vidé ; un effet la joue à l'arrivée de la liste, et remet le brouillon dans un composeur vide
  si elle est refusée (aucun modèle utilisable, serveur perdu). `webview-ui/src/stories/StoryProviders.tsx` :
  `loaded` dans le faux contexte. `tests/fixtures/session-provider-activity.tsx` : les deux cas
  où un envoi du composeur pendant le chargement de la liste devait rester dans le composeur
  attendent maintenant son départ seul à l'arrivée de la liste (`held`, `departed`) ; les
  refus de `sendMessage`/`sendCommand` pendant le chargement, au niveau de la session, ne changent pas.

- La vitesse des modèles (M4b-2) : « ×2,8 » (ou « ×1 » pour le plus léger) à droite du nom, dans les deux menus, avec une
  phrase au survol et pour un lecteur d'écran ; rien pour un modèle sans vitesse connue. Notre module :
  `webview-ui/src/kua/vitesse.tsx`. La table vient de notre serveur, jamais du moteur : posée dans la configuration, elle
  partirait avec les demandes au fournisseur. `src/KiloProvider.ts` joint `vitesses` (et `kuaPanne`, ci-dessous) au message
  `providersLoaded` ; `src/services/cli-backend/connection-service.ts` (accesseur `kuaAcces`) et `server-manager.ts`
  (`acces` lisible) les lui donnent ; `webview-ui/src/types/messages/extension-messages.ts` et
  `webview-ui/src/context/provider.tsx` les portent, `webview-ui/src/stories/StoryProviders.tsx` aussi dans le faux
  contexte ; une ligne après le nom dans `webview-ui/src/components/shared/ModelSelector.tsx` et
  `webview-ui/agent-manager/MultiModelSelector.tsx` (`kua_change`). Essais : `tests/unit/kua/vitesse.test.ts`.

- Le serveur absent à l'ouverture (M4b-2, voie stricte) : une carte au-dessus du composeur, à l'accueil comme dans une
  conversation, tant que Kua n'a aucun modèle ; jamais en même temps que celle de la connexion perdue. Réessayer, et la
  carte elle-même toutes les 10 s, envoient `kuaRelireModeles` (`webview-ui/src/types/messages/webview-messages.ts`), que
  `src/kilo-provider/early-message.ts` route vers `relireModeles` de `src/kua/connexion.ts` par un rappel donné par
  `src/KiloProvider.ts`. Notre module : `webview-ui/src/kua/sans-modeles.tsx`.
  `webview-ui/src/components/chat/PromptInput.tsx` la pose (il rend un tableau : la carte, puis le composeur) et garde la
  demande : message, commande ou tâche lancée depuis l'éditeur restent dans le composeur, sans toast, et partent seuls,
  une fois, quand un modèle valable est là et que les réglages ont été relus. Changée entre-temps, plusieurs réunies, ou
  une autre conversation affichée : elle reste en brouillon. Un objectif garde son texte et part à la main. Les envois
  retenus avant la liste (N1, ci-dessus) reviennent au composeur, pièces jointes comprises, si elle arrive vide.
  Connecté, un panneau montre ses modèles quel que soit l'ordre des événements : `tenirModeles` (`src/kua/connexion.ts`) le
  juge sur ce qu'il montre (liste, modèle par défaut des réglages, raison de la panne) après chaque relecture et après le
  don de la liste, et le fait relire une fois s'il n'est pas à jour. Toujours pas : il dit une panne (`direPanne` :
  `kuaPanne` et `kuaEchec`, sur la liste gardée, ou, si sa lecture a échoué sans qu'aucune soit gardée, sur une liste
  vide `loadFailed` jamais gardée ; rien si le flux du moteur est coupé ou si aucune lecture n'a échoué sans liste
  gardée), et la carte prend la suite, même réglages jamais lus. Elle paraît aussi pour une liste sans son modèle par
  défaut, une fois les réglages lus. `creerOrdre` écarte des réglages que
  `refreshConfig` a lus avant ceux déjà rendus, par lui ou par un enregistrement (`handleUpdateConfig`) ; les actions de
  fournisseur de Kilo (`provider-actions.ts`), dont nos Réglages n'ouvrent plus l'écran, n'ont pas ce rang.
  `src/KiloProvider.ts` les branche (`kua_change`) dans `reloadAfterAuthChange`, `refreshConfig`, à la fin de
  `doInitializeConnection`, après un enregistrement, qui fait sauter les relectures, et au retour du flux du moteur : sur une machine lente, la surveillance de Kilo le coupe, et
  l'annonce de la liste (`global.disposed`) se perd. Essais : `tests/unit/kua/modeles-apres-connexion.test.ts`.
  Essais : `tests/unit/kua/serveur-absent.test.ts`.

- L'écran de connexion (M6a, voie stricte) : `webview-ui/src/kua/connexion.tsx` enveloppe `<AppContent />` dans
  `webview-ui/src/App.tsx` (un `kua_change`, plus l'import) ; les vues dessous restent montées, inertes. Étapes :
  `webview-ui/src/kua/connexion-etapes.tsx` ; forme : `packages/kilo-ui/src/styles/kua/kua-connexion.css`. Ses repères
  `data-kua` sont le contrat du banc (`kua/ecran/mesurer-coque.mjs`). Messages `kuaConnexion` et `kuaConnexionEtat`
  (`webview-ui/src/types/messages/`), routés par `src/kilo-provider/early-message.ts` vers `brancherConnexion`
  (`compte-panneau.ts`), que `src/KiloProvider.ts` branche et débranche avec le panneau. La langue part avec
  l'état : `ready`, d'où la vue la tient, n'arrive qu'une fois le moteur prêt. Ni les Réglages, ni les
  sous-agents, ni le Gestionnaire d'agents n'ont l'écran ; ce dernier garde la carte « sans modèles », qui dit où se
  connecter, et que `sans-modeles.tsx` cache dans le panneau. Essais : `tests/unit/kua/ecran-connexion.test.ts`.

- La page « Compte » (M6b, voie stricte) : `webview-ui/src/kua/page-compte.tsx`, à la place de la page de profil de
  Kilo, dans le panneau à part (`webview-ui/settings/index.tsx`) et la vue « profile » (`App.tsx`), un `kua_change`
  chacun ; forme : `packages/kilo-ui/src/styles/kua/kua-compte.css` ; le panneau et ses boutons s'appellent « Compte » /
  « Account » (`textes-hote.ts`, `package.json`). Le Gestionnaire d'agents suit la connexion (`sans-modeles.tsx`) et dit
  où se reconnecter, même quand le moteur a encore ses modèles. Le panneau à part charge la même vue que celui de l'agent :
  `ecran: false`, dans `kuaConnexionEtat`, y retient l'écran de connexion. Essais : `tests/unit/kua/page-compte.test.ts`.
  Retirés : `ProfileView.tsx`, ses histoires et leurs images, ses deux essais ; ses clés de texte restent dans les
  dictionnaires de Kilo (`CLES_KILO_GARDEES`). `DeviceAuthCard.tsx` et `ProviderUsageCards.tsx` ne sont plus montés
  nulle part, gardés pour suivre l'amont : à trancher avec la page du forfait et de l'usage (étape 5).

- Le Gestionnaire d'agents déconnecté (M6b-3) : rien ne part, rien ne se perd. Notre module :
  `webview-ui/src/kua/sans-modeles.tsx` (`utiliserDeconnecte`, demandé une fois par composeur, et seulement dans le
  Gestionnaire). `webview-ui/src/components/chat/PromptInput.tsx` : message, commande, tâche lancée depuis l'éditeur,
  envoi retenu avant la liste et « Continuer » attendent (`kua_change`) ; la demande reste dans le composeur avec ses
  pièces, la carte dit « Tu n'es pas connecté », et rien ne part seul à la reconnexion (le moteur n'a parfois pas encore
  le jeton). `webview-ui/agent-manager/NewWorktreeDialog.tsx` : « Nouvelle tâche » ne crée rien, reste ouvert et le dit
  (`kua_change`). Essais : `tests/unit/kua/agents-deconnecte.test.ts` (`kua agents deconnecte`) et sa fixture
  `tests/fixtures/kua/agents-deconnecte.tsx`. Pas de parcours au banc.

- Les restes de Kilo (M4b-3) : rien à l'écran qui ne marche plus. Essais : `tests/unit/kua/restes.test.ts`
  (`kua restes de kilo`) et sa fixture `tests/fixtures/kua/restes.tsx`.
  - Fournisseurs : `webview-ui/src/kua/reglages.ts` (`ongletReglages`, `ongletRetire`) : l'onglet « Fournisseurs »
    n'est ni montré ni trouvé par la recherche, et toute demande de lui (mémorisé, `navigate`, commande
    `settingsButtonClicked`, repli de l'onglet indexation) retombe sur « Modèles ». `ProvidersTab` et ses trois
    dialogues ne s'ouvrent plus ; `ErrorDisplay` ne propose plus de connecter un fournisseur (`kua_change` dans
    `Settings.tsx` et `ErrorDisplay.tsx`). Les lignes de modèles `settings.providers.*` restent, dans « Modèles ».
    Sans aucun modèle, le menu dit « Aucun modèle »/« No model » (`textes.ts`, à la place de « aucun fournisseur »).
  - Autocomplétion, coupée par un seul interrupteur, `src/kua/autocompletion.ts` (`AUTOCOMPLETION`, la raison et ce
    qu'il faut remettre y sont écrits) : ni service, ni commandes, ni élément de la barre d'état
    (`src/extension.ts` ne l'appelle ni ne l'embarque), demande de saisie assistée prise sans effet et annoncée coupée
    (`services/autocomplete/settings.ts`), ni onglet de Réglages ni ligne « modèle d'autocomplétion »
    (`Settings.tsx`, `ModelsTab.tsx`, `settings-search.ts`), et `kua/filtrer-manifeste.ts` retire à la construction
    les commandes, raccourcis, menus et réglages `kilo-code.new.autocomplete.*` (`--verifier` échoue s'il en reste),
    le `package.json` de Kilo restant intact. Le préchauffage du moteur (`ensure-backend.ts`) ne dépend plus d'un
    réglage d'autocomplétion (`kua_change`). Les fichiers de Kilo restent en place.
  - Texte grisé de Kua (voie stricte), éteint sauf au banc d'écran : `KUA_COMPLETION=banc`, lue par l'hôte d'extensions seul ;
    `AUTOCOMPLETION` reste à `false`. `src/kua/completion.ts` hérite d'`AutocompleteInlineCompletionProvider` (délai de frappe,
    dernières réponses, demande en route, recul) et remplace ce qui part : le fichier en cours seulement, vers
    `POST /kua/completion`. Ni barre d'état, ni commande manuelle, ni mesure d'audience, ni crédits, ni presse-papiers, ni extrait
    d'un autre fichier. Rien ne part d'un fichier de secrets, même par un lien, d'un dossier non approuvé, d'un fichier hors du
    projet ou jamais enregistré : jugé à la frappe, puis juste avant l'envoi. Les noms de fichiers de secrets sont une liste : un nom
    inconnu d'elle passe. Ne part pas non plus un fichier écarté par `.gitignore` (sous-dossiers compris) ou par `.kilocodeignore`, jugés
    chacun de son côté, aux deux mêmes moments, et relus quand ils changent (`src/kua/completion-ignores.ts`) ; une liste illisible
    écarte tout. Le contrôle de Kilo (`FileIgnoreController`) est inchangé et s'ajoute. Limites : ni `.git/info/exclude`, ni la liste
    globale de Git, ni un `.gitignore` au-dessus du dossier ouvert ; un dossier ignoré par la racine et rouvert par un
    sous-dossier reste écarté.
    Pause de frappe fixe de 100 ms (`PAUSE_MS`) au lieu de celle de Kilo, égale au temps de réponse moyen ; choisie et gardée par
    `tests/unit/kua/completion-attente/`.
    Deux demandes en route au plus par fenêtre (`src/kua/completion-cadence.ts`) : une partie n'est pas coupée, après 2 s sa
    réponse ne s'affiche plus et la suivante peut partir ; la dernière position tapée part quand une place se libère. Une frappe qui
    prolonge une demande en route l'attend ; la dernière repart si la réponse ne lui donne rien. La même position n'est pas
    demandée deux fois. Silence de dix minutes sur 402 comme sur 424, levé à la reconnexion (et si l'horloge recule) ; il se lit
    par `silenceDeLaCompletion` (rien à
    l'écran encore). 429 et 5xx : le recul de Kilo. Une demande restée dix secondes sans réponse est abandonnée par
    le moteur ; l'éditeur abandonne la sienne à quinze (moteur figé) et rend la place. Sans moteur, rien n'est demandé.
    La règle des secrets est celle du moteur, recopiée dans `src/kua/completion-secrets.ts` ; un essai compare les deux textes.
    Modèle : `modelesPourCompletion` (`modeles.ts`), par `acces.ts` ; le petit modèle de l'utilisateur s'il est économique et ne
    réfléchit pas ou coupe sa réflexion, sinon le premier de la liste. Écarts chez Kilo (`kua_change`) : un appel dans `src/extension.ts` ;
    dans `AutocompleteInlineCompletionProvider.ts`, trois champs passent de `private` à `protected`, et la frappe couverte par une
    demande en route passe par `attendreDemandeEnRoute` (`protected`, qui par défaut l'attend seulement), et la pause avant de
    demander par `pauseAvantDemande` (`protected`, qui par défaut rend le délai de Kilo). Limites :
    premier dossier de la fenêtre seulement, pas de carnets. Essais : `tests/unit/kua/completion-editeur.test.ts`.
  - Réglages de la complétion : onglet « Complétion » (`webview-ui/src/kua/CompletionTab.tsx`, `completion-phrases.ts`, `completion-textes.ts` : à part de `textes.ts`, que la fenêtre « Agents » charge),
    montré seulement si la complétion est enregistrée : interrupteur (allumé d'office), pause (10 min, 1 h, ou jusqu'à la
    fermeture de la fenêtre), extensions et noms de fichiers écartés (casse ignorée, nom écrit et nom réel), phrase d'état
    (limite 402, fournisseur fermé 424, aucun modèle). Choix gardés dans `kua-completion.json`, dans `globalStorageUri` (pas
    `globalState`, qu'une autre fenêtre peut écraser en bloc), jamais dans les réglages du projet ; absent : réglages d'office ;
    illisible ou abîmé : éteint ; écriture d'un coup, ratée : l'onglet le dit. Coupée, rien n'est demandé, pas même le choix du modèle, et
    rien n'est montré. État et jugement : `src/kua/completion-reglages.ts` ; messages : `completion-messages.ts`. Écarts chez
    Kilo (`kua_change`) : un aiguillage dans `services/autocomplete/settings.ts`, l'onglet dans `Settings.tsx`, les deux
    types de messages de la page. L'onglet n'est pas dans la recherche des Réglages. Essais : groupe « kua completion reglages ».

- `packages/kilo-vscode/src/extension.ts` : un import en tête, `./kua/coupures-hote`
  (`kua_change`), avant tout module de Kilo. M6a : `registerUriHandler` n'écoute plus que le lien de connexion
  (`compte-lien.ts`) ; les routes de Kilo (`/kilocode/s/…`, `/kilocode/switch`, `/kilocode/model`) sont retirées, car une
  page web les ouvrirait sans question. Ce qui ne servait qu'à elles reste en place, sans appelant : `openCloudSession`,
  `selectKiloModel` et `pendingKiloModel` (`src/KiloProvider.ts`), et leurs messages dans le panneau, dispersés dans
  trop de fichiers de Kilo pour un petit retrait.

- `packages/kilo-vscode/src/agent-manager/project/avatar.ts` : `download` ne télécharge plus
  l'avatar depuis github.com (constante `TELECHARGER = false`) ; il note un échec comme Kilo le
  fait quand le téléchargement rate : la barre latérale garde sa tuile à lettre, un avatar déjà
  en cache disque reste lu.

- `packages/opencode/src/provider/provider.ts` : l'import de `sans-npm` ; `KuaSansNpm.verifier`
  juste avant `Npm.add` du SDK d'un fournisseur non embarqué ; dans le `catch`, `RefusNpm`
  relancé tel quel (comme `EndpointConfigError` de Kilo) pour que son message soit affiché.
  De même pour `jeton` (M4b-1) : `KuaJeton.verifierPaquet` en tête de `resolveSDK`, `KuaJeton.appelReseau` à la place
  du `fetch` de la configuration, `RefusAcces` relancé tel quel.

- `packages/opencode/src/server/routes/instance/httpapi/server.ts` (M4b-1) : l'import de `jetonRoutes` et sa place
  dans `createRoutes` et `createListenerRoutes`, pour `PUT /kua/jeton`, `DELETE /kua/jeton` (M6b) et `PUT /kua/modeles` (M4b-2). API à part : elle n'entre ni dans `RootHttpApi` ni dans le SDK généré.
  De même pour `completionRoutes`, `POST /kua/completion`.

- `packages/opencode/src/kilocode/wakeup/index.ts` (voie stricte) : le moteur tient le registre des réveils et des tâches
  répétées hors du bac de l'outil qui les demande (`horsDuBac`) ; dedans, aucun réveil ne s'enregistrait. Le tour réveillé
  entre dans son propre bac, comme tout autre. Essais : `test/kua/reveil-bac.test.ts`.

- `packages/opencode/src/kilocode/wakeup/resume.ts` (M6b) : en tête de `resume`, aucun tour programmé ne part quand Kua a un
  serveur mais plus le jeton (`KuaJeton.manque`). Limite : un réveil unique échu pendant ce temps est perdu ; une tâche
  récurrente garde son calendrier.

- `packages/opencode/src/kilocode/process/env.ts` (M4b-1) : `model()` retire aussi les variables `KUA_JETON*` et
  `KUA_PASSERELLE*` de l'environnement des commandes, serveurs MCP, serveurs de langage et formateurs lancés par l'agent.

- `packages/opencode/src/plugin/shared.ts` : l'import de `sans-npm` ; `KuaSansNpm.verifier`
  juste avant `Npm.add` dans `resolvePluginTarget` (échec remonté comme « Failed to install
  plugin … : <message> »).

- `packages/opencode/src/kilocode/config/plugin-deps.ts` : l'import de `sans-npm` ;
  `installLocalPluginDependency` passe par `KuaSansNpm.installation(npm, "extension")` (échec
  journalisé comme un échec d'installation de Kilo).

- `packages/opencode/src/session/network.ts` : l'import de `sonde-reseau` ; en tête de `probe()`,
  la réponse locale quand `KUA_SONDE_LOCALE=1` (et, depuis N6, la sonde du fournisseur dans `watch`, ci-dessus).

- `packages/kilo-vscode/src/services/cli-backend/server-manager.ts` : l'import de nos deux
  modules, la constante `STARTUP_TIMEOUT_SECONDS` retirée, et dans `startServer` le `setTimeout`
  fixe remplacé par `surveillerDemarrage` (même message `server.startupTimeout`, même arrêt du
  processus) ; l'environnement du moteur passé par `appliquerCoupures(path.dirname(cliPath), …)`,
  en dernier, sans rien changer à l'intérieur de l'objet de Kilo. M4b-1 : `acces.preparer()` avant le lancement, son
  résultat donné à `appliquerCoupures`, et, au port détecté, `acces.remettre(…)` avant `resolve` (`acces.ts`).
  M6a : `acces` est créé dans le constructeur, avec les secrets de l'éditeur. M6b : le constructeur reçoit de quoi arrêter
  et relancer le moteur.

- `packages/kilo-vscode/src/services/cli-backend/connection-service.ts` : `kuaAcces` (M4b-2). M6b : arrêter un moteur qui
  n'oublie pas l'accès (sans erreur à l'écran) et le relancer ; dans `connect`, un second départ si le premier moteur a été
  arrêté pour cette raison ; et l'écoute des refus d'accès du fil (`suivreRefus`, `src/kua/connexion.ts`), une par fenêtre.

- Modèle par défaut (M4b-1) : les réglages `kilo-code.new.model.providerID` et `.modelID` (`kilo-auto/free`) sont retirés
  de `packages/kilo-vscode/package.json` (JSON, sans marqueur possible) et `src/KiloProvider.ts` ne les lit plus ; dans
  `webview-ui/src/context/session.tsx`, l'ordre est : choix de la conversation, modèle du mode, choix global de
  l'utilisateur (`globalConfig`), dernier choix, puis modèle de la configuration : chez Kilo ce dernier passait devant le
  dernier choix, et le nôtre est toujours posé.
- Modèle gardé pendant une relecture : `webview-ui/src/context/model-selection.ts` ne vide plus le choix pendant que la
  liste est relue (« Recharger »), quand elle est celle de Kua (`webview-ui/src/kua/fournisseur.ts`) ; l'attente de Kilo,
  dont une organisation peut changer le modèle, reste pour les autres.

Les noms du moteur (M1) : le moteur s'appelle « kua » et range tout sous « kua » ; les anciens
dossiers `kilo` de l'utilisateur ne sont ni lus, ni déplacés, ni effacés (aucune migration).
Marqués `kua_change` :

- `packages/core/src/global.ts` : `app = "kua"`, d'où `Global.Path.data`, `.config`, `.cache`,
  `.state` (`~/.local/share/kua`, `~/.config/kua`, `~/.cache/kua`, `~/.local/state/kua`), le journal
  (`…/share/kua/log`) et le dossier temporaire (`$TMPDIR/kua`).
- Les deux résolveurs de base : `packages/opencode/src/storage/db.ts` (`getChannelPath`) et
  `packages/core/src/database/database.ts` (`path`, lu par le Database du cœur, `json-migration.ts`
  et la commande `db`) : `kua.db` (canaux `latest`, `beta`, `prod`, ou `KILO_DISABLE_CHANNEL_DB`),
  sinon `kua-<canal>.db`.
- `packages/core/src/project.ts` : fichier `kua` (identifiant du projet) dans le `.git` du dépôt ;
  l'ancien fichier `kilo` n'est pas lu.
- `packages/core/src/shell.ts` : `$0` des commandes de l'agent (zsh, bash) : `kua` ;
  `packages/core/src/kilocode/pty-self-command.ts` : `kua` reconnu comme l'exécutable lui-même.
- `packages/opencode/src/kilocode/permission/config-paths.ts` : la protection des réglages couvre
  `…/config/kua`.
- `packages/opencode/src/config/managed.ts` : réglages gérés sous `/Library/Application Support/kua`,
  `/etc/kua`, `%ProgramData%\kua`.
- Commande `kua` : `packages/opencode/src/index.ts` (`scriptName`), `src/kilocode/help.ts`,
  exécutable produit `dist/<cible>/bin/kua` (`script/build.ts`), cherché sous ce nom par le
  lanceur npm `bin/kilo` et `script/postinstall.mjs`, lancé par le `Dockerfile`. Le lanceur npm
  garde son nom `bin/kilo` et la clé `bin` du `package.json` : la changer réécrirait `bun.lock`
  (fichier généré, jamais modifié à la main) ; Kua ne l'utilise pas (l'extension lance
  `dist/<cible>/bin/kua` copié dans `bin/kua`).
- Textes : `packages/opencode/src/kilocode/skills/kilo-config.md`, le guide donné au modèle, indique
  `~/.config/kua/` et les réglages gérés sous `kua` (pas de marqueur dans ce fichier : le modèle le
  lirait) ; `kilocode/cli/cmd/tui/feature-plugins/home/tips.ts`, l'astuce sur `tui.json`.
- `packages/opencode/src/kilocode/cli/cmd/pty-smoke.ts` : le contrôle du lancement en terminal joint
  à son échec le journal de `…/share/kua/log`.
- `packages/kilo-memory/src/effect/paths.ts` : défaut `…/share/kua` (le moteur le remplace par
  `Global.Path.data`).
- Extension : `src/kua/noms.ts` (à nous) donne le nom ; lu par `agent-manager/project/avatar.ts`,
  `agent-manager/pool/home.ts`, `documents/document-reader.ts`, `kilo-provider/config-file.ts`
  (dossier `kua` sous les XDG) et `services/cli-backend/server-manager.ts` (`bin/kua`) ;
  `script/build.ts`, `script/local-bin.ts`, `script/watch-cli.ts` copient `bin/kua` ;
  `webview-ui/src/components/marketplace/InstallModal.tsx` affiche `~/.config/kua`.
- Essais de Kilo adaptés au nom (`kua_change` sur chaque ligne) : `opencode/test/storage/db.test.ts`,
  `test/preload.ts`, `test/kilocode/help.test.ts`, `startup-speed.test.ts`,
  `bin-startup.test.ts`, `bin-tree-sitter-env.test.ts`, `codex-auth-refresh.test.ts`, `test/fixture/log-init-worker.ts`,
  `test/server/httpapi-exercise/environment.ts`, `test/kilocode/sandbox/state.test.ts`,
  `permission/config-paths.test.ts`, `tool-shell-prompt.test.ts`, `cli/install-artifact.test.ts`,
  `test/cli/mcp-add.test.ts`, `test/cli/help/help-snapshots.test.ts` (et ses instantanés, fichier
  sans marqueur ; `upgrade` et `github` n'y sont plus : commandes absentes de Kua), `test/kilocode/ts-check.test.ts` (son
  faux vérificateur se dit prêt une fois l'arrêt écouté : dit avant, l'essai échouait de temps en temps), `test/project/project.test.ts`, `test/server/experimental-session-list.test.ts`,
  `project-init-git.test.ts`, `test/tool/recall.test.ts`, `skill.test.ts` ;
  `core/test/global.test.ts`, `project.test.ts` ; `kilo-sandbox/test/proxy.test.ts` ;
  `kilo-vscode/tests/unit/document-reader.test.ts`, `worktree-pool-home.test.ts`,
  `project-avatar.test.ts`, `open-config.test.ts`, `tests/fixtures/marketplace-install-modal.tsx`.
  Nos essais : `opencode/test/kua/noms.test.ts`,
  `kilo-vscode/tests/unit/kua/noms.test.ts`.
- Dossiers et fichiers temporaires que le moteur, le bac à sable et l'extension créent sous
  `$TMPDIR` : préfixes `kua-…` (`kua_change` sur chaque ligne) ; bac à sable
  `packages/kilo-sandbox/src/proxy.ts` (`kua-sandbox-proxy-`, sous Linux) ; moteur
  `kilocode/marketplace/skill-archive.ts` (`kua-skill-`),
  `kilocode/session-portability/session-diff-restore.ts` (`kua-session-diff-`),
  `kilocode/auto-routing/eval.ts` (`kua-auto-eval-`, `kua-auto-eval-env-`),
  `kilocode/cli/cmd/pty-smoke.ts` (`kua-pty-render-`) ; extension `agent-manager/GitOps.ts`
  (`kua-apply-`), `agent-manager/pr/PRActions.ts` (`kua-gh-`), `speech-to-text/capture.ts`
  (`kua-stt-…`), `services/browser-automation/settings.ts` (`kua-playwright-mcp`). Le nom du serveur
  MCP « kilo-playwright » n'est pas un dossier : gardé. Restent en `kilo-…` : le journal
  `kilo-ci.XXXXXX` de la commande `mktemp` que `webview-ui/agent-manager/pr/pr-check-feedback.ts`
  écrit dans une demande à l'agent, et les dossiers temporaires des scripts de construction, de
  développement et d'installation npm (`script/`, `esbuild.js`), jamais créés par Kua chez
  l'utilisateur.
- Gardés exprès : le fichier `kilo.jsonc`, le dossier de projet `.kilo/` et `~/.kilo`,
  `~/.kilocode` (décision n° 8, sources d'import comme `claude-migration.ts`) ; les variables
  `KILO_*` ; les noms internes invisibles (identifiant de fournisseur `kilo`, `refs/kilo/…` dans le
  `.git`, utilisateur `kilo` du serveur local, ligne « kilo server listening » lue par l'extension,
  nom mDNS) ; les commandes et réglages `kilo-code.new.*` et le conteneur `kilo-code-ActivityBar` ;
  le lanceur npm `bin/kilo`, son cache
  `~/.cache/kilo/bin/windows-avx2.json` et son essai `test/kilocode/bin-startup.test.ts` ; les
  scripts de publication de Kilo (AUR, Homebrew, conda), jamais lancés ici.
- **Bac à sable allumé sur Mac (M12a)**. Les commandes de l'agent tournent dans le bac du système (`sandbox-exec`), sans
  réglage à faire ; ce que Kilo y laissait ouvert est fermé. Ne vaut que sur Mac et pour un moteur lancé par
  l'application (`KILO_CLIENT=vscode`) : ailleurs, le bac hérité, éteint par défaut.
  À nous : `opencode/src/kua/bac.ts` (où l'on écrit, ce qui ne se lit pas), `bac-defaut.ts`, `bac-git.ts`,
  `bac-arriere-plan.ts`, `arriere-plan.ts`, `bac-consignes.ts`, `bac-racines.ts` ; `kilo-sandbox/src/kua.ts` (les règles, pour le moteur et
  pour le système) ; `kilo-vscode/src/kua/bac-defaut.ts`, `src/shared/bac.ts` ; essais `opencode/test/kua/bac-*.test.ts`,
  `kilo-vscode/tests/unit/kua/bac.test.ts` et `sortie.test.ts`, `kua/essais-mac.sh`.
  L'agent est guidé vers `$TMPDIR` pour ses fichiers provisoires : `/tmp`, que le bac laisse écrire, pose une carte.
  Écriture : projet, `/tmp`, dossier temporaire, nos caches, dossiers ajoutés par l'utilisateur (et, hors de git,
  les plans du moteur, dossier commun à tous ces projets : fermé aux lignes des commandes « / » et aux serveurs d'un projet,
  ouvert aux commandes de l'agent, `npm test` compris). Jamais : `.git`, les réglages de l'agent (`.kilo`, `kilo.json`…,
  toutes casses, toute profondeur ;
  `.kilo/plans` s'écrit, le moteur le crée), les données du moteur, un fichier nommé `HEAD` (sans lui, git et l'éditeur
  ne prennent pas un dossier pour un dépôt dont ils liraient les réglages). Jamais lus : clés, trousseaux, navigateurs,
  accès du moteur, fichiers de mots de passe (`~/.netrc`, `~/.pypirc`, `~/.pgpass`, ceux de Cargo), et les fichiers vers
  lesquels mène un lien posé dans `~/.ssh`, `~/.aws`… Les outils qui lisent dans le
  moteur (`read`, `edit`, `write`, `apply_patch`, `send_file`, `generate_image`) refusent les mêmes. Prises locales
  fermées, sauf celles du projet. Réseau ouvert après un clic, sauf choix contraire
  de l'utilisateur ; filtré sans clic (M12c-2, plus bas).
  Les dossiers ouverts sont créés s'ils manquent (temporaire, caches) et résolus une fois par le moteur, puis figés : ni
  eux ni leurs parents ouverts ne se renomment ou ne se suppriment, et si l'un ne mène plus au même endroit, plus aucune
  commande ne tourne (`verifierRacines`) ; le refus nomme le dossier et le remède. L'endroit où chacun menait la première
  fois est gardé en deux exemplaires, dans l'état et dans les données du moteur, fermés au bac (`bac-racines.ts`).
  L'exemplaire absent ou abîmé est réécrit d'après l'autre. Abîmés tous les deux, ou contradictoires, ils ne disent plus
  rien : le dossier s'ouvre et se note de nouveau si son chemin ne passe par aucun lien qu'une commande a pu poser ; sinon,
  plus aucune commande ne tourne, et le refus demande d'ouvrir le vrai dossier dans une fenêtre de Kua, qui relance alors
  son moteur (l'ajouter aux projets de la fenêtre « Agents » garde le même, et le refus). Tant qu'une fiche ne se lit dans
  aucun exemplaire, ou qu'un exemplaire ne se liste pas, Kua ne sait plus tout ce qu'il a ouvert : tout lien est mis en doute. Deux places ne le sont jamais, quoi
  que dise le registre : un dossier du système (lui et tous ceux qui le contiennent sont à root, fermés au groupe et aux
  autres : `/tmp`, `/var`) ; une entrée cachée ou `Library` posée directement dans le dossier personnel (`~/.cache` rangé
  ailleurs), que le bac ferme même quand ce dossier est le projet (essai `une entrée cachée du dossier personnel`,
  `bac-reel.test.ts`). Une fiche qui se lit et dont la place n'a pas changé fait toujours foi. Un seul exemplaire qui s'écrit
  suffit ; si aucun ne s'écrit pour un dossier à noter, le refus demande de libérer de la place. Essais :
  `opencode/test/kua/registre-dossiers.test.ts` et, dans le vrai bac, `registre-dossiers-reel.test.ts`.
  Limites : les deux exemplaires effacés ensemble, Kua repart comme au premier jour, et un lien posé avant s'ouvrirait ; un
  seul effacé en entier, seuls comptent les dossiers que l'autre a déjà notés ;
  une fiche illisible des deux côtés laisse tous les liens de l'utilisateur en doute jusqu'à ce que son dossier soit rouvert
  (un outil ou une compétence reliés demandent un clic, un dossier ajouté rangé ailleurs est refusé). Une commande de l'agent ne peut provoquer ni cette perte ni un abîme : les deux rangements lui sont fermés.
  Un projet reste figé après un redémarrage. Il se note à son ouverture (`project/instance-store.ts`), seul endroit qui
  voit le chemin tel qu'écrit. Pour en sortir : ouvrir le vrai dossier, ou remettre celui d'origine. Un projet ouvert par
  un lien dès la première fois est permis ; un lien posé avant cette première ouverture ne se voit donc pas.
  Les caches, le temporaire et les dossiers ajoutés dans les réglages ne sont figés que pour la vie du moteur : rangés
  ailleurs par l'utilisateur, ils resservent après un redémarrage. Exception : si leur chemin passe par une entrée d'un
  dossier que Kua a déjà ouvert à des commandes (un lien rangé dans un projet, par exemple), une commande a pu la
  remplacer ; ils restent alors figés, et l'utilisateur ajoute le vrai dossier dans les réglages.
  Cloner un dossier d'un coup (`clonefile`) : macOS ne juge que ce dossier, pas ce qu'il contient. Seul un dossier
  ordinaire des dossiers ouverts se clone ; ailleurs, `cp -Rc` copie fichier par fichier, et chacun est jugé.
  Les sorties coupées (`tool/truncate.ts`, `tool/shell.ts`) : écrites par le moteur seul, hors du bac, jamais à travers un
  lien ; aucune commande n'y écrit.
  Modifié : `kilo-sandbox/src/` `profile.ts` (`denyRead`, `kua`), `path.ts`, `context.ts`, `seatbelt.ts` (nos règles en
  dernier), `bubblewrap.ts` (refuse un profil de Kua), `index.ts` ; `core/src/ripgrep/binary.ts` (l'installation de `rg`
  est le travail du moteur) ; `opencode/src/` `kilocode/sandbox/policy.ts`, `kilocode/sandbox/config.ts`, `tool/read.ts`
  et `session/instruction.ts`, `kilocode/tool/encoded-io.ts`, `send-file.ts` et `generate-image.ts` (une clé n'est jamais
  lue), `tool/truncate.ts`, `config/config.ts`, `tool/task.ts` (la session d'un sous-agent n'est pas une commande) ;
  `kilo-vscode/` `src/features.ts`, `src/shared/sandbox-session.ts`, `webview-ui/src/types/messages/config.ts`,
  `SandboxingTab.tsx`, `PromptInput.tsx`, et nos textes.
  https (`kilo-sandbox/src/seatbelt-network.ts`) : les programmes de macOS (`curl`, `git`, `python3`, `ruby`) lisent
  `/etc/ssl/cert.pem`, puis demandent au service `com.apple.TrustEvaluationAgent` si le Mac reconnaît un certificat que ce
  fichier ne suffit pas à juger. Fermé, ils refusaient des sites valables (« unable to get local issuer certificate »).
  Il est ouvert dans tous les bacs qui ont un réseau, limité à des adresses choisies compris ; réseau coupé, il reste
  fermé. Il juge un certificat et ne rend que sa réponse : ni le trousseau, ni les réglages du Mac ne s'ouvrent, et un
  mauvais certificat reste refusé. Une commande peut apprendre par lui si ce Mac reconnaît une autorité (celle d'une
  entreprise), et le système pourrait joindre pour la vérifier une adresse écrite dans le certificat : rien que
  `com.apple.trustd.agent`, déjà ouvert par Kilo, ne permette. Essais : `bac-https.test.ts`, `bac-https-reel.test.ts`.
  Fichiers surveillés (`SANS_FSEVENTS`, `kilo-sandbox/src/kua.ts` ; `SONDAGE`, `opencode/src/kua/bac.ts`) : le service de
  macOS qui annonce les changements de fichiers reste fermé dans les deux bacs, avec ou sans clic, car il en dirait trop.
  Le module `fsevents` attendait alors en silence, et un site Vite ne se rechargeait plus. Le bac refuse de le charger :
  les outils, qui le savent facultatif, s'en passent ; il se lit et se copie toujours. Chokidar (Vite, nodemon) et
  watchpack (webpack, `next dev --webpack`) regardent les fichiers eux-mêmes, deux fois par seconde
  (`CHOKIDAR_USEPOLLING`, `CHOKIDAR_INTERVAL`, `WATCHPACK_POLLING` ; ce que l'utilisateur a réglé l'emporte). Mesuré sur un
  Mac de GitHub, 2 000 fichiers, au repos : 4 à 9 % d'un cœur ; le coût suit le nombre de fichiers. Sans remède vérifié
  dans le bac, et l'agent le sait (`bac-consignes.ts`) : `next dev` avec Turbopack s'arrête, `node --watch` ne voit rien,
  `tsc --watch` de TypeScript 7 et ce qui passe par `@parcel/watcher` échouent en le disant (la ligne de commande de
  Tailwind marche avec `--poll`). Pour eux : un équivalent (`next dev --webpack` de Next 16, `nodemon`, `tsc --noEmit`),
  sinon le terminal de l'utilisateur. Jamais la sortie de la protection : acceptée une fois, elle ferait tourner dehors
  chaque changement suivant.
  Essais : `surveillance-reel.test.ts` (Mac), `bac-profil.test.ts`, `bac-sortie.test.ts` ; les programmes surveillés sont
  figés dans `kua/surveillance/`, installés par le workflow seul, jamais dans le produit.
  `denyRead` reste facultatif dans le `Profile` de Kilo (ses essais construisent des profils sans lui) et obligatoire dans
  `SealedProfile`, le type de tout profil de Kua.
  Git (`tool/shell.ts`, `executeEscalated`) : après l'accord git, la commande tourne dans un bac élargi, pas dehors.
  `.git` s'écrit sauf ses réglages, ses crochets, ses sous-modules, la liste de ses copies de travail et ce qui ferait
  d'un de ses dossiers un dépôt (`config` ou `commondir` à côté d'un `HEAD`, un nouveau remote). Les clés ne s'ouvrent
  jamais dans le bac. Une ligne qui joint un serveur (`push`, `pull`, `fetch`, `clone`, `ls-remote`, `submodule`, `lfs`,
  certains `remote`, et tout `gh`) fait donc demander la sortie du bac par Kua lui-même, avec sa raison. Une fois acceptée,
  les scripts git du projet (crochets) tournent eux aussi hors de la protection ; la carte le dit.
  Ce repérage (`bac-git.ts`) ne sert qu'à poser la question : une forme qu'il manque
  (`sh -c 'git push'`) tourne dans le bac, sans clé, et échoue.
  Serveurs en arrière-plan (`kilocode/background-process/index.ts`, `kilocode/tool/background-process.ts`,
  `kilocode/sandbox/network.ts`) : lancés et relancés dans un bac, fermé sans clic (M12c-b1, plus bas). Un réseau limité par
  l'utilisateur à des adresses choisies les refuse encore.
  Leur journal n'a qu'une source, le fichier écrit par leur relais (`opencode/src/kua/journal-serveur.ts`, appelé par
  `output` dans `background-process/index.ts`, à la place de `offset` et `file`) ; la sortie du relais dit seulement que le
  fichier a grandi. Lus tous les deux, une ligne paraissait deux fois, ou manquait jusqu'à la lecture suivante.
  Sortir du bac, une commande à la fois (partie F ; `opencode/src/kua/bac-sortie.ts`, appelé par `tool/shell.ts` et
  `executeEscalated`) : l'agent remplit `outside_sandbox`, un paramètre facultatif de `bash` dont le texte est sa raison.
  La question passe par `sandbox_escalation`, après celle de `bash` : aucun réglage `allow`, « toujours » ni approbation
  automatique n'y répond, seul un clic ; sans personne, refus. L'accord vaut pour cet appel, donc cette commande exacte,
  une fois ; la commande tourne alors sans aucun bac, réseau compris. Sans bac en vigueur, le paramètre ne change rien.
  La carte (`PermissionDock.tsx`, `webview-ui/src/kua/sortie.tsx`, `sortie-lecture.ts`, `kua-accord.css`) : avertissement,
  commande entière, dossier s'il n'est pas celui du projet, raison de Kua s'il demande de lui-même, raison de l'agent, et
  la fin d'une longue commande hors de la partie qui défile. Sur la carte git, la description est dite comme celle de
  l'agent. Un serveur en arrière-plan ne sort jamais : relancé plus tard, il se servirait d'un accord déjà donné.
  Ce qui demande une sortie, en plus de tout git qui joint un serveur (la liste donnée à l'agent est `CAS_CONNUS`,
  `bac-consignes.ts`) : `git init`, `git worktree add` et `remove`, `git cherry-pick` ou `git revert` de plusieurs
  commits (ils écrivent `sequencer/head`), une branche dont le nom finit par `/head`, commits signés, dépendances npm
  prises sur git, un paquet ou une archive qui contient un fichier nommé `HEAD`, Docker, les programmes qui ont leur propre bac (Playwright et Chromium, `swift build`) ou qui écrivent
  dans le dossier personnel (Cargo, Gradle, CocoaPods, Homebrew).
  Limites connues. Tournent hors du bac : les serveurs MCP et les greffons que l'utilisateur a réglés (ses serveurs de
  langage y sont : M12b-3b, lot C) ; les lignes `!` d'une compétence de l'utilisateur, après un clic, et celles de ses commandes « / ». Restent ouverts les services de
  `127.0.0.1`, les scripts du projet que l'utilisateur ou ses extensions lanceront (`package.json`,
  `node_modules` ; pour `.vscode`, voir M12b-3b, lot A), les secrets du projet et ceux déjà dans les variables de l'utilisateur, un autre dossier ordinaire (en
  lecture). Côté git : un sous-dossier ouvert rend tout son dépôt inscriptible après un accord ; un dépôt nu déjà présent
  dans le projet n'est pas protégé ; dans un dépôt sans aucun commit, `.git/logs` n'existe pas encore et peut être
  préparé ; une ligne `exec` glissée dans un `rebase` en cours tournerait si l'utilisateur le reprenait lui-même.
- **Sans clic, le bac fermé (M12c-a)**. Sur Mac, dans l'application, protection allumée : une commande `bash` que personne
  n'a acceptée d'un clic tourne dans le bac d'un serveur de projet (`fermerLaMaison`, M12b-1). Le dossier personnel ne s'y lit pas,
  sauf le projet, son dépôt et les outils ; elle n'a que les variables ordinaires et celles que le bac pose. Un clic sur
  n'importe quelle carte de cet appel (commande, dossier extérieur, git) vaut pour la commande entière, cette fois
  seulement : elle tourne dans le bac d'avant. Une règle `allow`, un « toujours » enregistré, un préréglage, « tout
  autoriser » ou une réponse automatique ne sont pas un clic ; « toujours », cliqué, n'ouvre que la commande en cours.
  À nous : `opencode/src/kua/bac-clic.ts` ; essais `opencode/test/kua/sans-accord.test.ts`, `sans-accord-reel.test.ts` (Mac)
  et leur décor `decor-session.ts`, `kilo-vscode/tests/unit/kua/sortie.test.ts`.
  Modifié : `permission/index.ts` (`clic`, posé par la seule réponse `interactive`, et `regles`, une par dossier
  extérieur), `kilocode/session/prompt.ts` (`noter`), `session/tools.ts` (les accords de l'appel, neufs à chaque fois ; le
  drapeau d'une sortie ne vient plus que de `sandbox_escalation`), `tool/shell.ts`, `kilocode/sandbox/policy.ts`
  (`executeEscalated`), `PermissionDock.tsx`.
  Se lisent aussi sans clic : un dossier extérieur que la commande nomme et qu'une règle `external_directory` permet, lui
  seul (jamais le dossier personnel, ce qui le contient, ni les réglages et données de Kua ; pas à travers un lien) ; la
  suite d'une longue sortie (`tool-output`) et une compétence de l'utilisateur, quand la commande les nomme. D'une
  compétence ne s'ouvre que son dossier, celui qui porte `SKILL.md`, relié ou non, seul ou dans une collection : le reste du
  rangement, qu'un paquet téléchargé a pu relier ailleurs, demande un clic. Un lien rangé dans un dossier que Kua a un jour
  ouvert à des commandes n'ouvre rien, compétence ou dossier d'outils, serveur d'un projet compris (`suivreSansDetour`,
  `bac-racines.ts`) : une compétence reliée ainsi demande un clic. Le dossier personnel ouvert
  comme projet reste fermé sans clic, et la sortie le dit.
  Le Node du `PATH` de l'utilisateur, rangé chez lui ailleurs que dans la liste `OUTILS`, se lit aussi (`nodesDuPath`,
  `bac.ts`) : le programme, ses paquets (`lib/node_modules`) et les liens qui y mènent (`npm`, `npx`, outils globaux), rangés
  à côté de lui ou dans le dossier du `PATH`. Jamais un dossier `bin` en entier : un script rangé là reste fermé. Le bac
  laisse lancer un programme qu'il ne laisse pas lire ; Node plantait alors sans un mot, faute de voir sa propre
  place sur le disque. Des dossiers qui mènent à un outil, une commande apprend le nom, la taille et les dates, jamais la
  liste. De cargo se lisent les dépendances de crates.io déjà téléchargées (`~/.cargo/registry`), jamais ses accès, ses
  réglages, ni ce qui vient d'un autre registre, dont l'adresse peut porter un jeton. Essai :
  `outils-maison-reel.test.ts` (Mac), qui joue aussi bun, python et rust.
  Reste : tout autre programme du `PATH` rangé hors de la liste demande un clic (conda, Homebrew installé chez l'utilisateur,
  un dossier de scripts personnel). `~/.cargo/config.toml` peut porter un jeton : cargo tourne sans lui, et ce qu'il règle
  (un registre privé, un autre éditeur de liens) demande un clic.
  Demander : l'agent remplit `personal_files`, un paramètre facultatif de `bash` dont le texte est sa raison. La question de
  `bash` est alors posée quoi que disent les réglages, une fois par commande, sans « toujours », et seul un clic y répond ; la
  commande reste dans le bac, `.git` et les clés fermés ; la carte nomme le dossier de travail s'il n'est pas le projet.
  Une carte déjà cliquée, une sortie du bac ou une commande git la
  remplacent. Une commande fermée qui échoue avec un signe de fermeture reçoit une phrase qui dit comment demander.
  Bac fermé impossible à préparer : la commande ne part pas, la raison est dite, l'agent continue ; la carte le dit dans la
  langue de l'utilisateur (`kilo-ui/src/kua/refus.ts`). Jamais de repli ouvert.
  Limites connues. Pas encore concernés : les fichiers `.env*` du projet, les lignes `!` d'une compétence et des commandes
  « / » de l'utilisateur. Le bac fermé ferme le dossier personnel, pas un
  autre dossier ordinaire (`/tmp`, `/private/var/folders`, un disque externe), ni les secrets rangés dans le projet ; le
  réseau, lui, est filtré (M12c-2, plus bas). Un outil qui
  a besoin de ses réglages personnels (`~/.npmrc` d'un registre privé, `~/.m2`, `~/.cargo/config.toml`) ou d'une variable
  (`JAVA_HOME`, `NODE_ENV`, un mandataire réseau) échoue ou change de réglage sans clic. Un projet Rust qui suit encore
  l'ancien index git de crates.io demande un clic : seul le registre d'aujourd'hui (`~/.cargo/registry`) se lit.
- **Un programme en arrière-plan suit la même règle (M12c-b1)**. Mac, application, protection allumée : ce que
  `background_process` lance (`start`, `monitor`) ou relance (`restart`) sans un clic pour cet appel tourne dans le bac fermé,
  avec les seules variables ordinaires, son identifiant et son jeton, et un shell qui ne lit pas les réglages de
  l'utilisateur (`-c`). `personal_files` demande l'accès, comme pour `bash` ; pour un programme qui survit à Kua, la carte
  dit qu'il le garde. L'accord vaut pour ce lancement : la relance suivante repart fermée.
  Une relance est un lancement neuf : ses réglages sont ceux d'aujourd'hui, elle pose les mêmes questions que le lancement
  (dossier extérieur, puis commande ou fichiers personnels), et la commande reste celle d'origine. Le bac est préparé
  avant d'arrêter l'ancien programme : une panne le laisse en marche. Protection éteinte depuis : un programme né dans un
  bac y reste, fermé, avec les réglages d'aujourd'hui.
  La route du moteur (`/background-process/:id/restart`) ne sait pas demander : elle refuse un programme né dans un bac, et
  toute relance quand la protection de sa conversation est allumée ; l'agent, lui, peut relancer.
  Un programme, mort ou vivant, dont la sortie montre un refus : l'agent reçoit en tête comment demander, l'utilisateur le lit
  dans sa langue sur la carte.
  À nous : `opencode/src/kua/arriere-plan.ts` (la règle), `bac-arriere-plan.ts` (le lancement), `webview-ui/src/kua/arriere.ts` ;
  essais `opencode/test/kua/arriere-plan-ferme.test.ts` et `arriere-plan-ferme-reel.test.ts` (Mac), `sortie.test.ts`.
  Modifié : `opencode/src/kilocode/` `background-process/index.ts`, `tool/background-process.ts`, `sandbox/policy.ts`
  (`profilDeReprise`), `server/httpapi/handlers/background-process.ts` ; `kilo-vscode/webview-ui/src/`
  `components/chat/VscodeToolOverrides.tsx`, `styles/tool-overrides.css`.
  Limites connues. Un réseau limité par l'utilisateur à des adresses choisies refuse toujours ces programmes. `PORT`, `NODE_ENV` ou un
  mandataire réseau, posés dans le terminal de l'utilisateur, ne passent pas sans clic : l'agent les écrit dans la commande.
  Un dossier extérieur nommé dans la commande ne s'ouvre pas, seul `workdir` est demandé. Un programme qui survit à Kua et
  que Kua retrouve après un redémarrage est traité comme fermé : l'aide peut paraître à tort s'il avait été accepté.
- **Sans clic, un réseau filtré (M12c-2)**. Mac, application, protection allumée : une commande `bash` ou un programme en
  arrière-plan parti sans clic ne joint que la machine elle-même et une liste fixe d'adresses (`opencode/src/kua/adresses.ts` :
  registres de paquets, GitHub, Node, Prisma, Playwright, polices de Google), par le relais filtré de Kilo. Après un clic,
  rien ne change. Réseau coupé ou limité par l'utilisateur : son choix, sans notre liste. Un projet n'y ajoute rien.
  Une marque du profil (`reseauFiltre`, `ReglesKua`), posée par le seul `fermer` (`bac-clic.ts`), ouvre la machine
  (`localhost`, entrée et sortie, prises du projet) et ferme le service de noms de macOS. `NO_PROXY` nomme la machine. Sans la
  marque, le texte du bac et les variables sont ceux d'avant. `NODE_USE_ENV_PROXY` n'est posée que pour des sites accordés
  (plus bas) : elle fait écrire un avertissement à chaque programme sous Node 22.
  Une commande a son relais, le temps de tourner ; les programmes en arrière-plan en partagent un, ouvert au premier besoin et
  fermé avec le moteur (`relais-fond.ts`). Un relais qui ne démarre pas : rien ne part, et c'est dit.
  Le relais retient les adresses refusées (les vingt dernières, sans chemin ; `kilo-sandbox/src/kua-refus.ts`) : l'agent les apprend
  avec la sortie de sa commande, même réussie, et comment les demander : par leur nom (plus bas), ou, pour un programme en
  arrière-plan et pour ce qui ne se nomme pas, avec `personal_files`, dont la carte dit qu'elle ouvre aussi internet. Un programme qui n'a pas trouvé un site sans passer par le relais : une phrase prudente, et rien si le Mac est hors
  ligne. En arrière-plan, le relais étant commun, c'est la sortie du programme qui montre le refus ; l'agent reçoit alors les
  adresses que ce relais a refusées, dites comme venant de tous ces programmes, ou aucune s'il n'en retient pas (relais fermé).
  Refusés aussi, `0.0.0.0`, `[::]` et l'adresse du Mac sur le réseau local, qui passent par le relais : le conseil est alors
  `localhost`, sans demander l'accord de l'utilisateur.
  À nous : les fichiers ci-dessus, `bac-arriere-plan.ts`, `arriere-plan.ts`, `bac-consignes.ts`, `webview-ui/src/kua/arriere.ts` ;
  essais `opencode/test/kua/reseau-filtre.test.ts` et `reseau-filtre-reel.test.ts` (Mac), `sortie.test.ts` ; à part, sur Mac,
  `reseau-filtre-internet.test.ts`, le seul à joindre de vrais sites : si le registre de npm ne répond pas non plus hors du
  bac, il échoue en disant « pas pu vérifier ».
  Modifié : `kilo-sandbox/src/` `proxy.ts` (noter une adresse refusée), `network.ts` (`NO_PROXY`), `index.ts` ;
  `kilo-vscode/webview-ui/src/components/chat/VscodeToolOverrides.tsx`.
  Limites connues. Le filtre réduit les fuites, il ne les empêche pas : une adresse permise reçoit aussi des envois (GitHub,
  un registre), et le relais voit l'adresse, pas le contenu. Tout service qui écoute sur la machine se joint, une base de
  données ou un tunnel compris ; ce qu'il peut faire, il le fait hors du filtre. Le jugement des certificats reste ouvert
  (`com.apple.TrustEvaluationAgent`, plus haut), et le système peut joindre pour lui une adresse que le relais ne voit pas.
  Un programme qui ignore `HTTPS_PROXY` (le `fetch` de Node, beaucoup d'outils) ne joint aucun site sans clic, même de la
  liste. Un programme qui le suit ne joint la machine que par `localhost`, `127.0.0.1` et `::1` : son adresse sur le réseau
  local, `0.0.0.0`, `[::]` ou un nom de `/etc/hosts` vont au relais, qui les refuse ; pour un tel nom, l'aide ne parle pas de
  `localhost`. En arrière-plan, une adresse par son numéro se refuse sans le code 403 que l'aide cherche dans la sortie :
  seule, elle ne la fait pas paraître.
  Derrière un relais d'entreprise, le nôtre sort en direct : là où seul celui de l'entreprise sort, rien ne se joint
  sans clic. L'entrée depuis une autre machine vers un serveur lancé sans clic n'a pas été essayée. Restent non filtrés : les
  serveurs d'outils d'un projet et les lignes « ! » ; `webfetch` a sa propre règle, ci-dessous. Java (Maven, Gradle) n'est pas dans la liste. Un
  programme qui survit à un redémarrage de Kua garde la machine et perd la liste ; l'état et le journal le disent à l'agent,
  au conditionnel, car Kua ne sait plus si un clic l'avait accepté ; la liste des programmes ne le dit pas.
- **Une commande demande des sites nommés (M12c-2, `network_hosts`)**. Un paramètre facultatif de `bash`, jamais d'un
  programme en arrière-plan : cinq noms au plus, séparés par des virgules ou des blancs. La question de `bash` est alors posée
  quoi que disent les réglages, sans « toujours », et seul un clic y répond. Il ouvre ces sites, en plus de la liste
  habituelle, à cette commande seule ; elle reste dans le bac fermé : ni dossier personnel, ni variable de l'utilisateur, ni
  `.git`. La carte montre chaque nom tel que le relais l'ouvrira (`xn--…`, port 80 écrit), la commande entière, pour
  laquelle l'accord vaut, et la description de l'agent, dite comme la sienne. Elle ne dit rien des secrets : la valeur d'un
  `.env` que la commande lit reste masquée au modèle.
  Un nom public complet, port 443, ou 80 s'il est écrit. Une adresse par numéro, un nom privé (`localhost`, `.local`, `.lan`,
  `.internal`, `.arpa`), un autre port, un nom mal écrit ou plus de cinq noms : la commande ne part pas, sans carte, et
  l'agent apprend lequel. De même si l'utilisateur a coupé ou limité le réseau. Le champ ne sert pas quand il ne nomme que la
  liste habituelle, ou quand une carte plus large répond : sortie du bac, `personal_files`, commande git, clic déjà donné sur
  un dossier extérieur. Plus de bac au lancement, ou un relais qui ne démarre pas : rien ne part.
  À nous : `bac-sortie.ts` (le champ, la question), `adresses.ts` (le tri des noms, l'aide), `bac-clic.ts` (l'accord, le bac),
  `bac-consignes.ts`, `secrets-projet.ts` ; `kilo-ui/src/kua/refus.ts` ; `webview-ui/src/kua/` `sortie-lecture.ts`,
  `sortie.tsx`, `textes.ts`. Essais : `sites-demandes.test.ts`, `sites-demandes-reel.test.ts` et
  `sites-demandes-internet.test.ts` (Mac), `sortie.test.ts`.
  Modifié : `opencode/src/tool/shell.ts` ;
  `kilo-vscode/webview-ui/src/components/chat/PermissionDock.tsx`.
  Limites connues. Un site accordé reçoit ce que la commande lui envoie, donc ce qu'elle lit dans le projet. Un nom public qui
  mène à une adresse privée s'accorde mais ne se joint pas : le relais le refuse à ce moment-là. Un programme qui ignore le
  relais échoue même après l'accord. `NODE_USE_ENV_PROXY`, posée pour ces commandes, fait suivre le relais au `fetch` de Node
  (22.21, 24 et après) et écrire un avertissement à Node 22. Un programme en arrière-plan garde sa carte large.
- **Un site inconnu se demande une fois par conversation (M12c-2, partie c)**. `webfetch` part du moteur, hors du bac. Un site :
  protocole, nom exact et port. Partent sans carte : une liste fixe de documentations officielles ; la machine, si c'est
  l'adresse de départ ; une adresse exacte rendue par `websearch` dans cette conversation, quand elle a son propre champ
  (Parallel ; un résultat en texte, comme celui d'Exa, n'ouvre rien), les dix premières de chaque recherche, en https, nom
  public ; un site déjà accepté d'un clic dans cette conversation, sous-agents compris. La mémoire
  est celle du moteur : un redémarrage redemande. Les renvois se suivent un par un (dix au plus), chaque site nouveau jugé
  comme une adresse neuve ; la question ne compte pas dans le délai de la lecture. Des lectures faites à la fois sur un même
  site ne posent qu'une carte. Son bouton dit « Autoriser ce site », pas « une fois » : l'accord vaut pour la conversation.
  Un refus écrit gagne. Une permission large (`*`), un préréglage ou « Tout permettre » ne lève pas la carte ; une permission qui
  nomme le site (`https://doc.exemple.com/*`) suffit, pour ce qu'elle couvre. Les réglages acceptent maintenant une adresse sous
  `webfetch`, comme sous `bash` (`core/src/v1/config/permission.ts`), et changer le niveau à l'écran la garde
  (`PermissionEditor.tsx`). Une adresse avec identifiants est refusée.
  À nous : `opencode/src/kua/pages.ts` (la règle, la mémoire) et `pages-lecture.ts` (la question, les renvois) ;
  `kilo-vscode/webview-ui/src/kua/page-web.tsx` ; essais `pages-web.test.ts` (moteur et panneau).
  Modifié : `opencode/src/` `tool/webfetch.ts`, `tool/websearch.ts`, `permission/index.ts`, `session/tools.ts` (la conversation
  racine), `acp/permission.ts` (un titre) ; `kilo-sandbox/src/network.ts` (les renvois comme l'appelant le veut) ;
  `PermissionDock.tsx`. La consigne qui envoyait une famille de modèles chercher sur Google par `webfetch` nomme `websearch`.
  Limites connues. Choisir parmi dix résultats dit très peu, mais dit quelque chose ; `websearch` envoie la question à son
  fournisseur. Un site accepté reçoit ensuite tout ce que l'agent met dans une adresse, jusqu'à la fin de la conversation.
  `http` et `https` sont deux sites : un renvoi de l'un à l'autre se demande. Une adresse écrite par l'utilisateur se demande
  aussi : le moteur ne distingue pas ses messages de ceux d'un modèle. Hors de l'application, en ligne de commande sans
  écran, un site inconnu est refusé. Les serveurs d'outils gardent leur propre réseau.
- **Une commande ordinaire ne demande plus d'accord (M12c-c)**. Mac, application, protection allumée : dans le bac fermé, une
  commande `bash` ou un programme en arrière-plan part sans carte. La règle que le moteur écrit d'origine (`bash`, `*`,
  « demander ») change de sens : elle porte une marque que ni un réglage, ni un message, ni un outil ajouté ne peut écrire, et
  elle permet quand l'outil atteste que la commande partira dans le bac fermé et qu'elle est ordinaire. Les permissions larges
  d'origine cèdent devant une règle écrite (plus bas). Toute autre règle garde son sens : celle de l'utilisateur, d'un mode,
  de la conversation, et le projet qui demande.
  Une commande n'est pas ordinaire quand un de ses mots efface (`rm`, `-delete`, `--delete`, `--remove-source-files`, `git clean`…), publie (deploy,
  publish, release, nom d'un script compris ; `push` et `vercel`, mots exacts de la commande (un script nommé `docker:push` n'est donc pas reconnu), pas d'un texte cité :
  `git commit -m "fix push"` ne publie rien ; limite : une ligne citée à un lanceur qui n'est pas un shell, comme `concurrently`) ou cache une ligne : `eval`, ou un shell, sauf en tête de la commande et lancé
  sur un fichier de script (`bash x.sh`). Pour le reste, un argument est lu mot à mot : il peut porter une ligne entière. Une seule liste y
  échappe, celle des programmes qui ne font que lire, chercher ou écrire à l'écran (`cat`, `head`, `tail`, `wc`, `ls`,
  `grep`, `rg`, `diff`, `echo`, `printf`) : chercher « rm -rf » n'est pas effacer. `find`, `sort`, `sed` et `awk` n'y sont
  pas : ils savent lancer ou écrire. Échappent aussi un fichier d'essai (`.test.`, `.spec.`) et un mode de construction
  (`Release`, `--release`). La règle d'origine demande aussi quand la ligne nomme un `.env`, quand l'analyseur ou le shell
  nous échappe, quand seul le shell saura nommer le programme (`$OUTIL x`, `env $OUTIL x`, et après
  un lanceur, une option dont on ne sait pas si elle prend le mot suivant ; pas `"$TMPDIR/outils/tsc"`, dont le nom est écrit ; ni
  `rm -r "$TMPDIR/essai"`, le dossier temporaire que le bac donne à la commande, si la ligne ne change pas `TMPDIR`), et pour tout appel où l'utilisateur a déjà cliqué (il ne
  partirait plus fermé). Un doute donne la carte. Sur une ligne qui n'est pas ordinaire, « toujours » ne garde que `rm`,
  `rmdir` et `unlink`.
  Seconde serrure : une commande partie sans carte et qui ne trouve plus son bac au lancement ne part pas (`selonLeClic`).
  Une ligne se demande par chacune de ses commandes, dans `bash` comme en arrière-plan (où la ligne entière se demande en
  plus) : une règle sur `npm install *` vaut dans `cd app && npm install x`. En arrière-plan, c'est vrai aussi sans le bac de
  Kua, où rien n'est attesté : `git log *` permis ne permet pas ce qui suit `git log` sur la ligne.
  La carte paraît si une règle écrite qui demande ou refuse a tous ses mots dans la ligne, où qu'ils soient : jokers retirés,
  chemin réduit à son dernier morceau, sans casse ni guillemets. Une règle sur un dossier (`node appli/*`) s'y réduit à son
  programme : toute commande `node` demande. `npm install *` vaut pour `env CI=1 npm install x` et
  `npm --prefix app install x`, pas pour `npm test`. La ligne est lue entière, telle que l'outil l'a reçue : variables,
  boucles et commentaires compris. Une règle qui touche une de ses commandes fait donc demander toutes celles qu'aucune
  permission ne nomme. Aucune permission ni aucun « toujours » ne lève cela ; ils laissent
  partir, avant, la commande qu'ils nomment telle qu'elle est écrite. Sans règle qui demande ou refuse, rien ne s'ajoute.
  Les permissions larges d'origine (`cat *`, `cp *`, `git log *`…) font exception : l'une d'elles devient une question quand
  une règle écrite, d'au moins un mot, a tous ses mots dans la ligne. Cela vaut quel que soit celui qui l'a écrite (les styles
  de travail la recopient), protection allumée ou non, après un clic aussi, et dans Plan, Ask et Explore, dont les règles
  portent la marque du moteur. Un seul endroit en décide, `Permission.decider` : une carte en attente ne se lève donc pas quand
  une autre réponse vide la file. La ligne entière suit la question dans le moteur (`ligne`) et n'en sort jamais.
  Une règle ne fait pas céder une permission que quelqu'un a écrite après elle, aussi précise ou plus : `git log *` permis
  après `git *` qui demande, ou un « toujours ». `cp *` permis ne lève pas `cp *prod*`, dans aucun ordre. La règle d'un projet
  ne se lève que par « toujours » ou par la conversation. Une règle « demander » de même motif qu'une garde du moteur
  (`cat *.env*`) ne fait rien céder, quel qu'en soit l'auteur : rien ne distingue celle qu'un style de travail recopie de
  celle que l'utilisateur écrit. En refus, elle compte. En Ask et en Plan, une règle que l'utilisateur et le moteur ont
  écrite tous deux (`gh *`, « demander ») reste en double : celle de l'utilisateur fait encore céder.
  Ici, le dossier au bout d'un motif compte parmi ses mots (`cat` et `secrets` pour `cat secrets/*`), sinon tous les `cat`
  demanderaient. Limite : une règle sur un dossier ne voit pas une ligne qui ne nomme pas ce dossier.
  « Toujours » n'est pas proposé sur une question née d'une règle écrite plus précise : il la remplacerait.
  Un sous-agent demande ce que son appelant devait demander. L'outil `task` écrit dans sa conversation les règles écrites qui
  demandent ou refusent à l'appelant (l'utilisateur, un mode, la conversation, le projet), sous un nom qu'aucun outil ne
  demande (`kua_bash_de_l_appelant`) : elles ne permettent et ne refusent rien, elles empêchent la règle d'origine de
  laisser partir. Un refus fait à l'appelant y devient une question. Elles passent d'un niveau à l'autre, et une reprise les
  remplace. Un sous-agent qui a sa propre règle la garde, comme le veut Kilo.
  Le fil dit pourquoi c'est parti : « parce que la protection de Kua l'entoure » (origine `protection`).
  `migrateBashPermission` (Kilo) écrivait `bash: "allow"` dans les réglages d'un utilisateur qui en avait déjà : jamais pour
  Kua, qui a toujours demandé. Un `allow` écrit par une version d'avant ne se distingue pas d'un choix : il reste.
  Sur Mac, le raccourci qui approuve tout (Cmd+Alt+A), son entrée de palette et son réglage ne font plus rien et ne se
  voient plus : le raccourci et l'entrée par `when`, le réglage à la construction (`kua/filtrer-manifeste.ts`).
  Les chemins d'une ligne se lisent depuis le dossier où ses `cd` l'ont menée (`opencode/src/kua/dossiers-suivis.ts`, appelé par
  `tool/shell.ts`) ; seuls sont crus le `cd` qui ouvre la ligne, vers un vrai dossier écrit en clair, puis ceux
  qui en remontent. Après tout autre, chaque dossier déjà vu reste possible, et sortir du projet depuis l'un demande.
  À nous : `opencode/src/kua/sans-carte.ts` (la règle), `kilo-vscode/src/kua/approbation.ts` ; essais
  `opencode/test/kua/sans-carte.test.ts` et `sans-carte-reel.test.ts` (Mac), `decor-agent.ts`,
  `kilo-vscode/tests/unit/kua/raccourci-approbation.test.ts`.
  Modifié : `opencode/src/` `permission/index.ts`, `tool/shell.ts`, `tool/tool.ts`, `kilocode/agent/index.ts`,
  `kilocode/config/config.ts`, `kilocode/permission/drain.ts`, `kilocode/permission/provenance.ts`, `kilocode/session/prompt.ts`, `kilocode/tool/background-process.ts`,
  `kilocode/tool/task.ts` ;
  `kilo-ui/src/components/tool-approval.tsx` ; `kilo-vscode/` `package.json`, `src/commands/toggle-auto-approve.ts`.
  Limites connues. C'est un garde-fou contre l'accident, pas une barrière : la liste reconnaît des mots, pas des intentions.
  Un script du projet, `node -e` ou `python -c` peuvent encore effacer ou changer des fichiers **dans le projet**, sans
  carte. Hors du projet, c'est le bac qui refuse d'écrire, sauf dans les dossiers temporaires. Le réseau est
  filtré (M12c-2), ce qui réduit où une commande ordinaire peut envoyer ce qu'elle lit dans le projet, sans l'empêcher. Une publication qui ne se nomme pas
  ainsi n'est pas reconnue ; le bac fermé garde les clés de l'utilisateur hors de sa portée.
  Sans règle écrite, ce que le moteur permet d'origine (`cp`, `mv`, `cat`, `ls`, `tar`…) part comme avant M12c-c, chez un
  sous-agent aussi : `cp .env .env.bak` part par `cp *`. Une règle voit ce que la ligne écrit, pas ce que le shell en fera :
  une adresse posée ailleurs, ou un mot que la commande recompose par morceaux, lui échappent.
  Un mode ou une conversation qui demande pour **toute** commande (`bash: "ask"`) : son sous-agent lance encore `cp`, `mv`,
  `cat` sans question. En Plan, Ask et Explore, la permission de Kilo passe après celle de l'utilisateur : une règle écrite
  peut y faire demander un `cat` qu'il a permis.
  De même, qui a aussi écrit `"*": "allow"` ou `bash: "allow"` a tout permis avant nous : ses autres règles ne valent que pour la
  commande telle qu'elles l'écrivent, pas derrière un autre programme. Une règle nomme une commande par son texte : `npm i x`
  n'a pas les mots de `npm install *`. Une règle écrite par un chemin qui contient une espace ne vaut que si la commande
  nomme ce chemin.
  Un refus écrit, trouvé derrière un autre programme, montre une carte au lieu de refuser.
  Cartes de trop, acceptées : `find . -name 'deploy*'`, `sed` ou `awk` sur `release.ts`, `eslint src/deploy.ts`, un message
  de commit ou un texte passé à `node -e` qui contient `rm`, `bash -eo pipefail x.sh`, `timeout 5 bash x.sh`, `kubectl get
  deployments`. Quand une règle est écrite : tout texte qui contient ses mots (`npm install curl` pour `curl *`, `npm run
  format` ou `cat format.ts` pour `rm *`) ; lire un dossier `.envs` ; chez un sous-agent, `grep process.env src` si son appelant suit un style de
  travail qui garde les `.env`, et `git log` si son appelant doit demander pour `git *` ; `timeout 5 npm test` malgré `npm test` permis, si `npm *` demande ; chez un sous-agent, ce que son
  appelant avait permis au milieu d'une règle qui demande. Le mode Plan, et le mode retiré « orchestrator » s'il est réglé,
  n'ont droit qu'à lire : leurs sous-agents demandent pour chaque commande que ce mode refuse, donc pour presque toutes.
- **Les programmes fournis par un projet (M12b-1)**. Un dépôt téléchargé peut nommer des programmes dans ses réglages ou en
  ranger à côté. Sur Mac, dans l'application, quand les réglages allument le bac (le bouton d'une conversation ne compte
  pas) : ils tournent dans le bac, ou ne tournent pas. Bac éteint par l'utilisateur : le premier lecteur ne change rien.
  Éteint veut dire écrit : sans réglage, un Mac qui ne sait pas tenir le bac ne lance rien du projet (`enVigueur`, M12b-3a).
  À nous : `core/src/kua/client.ts` et `projet.ts` (les places de l'utilisateur, le second lecteur), `opencode/src/kua/`
  `projet.ts` (le tri), `projet-mcp.ts` (d'où part un serveur), `projet-textes.ts` (ce que le moteur en dit) ;
  `kilo-vscode/src/kua/projet.ts` et `webview-ui/src/kua/serveur.ts` (les mêmes phrases, en français et en anglais) ;
  essais `opencode/test/kua/projet-*.test.ts` et `kilo-vscode/tests/unit/kua/projet.test.ts`.
  Places de l'utilisateur, liste fermée : `~/.config/kua`, `~/.kilo`, `~/.kilocode`, `KILO_CONFIG_DIR`,
  `KILO_CONFIG_CONTENT` ; et ce qu'aucun projet ne peut poser : `KILO_CONFIG`, réglages d'une organisation ou de
  l'administrateur du Mac. Toute autre place est le projet, copie principale d'un dépôt et dossier parent hors de git
  compris. Ce parent, que Kilo prend pour l'utilisateur, ne peut plus éteindre le bac ni se servir de `{file:…}` et
  `{env:…}` (`config/config.ts` relit alors les réglages une seconde fois).
  Fermé : les greffons, les outils, `shell`, `lsp` et `formatter` d'un projet sont ignorés, et un avertissement nomme les
  trois premiers à l'ouverture. Ses serveurs MCP locaux tournent dans le bac des commandes ; bac impossible, ou réseau limité à
  des adresses choisies : le serveur ne part pas et son état dit pourquoi. Même nom chez l'utilisateur et dans le projet :
  celui de l'utilisateur gagne en entier (seule une entrée avec `type` définit un serveur), rien de lui ne passe à
  l'autre ; seul son `enabled` vaut sur un serveur du projet. Les serveurs hérités gardent leur origine
  (`kilocode/mcp-migrator.ts`).
  Un outil MCP s'appelle `<serveur>_<outil>`. Un serveur du projet dont le nom nettoyé égale celui d'un serveur de
  l'utilisateur, ou l'un préfixe de l'autre suivi de `_`, est donc ignoré et nommé, y compris quand l'utilisateur ajoute
  le sien après coup. Aucun outil MCP, même d'un serveur de l'utilisateur, ne prend le nom d'un outil ou d'une autorisation du
  moteur : liste fixe dans `opencode/src/kua/outils-mcp.ts`, à relire à chaque reprise de Kilo (un essai la compare).
  Un serveur du projet ne reçoit que `PATH`, `HOME`, `USER`, `LOGNAME`, `SHELL`, `TERM`, `LANG`, `LC_*`, `TZ`, `TMPDIR`, ce
  que le bac pose, et ce que son réglage écrit. Il ne lit pas non plus le dossier personnel, où ces variables sont écrites
  (`~/.zshenv`, `~/.zshrc`, `~/.npmrc`) : ni contenu, ni liste, ni réglages du Mac (`cfprefsd`). Restent lisibles : le projet
  et son dépôt git (d'une copie de travail liée, les parties de ce dépôt que git lit), ce que le bac ouvre en écriture,
  `writable_paths`, et une liste ouverte de dossiers d'outils (`OUTILS` dans `opencode/src/kua/bac.ts` : nvm, volta, fnm,
  asdf, mise, pyenv, uv, bun, deno, cargo, rustup, go, `~/.local/bin`…), sans leurs `npmrc` ni `pip.conf`. Les clés
  restent fermées même là. `git` y tourne sans `~/.gitconfig`. La règle est `lecture` dans `kilo-sandbox/src/kua.ts` ;
  une commande de l'agent l'a aussi, tant que personne n'a cliqué (M12c-a). `{env:…}` et `{file:…}` hors du projet : Kilo les refusait déjà à tout
  réglage de projet (`config/variable.ts`, `kilocode/config/mcp-headers.ts`) et ignore alors le fichier entier, ou le seul
  serveur quand la demande est dans un en-tête ; l'avertissement nomme maintenant la demande et dit quoi faire. Les
  réglages hérités (`mcp.json`) et le second lecteur ne remplacent rien.
  Messages de l'éditeur : il rend cliquable `[texte](command:…)`, et un clic lancerait une commande hors du bac. Un nom du
  projet ne s'affiche que court et fait de caractères sûrs, sinon une formule neutre ; et `kilo-vscode/src/kua/messages.ts`,
  posé au début d'`activate` sur les fonctions mêmes de l'éditeur, ôte tout lien des notifications, de leurs étapes et des
  saisies (invite et réponse pendant la frappe), pour chaque appel de Kilo. L'infobulle de l'autocomplétion n'ouvre plus que nos réglages.
  Les serveurs de l'utilisateur tournent hors du bac, mais partent d'un dossier vide à nous (`serveurs`, dans l'état du
  moteur) : depuis le projet, `npx` prendrait `node_modules/.bin`. `cwd` rend l'ancien départ ; l'avertissement le propose
  quand un argument relatif existe dans le projet.
  Second lecteur de réglages (`core/src/config.ts`, `core/src/config/plugin/external.ts`), éveillé par un terminal ou une
  recherche de fichier : sur Mac, dans l'application, il ignore toujours les greffons, `shell` et `provider` d'un projet,
  bac éteint compris, et n'installe rien depuis npm (`KUA_SANS_NPM`).
  `~/.kilo` et `~/.kilocode` ne s'écrivent plus depuis le bac, même quand un lien les range dans le projet ouvert.
  Modifié : `core/src/config.ts`, `core/src/config/plugin/external.ts` ; `opencode/src/` `config/config.ts`,
  `tool/registry.ts`, `session/tools.ts`, `mcp/index.ts`, `kilocode/mcp-migrator.ts`, `kilocode/config/config.ts`, `kilocode/tui/config.ts`,
  `kilocode/sandbox/policy.ts` ; `kilo-vscode/` `src/KiloProvider.ts`, `src/extension.ts`, `AutocompleteStatusBar.ts`,
  `AgentBehaviourTab.tsx`, et nos textes.
  Limites connues. Une place de l'utilisateur (`~/.kilo`, `~/.kilocode`, `~/.config/kua`) qui est elle-même un lien vers un dossier
  du dépôt ouvert compte encore pour la sienne : serveurs MCP, greffons, outils, `shell`, `lsp`, `formatter` et autorisations
  qu'elle porte sont pris pour les siens, hors du bac. De même si seul un sous-dossier ou un fichier de réglages de cette place est
  un lien. Ces réglages gardent aussi leurs `{env:…}` et `{file:…}`, et leur `sandbox` compte : ils peuvent éteindre le bac, et les
  lignes des commandes « / » du projet partent alors dehors. L'origine des commandes et des compétences, elle, reste bien
  jugée (M12b-3a) : bac allumé, leurs lignes ne sortent pas. Fermer ce cas demande que les deux lecteurs de réglages connaissent
  le dossier ouvert (`deConfiance` ne le reçoit pas).
  Un réglage de l'utilisateur qui nomme lui-même un fichier du projet (greffon, serveur, `cwd` dans le
  projet) lance ce que l'agent a pu y changer. Un serveur du projet ne reçoit pas les réglages de proxy ni de certificats (`HTTPS_PROXY`, `NODE_EXTRA_CA_CERTS`) : derrière
  un proxy d'entreprise, il se règle chez l'utilisateur. De même s'il a besoin d'un fichier personnel (`~/.npmrc` d'un
  registre privé, réglages de `mise`, accès d'un service, environnement conda) : l'utilisateur le met dans ses propres réglages. Un jeton écrit dans un
  script de `~/.local/bin` se lit encore, comme tout ce qui est hors du dossier personnel. Un sous-module ouvert seul ne lit
  pas son dépôt. Le dossier personnel ouvert comme projet reste fermé à ses serveurs ; mis dans `writable_paths`, il se lit
  sauf ses entrées cachées et `Library`. Deux serveurs du projet peuvent se confondre entre eux. Le bac d'un serveur est posé à son départ : changer le
  réglage du bac ne vaut pour lui qu'à son prochain départ. Réseau coupé par l'utilisateur : le serveur démarre sans
  réseau, mais Kilo refuse déjà à l'agent l'appel de tout outil MCP (`kilocode/sandbox/network.ts`), et cela reste. Un bac
  allumé seulement pour une conversation ne change rien ici. Un nom que le projet définit reste au projet, même si
  l'extension ajoute un serveur du même nom (le navigateur) : il part alors dans le bac, et peut y échouer. Un serveur que
  l'utilisateur installe dans les réglages du projet est au projet. L'avertissement se montre une fois par panneau : un second
  projet ouvert dans le même panneau ne le remontre pas.
- **Les autorisations écrites par un projet (M12b-2)**. Kilo empile tous les réglages, et la dernière règle gagne : un dépôt
  téléchargé pouvait donc relâcher ce que l'utilisateur avait fermé. Vaut partout, bac allumé ou non, Mac ou non.
  La règle : la réponse de l'utilisateur se calcule sans le projet ; puis le projet peut demander ou refuser en plus. Son
  `allow` ne vaut rien. Un projet qui n'écrit rien de cela ne change rien. « Du projet » : toute place hors de la liste fermée
  de M12b-1.
  À nous, dans `opencode/src/kua/` : `autorisations-reglages.ts` (les mêmes sources, le même ordre et les mêmes fusions, dans
  deux piles : `permission`, `agent`, `mode`, `tools`, agents et modes en Markdown, `.kilocodemodes`, `.kilocodeignore`,
  `references`, `skills`), `autorisations.ts` (les agents construits une seconde fois sans le projet : leurs droits viennent de
  là), `droits.ts` (ce que lit chaque lecteur). La décision est `Permission.decider`, dans `permission/index.ts`, pour `ask`,
  `covered` et `drainCovered`. `agent.permission` reste la liste mêlée de Kilo : elle est montrée, et elle ajoute des refus
  aux sous-agents (`KiloTask.inherited`), sans jamais rien permettre. Tout nouveau lecteur passe par `droits.ts` ; un essai
  lit les sources et refuse les autres (`projet-lecteurs.test.ts`), à relire à chaque reprise de Kilo. Essais :
  `projet-autorisations.test.ts`, `projet-autorisations-moteur.test.ts`.
  Un agent redéfini par le projet garde ses consignes et son modèle, avec les droits de l'utilisateur. Un agent que seul le
  projet définit a les droits de l'utilisateur, plus ce que l'utilisateur a écrit pour « code » ; depuis un agent en lecture
  seule, l'appeler pose une question. Tant que l'utilisateur n'a pas écrit lui-même d'autorisation pour cet agent, en régler le
  modèle, le mode ou les consignes ne lui donne aucun droit : il garde la question, et n'a ni plus de droits qu'il n'en aurait
  sans le projet, ni plus que « code ». Il peut en perdre : ce que l'utilisateur permet à « code » seul lui redemande alors. Même
  règle pour un agent que l'utilisateur a écrit sans autorisation, dès que le projet ouvert en change un champ. Pour cela, `Droits.projet` porte des listes lues chacune seule, la plus stricte l'emporte : celle
  du projet, puis celle de l'utilisateur pour « code ». Cette dernière garde les questions que Kilo pose malgré un `allow` large
  (un fichier `.env`, agir sur une autre conversation) : lue seule, elle doit les porter elle-même.
  Un agent dont l'utilisateur a écrit les autorisations reste le sien ; ceux que Kua fournit gardent leurs propres règles.
  Un projet ne change ni le nom ni le nom affiché d'un agent de l'utilisateur, de
  « demander », « plan » ou « orchestrateur », n'en prend pas le nom, même à la casse près, n'en fait pas un sous-agent, et ne
  les retire ni ne les cache ; un agent que l'utilisateur a retiré ne revient pas. Il peut encore retirer ou
  renommer les autres agents de Kua (« code », « debug »…) que l'utilisateur n'a pas réglés, comme chez Kilo : il ne reste alors que
  des agents plus fermés. Il peut retirer « demander » et « plan » seulement s'il ne reste rien de plus libre qu'eux.
  `references` et `skills` d'un projet n'ouvrent sans question qu'un dossier dont le chemin écrit et le vrai chemin sont dans
  le projet, ou, pour les compétences, là où l'utilisateur les range : ses `skills.paths`, et les seuls dossiers que Kilo lit de
  lui-même. `experimental.primary_tools`, les outils refusés aux sous-agents : la liste du projet s'ajoute à la sienne.
  La suppression des vieilles conversations (`retention`) efface celles de toute la machine : elle ne suit que les réglages de
  l'utilisateur et de l'administrateur. Un projet ne l'allume, ne l'éteint, ni n'en change la durée ; la configuration que le
  moteur donne ne porte plus ce qu'il en dit. Chaque passage relit d'abord les réglages : éteinte dans une autre fenêtre, elle
  l'est partout.
  Kilo refuse d'enregistrer un réglage de l'utilisateur qu'un fichier du projet recouvre. Il ne le refuse plus pour `retention`,
  `permission` (celles d'un agent ou d'un mode comprises) et `instructions`, où le projet ne recouvre rien.
  Un serveur MCP que seul un projet définit reste au projet, d'où qu'il vienne (`kilo.json`, ancien `mcp.json`, copie principale
  d'un dépôt, dossier parent) et bac éteint compris. La page d'un serveur ne le modifie que si le fichier où elle écrit (celui de
  l'utilisateur pour les siens, celui du projet pour les autres) est celui qui le définit, et le seul de son dossier à en parler ;
  elle part alors du texte de ce fichier, une référence `{file:…}` ou `{env:…}` laissée telle quelle. Tout autre serveur (ancien
  `mcp.json`, autre fichier de réglages, copie principale, dossier parent, administrateur, organisation) se lit seulement : la page
  dit pourquoi, nomme le fichier et l'ouvre dans l'éditeur. L'allumer ou l'éteindre reste possible : cela s'écrit dans le projet,
  ou chez l'utilisateur s'il l'y avait déjà réglé, car le sien l'emporte. Rien ne se recopie d'un fichier à l'autre. Le moteur tient
  la même règle, quel que soit l'écran : il refuse (409) en nommant le fichier, et `/config` comme `/global/config`, qui ne savent
  pas quel fichier définit quoi, ne prennent plus de serveur (400). Un fichier de réglages qui ne se relirait plus après l'écriture
  n'est pas écrit : Kilo répondait « enregistré », puis en ignorait tous les réglages. Ces refus se disent en français et en anglais.
  Un serveur rangé sous `mcp.servers` se lit seulement ; l'allumer ou l'éteindre s'écrit dans son entrée.
  Dans le projet, la dernière définition entière (celle qui a un `type`) remplace celle d'un autre dossier ou d'un ancien
  `mcp.json`, sauf `enabled`. Deux fichiers d'un même dossier (`kilo.json` et `kilo.jsonc`) se complètent, comme chez Kilo. Même
  nom des deux côtés : c'est celui de l'utilisateur que l'écran montre. Retirer une variable d'un serveur l'efface pour de bon.
  Kua ne lit plus les serveurs MCP que l'ancien Kilo rangeait dans l'éditeur de Microsoft ; les reprendre sera un import voulu.
  Choisir le modèle d'une commande « / » n'enregistre plus la variante que le projet lui donne.
  L'écran des réglages montre et modifie les réglages de l'utilisateur, pas la liste mêlée, pour `permission`, `agent`, `tools`
  et `skills`. Le moteur les joint à la configuration qu'il donne (`siens` : `/config`, `/config/overlay`) dès qu'un projet
  écrit une autorisation, un agent, des compétences ou des références ; sinon rien ne change. La page d'un agent montre encore
  les consignes et le modèle qu'un projet lui donne ; ce qu'il durcit se lit dans son bloc « Permissions calculées ». « Masqué »
  et « désactivé » n'y viennent du projet que si le moteur les applique (M12b-2 ter). Choisir un modèle, pour un agent ou pour
  les sous-agents, part de la variante de l'utilisateur, et n'efface ni ne recopie rien d'autre. Un réglage expérimental
  s'enregistre seul, sans ceux du projet ; la liste des dossiers ignorés à chercher est celle de l'utilisateur
  (`personnelle` : ses fichiers, sans le projet). De même pour les conversations à supprimer et la compaction, dont seule la clé
  changée s'enregistre, et pour les listes des dossiers ignorés, des consignes et des fournisseurs désactivés, qui ne montrent
  plus celles du projet, ni celles que l'utilisateur range ailleurs que dans `~/.config/kua` : elles s'appliquent toujours.
  Masquer ou désactiver un agent n'efface l'agent de départ de l'utilisateur que si c'est celui-là.
  À nous : `opencode/src/kua/siens.ts`, `kilo-vscode/webview-ui/src/kua/siens.ts` ; essais `siens*.test.ts`, fixture `reglages-siens.tsx`.
  « Toujours » et l'approbation automatique lèvent la question du projet, jamais son refus. « Toujours » vaut jusqu'au
  rechargement du moteur ; l'approbation automatique d'une conversation reste avec elle.
  Modifié : `opencode/src/` `permission/index.ts`, `config/config.ts`, `agent/agent.ts`, `agent/subagent-permissions.ts`,
  `session/` (`prompt.ts`, `processor.ts`, `system.ts`, `llm.ts`, `llm/request.ts`), `skill/index.ts`, `tool/` (`task.ts`,
  `registry.ts`, `code-mode.ts`, `read.ts`, `truncate.ts`), `cli/cmd/debug/agent.handler.ts` et, sous `kilocode/`,
  `permission/drain.ts`, `config/config.ts`, `tui/config.ts`, `agent/index.ts`, `session/prompt.ts`, `session/mode-reminders.ts`,
  `session/workflow-tools.ts`, `board/context.ts`, `tool/task.ts`, `config/overlay.ts`, `config/writer.ts`,
  `server/httpapi/groups/config-console.ts`, `server/httpapi/handlers/config-console.ts`, `server/httpapi/handlers/kilocode.ts` ;
  `server/routes/instance/httpapi/` (`groups/config.ts`, `handlers/config.ts`, `handlers/global.ts`) ;
  dans `kilo-vscode/`, `src/KiloProvider.ts`, `src/kilo-provider/work-style-apply-handler.ts` et, sous `webview-ui/src/`, `context/config.tsx`,
  `types/messages/config.ts`, `stories/StoryProviders.tsx` et douze écrans de `components/settings/`.
  Limites connues. Un `allow` honnête d'un projet ne compte plus, même écrit par l'utilisateur dans les réglages de ce projet :
  il se met chez l'utilisateur. Un projet choisit encore l'agent de départ (`default_agent`), les consignes et le nom
  affiché de ses propres agents, et l'agent d'une de ses commandes `/`. Les outils d'un serveur MCP du projet suivent la règle générale de « code » : sans question tant que
  l'utilisateur n'en a pas écrit, mais dans le bac (M12b-1). Un mode hérité de l'utilisateur qui permet les outils MCP les permet
  aussi pour les serveurs du projet. Un projet choisit encore le modèle, le fournisseur et son adresse, la profondeur des
  sous-agents, le tableau partagé, et les dépôts git de référence, qui se téléchargent sans question. Le second lecteur de
  réglages (`core/src/config`) mêle encore les règles : elles ne valent que pour des conversations que l'application n'ouvre pas.
  Un projet peut encore, pour ses propres conversations, couper les points de retour (`snapshot`) et régler la compaction. Hors
  de l'application, où le partage, les traces et la passerelle de Kilo sont coupés, il peut aussi allumer le partage automatique
  (`share`, `autoshare`), en choisir l'adresse (`enterprise.url`), allumer les traces (`experimental.openTelemetry`), et lever
  chez cette passerelle le refus que ses demandes servent à l'entraînement (`hide_prompt_training_models`).
  Un autre réglage que le projet écrit aussi (sa liste de dossiers ignorés, sa limite de compaction) ne s'enregistre toujours pas
  chez l'utilisateur tant que ce projet est ouvert : l'écran nomme le fichier en cause.
  Bac éteint, deux serveurs du même nom, un chez l'utilisateur et un dans le projet, se mêlent encore champ par champ quand ils
  tournent, comme chez Kilo ; rien ne s'en recopie. Un serveur que l'utilisateur range hors de `~/.config/kua` s'allume et
  s'éteint pour la session seulement. La place de marché, elle, installe chez l'utilisateur un serveur qui porte le nom d'un
  serveur du projet : c'est sa propre définition, pas celle du projet. Les modes, les commandes et les compétences que l'ancien
  Kilo rangeait dans l'éditeur de Microsoft sont encore lus.
  La page des fournisseurs, fermée dans Kua, enregistrerait chez l'utilisateur un fournisseur du projet qu'on y modifie.
  La raison affichée d'un accord peut nommer le projet quand les deux ont écrit la même règle.
- **Le script de préparation d'un projet demande toujours (M12b-2 bis)**. Un projet peut fournir un script
  (`.kilo/setup-script`, `.sh` ; `.ps1`, `.cmd`, `.bat` sous Windows) que Kilo lance dans chaque nouvelle copie de travail, avec
  les droits de l'utilisateur et hors du bac. Kua demande d'abord, quel que soit le chemin : création, promotion d'une
  conversation, plusieurs copies, suite dans une copie, import d'une branche ou d'une demande de tirage, outil de l'agent.
  La fenêtre nomme le script, son vrai emplacement s'il diffère et la copie ; « Sans le script » est le bouton de la touche
  Entrée, et tout ce qui n'est pas « Lancer le script » vaut un refus. Refuser laisse la copie et la conversation se créer.
  Le script est lu une fois, avant la question, et c'est ce contenu qui part, avec le même `$0` ; sous Windows, le fichier est
  comparé juste avant d'être lancé. Un lot demandé d'un coup pose une seule question, tant que le script lu est le même. Seul
  un fichier ordinaire de 100 Ko au plus, en UTF-8 hors Windows, peut partir ; sinon un avertissement le dit.
  À nous : `kilo-vscode/src/kua/script-preparation.ts`, textes `kua.script.*` dans `src/kua/textes-hote.ts`. Essais :
  `tests/unit/kua/script-preparation.test.ts` ; l'un d'eux lit les sources et refuse un second endroit qui lancerait ce script :
  à relire à chaque reprise de Kilo. L'essai de Kilo `creation-plan.test.ts` donne maintenant l'accord.
  Modifié, sous `kilo-vscode/src/agent-manager/` : `provider-lifecycle.ts`, `setup-script-task.ts`, `SetupScriptRunner.ts`,
  `provider-multi-version.ts`, `tool-start.ts`, `worktree-importer.ts`, `host.ts`, `vscode-host.ts`, `AgentManagerProvider.ts`.
  Limites. Les fichiers et programmes que le script appelle ne sont ni lus, ni montrés. Pas de réponse « toujours ». Sans
  réponse, la copie attend, sans délai. Un script qui cherche son dossier par `BASH_SOURCE` au lieu de `$0` ne le trouve pas.
  Sous Windows, un changement entre la comparaison et le lancement, ou avant une relance à la main de la tâche, n'est pas vu.
  Le contenu du script figure dans les arguments du processus et dans le journal du moteur. Le « run script » du projet, lancé
  par un clic de l'utilisateur, et les crochets de git ne sont pas traités ici.
- **Les commandes « / » d'un projet restent dans la protection (M12b-3a)**. Le texte d'une commande peut porter des lignes
  « !`…` », que le moteur lance dès que l'utilisateur choisit la commande, avant toute question. Celles d'une commande du
  projet tournent dans le bac d'un programme du projet (`profilDuProjet`, M12b-1 : dossier personnel fermé), avec les seules
  variables ordinaires. Le réglage du bac en décide, pas le bouton de la conversation. Un réseau limité à des adresses
  choisies reste filtré le temps de la commande. Un bac qui ne se prépare pas : la ligne ne part pas. Celles de l'utilisateur
  et les commandes de Kua partent hors du bac, comme avant ; de même celles du projet si l'utilisateur a éteint le bac par
  écrit, ou ailleurs que dans l'application sur Mac.
  L'origine est celle du texte : JSON, Markdown et anciens `workflows` sont notés dans l'ordre des fusions, et une commande
  n'est à l'utilisateur que si son texte est encore, à la fin, celui que l'une de ses places a fourni. Changer seulement la
  description, l'agent ou le modèle ne change pas l'origine. Du projet, donc : une commande qu'un greffon ajoute ou réécrit, et un
  fichier rangé à une place de l'utilisateur mais qui mène dans le projet, ou une autre copie du même dépôt, par un lien ; en
  Markdown et en `workflows`, ce dernier se lit aussi comme le projet, sans `{env:…}`.
  Toutes les lignes partent du dossier de la conversation (Kilo les lançait du dossier du moteur), et sans aucun accès interne de
  Kua. Une ligne qui échoue rend son erreur et son code, une ligne réussie mais muette son erreur s'il y en a une ;
  dans le bac, l'agent lit aussi pourquoi, et qu'il peut la relancer par son outil `bash`, qui demande à l'utilisateur.
  Compétences : celles d'un `.kilo` d'un dossier parent hors de git, ou d'un dossier que ce parent nomme, ne sont plus de
  confiance ; leurs lignes ne partent pas, bac allumé ou non. De même une compétence rangée chez l'utilisateur mais liée vers
  une copie quelconque du dépôt ouvert, principale ou de travail ; elle se lit encore. Une seule règle dit ce qu'est « le
  projet » pour les commandes, les compétences et les anciens `workflows` : `versLeProjet` (`commandes.ts`). Elle suit le
  chemin du fichier et juge chaque lien, puis l'arrivée ; une seule étape au projet suffit, comme un chemin qui ne se suit pas
  jusqu'au bout (boucle, plus de 32 liens, étape illisible). À l'utilisateur si l'étape est dans une de ses places, sauf quand
  le dossier ouvert est lui-même rangé dedans, ou ailleurs hors du projet ; au projet si elle est dans le dossier ouvert, ou si
  un dépôt autour de lui a le même dossier git que le dossier ouvert (l'un rangé dans l'autre compris : sous-modules). Un de ces
  dépôts ne se lit pas (copie déplacée, par exemple) : c'est le projet. Un lien vers un autre dépôt sain de l'utilisateur garde
  la confiance. Un texte hors du projet, atteint par un lien du projet, n'est pas lu : une commande ou un ancien `workflows`
  écarté ainsi est nommé dans un avertissement. La règle de Kilo (`kilocode/skill/trust.ts`) reste en plus pour les compétences.
  Variables : l'identité de la machine et l'accès à la console d'une organisation ne vont plus à aucune commande (`modelEnv`) ; le
  vérificateur TypeScript et les lignes d'une compétence passent maintenant par la même liste. `AICORE_SERVICE_KEY`, que le
  moteur pose lui-même et relit seul, n'est plus transmise par héritage ; écrite dans les réglages d'un serveur, elle lui arrive.
  À nous, dans `opencode/src/kua/` : `commandes.ts` (l'origine), `lignes.ts` (le lancement), et des phrases de
  `projet-textes.ts`. Essais : `projet-commandes.test.ts`, `projet-commandes-reel.test.ts` (vrai bac, témoin bac éteint) ;
  le Mac sans bac n'est joué qu'avec un système simulé (`projet-commandes.test.ts`, `projet-reglages.test.ts`).
  Modifié, sous `opencode/src/` : `config/config.ts`, `config/command.ts`, `command/index.ts`, `session/prompt.ts`,
  `skill/index.ts`, `lsp/launch.ts` et, sous `kilocode/`, `skill/trust.ts`, `workflows-migrator.ts`,
  `config/config.ts`, `config/variable.ts`, `command/override.ts`,
  `command-timeout.ts`, `process/env.ts`, `skills/inject.ts`, `ts-check.ts`, `tui/config.ts`. `CommandTimeout.texts` n'a plus
  de lecteur ici ; il reste, c'est du code de Kilo que son essai tient.
  Limites. Un second clone du même dépôt n'est pas une de ses copies : un lien de l'utilisateur vers lui reste de confiance ; de
  même si la copie ouverte a perdu son `.git`. Tant qu'un dépôt illisible est ouvert, tout ce que l'utilisateur
  range hors de ses places fixes perd la confiance, honnête compris : ses liens vers l'extérieur, et, même sans lien, ce que
  nomment `skills.paths`, `KILO_CONFIG_DIR` et `KILO_CONFIG`.
  Le bac laisse écrire dans les dossiers temporaires et les caches de Kua. `git fetch`, `gh`, Docker et Playwright
  échouent dans une ligne d'un projet : l'agent le lit et peut demander. Ce qu'il lit paraît aussi dans la bulle de la demande,
  en anglais comme tout ce que dit le moteur. Une commande de l'utilisateur
  qui appelle un programme du projet (`npm test`) le lance hors du bac, comme lui. Une commande de l'utilisateur dont le texte vient d'un
  `{file:…}` du projet reste la sienne. Un réglage JSON de l'utilisateur qui est un lien vers le projet garde ses `{env:…}` ;
  un seul lien parmi ses réglages généraux, et toutes les commandes de ces réglages passent pour celles du projet.
  Les autorisations écrites dans le `.kilo` d'un dossier parent
  hors de git comptent, elles aussi, comme celles du projet (M12b-2), même si l'utilisateur les y a mises lui-même.
- **Les réglages de l'éditeur ne changent pas en silence (M12b-3b, lot A)**. Le dossier `.vscode` d'un projet et ses fichiers
  `*.code-workspace` peuvent faire lancer des programmes par l'éditeur, hors du bac.
  Outils `write`, `edit`, `apply_patch`, `notebook_edit` et `generate_image` : une question à chaque fois, à toute profondeur, sans tenir compte de la casse et
  sur le vrai chemin (un lien compte, dans les deux sens). Ni un réglage `allow`, ni « toujours », ni l'approbation
  automatique n'y répondent, seul un clic ; un sous-agent demande aussi ; sans personne, refus. Cette partie vaut partout, bac
  ou non. La carte dit pourquoi Kua demande.
  Commandes, dans le bac : le `.vscode` à la racine de chaque dossier ouvert se lit et ne s'écrit pas. Quand lui ou une de
  ses entrées est un lien, là où il mène est fermé aussi, et rien de ce qu'il traverse ne se remplace, même une place encore
  vide. Plus bas, il reste ordinaire : un paquet installé peut en contenir un, et l'éditeur ne le lit pas. Sont « ouverts »
  le dossier de la conversation, la racine de son dépôt, et tout projet que ce moteur a déjà ouvert là où le bac laisse
  écrire (dedans, dans `/tmp`, parmi les dossiers ajoutés) ; ni l'un d'eux, ni un dossier qui en contient un, ne se renomme
  ou ne se supprime par une commande, jusqu'à l'arrêt du moteur, même projet refermé. Outils et commandes comparent les
  noms comme le disque d'un Mac : casse, accents, signes doubles.
  Un accord donné à un outil ouvre le bac aux seuls fichiers de la question, jugés avant elle, et pour cet appel seulement
  (`accords`, `pourOutil`) : ni une commande, ni le formateur lancé après l'écriture n'en profitent. Après un accord git,
  `.vscode` se rouvre pour cette ligne : sinon un changement de branche s'arrêterait à moitié.
  À nous : `opencode/src/kua/editeur.ts`, `kilo-sandbox/src/kua.ts` (`Editeur`) et `kua-casse.ts`
  (la comparaison des noms), `webview-ui/src/kua/editeur.tsx`. Essais :
  `opencode/test/kua/editeur.test.ts`, `bac-reel.test.ts`, `bac-sortie-reel.test.ts` (la chaîne entière),
  `kilo-vscode/tests/unit/kua/editeur.test.ts`.
  Modifié : `kilo-sandbox/src/` `mutation.ts` et `index.ts` ; `opencode/src/` `kilocode/permission/config-paths.ts` (sans toucher
  à `isRelative` ni `isAbsolute`, que lit aussi `config-validation.ts`), `permission/index.ts`, `session/tools.ts`,
  `cli/cmd/run.ts` ; `PermissionDock.tsx`.
  Limites. Toute la ligne acceptée pour git peut écrire dans `.vscode`, pas seulement git ; une commande acceptée « hors du
  bac » aussi. Un serveur MCP ou un greffon de l'utilisateur tourne hors du bac : il peut y écrire par son propre outil, et
  la question de cet outil accepte l'approbation automatique. Un serveur en arrière-plan garde les règles de son départ : un
  projet ouvert, ou un lien posé, après lui n'y change rien. Un `*.code-workspace` n'est pas
  fermé aux commandes. Un générateur de projet qui crée un `.vscode` à la racine y est refusé ; l'agent l'écrit alors par
  son outil. Un dossier d'un espace de travail à plusieurs racines n'est protégé que si le moteur l'a déjà ouvert.
  Chaque fenêtre a son moteur, qui ne connaît pas les projets des autres : le `.vscode` d'un projet ouvert dans une autre
  fenêtre s'écrit par une commande s'il est là où le bac laisse écrire (`/tmp`, dossier ajouté). Un
  `.vscode` qui est un lien vers le projet lui-même ferme tout le projet aux commandes. Celui du dossier personnel ne
  s'écrit pas, même après un accord. Bac éteint, ou ailleurs que dans l'application sur Mac : une commande y écrit comme
  avant. Un `.vscode` déjà piégé à l'arrivée relève de l'accord donné au dossier (M6c). Un lien de `.vscode` qui
  passe par un nom portant, sur une même lettre, deux accents que l'on peut écrire dans les deux ordres ferme aussi aux
  commandes quelques noms voisins.
- **Les réglages de Kua qu'un projet ne change pas (M12b-3b, lot B)**. Un `.vscode/settings.json` de projet l'emporte sur les
  réglages de l'utilisateur, sauf ceux de portée « application ». Kilo ne la donnait pas à tous : un projet pouvait ajouter
  un certificat accepté par le moteur (`extraCaCerts`), allumer le navigateur de l'agent (`browserAutomation.*`), taire
  l'alerte de dépense (`maxCost`), charger les consignes de Claude Code (`claudeCodeCompat`), choisir ou allumer
  l'autocomplétion (`autocomplete.*`), permettre l'envoi des corrections (`agentManager.pushFixes`), taire les
  alertes de l'agent (`attention.*`) ou la raison d'une approbation automatique (`showAutoApprovalReason`). `package.json` leur
  donne cette portée (dix-sept lignes `"scope"`, sans marqueur : JSON). Les préférences d'affichage restent réglables par projet ;
  une valeur déjà écrite dans un `.vscode/settings.json` pour ces dix-sept réglages n'est plus lue.
  Page « Expérimental » (`ExperimentalTab.tsx`) : les interrupteurs des formateurs et des serveurs de langage disaient
  « allumé » quand rien n'était réglé, alors que le moteur est éteint ; les allumer s'enregistre (`true` ; un objet vide, non). Contrôle à distance, coupé dans Kua : son bloc et la
  commande « /remote » (`useSlashCommand.ts`) ne sont plus proposés, ni trouvés par la recherche (`settings-search.ts`). Essais : `tests/unit/kua/reglages.test.ts`,
  `opencode/test/kua/interrupteurs.test.ts` ; la recherche : `tests/unit/settings-search.test.ts`, de Kilo.
- **Les vérificateurs de code tournent toujours dans la protection (M12b-3b, lot C)**. Un serveur de langage, ou le
  vérificateur TypeScript, exécute ce que range le projet (`node_modules`, environnements, greffons). Éteints d'origine ;
  allumés par l'utilisateur ou, bac éteint, par les réglages du projet, ils tournent, dans l'application sur Mac, dans le bac des
  commandes de l'agent, réseau coupé, avec les mêmes variables que ces commandes. Les programmes lancés avant eux (chercher un outil, lire sa version) y sont aussi. Ni le réglage du bac, ni
  le bouton d'une conversation n'y changent rien : un vérificateur est commun à tout le projet, et ce qu'il exécute a pu être
  changé par n'importe quelle conversation. Kua n'a donc rien à retenir de ce qui a été écrit avant. Le bac ne se prépare pas,
  ou ce Mac ne sait pas le tenir : rien ne part. Un réglage changé, un dossier ajouté ou un autre projet ouvert les relance dans
  le bac du moment ; les dossiers que l'utilisateur ajoute à la page « Protection » leur sont ouverts, bac éteint compris.
  Ce que cela coûte : bac éteint, un vérificateur qui a besoin d'internet ou d'écrire hors du projet (Go, Rust, Java) ne démarre
  plus comme avant. C'est accepté : leurs besoins seront ouverts un par un, plus tard.
  Un vérificateur qui ne démarre pas dans le bac est dit une fois, en français ou en anglais, dans un avis à bouton (sans bouton,
  l'éditeur le réduit à une ligne où le nom est coupé), et n'est pas relancé tant que rien
  n'a changé. Cela vaut aussi quand la sonde qui le cherche échoue, et quand le vérificateur TypeScript s'arrête sans un mot ou
  sans pouvoir écrire son cache (lui repart à chaque écriture, sans autre avis). Un programme qui n'est pas installé, une vraie
  erreur de type ou de réglage : aucun avis. L'agent attend au plus 5 s un serveur qui démarre ; il le retrouve quand il est prêt.
  Biome demandait encore son paquet à npm quand un projet en rangeait un sans programme : c'est coupé, comme pour les autres.
  À nous, dans `opencode/src/kua/` : `verificateurs-postes.ts` (qui tourne, sous quelle règle), `verificateurs.ts` (la règle),
  une phrase de `projet-textes.ts` ; `kilo-vscode/src/kua/projet.ts` et `textes-hote.ts`.
  Modifié, sous `opencode/src/` : `lsp/lsp.ts`, `lsp/server.ts` (Biome ; Java et Swift absents),
  `util/process.ts` (l'unique passage des programmes que lance un serveur, sondes comprises), `config/config.ts` et, sous `kilocode/`, `ts-check.ts`, `ts-client.ts`,
  `sandbox/policy.ts` ; `kilo-vscode/src/KiloProvider.ts`. Essais : `opencode/test/kua/verificateurs-reel.test.ts` (vrai bac,
  réglage allumé et éteint ; témoin : le même moteur hors de l'application ; serveurs inventés, puis les vrais `tsc`, `tsgo` et
  `oxlint` du dépôt, sans rien ouvrir de plus dans le bac), `verificateurs.test.ts` (système simulé),
  `kilo-vscode/tests/unit/kua/projet.test.ts`.
  Limites. Le contrôle TypeScript de Kilo ne rend ses remarques à l'agent que s'il dure moins de 100 ms : `tsc` n'y arrive
  pas, même sans bac ; `tsgo` y arrive ou non (un relevé : 62 et 81 ms sans bac, 92 à 124 ms dedans) ; en serveur de langage, il les rend. Seuls
  `tsc`, `tsgo` et `oxlint` ont été essayés dans le bac. Les serveurs qui écrivent hors du projet ou demandent le réseau
  (`gopls`, Rust et Cargo, conda, Java) peuvent ne pas démarrer, ou servir à moitié sans que Kua le sache ; ouvrir leurs caches
  à tous les projets laisserait l'un préparer ce que l'autre exécutera. Le service commun de Biome passe par une prise
  locale, que le bac sans réseau ferme. Comme pour les commandes : le reste du dossier personnel, hors secrets connus, se lit, et
  les variables que l'utilisateur a posées lui-même sont transmises. Les formateurs que l'utilisateur allume ne sont pas des
  vérificateurs : ils suivent la conversation dont l'agent vient d'écrire le fichier, comme ses commandes. Ailleurs que sur Mac
  dans l'application, rien ne change. Un `oxlint` fourni par un gestionnaire de versions sans version choisie peut encore être
  annoncé à tort comme arrêté par le bac. Un `PATH` qui contient un dossier relatif : la recherche d'un programme absent
  (`introuvable`) le lit depuis le dossier du moteur, pas du projet.
- **L'agent voit les erreurs de code qu'il vient d'ajouter (M12b-3c)**. Après chaque écriture d'un fichier TypeScript ou
  JavaScript, il reçoit, sans réglage, les fautes d'écriture du fichier et ses erreurs de types NOUVELLES par rapport au texte
  d'avant, que les trois outils passent à `lsp.diagnostics`. Ce texte reste la référence jusqu'à ce que le fichier soit jugé sans
  erreur nouvelle : une correction ratée est redite, une faute tue au premier chargement est dite à l'écriture suivante. Un import
  dont le chemin désigne un fichier que l'agent a retiré du même geste est toujours une erreur nouvelle. Le moteur ne lit ici le
  contenu d'aucun fichier (sa taille seule) : `tsserver` lit le disque lui-même, dans le bac. Un fichier qui aurait dû être vérifié
  et ne l'a pas été est nommé à l'agent en une ligne, une seule fois si le vérificateur est coupé. Le programme est le `tsserver` livré avec Kua, lancé par
  l'exécutable de l'éditeur (`ELECTRON_RUN_AS_NODE=1`), un par projet ouvert, dans le bac des vérificateurs (lot C) : pas de
  réseau, aucun module de `tsconfig`, jamais le TypeScript du projet. Les deux chemins viennent de l'extension par
  `KUA_TSSERVER_EXECUTABLE` et `KUA_TSSERVER_SCRIPT`, retirées de ce que reçoivent les autres programmes. Rien ne part sans ces
  chemins, hors de l'application sur Mac, bac éteint dans les réglages, ou si le bac ne se prépare pas. Le choix de l'utilisateur
  l'emporte : `lsp` à `false`, `typescript` désactivé, un serveur à lui pour ces fichiers ; seul `ts-check`, trop lent pour
  répondre, ne le remplace pas. Il démarre dès que l'agent lit un tel fichier.
  Bornes (`BORNES`, `erreurs-de-code.ts`) : l'agent attend 5 s au plus par appel, patch entier compris, et une réponse en retard
  est jetée ; arrêt après 5 min sans usage ; 1 Go de mémoire ; 200 textes de référence et 10 millions de caractères par projet, le
  plus ancien oublié d'abord ; un fichier de plus d'un million de caractères n'est pas vérifié ; au-delà de 4 000 fichiers, de trois retards de suite ou d'un second
  arrêt, il est coupé pour ce projet et l'utilisateur l'apprend. Un message cite le projet : il tient sur une ligne de 400
  caractères, et ses chevrons deviennent `‹ ›`, pour ne fermer aucune balise.
  À nous : `opencode/src/kua/erreurs-de-code.ts` (les règles), `tsserver.ts` (le programme), une phrase de `projet-textes.ts` ;
  `kilo-vscode/src/kua/erreurs-de-code.ts` (les deux chemins), posés par `services/cli-backend/server-manager.ts`.
  Modifié, sous `opencode/src/` : `lsp/lsp.ts`, `tool/write.ts`, `tool/edit.ts`, `tool/apply_patch.ts`, `kilocode/process/env.ts`.
  Essais : `opencode/test/kua/erreurs-de-code.test.ts` (faux programme, puis le vrai du dépôt), `erreurs-de-code-reel.test.ts` (vrai bac).
  Limites. TypeScript et JavaScript seulement, hors projets Deno ; les erreurs causées dans un fichier que l'agent n'a pas écrit
  ne sont pas dites ; un fichier déplacé compte comme neuf. Une faute que l'utilisateur ajoute à la main entre deux écritures de
  l'agent est dite aussi, tant que le fichier n'a pas été jugé sans erreur nouvelle. Un import par alias (`paths`) d'un fichier
  retiré n'est pas reconnu. Un fichier que le bac ne laisse pas lire est jugé vide, donc sans erreur. Un `tsconfig` écrit pour TypeScript 5 sans `strict` est jugé avec la
  rigueur de TypeScript 6 : du code neuf et juste peut y recevoir une fausse erreur. Les types de Node absents (2580, 2591) ne sont
  jamais dits ; sans `node_modules`, les paquets introuvables non plus. Un gros projet peut n'être servi qu'après son chargement.
- **La racine d'un projet (M12b-1)** est le dossier qui porte son `.git`, trouvé en remontant depuis le dossier ouvert, liens
  suivis ; jamais la réponse de git, que les réglages du projet décident. Elle dit ce que le bac ouvre, ce que les outils
  tiennent pour « dans le projet » et où un `{file:…}` peut lire. Un seul lecteur, `core/src/kua/racine.ts`, n'accepte que les
  formes que git écrit lui-même : `.git` dossier, ou fichier d'une seule ligne `gitdir: …` dont le chemin mène sans détour
  à un dossier git ; `HEAD` fichier ordinaire, `objects` et `refs` présents ; pour une copie de travail liée, une fiche rangée
  chez son dépôt, hors du projet, qui désigne cette copie. Toute autre forme, et toute erreur de lecture, n'est un dépôt ni
  pour Kua, ni pour git : le projet est traité comme hors de git, et git est lancé de façon à ne rien trouver, même plus haut.
  Un `.git` ordinaire ne change rien aux commandes git. Dans les autres cas acceptés (copie liée, sous-module,
  `--separate-git-dir`, `.git` lien vers un dossier, réglage qui nomme un dossier de travail), `GIT_DIR` et `GIT_WORK_TREE`
  sont posés ensemble (`GIT_DIR` seul pour un dépôt sans dossier de travail) : git ne cherche plus. Les variables héritées
  qui désignent un autre dépôt sont retirées ; un dépôt que l'appelant nomme lui-même (copies de sauvegarde) reste le sien.
  Git ne se lance que par le lanceur de chaque paquet : `core/src/cross-spawn-spawner.ts`, `opencode/src/util/process.ts` et
  `opencode/src/kua/git.ts`, `kilo-vscode/src/util/process.ts` et `kilo-vscode/src/kua/git.ts`. Un essai lit les sources et
  refuse les autres formes de lancement qu'il connaît (`lanceurs-git.test.ts`) : à relire à chaque reprise de Kilo.
  Le bac n'ouvre jamais en entier le dépôt d'une copie liée. En écriture, après un accord : la fiche de cette copie, `objects`,
  `refs`, `logs`, `packed-refs`, `shallow`, `reftable`, `rr-cache`, `lfs`, `info/refs`, les verrous de git, et les journaux des
  autres copies, que `git gc` réécrit. En lecture, pour un serveur du projet : la fiche, `HEAD`, `config`, `info`, `objects`,
  `refs`, `logs`, `packed-refs`, `shallow`, `reftable`. Rien ne s'ouvre d'un dépôt qui contient un dossier personnel.
  Essais : `opencode/test/kua/racine-formes.test.ts` (chaque forme, vue par Kua et par le vrai git), `racine.test.ts`,
  `lanceurs-git.test.ts`, `kilo-vscode/tests/unit/kua/racine.test.ts`.
  Modifié : `core/src/git.ts`, `core/src/cross-spawn-spawner.ts` ; `opencode/src/` `util/process.ts`,
  `kilo-sessions/kilo-sessions.ts`, `kilo-sessions/pr-link.ts` et, sous `kilocode/`, `review/worktree-diff.ts`,
  `review/review.ts`, `project-id.ts`, `commit-message/git-context.ts`, `session-portability/session-diff-restore.ts`,
  `session-export/workspace-provider.ts` ; `kilo-vscode/src/` `util/process.ts`, `indexing-consent.ts` et, sous
  `agent-manager/`, `GitOps.ts`, `WorktreeManager.ts`, `git-transfer.ts`, `constants.ts`, `project/paths.ts`,
  `project/prepare.ts`, `pr/suggestion-actions.ts`.
  Limites. `gh`, l'extension git de l'éditeur et les commandes git que l'agent tape lui-même (dans le bac) lisent encore le
  `.git` à leur façon. Les programmes que git lance pour un projet (filtres, crochets, `fsmonitor`) ne sont pas traités ici.
  Un sous-dossier ouvert ouvre tout son dépôt : le `.git` d'un dossier qui range plusieurs projets en fait un seul projet.
  Deviennent « hors de git » : un dossier « nu » ouvert lui-même ; une copie déplacée à la main, jusqu'à
  `git worktree repair` ; un `.git` lien vers un fichier ; un `.git` vide ou abîmé dans un sous-dossier, au lieu du dépôt du
  dessus ; et, quand git est imposé, un dépôt qui appartient à un autre compte, même permis par `safe.directory`. Un dépôt
  dont l'utilisateur a rangé exprès le dossier de travail ailleurs s'ouvre par son `.git`, pas par cet ailleurs. Un dossier
  modifié entre la lecture de Kua et celle de git n'est pas couvert.
- **L'agent se sert du navigateur intégré** : l'outil `browser_act` lit la page ouverte par `browser_open`, clique, remplit,
  choisit, appuie sur une touche. Essais : `opencode/test/kua/navigateur-agir.test.ts` et, sous
  `kilo-vscode/tests/unit/kua/`, `navigateur-gestes.test.ts`, `navigateur-office.test.ts`, `accord-libelles.test.ts`.
  Accord : libre sur une application locale (`act:local` : http, `localhost` ou `127.0.0.1`) ; sur un site public, un accord de
  lecture par site (`read:<origine>`), qui n'autorise jamais un geste, et une carte à chaque geste (`act:<origine>`). Seul un
  clic répond à cette carte : ni une règle « autoriser », ni « toujours », ni l'approbation automatique (marque
  `gesteEnLigne` de la demande) ; une règle « refuser » refuse sans carte. Le moteur n'envoie le geste qu'après ce clic, et
  l'extension ne le joue que si elle l'a annoncé, une seule fois.
  La carte dit le geste, l'élément tel que l'extension le lit dans la page, le texte entier, le site, et l'adresse du lien ou du
  formulaire. Juste avant d'agir, l'extension relit l'élément : s'il a été remplacé, renommé, ou s'il mène ailleurs, rien
  n'est fait. Refusés avant la carte, et à nouveau au moment d'agir : un champ secret, un élément sans nom sûr, un élément
  qui contient d'autres liens ou boutons, une touche sans élément désigné. Un geste qui demande à passer sur un autre site le
  dit à l'agent ; l'utilisateur répond dans la fenêtre de l'éditeur, dans sa langue.
  Refuser `browser_open` refuse aussi `browser_act`. Refusés partout : les champs de fichier, les cadres d'un autre site, et un
  clic sur ce qui contient un cadre.
  Ce qui ne sort pas : le contenu d'un cadre d'un autre site, ni par le relevé ni par l'image (pas d'image si un tel cadre ne
  peut pas être masqué) ; la valeur d'un champ secret (mot de passe, code, carte : d'après son type, `autocomplete`, `name`
  ou `id`), cachée du relevé, du titre, de l'adresse, des erreurs et de l'image, et gardée cachée ensuite même si le champ
  disparaît (les 200 dernières valeurs de la page).
  Le navigateur est allumé d'office ; les liens du chat s'ouvrent dehors. Chrome n'ouvre plus de port de pilotage au
  lancement : les outils de développement le relancent avec, et rouvrent la page ; les autres pages demandent « Actualiser ».
  Dans le fil, chaque geste a son nom, avec l'élément visé (80 caractères au plus) ou la touche, jamais le repère ni le texte
  écrit (`kilo-ui/src/kua/noms-outils.ts`, appelé par `message-part.tsx`). Dans le Gestionnaire d'agents, un panneau latéral
  laisse 320 points à la conversation (`webview-ui/src/kua/largeurs-gestionnaire.ts`, appelé par `AgentManagerApp.tsx`).
  Ajouté : `opencode/src/kua/navigateur-agir.ts` et son `.txt`, `opencode/src/kua/geste-en-ligne.ts`,
  `kilo-vscode/src/kua/navigateur-gestes.ts`. Modifié, sous
  `opencode/src/` : `kilocode/tool/registry.ts`, `kilocode/tool/browser-open.txt` (sans marqueur, il irait à l'agent),
  `kilocode/sandbox/network.ts`, `kilocode/agent/index.ts`, `permission/index.ts`, `kilocode/permission/drain.ts` ; sous
  `kilo-vscode/` : `package.json` (deux défauts), `src/services/browser-automation/browser-broker.ts` et `chrome-setting.ts`,
  `src/extension.ts`, `src/KiloProvider.ts`, `src/browser-links.ts`, `src/commands/toggle-auto-approve.ts`,
  `src/agent-manager/vscode-host.ts`, `src/kilo-provider/chat-settings.ts` et, sous `webview-ui/src/components/`,
  `chat/PermissionDock.tsx`, `chat/permission-dock-utils.ts`, `settings/permission-utils.ts`,
  `settings/PermissionEditor.tsx`, `settings/ExperimentalTab.tsx`.
  Limites. Une page qui ment sur elle-même n'est pas démasquée : la carte dit ce que la page annonce, pas ce que son code
  fera. Un secret dans un champ sans aucun indice n'est pas
  reconnu ; dans un composant web fermé, apparu puis effacé entre deux lectures, ou recopié sous une autre forme, il n'est
  pas caché. Les erreurs de console ne disent pas quel cadre les a écrites : aucune ne sort d'un site public ; sur une
  application locale, celles d'un cadre d'un autre site passent. Une touche envoyée quand le focus est dans un cadre rangé
  dans un composant web fermé n'est pas refusée. Le port reste ouvert tant que tourne le Chrome relancé, même outils fermés ; ce relancement perd les formulaires et la connexion de toutes les pages ouvertes.
- **Conversation annexe, côté moteur** : une question posée à côté d'une conversation principale. Elle garde trois outils,
  `read`, `grep` et `glob`, et n'a jamais plus de droits que sa principale, relus à chaque demande. Essais :
  `opencode/test/kua/annexe.test.ts`.
  Une règle de droits la marque et nomme sa principale ; le moteur la conserve, copie comprise. Ses propres règles peuvent
  refuser ou demander, pas permettre. Les commandes, les objectifs, les ressources des serveurs MCP et les sous-tâches y sont
  refusés, et l'écran l'apprend. Sa recherche ne lit que les fichiers qu'elle peut lire sans accord : elle rend la même chose
  que si les autres n'existaient pas. Le contenu d'un fichier interdit ne se voit jamais ; son nom, si, avec `glob` ou en
  lisant un dossier. Ses consignes le disent d'avance. Principale illisible : plus aucun outil, et l'annexe le dit. Elle ne
  relève pas les changements du projet, ne nourrit pas sa mémoire, n'a pas de dossier des plans et ne reçoit ni
  la liste des skills, ni le mode d'emploi des serveurs MCP. Une question n'y télécharge aucun dépôt de référence ; ceux des
  réglages se rafraîchissent à l'ouverture du projet, comme avant. Une conversation ordinaire ne change pas.
  Chaque question part avec la principale telle qu'elle est à cet instant, tour en cours compris, présentée comme une donnée :
  lue une fois par question, la même à toutes ses étapes, jamais enregistrée dans l'annexe. De chaque résultat d'outil, 500
  signes au plus ; en tout, 100 000 signes et un quart de la fenêtre du modèle au plus, le début et la fin gardés. Les
  secrets du projet y sont masqués, même ceux que l'utilisateur a laissé voir une fois à la principale. Principale effacée,
  illisible ou hors du projet : rien n'en part, l'annexe le dit et répond quand même.
  Ajouté, sous `opencode/src/kua/` : `annexe.ts`, `annexe-contexte.ts`, `conversation-masquee.ts`. Modifié (`kua_change`),
  sous `opencode/src/` : `kilocode/session/prompt.ts`, `kilocode/session/transcript.ts`, `kilocode/memory/turn.ts`,
  `session/prompt.ts`, `session/processor.ts`, `session/session.ts`, `session/system.ts`, `session/tools.ts`, `tool/grep.ts` ;
  `kua/droits.ts` ; et `core/src/ripgrep.ts` (les noms des fichiers qui répondent ; chercher dans une liste de fichiers).
- **Conversation annexe, à l'écran** : `/side` ou `/btw` suivi d'une question, même pendant un travail, un accord ou un
  objectif, ouvre un panneau à côté avec la réponse ; la conversation de l'agent ne change pas. Les pièces jointes et les
  « @ » partent avec la question, les commentaires et passages de code restent. Un échec est dit et le texte revient. Une
  vue qui montre une annexe n'est pas la cible d'« Ajouter au contexte », du navigateur ni de la mémoire ; le mode ne s'y
  choisit pas. « Envoyer à l'agent », sous chaque réponse finie, l'ajoute au brouillon de la principale sans l'envoyer ;
  tout autre ajout reçu par une vue qui montre une annexe y va aussi (règle unique côté page), sauf « Citer », fait dans
  l'annexe. Aucune vue ne change : seule une vue qui montre déjà la principale passe devant ; la fenêtre « Agents » qui la
  possède sans la montrer reçoit son brouillon (modifié : `agent-manager/AgentManagerProvider.ts`, `kua/citer.ts`). Un
  geste de l'éditeur (navigateur, mémoire) vise la principale de la conversation affichée. Les boutons « + » et historique
  de la barre latérale agissent sur elle, plus sur le panneau actif à côté (`extension.ts`). L'historique dit « à côté
  de : … » et ouvre la principale. Les trois refus sont dits en français, une seule carte. Ajouté, sous `kilo-vscode/` :
  `src/kua/annexe.ts`, `src/kua/annexe-agents.ts`, `webview-ui/src/kua/annexe.ts`,
  `webview-ui/src/kua/annexe-envoyer.tsx`. Modifié (`kua_change`) :
  `esbuild.js` (texte en UTF-8) ; sous `src/` : `extension.ts`, `KiloProvider.ts`, `kilo-provider-utils.ts`,
  `kilo-provider/early-message.ts` ; sous `webview-ui/` : `src/App.tsx`, `components/chat/PromptInput.tsx`,
  `components/chat/ChatView.tsx`, `components/chat/TranscriptRow.tsx`, `components/history/SessionList.tsx`,
  `context/local-tabs.tsx`, `context/session.tsx`, `hooks/useSlashCommand.ts`, `utils/chat-input-route.ts`,
  `types/messages/`, `agent-manager/NewWorktreeDialog.tsx`, `agent-manager/AgentManagerApp.tsx` ; sous `opencode/src/` :
  `server/routes/instance/httpapi/handlers/session.ts` et `middleware/error.ts` (un refus publié une fois, réponse 400).
  Essais : `tests/unit/kua/annexe-ecran.test.ts`, `opencode/test/kua/annexe-refus-serveur.test.ts`.
- **Second moteur fermé** : le serveur expose aussi `/api/session`, un second moteur de l'amont dont Kua ne se sert pas. Ses
  conversations se lisent ; tout autre geste y est refusé (403), pour toutes les conversations. Le reste de `/api`
  (terminaux, permissions) ne change pas. Ajouté : `opencode/src/kua/second-moteur.ts`. Modifié (`kua_change`) :
  `opencode/src/server/routes/instance/httpapi/server.ts`. Essais : `opencode/test/kua/second-moteur.test.ts`. Des essais de
  l'amont qui écrivent par ces routes, hors de notre liste, ne peuvent plus passer : `test/server/httpapi-session.test.ts` et
  `test/server/httpapi-exercise/`.
- **Carnets Jupyter, lire et modifier** : `notebook_read` et `notebook_edit` suivent les règles des autres fichiers. Essais :
  `opencode/test/kua/carnets.test.ts` et `kilo-vscode/tests/unit/kua/carnets.test.ts`.
  Offerts sans réglage dans un projet qui contient un carnet, ou dans une conversation qui cite Jupyter ou `.ipynb` ; une fois
  offerts, ils le restent dans cette conversation. `experimental.native_notebook_tools: false` les éteint. Exécuter une
  cellule : l'entrée suivante.
  Lire demande `read`, modifier demande `edit`, une seule fois. Une règle écrite pour `notebook_read` ou `notebook_edit`
  s'ajoute : elle peut demander ou refuser, jamais lever celle des fichiers. Refusés avant la carte, avec la raison : un
  carnet hors du projet, ignoré (`.kilocodeignore`, sinon les `.gitignore`), absent, déjà là quand on le crée, ou un fichier
  qui n'est pas un carnet. Le bac est consulté avant de demander à l'éditeur d'écrire.
  Le moteur transmet le vrai fichier qu'il a jugé ; l'éditeur le compare au chemin demandé et à l'adresse du carnet ouvert
  avant de lire, d'écrire et d'enregistrer. Un carnet propre est enregistré après la modification ; si l'utilisateur y avait
  des changements, rien n'est enregistré à sa place. L'agent sait si le carnet est enregistré, sinon la vraie raison. Créer ne
  remplace jamais un fichier. Une cellule remplacée par la même sorte garde ses sorties et ses métadonnées, et l'agent sait
  que ces sorties datent d'avant. Sans langue donnée, une cellule de code prend celle de ses voisines, sinon python.
  La carte dit le geste, la cellule et le carnet, puis le texte entier, signes cachés visibles, ou que la cellule sera vide ;
  le fil nomme le geste, jamais le texte.
  Ajouté : `opencode/src/kua/carnets.ts` et `carnets-regles.ts`, `kilo-vscode/src/kua/carnets.ts` et, sous
  `kilo-vscode/webview-ui/src/kua/`, `carnet-lecture.ts` et `carnet.tsx`. Modifié, sous `opencode/src/` :
  `kilocode/tool/notebook-host.ts`, `kilocode/tool/registry.ts`, `kilocode/notebook/protocol.ts`, `kilocode/agent/index.ts`,
  `kilocode/session/prompt.ts`, `permission/index.ts`, `session/tools.ts` ; sous `kilo-vscode/` :
  `src/services/notebook/adapter.ts`, `bridge.ts` et `types.ts`, `webview-ui/src/components/chat/PermissionDock.tsx`,
  `webview-ui/src/components/settings/ExperimentalTab.tsx` (interrupteur retiré). Essais de l'amont adaptés :
  `opencode/test/kilocode/notebook-tools.test.ts` et `tool-registry-indexing.test.ts`,
  `kilo-vscode/tests/unit/notebook-core.test.ts` et `i18n-unused-keys.test.ts`.
  Limites. Un chemin changé entre la dernière comparaison et l'écriture par l'éditeur n'est pas couvert. La recherche d'un
  carnet s'arrête à 50 000 entrées ou 2 secondes : au-delà, les outils ne viennent que si la conversation cite un carnet. Le
  SDK généré ne connaît ni `target`, ni `save`, ni `keptOutputs`.
- **Carnets Jupyter, exécuter une cellule** : `notebook_execute`, offert avec les deux autres. La cellule tourne sur la machine
  de l'utilisateur, hors du bac. Essais : `opencode/test/kua/carnets-executer.test.ts` et
  `kilo-vscode/tests/unit/kua/carnets-executer.test.ts`.
  Accord : un vrai clic à chaque exécution ; ni règle « autoriser », ni mode automatique ne le remplacent ;
  `notebook_execute: "deny"` refuse. Mêmes gardes que lire et modifier, règle `read` comprise ; la garde des secrets lit aussi
  le texte de la cellule. La carte montre le code entier et son nombre de lignes. Refusé avant elle : pas du code, vide, plus
  de 100 lignes ou 6 000 signes, signes invisibles, carnet changé, dossier sans la confiance de l'utilisateur, aucun noyau.
  Une opération neuve, `prepare`, passe avant la carte : elle réveille les extensions de noyaux, choisit le noyau s'il est
  seul, le fait choisir sinon, et rend le code. `execute` reçoit ce code en retour, dans `approved`. L'éditeur affiche le
  carnet, vérifie que ce noyau est toujours le choisi, relit la révision, le code et l'arrêt, puis envoie la commande sans rien
  attendre entre les deux. Une opération inconnue n'exécute rien : avant, tout ce qui n'était ni lire, ni modifier exécutait.
  Issue : réussie, en erreur, ou inconnue (`unknown`, avec la raison) sans verdict du noyau : ni numéro ni sortie après une
  minute (elle attend peut-être derrière une autre), encore en cours après neuf, carnet refermé, cellule
  changée, ou noyau qui rend la main sans verdict, avec un numéro ou une sortie (`no_verdict`) ou sans rien (`abandoned`). Aucun autre résumé de l'éditeur ne conclut : il en envoie un à chaque
  sortie affichée. Un verdict ne compte que si le noyau dit un départ postérieur à l'envoi : l'éditeur saute une cellule que
  l'utilisateur a déjà lancée, et ce verdict-là est le sien. Seul « Arrêter » interrompt, si le carnet est affiché, et
  seulement quand cette cellule tourne avec certitude (un numéro ou une sortie de plus depuis l'envoi) : le noyau entier
  s'interrompt, avec les cellules placées derrière, comme par le bouton du carnet, et elle attend peut-être derrière un calcul de
  l'utilisateur. Avant cela, l'agent reçoit l'arrêt, rien n'est interrompu, ni alors ni plus tard, et l'utilisateur lit que la
  cellule peut encore démarrer : l'interrompre plus tard couperait ce qu'il a lancé depuis. Le carnet est enregistré s'il était propre ; après un arrêt ou
  une issue inconnue, il l'est au geste suivant de l'agent, si l'utilisateur n'y a rien changé. Les métadonnées du carnet, que
  son noyau écrit, ne comptent pas pour un changement de l'utilisateur ; ceci vaut aussi pour `notebook_edit`.
  Le réglage `notebook.formatOnCellExecution` de l'utilisateur met la cellule en forme entre l'envoi et le départ : le texte
  exécuté n'est plus signe pour signe celui de la carte, et l'agent l'apprend (`formatted`).
  Un refus reste en anglais pour le modèle, et se traduit à l'affichage (`kilo-ui/src/kua/refus.ts`, textes
  `kua.refus.carnet.*`), chemins refusés de lire et modifier compris. Les échecs que nos fichiers n'écrivent pas (chemin mal
  formé, panne de l'éditeur) s'affichent encore en anglais.
  Un long résultat est masqué avant d'être coupé (`masquerAvantDeCouper`, dans `secrets-projet.ts`), pour les trois outils.
  Ajouté : `opencode/src/kua/carnets-executer.ts` et `kilo-vscode/src/kua/carnets-executer.ts`. Modifié, sous `opencode/src/` :
  `kilocode/tool/notebook-host.ts`, `kilocode/tool/registry.ts`, `kilocode/notebook/protocol.ts` et `service.ts`,
  `kilocode/sandbox/network.ts` (exception pour ce seul outil, sous le profil de Kua) ; sous `kilo-vscode/` :
  `src/services/notebook/adapter.ts` (`execute` et `wait` remplacés), `bridge.ts` et `types.ts`. Essais de l'amont adaptés :
  `opencode/test/kilocode/notebook-tools.test.ts` et `tool-registry-indexing.test.ts` ;
  `kilo-vscode/tests/unit/notebook-core.test.ts`, où quatre essais de `execute` deviennent deux refus, le reste étant repris
  dans le nôtre.
  Limites. L'éditeur désigne la cellule par son rang, relu dans un autre processus : une cellule ajoutée ou retirée au-dessus
  dans cet instant décale la cible, et l'agent reçoit alors une issue inconnue ou celle de la cellule suivie. L'éditeur ne dit
  pas si une cellule tourne : Kua ne le devine pas, et la cellule de l'agent peut attendre derrière celles de l'utilisateur. Un
  noyau qui ne donne pas l'heure du départ n'a jamais de verdict connu. Un noyau qui rend la main avant la
  fin, sans numéro ni sortie, est dit à tort avoir abandonné ; un noyau qui ne numérote pas et n'affiche rien pendant une minute est dit sans signe de départ. Le choix du noyau
  se lit par une comparaison interne de `notebook.selectKernel` (éditeur 1.143.1) : si elle change, tout est refusé, rien ne
  part ; un noyau retiré dans l'instant entre cette vérification et l'envoi peut encore faire ouvrir la liste. Un
  carnet rouvert avec des modifications jamais enregistrées est dit propre par l'éditeur ; son onglet, lui, le montre, et Kua le lit
  (`ongletModifie`, pour `notebook_edit` aussi) : il ne l'enregistre pas. L'extension
  coupe une sortie à 16 Kio et une cellule à 64 Kio avant le masquage du moteur : le dernier mot part avec la coupe
  (`src/kua/coupe.ts`), un secret qui contient un blanc peut encore laisser son début. Le SDK généré ne connaît ni `prepare`, ni
  `approved`, ni `unknown`.
- **Lancement rapide** : ce qui retardait le premier envoi après l'ouverture de Kua. Essais :
  `kilo-vscode/tests/unit/kua/lancement.test.ts`, mesure `kua/ecran/mesurer-demarrage.mjs`.
  `playwright-core` ne se lit plus à l'activation mais au premier lancement du navigateur intégré.
  Modifié : `kilo-vscode/src/services/browser-automation/browser-broker.ts`.
  Les tables du tokeniseur se décodent au premier comptage, une fois. Modifié, sous
  `kilo-vscode/src/services/autocomplete/continuedev/core/llm/` : `llamaTokenizer.js` et son `.d.ts`.
  Au tout premier lancement, l'accueil paraît sans attendre le moteur ; seul le choix du style de travail l'attend (il
  dépend du compte des conversations), et ne paraît jamais à qui l'a déjà fait. L'hôte envoie `workStylePending`.
  Ajouté : `kilo-vscode/webview-ui/src/kua/accueil.ts`. Modifié, sous `kilo-vscode/` : `src/kilo-provider/work-style.ts`
  et, sous `webview-ui/src/`, `context/work-style.tsx`, `components/chat/SidebarEmptyState.tsx`,
  `types/messages/extension-messages.ts`.
  `extension.js` n'embarque plus que la table `cl100k_base` de `js-tiktoken` (celle de gpt-4, seule demandée).
  Modifié : `kilo-vscode/src/services/autocomplete/continuedev/core/llm/countTokens.ts`.
  Les deux dictionnaires de comptage (gpt-4 et llama) sont à part, `dist/kua-cl100k.js` et `dist/llamaTokenizer.js`,
  lus au premier comptage ; illisibles, les jetons sont estimés. À nous : `script/kua-comptage.js` et, sous
  `continuedev/core/llm/`, `kua-cl100k.js` et `.d.ts`. Modifié : `countTokens.ts`, `kilo-vscode/esbuild.js`,
  `kua/construire-extension.sh`.
  La construction de production écrit ce qui pèse dans `extension.js` (lignes `[kua-poids]`, calcul de
  `script/kua-differe.js`). `zod` y est réuni en une copie, comme dans les pages, et les questions posées dans un
  terminal (`@clack/prompts`, pour la connexion en ligne de commande) n'y sont plus. Modifié : `kilo-vscode/esbuild.js`.
  La page de l'agent et la fenêtre « Agents » ont un premier fichier classique, puis d'autres chargés avec le même
  jeton (la règle des scripts ne change pas) : les diagrammes, les grammaires et thèmes de coloration dans
  `dist/kua-suite.js`, demandé au repos une fois la saisie là ou dès qu'un module est réclamé ; les dictionnaires des
  langues autres que l'anglais et le français dans un `dist/kua-langue-<code>.js` chacun, demandé quand la langue l'est.
  Un fichier qui manque est redemandé deux fois (après 1 s puis 4 s). Au-delà : le texte et les modifications de fichier
  se lisent sans couleur, un diagramme reste en source, la langue reste l'anglais, et le prochain besoin redemande.
  Pour qu'une modification de fichier se lise avant sa grammaire, `webview-ui/src/kua/lisible.ts` entoure les deux
  rendus de `@pierre/diffs` (la bibliothèque n'est pas modifiée ; à revérifier à chaque nouvelle version). `fast-check`,
  bibliothèque d'essais importée par `effect`, est remplacée par un module vide : la page ne fabrique pas de valeurs
  d'essai. `@lottiefiles/dotlottie-web`, qui ne joue que l'animation (masquée) du logo de Kilo, est remplacé de même :
  à retirer de `script/kua-differe.js` si le logo animé est un jour remonté, avec la copie de son moteur
  `dotlottie-player.wasm` dans `dist/` (retirée d'`esbuild.js`). `zod` est résolu depuis `packages/kilo-vscode` pour toute
  la page, qui l'embarquait en deux versions identiques au numéro près (4.6.6 et 4.6.7). Un module à
  état partagé ne sort pas du premier fichier (essai `tests/unit/kua/page-allegee.test.ts`). Chaque planche d'icônes a son
  repère et perd ses blancs (`script/kua-planches.js`) : avec un seul repère, la seconde n'était jamais posée. Les lettres
  accentuées y sont écrites telles quelles (`charset: "utf8"`), sans codes plus longs.
  Ajouté, sous `kilo-vscode/` : `script/kua-planches.js`, `script/kua-differe.js`, `script/kua-partage.js`, `script/kua-depart.ts`,
  `webview-ui/src/kua/differe.ts`, `webview-ui/src/kua/lisible.ts`. Modifié : `kilo-vscode/esbuild.js`,
  `kilo-vscode/webview-ui/pierre-worker.ts`, `ui/src/kilocode/mermaid/markdown-mermaid.ts` (un chargement raté n'est
  plus gardé), `kua/construire-extension.sh`.
- **Refuser sans perdre** : « Rétablir le fichier » effaçait sans retour ce que l'utilisateur n'avait pas validé dans git. La
  version à remettre se calcule à part ; Kua ne la pose que si le fichier n'a pas bougé depuis, relu juste avant d'écrire, et git
  n'écrit plus lui-même dans le fichier. L'état d'avant (octets, droits, présence, index) est mis de côté dans un dossier
  `kua-refus-*` du dossier temporaire ; un message de l'éditeur dit ce qui est fait et porte « Annuler », qui le remet à l'identique, sauf si le fichier a changé
  entre-temps. Départ de la branche introuvable, mise de côté impossible, fichier non enregistré dans l'éditeur, lien ou chemin hors du projet :
  rien n'est touché, et on le dit. La page des changements d'une demande sait maintenant refuser : seul ce que l'agent a fait est
  retiré (`git apply --reverse`, sur une copie), dans le contenu actuel. « Refuser ce morceau », sous chaque morceau d'un fichier
  modifié, vaut aussi dans la vue comparée à la base. Un morceau retouché depuis, ou un passage en double déplacé : rien n'est écrit.
  À nous : `kilo-vscode/src/kua/morceaux.ts` (lire un correctif, situer ses morceaux), `refuser.ts`, `refuser-hote.ts`,
  `webview-ui/src/kua/refuser-morceau.ts` ; textes `kua.refuser.*` de `src/kua/textes-hote.ts` et `webview-ui/src/kua/textes.ts`
  (qui traduit aussi `revert.banner.hint`, resté en anglais chez Kilo). Modifié, sous `kilo-vscode/` : `src/diff/shared/reverter.ts`,
  `src/diff/SourceController.ts`, `src/diff/DiffViewerProvider.ts`, `src/diff/types.ts`, `src/diff/sources/` (`turn.ts`,
  `worktree.ts`, `catalog.ts`, `types.ts`), `src/agent-manager/worktree-diff-controller.ts` (`GitOps.revertFile`
  ne sert plus : il écrit sans relire, et « [id].ts » y rétablit aussi « i.ts »), `webview-ui/diff-viewer/` (`DiffViewerApp.tsx`,
  `FullScreenDiffView.tsx`, `remote-comment-renderer.tsx`), `webview-ui/src/types/messages/webview-messages.ts`. Essais :
  `tests/unit/kua-refuser-*.test.ts` ; essai de Kilo adapté :
  `diff-source-catalog.test.ts` (une demande se refuse) ; à l'écran : `agent-refuser-morceau`.
  Limites : la vue « Session » et le Gestionnaire d'agents n'ont pas le refus par morceau ; ce qui est refusé dans une demande
  y reparaît après un redémarrage, et un second refus y répond « déjà refusé » ; une copie mise de côté reste dans le dossier
  temporaire tant qu'« Annuler » n'a pas servi ; entre la dernière lecture et l'écriture, il reste quelques millisecondes. Un
  fichier recréé repasse par git (`hash-object -w`), qui garde un objet sans nom jusqu'à son ménage.
- **Citer un passage** : sélectionner du texte d'une demande ou d'une réponse fait paraître « Citer » près de la sélection ;
  le clic ajoute le passage en lignes « > » au brouillon, sans rien envoyer. Pas de bouton sur une carte d'outil (réponse d'un
  sous-agent comprise), la réflexion, une sélection à cheval sur deux messages, ni un panneau en lecture seule ; il disparaît
  au défilement (celui d'une réponse en cours compris) et à Échap, et se rejoint par Tab. Modules
  `webview-ui/src/kua/citer.ts` et `citer-bouton.tsx`, style dans `kilo-ui/src/styles/kua/kua-fil.css`, textes dans
  `kua/textes.ts`. Modifié : `components/chat/ChatView.tsx` (le monte à côté du composeur, barre latérale et fenêtre à
  plusieurs agents). L'ajout passe par `appendChatBoxMessage`, le chemin de Kilo, inchangé. Essais :
  `tests/unit/kua/citer.test.ts`, fixture `tests/fixtures/kua/citer.tsx` ; à l'écran : `agent-citer`.
- **Détails des fichiers modifiés en un lot** : `kilo-vscode/src/agent-manager/local-diff-cache.ts` vide le lot par une
  minuterie au lieu de `setImmediate`, qui passait entre deux demandes dont les minuteries étaient déjà posées (l'essai
  `coalesces requests delivered by separate source-controller timers` de Kilo échouait par moments). Essai :
  `tests/unit/kua/lot-detail.test.ts`. À proposer à Kilo.
- **Aucune image venue d'internet dans le panneau** : `kilo-vscode/src/webview-html-utils.ts`, `img-src` sans `https:`. Une image
  écrite par l'agent dans sa réponse partait la chercher sans rien demander, avec tout ce que porte son adresse. Les images
  jointes (`data:`) et celles de l'application s'affichent ; pour les autres, le texte de l'image à la place. Limite :
  l'aperçu d'un fichier Markdown ouvert dans l'éditeur garde les règles de VS Code. Essais :
  `tests/unit/kua/page-allegee.test.ts` ; essai de Kilo adapté : `tests/unit/webview-html.test.ts`.
- **Règles de projet au format de Cursor** : `.cursor/rules/` et `.kua/rules/` (`.mdc` ou `.md`). `alwaysApply: true` : dans les
  consignes de départ ; `globs` : jointe à la lecture d'un fichier qui correspond ; `description` seule : une ligne ; rien :
  manuelle. Lues comme les AGENTS.md (secrets, portée du projet, réglage qui coupe la configuration des projets). À nous :
  `opencode/src/kua/regles-projet.ts` et `regles-entete.ts` ; essais : `test/kua/regles-projet.test.ts`. Modifié :
  `opencode/src/session/instruction.ts`. Limites : une règle décrite ou manuelle d'un sous-dossier n'est pas citée ; un fichier
  créé sans lecture préalable ne joint rien.

Retiré, pour qu'aucune automatisation de Kilo ne tourne ici :

- tous les fichiers de `.github/workflows/` de Kilo (publication, essais, tickets, robots,
  planifications) ;
- `.github/dependabot.yml`.

Les actions locales de Kilo (`.github/actions/*`) restent, inchangées ; `kua-extension.yml`
utilise `setup-bun` ; `kua/construire-extension.sh` installe Syft à la version et à l'empreinte
de `setup-sbom` (à garder égales à chaque reprise de Kilo).

## Réglages : ce qui se lisait mal

- Aucune adresse de Kilo écrite dans les fichiers de l'utilisateur : plus de `$schema` ajouté ni créé
  (`opencode/src/config/config.ts`, `tui-migrate.ts`, `kilo-vscode/src/kilo-provider/config-file.ts`, exemple de
  la compétence `kilo-config.md`, sans marqueur : il irait au modèle). Un `$schema` déjà écrit reste. Essais :
  `opencode/test/kua/schema.test.ts` ; ceux de Kilo qui attendaient l'ajout (`config/config.test.ts`,
  `open-config.test.ts`) disent l'inverse.
- Fichier de réglages mal écrit, avec une valeur refusée ou sans droit de lecture : l'avis dit, en français ou en
  anglais, quel fichier (chemin raccourci par `kilo-vscode/src/kua/chemin.ts`) et comment en sortir, avec « Ouvrir
  le fichier » ; il revient après « Recharger » tant que le fichier reste cassé (`src/kua/projet.ts`, qui montre
  l'avis à la place de `KiloProvider.ts`).
- Un fichier de l'utilisateur abîmé n'emporte que lui (`opencode/src/kua/reglages-illisibles.ts`). Chaque lecture
  correcte en garde une copie, qui prend sa place, interdictions comprises, tant qu'il n'est pas corrigé ; l'avis dit
  que les derniers changements ne s'appliquent pas. Sans copie, l'agent ne peut que lire, lister et chercher : le reste
  est refusé sans carte (`permission/index.ts`, `raison` de `DeniedError` dans `core/src/v1/permission.ts`, traduite par
  `kilo-ui/src/kua/refus.ts`) : ressources MCP comprises, bien qu'elles se demandent comme une lecture (`session/tools.ts`).
  Relancer une commande de l'arrière-plan demande le même accord que la lancer (`kilocode/tool/background-process.ts`).
- Fichier supprimé ou réduit à des commentaires : un choix, réglages vides, copie effacée. Un vrai `{}`, celui que Kua crée
  compris, est une version correcte et devient la copie : une faute à la première retouche laisse l'agent travailler.
  Fichier à 0 octet ou rien que des espaces : une écriture interrompue. Avec une copie, elle sert, et l'avis dit comment
  repartir de zéro ; sans copie, ou avec `{}`, rien n'est bloqué ni dit, et il s'enregistre.
- Abîmé pendant que Kua tourne : le moteur dit `global.config.updated` dès qu'il a relu un réglage global changé, une fois par
  changement (`annoncer`, `config/config.ts`), et les réglages de chaque dossier suivent, même relus d'abord pour un autre
  (`relireSiChange`). L'extension redemande alors les avis, comme après l'enregistrement d'un fichier de réglages dans l'éditeur ;
  elle les montre quand leur liste change, une fois pour tous les panneaux (`aMontrer`, `kilo-vscode/src/kua/projet.ts`).
- Référence `{file:…}` introuvable dans un fichier de l'utilisateur : la valeur est vide, le reste s'applique, et l'avis
  nomme le fichier visé, sauf si son chemin vient d'une variable (`absente` dans `config/variable.ts`). Dans un projet, elle
  écarte toujours le fichier.
- « Recharger » relit aussi les réglages globaux (`httpapi/handlers/instance-reload.ts`) : une référence, un lien ou un
  droit de lecture change sans que le texte change. L'empreinte gardée est celle des textes vraiment lus, pas d'une
  seconde lecture (`loadGlobal`).
- Pendant ce temps, la page d'un serveur MCP montre ce que dit la copie, sans rien laisser modifier, et mène au fichier
  (`lisibles` dans `kilocode/config/overlay.ts`, `kua/siens.ts`).
- Les copies (`kua-sandbox-preference/reglages-corrects`, à côté de l'état du moteur) portent les mêmes clés que les
  réglages : 0600, dossier 0700, fermées en lecture et en écriture aux commandes de l'agent (`kua/bac.ts`).
- Kua ne réécrit jamais un fichier de l'utilisateur que le moteur écarte. Un seul contrôle, `opencode/src/kua/reglages-ecriture.ts`,
  avant chaque réécriture : enregistrement et retrait d'un réglage, page des Réglages, ancien format TOML, ancienne
  autorisation `bash` (qui attend alors la correction), retrait d'un agent, thème rangé dans `tui.json`, `kua mcp add`,
  greffons et serveurs du catalogue. Les fichiers d'un projet gardent leurs propres règles.
- `updateGlobal`, l'autorisation `bash`, la reprise du TOML, `kua mcp add`, les greffons, le retrait d'un agent (ancien format
  `.kilocodemodes` compris) et le thème rangé dans `tui.json` écrivent d'un coup, par renommage (`ecrire`) : un lien reste un
  lien, les droits restent les mêmes, masque du système compris. Les mêmes gestes,
  un réglage de projet (`updateProjectConfig`, `propagateUnset`, page des Réglages) et ceux du terminal
  (`KilocodeTuiConfig.update`) n'écrivent
  un fichier de projet que dans ce projet (`placeDansLeProjet`) : si lui ou son dossier est un lien qui en sort, rien n'est
  écrit, ni là où il mène, ni une copie ; un lien qui y reste est suivi. Hors de git, la recherche remonte jusqu'à
  `~/.kilo` : un réglage ou un agent demandé pour un projet ne s'y écrit ni ne s'y retire (`recoitDuProjet`). La copie
  `.tui-migration.bak` porte les mêmes clés que les réglages : 0600. Essais : `opencode/test/kua/reglages-ecriture.test.ts`.
- « Toujours » : la règle s'enregistre d'abord et ne vaut qu'ensuite (`saveAlwaysRules`) ; si elle ne s'enregistre pas, la
  carte dit pourquoi (`permission-handler.ts`).
- Une erreur de lecture ne porte plus ni le fichier, ni sa ligne, ni la valeur refusée (`config/parse.ts`) : elle
  partait à l'écran et dans les journaux, clés comprises. Ce que l'agent reçoit après avoir écrit un fichier de réglages
  n'en cite plus la ligne (`kilocode/config-validation.ts`).
- Serveur MCP qui ne démarre pas : une phrase (programme introuvable, sinon le détail technique après une phrase
  claire) ; « Ouvrir le fichier » est un bouton cerné, à gauche, chemin court et complet au survol ; les champs
  d'une variable et les boutons à croix des Réglages sont nommés (`webview-ui/src/kua/serveur.ts`,
  `components/settings/`).
- Le curseur de la taille du texte prend la couleur des boutons du thème (`webview-ui/src/styles/settings.css`).
- En français, les Réglages disent « Réglages de ce projet », « Mes réglages », « consignes », « demandes » et
  « jetons » à la place de « config », « prompt » et « tokens » (`webview-ui/src/kua/textes-reglages.ts`) ;
  l'anglais est inchangé.

## La recherche web

Sous le client de Kua, `websearch` est offert à tous les modèles (chez Kilo : sa passerelle, `opencode-go` ou un réglage
d'environnement). `web_search: false` le retire ; `websearch: deny` le refuse. Deux adresses jointes, sans compte ni clé :
`search.parallel.ai` et `mcp.exa.ai`. La recherche part par Parallel, qui rend chaque adresse dans un champ à part ; avec la
clé Exa de l'utilisateur (`EXA_API_KEY`), par Exa. Parallel ne reçoit que la question : ni l'identifiant de la
conversation, ni le nom du modèle, que Kilo envoyait. Refus annoncé dans la réponse, statut HTTP, délai, réponse illisible ou
vide : la même recherche part une fois à l'autre service. Les deux en panne : l'outil dit que la recherche ne répond pas, sans
le texte des services ; si l'un des deux a répondu sans rien trouver, il dit qu'il n'y a rien. Pas de bascule quand `KILO_WEBSEARCH_PROVIDER` fixe un service, quand l'agent est arrêté ou quand le
bac refuse le réseau.
À nous : `opencode/src/kua/recherche.ts` ; essais `recherche.test.ts`. Modifié : `opencode/src/tool/` `websearch.ts`,
`mcp-websearch.ts` (`isError`), `registry.ts` ; `permission/index.ts` (le journal tait la question) ; `BrowserTab.tsx`
(l'interrupteur, allumé d'origine) ; textes courts dans `src/kua/courts/fichiers.ts`.
Limites connues. La question est envoyée à ces services, et aux deux quand le premier est en panne. Ils sont gratuits et
limitent le débit ; une recherche par notre serveur viendra plus tard. Au pire, deux délais de 25 secondes. Un réglage
« tout permettre » rangé sur une conversation cache encore une permission qui nomme un site : une question de trop.

## Les balises dans le texte

Une balise HTML écrite par l'agent dans son texte ou sa réflexion, hors code, se voit comme du texte ; `br`, `details`,
`summary`, `kbd`, `sub` et `sup` restent des éléments. Commentaires, descriptions et documents sont rendus comme chez
Kilo. Réglage : `balisesEnTexte` sur `Markdown`, posé par `kilo-ui/.../message-part.tsx` (texte et réflexion) et `TaskToolExpanded.tsx` (résultat d'un sous-agent) ; règles
dans `ui/src/kua/balises.ts`. Écarts chez Kilo : `ui/src/context/marked.tsx` (extension, nom des liens),
`ui/src/components/markdown.tsx` (réglage, cache), `ui/src/components/markdown-stream.ts` (une balise à moitié
arrivée n'est plus retirée). Sans effet sur l'analyseur natif (`nativeParser`), que le panneau n'utilise pas. Essais :
`kilo-vscode/tests/unit/kua/balises.test.ts`.

## Le banc public (Terminal-Bench)

À nous : `kua/banc-public/` (mode d'emploi dans son `LISEZMOI.md`, adversaires OpenCode et Pi compris) : l'agent `OpenCode` de Harbor 0.32.0 avec le moteur de
Kua, une fausse IA, un exercice à nous et un juge à trois issues (juste, fausse, pas pu vérifier) ; essais `essais/juger.test.ts`,
joués par `kua-essais.yml`. Aucun fichier de Kilo modifié. Aucune vraie tâche du banc n'y est recopiée.
Vrais exercices (mode `duel` de `kua-banc-public.yml`) : Kua et OpenCode 2.6.7 jouent les mêmes douze exercices à travers la passerelle,
seule à avoir la clé d'OpenRouter ; la clé est prouvée hors de portée avant toute demande, 0,30 $ au plus par passage, et seuls sortent un
compte rendu sans contenu et une ligne de nombres, dont `comparer-duel.mjs` tire le tableau.

## La mesure de la complétion

À nous : `kua/completion/` : cinquante trous de code (`trous/`), leur juge `juger.mjs` (juste, faux, rien, pas pu vérifier ;
il ne joue le code d'une IA que dans GitHub Actions) et le résumé `resumer.mjs`. `kua-completion.yml` pose ces trous au vrai moteur, à
travers la vraie passerelle : d'abord une fausse IA dont le compte rendu est connu d'avance, puis, avec `modele=haiku`, `luna`,
`qwen-flash` ou `codestral`, la vraie, sous 0,10 $ par lancement. La clé n'est que dans la passerelle, prouvée hors de portée du moteur avant toute
demande ; les réponses sont jugées sur une autre machine, sans secret, sans réseau ni sudo. Jamais en même temps que le duel. Les durées
excluent le démarrage du moteur (une demande à blanc, qui n'envoie rien). Essais `essais/`, joués par `kua-essais.yml`. Aucun fichier de Kilo modifié.

Combien de texte envoyer autour du curseur (`kua/completion/fenetre/`) : 200 trous figés (`jeu.jsonl`), tirés par `tirer.mjs` à une graine
et à des commits fixes dans les longs fichiers écrits par Kua, à part des cinquante. L'entrée `taille` du même workflow en pose une taille
par lancement, avec `haiku` seulement ; le banc raccourcit le texte avant le moteur, aucun réglage de Kua ne change. La fausse IA n'y
répond qu'à la fenêtre qu'elle attend, au signe près, pour les trois tailles, avant toute dépense. `juger.mjs` compare la première ligne
rendue à la fin de ligne du fichier et n'exécute rien ; `comparer.mjs` applique la règle à quatre passages (`6000+2000` deux fois, puis les
deux autres) du même commit, du même moteur et du même jeu. `moteur.mjs` charge les vraies fonctions du moteur (filtre de clés, nettoyage)
sans rien installer, pour le tirage et les essais.

```bash
gh workflow run kua-completion.yml -R roblucci9302/kua-agent --ref kua -f extension_run=<extension>                    # 0 $
gh workflow run kua-completion.yml -R roblucci9302/kua-agent --ref kua -f extension_run=<extension> -f modele=haiku    # 0,10 $ au plus
# Les fenêtres, un lancement à la fois : 6000+2000 deux fois, 3000+1000, 1500+500 ; puis, sur les quatre completion-reponses :
gh workflow run kua-completion.yml -R roblucci9302/kua-agent --ref kua -f extension_run=<extension> -f modele=haiku -f taille=6000+2000
node kua/completion/fenetre/comparer.mjs <run 1>/reponses.json <run 2>/reponses.json <run 3>/reponses.json <run 4>/reponses.json
node kua/completion/fenetre/tirer.mjs --verifier    # le tirage rejoué rend le même jeu
```

## Construire puis assembler

Les workflows `kua-*.yml` ne se lancent qu'à la main, depuis la branche par défaut `kua`.

```bash
gh workflow run kua-extension.yml -R roblucci9302/kua-agent --ref kua
gh run list -R roblucci9302/kua-agent --workflow kua-extension.yml --limit 3
gh workflow run kua-editeur.yml -R roblucci9302/kua-agent --ref kua -f commit=<commit de roblucci9302/kua, 40 caractères>
# <editeur> : run réussi de kua-editeur.yml ; <extension> : run réussi de kua-extension.yml
gh workflow run kua-assembler.yml -R roblucci9302/kua-agent --ref kua \
  -f editeur_run=<editeur> -f extension_run=<extension>
```

Sans GitHub Actions (décision 21 du projet : codespace `kua-construction` de ce dépôt) :
`outils/construire-kua.sh <branche>` du projet réveille le codespace, y place la branche, joue
`kua/construire-extension.sh` puis `kua/assembler.sh` (`EXTENSION_COMMIT` = tête de la branche),
rapatrie l'application, la VSIX et sa somme dans `app/` et arrête le codespace.

Observer ce que Kua joint (`<assembler>` : run réussi de `kua-assembler.yml`, artefact gardé 2 jours) :

```bash
gh workflow run kua-observer-reseau.yml -R roblucci9302/kua-agent --ref kua -f assembler_run=<assembler>
gh workflow run kua-observer-reseau.yml -R roblucci9302/kua-agent --ref kua -f assembler_run=<assembler> -f temoin_inattendu=true   # doit sortir rouge
gh workflow run kua-observer-reseau.yml -R roblucci9302/kua-agent --ref kua -f assembler_run=<assembler> -f temoin_detache=true     # rouge ou « pas pu vérifier »
```

Vérifier un changement à l'écran, sur un Mac de GitHub (construit et assemble ce qui manque, puis
rapporte images et verdict ; sortie 0 VERT, 1 ROUGE, 2 refus, 3 INDÉTERMINÉ). **Scénario, images et
journaux sont publics : rien de personnel dedans.** La branche doit porter les noms « kua » du
moteur. Une étape rouge n'est pas rejouée d'office (« vue de l'agent introuvable » arrive parfois) :
lire le compte rendu, puis relancer si besoin.

```bash
kua/ecran/verifier-sur-github.sh <branche> kua/ecran/scenarios/question-et-refus.json --sortie <dossier>
kua/ecran/verifier-sur-github.sh --dernier <branche> [mode...]   # 0 si la tête de la branche a déjà un compte rendu vert (avec ces modes)
```

Jouer des tâches (question, bug, fonction, refus…) dans la vraie application, jugées sur les fichiers laissés et
par des essais que l'agent ne voit pas (`kua/vrai-modele/`). Par défaut un faux fournisseur ; avec
`modele=haiku`, `sonnet`, `opus` ou `fable`, le vrai modèle, sous le plafond par lancement écrit dans
`kua/vrai-modele/choix.json` (de 1 à 8 $) et tenu par la passerelle, qui l'applique à l'ensemble : un lancement ne le dépasse
pas tant que ses maximums sont vrais ; `plafond` ne peut que l'abaisser. La clé n'est donnée qu'à la passerelle, sous un utilisateur à part, et le run s'arrête
avant toute tâche si elle n'est pas prouvée hors de portée de l'agent.
`modele=luna`, `gemini`, `deepseek`, `qwen`, `glm` ou `grok` joue les mêmes tâches avec d'autres modèles, par OpenRouter (secret
`OPENROUTER_API_KEY`). Banc d'essai seulement : le service ne les annonce ni ne les sert (`kua/vrai-modele/modeles-openrouter.json`).
Rien ne démarre si la clé n'a pas sa propre limite de dépense, de 10,70 $ au plus et sans recharge, ou s'il y reste moins que le
plafond du lancement (`kua/vrai-modele/credit.mjs`) ; ce qui reste est écrit au journal. Le coût montré est celui qu'OpenRouter
écrit dans ses réponses. Limite connue : la réflexion chiffrée qu'il rend (`reasoning_details`) n'est pas renvoyée avec les
appels d'outils ; un modèle qui l'exige peut refuser la suite.
`modele=sonnet-haiku` joue une équipe : le grand modèle dirige et confie des sous-tâches au petit, du même fabricant et moins cher,
sous un seul plafond. Le compte rendu donne, pour chacun, la dépense, les demandes, l'effort envoyé et les refus faute de place ; une
tâche où le petit n'a rien fait est « pas pu vérifier », jamais réussie ni ratée. `modele=faux-equipe` prouve le montage à 0 $.
Une équipe n'est pas relectrice (`kua-relecture.yml`), et ses projets n'y sont pas relus.
`application`, `intermittent`, `grand-projet` et `suite` sont faites pour qu'un bon modèle moyen n'ait pas tout juste : lire leur
score avant leur verdict. `suite` envoie six demandes dans la même conversation. `evolution` fait changer une application déjà
écrite (`EVOLUTION.md`) et compte les règles nouvelles tenues et les règles d'avant cassées ; `preparer-evolution.sh` écrit
`projets/evolution-autre`, un départ tiré d'un projet écrit par Kua (ou de `temoins/evolution-mal/`, mal construit), que le
banc prend alors à la place de la référence `projets/evolution` ; le compte rendu dit lequel. `kua/garde-fuite.mjs` contrôle tout dépôt :

```bash
gh workflow run kua-vrai-modele.yml -R roblucci9302/kua-agent --ref kua -f assembler_run=<assembler>            # 0 $
gh workflow run kua-vrai-modele.yml -R roblucci9302/kua-agent --ref kua -f assembler_run=<assembler> -f modele=haiku
```

Mesurer la construction d'un projet rendu par l'agent (`kua/qualite/`) : dix faits comptés par un programme, sans avis d'une IA
(types, types forcés, fonctions et fichiers trop longs, copies, dépendances en rond, erreurs avalées, secrets, code mort,
essais), plus les fautes plantées que les essais du projet doivent attraper. Chaque fait répond bon, mauvais ou « pas pu mesurer ».
`--fautes` exécute du code écrit par une IA : seulement dans un travail GitHub Actions sans aucun secret, il refuse ailleurs.

```bash
node kua/qualite/mesurer.mjs <projet> --depart <projet d'avant>
node kua/qualite/mesurer-seance.mjs <dossier de séances> <sortie> --fautes
```

Faire relire à l'aveugle deux projets écrits d'après la même demande (`kua/qualite/relecture/`, `kua-relecture.yml`) : une IA
répond à cinq questions fixes (organisation, noms, fonctions, essais, facilité d'ajouter une règle), avec un fichier et une ligne
à l'appui, sans savoir qui a écrit quoi. Chaque paire est jouée deux fois, dans les deux ordres : un avis qui change vaut « égal »
et se compte comme instable, une preuve inventée annule sa question, une panne se dit « pas pu juger ». Une séance qui n'est pas
allée à son terme (`mesures.json`) n'est pas jugée non plus : son projet est inachevé. La relectrice n'est jamais
de la famille d'un des auteurs. Elle passe par la passerelle, sous 1 $ au plus par lancement ; c'est, avec `kua-vrai-modele.yml`,
le seul workflow qui reçoit une clé. Seules `application` et `suite` se relisent : l'IA y écrit tout le code. Sans numéro de run,
elle compare les deux projets témoins, et le lancement est rouge si, dans l'un des deux ordres, le bien construit gagne moins de
trois questions sur cinq ou en perd une. Un projet dont un chemin porte autre chose que lettres sans accent, chiffres, `.`, `_`,
`-` et `/`, ou plus de cent signes, n'est pas relu.
Limite : une date écrite dans le code reste, c'est une donnée du métier ; seules celles des commentaires sont retirées.

```bash
gh workflow run kua-relecture.yml -R roblucci9302/kua-agent --ref kua                                  # témoins, 0 $
gh workflow run kua-relecture.yml -R roblucci9302/kua-agent --ref kua -f modele=gemini -f plafond=0.25   # témoins, payant
gh workflow run kua-relecture.yml -R roblucci9302/kua-agent --ref kua -f modele=gemini -f run_1=<run> -f run_2=<run>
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

## Le plan dans la conversation

- Sous le lien de fin de plan, le plan entier, replié s'il est long, tenu à jour à chaque enregistrement, avec
  « Modifier », qui l'ouvre dans l'éditeur : `webview-ui/src/kua/plan.tsx`, `src/kua/plan-affiche.ts` (ne lit et n'ouvre
  qu'un `.md` de 256 Ko au plus, liens résolus, dans le dossier de la conversation, de son projet, ou dans les dossiers de
  plans de Kua et du dépôt). Le plan ouvert par « Modifier » est enregistré avant la réponse. Un plan changé pendant que la
  question attend part avec elle : `packages/opencode/src/kua/plan-modifie.ts`. Écarts `kua_change` :
  `kilocode/plan-followup.ts`, `kilocode/tool/plan.ts` (chemin entier, pour un projet ouvert dans un sous-dossier),
  `KiloProvider.ts` (dont : un `.md` que la page de lecture refuse, hors du dossier ouvert ou trop gros, s'ouvre dans l'éditeur), `AssistantMessage.tsx`, `types/messages/`, `styles/plan-exit.css`.
  Essais : `test/kua/plan-modifie.test.ts`, `tests/unit/kua/plan.test.ts`.

## Reprendre une mise à jour de Kilo

Mettre à jour `kilo-main` depuis `main` de Kilo, fusionner le tag retenu dans `kua`, retirer tout
nouveau fichier de `.github/workflows/` autre que `kua-*.yml` (et `.github/dependabot.yml` s'il
revient), comparer les jobs `build-cli` et `build-vscode` du `publish.yml` de Kilo avec
`kua/construire-extension.sh`, changer la version dans `kua/construire-extension.sh`
(`KILO_VERSION_KUA`), dans
`kua/integrer_agent.sh` et dans `kua-mesure-moteur.yml`, vérifier que la version de ripgrep de
`core/src/ripgrep/binary.ts` est celle de `RG_VERSION` de `kua/construire-extension.sh` (sinon changer version et empreinte), puis
reconstruire et réassembler.

- Textes restés en anglais ou mal accordés (essais `tests/unit/kua/textes-restants.test.ts`), écarts `kua_change` :
  `context/language.tsx` passe le compte à `modeleKua` (« 1 fichier modifié », clés `kua.un.<clé>`) ; `ChatView.tsx`
  (info-bulle des modifications) ; `diff/DiffViewerProvider.ts` (titre de la vue) ; `kilo-ui/src/components/diff.tsx`
  (lignes repliées, écrites en dur par `@pierre/diffs` : remplacées à l'affichage par `kua/separateurs.ts`) ;
  `kilo-ui/src/components/message-part.tsx` (réponse coupée, `kua/coupure.ts`).
- Noms des gestes (essais `tests/unit/kua/noms-gestes.test.ts`) : une phrase pour chaque outil sans dessin à lui
  (`webview-ui/src/kua/noms-gestes.ts`, `kilo-ui/src/kua/noms-outils.ts`), lue par `getToolInfo`. Écarts `kua_change` :
  `kilo-ui/src/components/message-part.tsx` (carte d'un outil sans dessin), `context-tool-results.tsx` (Read, Search,
  Find, List), `SessionMentionPicker.tsx`, `PromptInput.tsx` (terminal, liste « @ » vide), `TaskTimeline.tsx`.
- Mémoire discrète (essais en fin de `tests/unit/kilo-provider-memory-events.test.ts`) : un résumé d'arrière-plan raté ne pose plus de
  bulle sur la saisie ; quand la mémoire n'a rien retenu, une seule bulle le dit, en clair (`src/kua/memoire-discrete.ts`). Écart `kua_change` : `KiloProvider.ts`.
- Frise de l’activité (essais `tests/unit/kua/textes-anglais.test.ts`) : chaque barre est nommée dans la langue
  (`webview-ui/src/kua/frise.ts`, un outil comme sa carte, un outil inconnu ou d’un MCP garde son nom), et ce qu’un
  lecteur d’écran en annonce. Écart `kua_change` : `TaskTimeline.tsx`.
- Objectif de longue durée (même fichier d’essais) : la phrase anglaise du moteur devant la raison, et ses quatre raisons d’arrêt, sont traduites à
  l’affichage (`webview-ui/src/kua/objectif.ts`), le moteur n’est pas touché. Écart `kua_change` : `useGoalDock.tsx`.
  L’annonce de son départ, dans le fil, l’est aussi (`kilo-ui/src/kua/objectif.ts`, `kua_change` dans `message-part.tsx`).
- Mise à jour d’une copie de travail (même fichier d’essais) : refus, pannes et titre de la consigne dits dans la
  langue (`src/kua/mise-a-jour.ts`, `textes-hote.ts`) ; la consigne envoyée à l’IA reste en anglais. Écart
  `kua_change` : `agent-manager/base-update.ts`.
- Créer une demande de fusion (essai `tests/unit/kua/demande-fusion.test.ts`) : le menu d'une copie de travail confie à
  son agent la consigne de `src/kua/demande-fusion.ts`, par la route de la mise à jour depuis la base ; textes de la
  demande de fusion en français (`webview-ui/src/kua/`). Écarts `kua_change` : `base-update.ts`,
  `AgentManagerProvider.ts`, `state-gate.ts`, `types.ts`, les types des messages, `update-from-base.ts`,
  `ProjectSidebarBody.tsx`, `WorktreeItem.tsx` et les écrans de `agent-manager/pr/`.
- `tests/unit/i18n-keys.test.ts` (`kua_change`) connaît aussi les textes de Kua, exigés en français et en anglais.
- Bulles d'information : leur titre passe à la ligne au lieu d'être coupé. Écart `kua_change` : `kilo-ui/src/components/toast.css`.
- Essais qui se gênaient selon l'ordre des fichiers : `tests/unit/auto-approve.test.ts` et `tests/unit/legacy-migration/path.test.ts`,
  de Kilo, rendent maintenant ce qu'ils remplacent (`kua_change`). Ordre imposé par `tests/unit/kua/essais-entre-eux.test.ts`.
- Tailles d'écran du navigateur intégré (téléphone, tablette, ordinateur) : `webview-ui/src/kua/tailles-ecran.ts` et `ecran-taille.tsx`,
  appelés par `browser/BrowserPanel.tsx`, `StreamViewport.tsx` et `agent-manager/BrowserPanel.tsx` (`kua_change`).
  Limites : la taille seule (ni écran tactile, ni identité de téléphone) ; le choix se perd quand le panneau est fermé.
- Gestionnaire d'agents : « Continue in Cloud » n'est ni proposé ni écouté (essais `tests/unit/kua/sans-nuage-amont.test.ts`). Écarts `kua_change` :
  `webview-ui/agent-manager/ProjectSidebarBody.tsx`, `src/agent-manager/AgentManagerProvider.ts`.
- Missions (`/goal`) : les six fichiers d'essais de Kilo sont joués par `kua-essais.yml`. `test/kilocode/session/goal.test.ts` y est adapté
  (`kua_change`) : ses autorisations viennent de l'utilisateur, car un projet ne s'autorise plus ses propres commandes et une tâche répétée demande un accord.
