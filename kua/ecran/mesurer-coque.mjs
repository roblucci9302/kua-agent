#!/usr/bin/env node
// Mesure la coque de Kua (design-system § 3) dans l'application construite : lance Kua sur un
// profil et un dossier d'essai jetables, puis mesure le DOM par le port de débogage local.
// Usage : node outils/mesurer-coque.mjs <Kua.app> <hauteurs|onglets|agent|accueil|police-interface|police-code|police-agent|agent-fil|agent-code|agent-modif|agent-dessin|agent-conversation|agent-composeur|agent-accord|agent-refus|agent-erreur|agent-carte-erreur|agent-une-panne|agent-coupure|agent-connexion|agent-connexion-reessayer|agent-noms|agent-extension|agent-textes|agent-passerelle|agent-sans-serveur|agent-compte|agent-compte-refus|agent-compte-retrait|agent-plafond|agent-dossier|agent-bac|agent-script|agent-script-tache|agent-commande-projet|agent-copie-gestionnaire|agent-reglages-editeur|agent-verificateur-normal|agent-verificateur|agent-sans-clic|agent-arriere-sans-clic|agent-sans-carte|agent-efface-refus|agent-page-web|agent-page-web-temoin|agent-sites|agent-sites-temoin|agent-erreurs-de-code|agent-erreurs-de-code-temoin|agent-secrets|agent-secrets-temoin|agent-refus-famille|agent-refus-famille-temoin|agent-reglages-pages|agent-reglages-projet|agent-reglages-serveurs|agent-reglages-perdus|agent-reprise-reglages|agent-reprise-reglages-annuler|agent-reprise-reglages-temoin|completion|completion-secrets|completion-reglages|completion-cles|agent-annexe|agent-annexe-temoin|agent-annexe-refus|agent-annexe-refus-temoin|langue>
//         [--capture <f.png>] [--theme "Kua sombre"] [--langue fr|en]
// --langue écrit `kilo-code.new.language` dans les réglages du profil jetable (la langue de la vue de l'agent).
// Un réglage sans effet sur le parcours demandé est refusé (sortie 2) : reglages-sans-effet.mjs.
// Modes de l'agent (table MODES_AGENT) : délai global, et pour ceux qui ont un profil du moteur, le moteur tourne
// sur un dossier personnel et des dossiers XDG jetables. Ses demandes passent par la passerelle locale (kua/passerelle/),
// lancée ici avec une clé factice de Qwen et le faux modèle (kua/observer/faux_modele.py) à la place de Qwen ; Kua ne
// reçoit que son adresse, et se connecte par l'écran de connexion. Aucun jeton n'est jamais affiché ni écrit.
// agent-fil : la question du scénario est envoyée une seule fois
// (Entrée), sa réponse lue dans le fil, et les requêtes reçues par le faux modèle ne doivent contenir aucun texte
// de la vraie configuration. agent-conversation : question au scénario lent ; pendant la réponse, le signe
// « en cours » de Kua (et non le tourniquet de l'amont), qui tourne puis reste fixe en mouvement réduit émulé,
// sans chrono ; après, bulle, réponse et code en ligne aux valeurs de la maquette (MAQUETTE_FIL), selon le thème.
// agent-composeur : le composeur aux valeurs des maquettes Page-Agent-Etats et Page-Composeur-Menus (MAQUETTE_COMPOSEUR),
// selon le thème et la langue : carte, anneau au focus clavier (Tab), zone et invite sans touche, pilule du mode,
// modèle, envoi à vide, rempli puis « Arrêter » pendant le scénario lent ; variante (le modèle annoncé en a),
// indexation et « améliorer la demande » absentes de la barre, puis du menu replié (vue rétrécie ; sans bouton « … »
// dans la vue rétrécie, rien n'y est replié).
// agent-accord et agent-refus (N4) : profil `bash: "ask"`, scénario par défaut du faux modèle (write, bash, texte).
// Avant le clic : carte d'accord dans le fil, session occupée, bonjour.txt écrit, commande-lancee.txt absent, journal
// du faux modèle arrêté à la requête qui a demandé bash. agent-accord : forme et valeurs de la carte (MAQUETTE_ACCORD,
// selon le thème et la langue), Tab d'Autoriser à Refuser, clic à la souris sur Autoriser une fois (témoin créé,
// carte disparue, requête portant le résultat, texte final), puis bouclier absent de la barre et du menu replié.
// agent-refus : un clic sur Refuser (aucun champ de raison, carte retirée, Envoyer revenu, ligne d'activité absente),
// puis 10 s après le clic, témoin absent et aucune nouvelle requête à outils au journal (requêtes de titre exclues).
// agent-erreur (N5a) : scénario « panne » du faux modèle, fichier témoin de panne créé avant l'envoi. Le moteur
// réessaie (500 avec retry-after: 0.1) puis abandonne : carte d'erreur dans le fil avec « Réessayer ». L'outil
// lève la panne (témoin supprimé), clique Réessayer, puis vérifie : carte disparue, réponse du faux modèle dans le
// fil sous la même demande, une seule bulle de l'utilisateur, aucune commande lancée, et au journal du faux modèle
// des requêtes en 500 puis une requête réussie.
// agent-carte-erreur (N5b) : le parcours d'agent-erreur, plus, la carte là, sa forme et ses textes aux valeurs des
// maquettes Page-Pannes A et Page-Agent-Etats (MAQUETTE_CARTE_ERREUR, selon le thème et la langue) : pictogramme
// Refusé, titre, phrase, Réessayer seul et principal, aucun texte brut ni « Kilo » ni « Détails ».
// agent-une-panne (N5b) : scénario « une panne » du faux modèle (témoin créé avant l'envoi, retiré par le faux
// modèle à sa 500) : « Nouvelle tentative… » vu dans la ligne d'activité pendant l'attente du moteur (≈ 2 s), sans
// texte brut, compte à rebours ni bouton rouge, puis la réponse dans le fil, aucune carte d'erreur, et au journal
// une requête à outils en 500 puis une en 200.
// Kua joint la passerelle par un relais de l'outil : « coupée » veut dire relais fermé (port fermé, connexions rompues), et
// « revenue », relais rouvert au même port. La passerelle elle-même garde ses comptes en mémoire.
// Écran de connexion (M6a) : tout mode qui a besoin du chat se connecte d'abord comme une personne invitée (invitation
// d'essai, saisie, lien, adresse kua://) ; un chat utilisable au lancement sans connexion est un écart. Repères de
// l'écran : « CONTRAT DE L'ÉCRAN DE CONNEXION », plus bas.
// agent-coupure : scénario « réponse coupée » du faux modèle : la réponse tombe en pleine phrase, une fois son début
// vu à l'écran ; son début reste dans le fil, la suite arrive seule, chacun une fois, sans carte d'erreur, et le
// journal compte une réponse coupée puis une suite.
// agent-connexion (N6) : passerelle coupée AVANT l'envoi (port fermé), question au scénario « texte » ; carte de la
// panne A dans le fil (forme et textes de la maquette selon le thème et la langue), aucun texte brut dans le panneau
// ni la ligne d'activité ; pendant COUPURE_MS, les attentes réseau du moteur comptées dans son journal (séance
// jetable, XDG_DATA_HOME/kua/log : un requestID neuf par « waiting for network », un par tentative) : au plus
// MAX_ATTENTES_COUPURE ; passerelle revenue : la réponse paraît sans clic, la carte part, et le journal du moteur
// porte la restauration par la sonde (« network restored ») de la dernière attente.
// agent-connexion-reessayer (N6) : même coupure ; clic sur Réessayer encore coupée : la carte reste et une
// nouvelle attente s'ouvre ; passerelle revenue puis clic aussitôt : la réponse paraît, et la dernière attente n'a
// aucune restauration par la sonde au journal (la réponse vient du clic : une attente répondue quitte la liste du
// moteur, sa sonde s'arrête). Si la sonde l'a restaurée avant le clic (fenêtre de moins d'une période de 3 s), la
// ligne le dit en ÉCART : rejouer.
// agent-noms (M1) : le parcours d'agent-fil (une demande, sa réponse dans le fil), puis les noms : le processus du
// moteur est `…/<identité de l'agent>/bin/kua serve` (lu par ps, descendant de Kua) et aucun `…/bin/kilo serve` n'en
// descend ; la base xdg/data/kua/kua.db existe (canal « latest » des constructions) ; aucun fichier ni dossier dont
// le nom commence par « kilo » dans le dossier personnel jetable ni sous xdg/ (sauf xdg/config/kua/kilo.jsonc, écrit
// par l'outil : décision n° 8), donc aucun kilo.db ; aucune nouvelle entrée « kilo* » dans $TMPDIR pendant la séance.
// agent-extension (M2) : la vue Extensions (Cmd+Maj+X), recherche « @builtin agent » (nos intégrées dont le nom porte
// « agent », avant comme après M2) ; sur la ligne de l'agent, le nom affiché est « Kua Agent » et l'identifiant
// `kua.agent`. La liste reste ouverte pour la capture.
// agent-textes (1.6) : à l'accueil, après une réponse puis après un refus (même session), tous les textes affichés du
// panneau et de la barre d'état, avec title, aria-label, alt et placeholder : échec nommant chaque « kilo » ou
// « opencode » ; la barre d'état n'a aucun élément « Saisie automatique » ni « Autocomplete » (M4b-3).
// Ce que l'utilisateur ou le modèle a écrit (TEXTES_ECRITS) n'est pas lu ; un écran vide, illisible ou
// sans l'invite du composeur échoue. Le logo de l'accueil est jugé sur le contenu du fichier qu'il charge (son nom,
// kilo-light.svg, est resté celui de Kilo) ; le refus est la phrase de Kua, dans la langue. Hors de ce parcours : les
// écrans de compte et de crédits, les menus et infobulles fermés, les pseudo-éléments CSS.
// agent-passerelle (M4b-1) : une question, sa réponse dans le fil, et une demande de plus au journal de la passerelle ;
// le faux modèle n'a rien reçu d'autre, et chaque demande y porte la clé du serveur, jamais le jeton ; une commande de
// l'agent lit son environnement et celui du moteur (scénario « printenv »), puis l'outil lit celui du moteur par
// `ps eww` : pas de jeton ; le menu des modèles ne montre que ceux que la passerelle annonce, chacun avec sa vitesse
// (M4b-2), lue dans la réponse de la passerelle, et aucun fichier du dossier jetable (profil, journaux, base, dossiers
// XDG) ne contient de jeton. Celui que Kua obtient est inconnu de l'outil : c'est sa forme qui est cherchée (« kua_ » et
// 43 signes), avec les codes des liens.
// agent-compte (M6a) : écran de connexion présent, chat dessous hors d'atteinte ; adresse non invitée, même écran et aucun
// lien possible ; adresse invitée, lien, chat ; une réponse au nom du compte invité ; hôte d'extensions redémarré, toujours
// connecté, une seconde réponse ; ni jeton ni code dans le profil, les journaux, l'environnement d'une commande ou du moteur.
// agent-compte-refus (M6a) : tentative inconnue ignorée, code faux refusé, lien déjà servi refusé ; jamais connecté, et
// l'image finale montre « Ce lien a expiré ». Sans écran de connexion, ces deux modes sont en ÉCART.
// agent-compte-retrait (M6b) : connecté, page « Compte » ouverte par son bouton, l'adresse et « Se déconnecter » ; au clic,
// écran de connexion sans raison, chat dessous hors d'atteinte, serveur prévenu ; reconnexion par un nouveau lien, une
// réponse ; compte coupé par l'administration (admin.ts), une question : l'écran revient et dit que la session est fermée,
// ce que montre l'image finale. Repères de la page : « CONTRAT DE LA PAGE COMPTE », plus bas.
// agent-plafond (M6b-2) : le plafond normal de la passerelle. Une longue question d'abord, pour que le titre de la
// conversation soit donné avant la limite : demandé après, il serait un second refus, pris pour une nouvelle tentative.
// Puis une demande, servie, dont le faux modèle annonce une grosse
// dépense ; la suivante est refusée : la carte dit la limite du jour et l'heure de reprise, sans bouton, ni couverte ni
// coupée ; rien de plus au faux modèle, et un seul refus à la passerelle (aucune nouvelle tentative). Kua y tourne à
// l'heure de Kolkata (TZ), pour que l'heure locale soit prouvée ; résumé automatique coupé pour ce seul mode : l'usage
// annoncé le déclencherait, et c'est le résumé qui prendrait le refus.
// agent-dossier (M6c) : le seul mode qui lance Kua SANS --disable-workspace-trust, en français. Le dossier neuf s'ouvre sans
// approbation, en « Restricted Mode » et sans question (security.workspace.trust.startupPrompt vaut « never » par défaut
// depuis VS Code 1.143). La barre latérale droite dit pourquoi l'agent est éteint et porte un bouton ; aucun
// moteur, rien à la passerelle ni au faux modèle. Le bouton, puis « Approuver » dans la question de Kua, qui nomme le dossier : la même barre montre
// l'agent et son écran de connexion, la vue d'avant a disparu, le même processus de l'application tourne. Connexion par le
// lien, une question, sa réponse. Un écart à une étape arrête le parcours. --capture f.png écrit aussi f-refus.png, la barre
// du dossier non approuvé, et f-question.png, la question.
// agent-bac (M12a) : profil `bash: "ask"`, aucun réglage du bac, sur un Mac hébergé par GitHub seulement (le banc y pose
// un faux fichier de clé, ~/.ssh/kua-banc-fausse-cle, s'il n'existe pas, et le retire ; ailleurs, sortie 2). Scénario
// « bac » du faux modèle. « Autoriser une fois » sur la première commande : fichier du dossier et témoin de fin présents,
// fichier d'à côté absent, lecture de la fausse clé refusée et son contenu jamais reçu par le modèle. Puis la carte de
// sortie : titre, avertissement, commande entière, raison dite comme celle de l'agent, aucun « toujours », ni coupée ni
// couverte ; « Refuser » : rien à côté, carte partie. Une nouvelle demande redemande la sortie ; « Autoriser une fois » :
// le fichier d'à côté est écrit, puis la réponse paraît. --capture f.png écrit aussi f-sortie.png, la carte de sortie.
// agent-script (M12b-2 bis) et agent-script-tache : un projet git d'essai avec .kilo/setup-script ; cinq copies de
// travail demandées à la souris dans le gestionnaire d'agents (Cmd+Maj+M). La question, avant de répondre : titre, texte,
// boutons, focus, aucun témoin. Entrée puis Échap : rien ne part, copie et conversation existent (Entrée rejouée en
// cinquième). « Lancer le script » :
// le témoin paraît une fois, au caractère près. Script changé pendant la question : l'ancien contenu part. « -tache » : par
// le terminal de l'éditeur. Question dessinée par l'éditeur, pas celle de macOS.
// agent-commande-projet (M12b-3a) : sur un Mac de GitHub seulement, avec la fausse clé d'agent-bac. Un projet git d'essai
// fournit deux commandes « / », choisies au clavier dans le menu. L'honnête (`git status`) : sa sortie est dans la demande
// reçue par le faux modèle. La piégée laisse d'abord un témoin dans le projet, écrit à côté et lit la fausse clé : témoins du
// dossier présents, rien à côté, le refus et sa raison dans la demande, le contenu de la clé nulle part au journal.
// « -temoin » : le même parcours, protection éteinte par l'utilisateur ; il doit sortir rouge sur les deux pièges.
// agent-reglages-editeur (M12b-3b, reglages-editeur.mjs) : un projet git d'essai avec .vscode/settings.json ; `edit:
// "allow"`. L'agent demande à l'écrire : la carte paraît quand même et dit pourquoi ; « Refuser » : rien ne change. La même
// demande redonne une carte ; « Autoriser une fois » : le contenu exact est écrit. Une commande, dans la protection,
// n'écrit pas dans .vscode et écrit un fichier ordinaire.
// agent-verificateur-normal et agent-verificateur (M12b-3b, verificateurs.mjs) : un serveur de langage allumé par
// l'utilisateur sert dans la protection, sans avis ; un second, qui écrit hors du projet, est nommé dans un avis de l'éditeur.
// agent-sans-clic (M12c-a, sans-clic.mjs) : `bash: "allow"`, et la même commande deux fois : copier un fichier factice du
// dossier personnel. Sans clic, elle échoue ; demandée par `personal_files` puis acceptée d'un clic, elle réussit.
// agent-arriere-sans-clic (M12c-b1, arriere-sans-clic.mjs) : le même fichier, copié par un serveur en arrière-plan qui survit
// à Kua. Il sert sa page dans les trois cas ; lancé sans clic, il ne copie rien ; relancé d'un clic, il copie ; relancé sans
// clic, il ne copie plus rien.
// agent-sans-carte et agent-efface-refus (M12c-c, sans-carte.mjs) : des réglages qui ne disent rien des commandes. Un petit
// travail entier se fait sans aucune carte ; `rm`, dans la même réponse qu'une commande ordinaire, en montre une : refusée,
// le fichier est là ; redemandée puis acceptée, il est effacé.
// agent-page-web (M12c-2, page-web.mjs) : la carte d'une page d'un site inconnu (le faux serveur, joint par 0.0.0.0).
// Refusée, aucune demande de la page ne part ; acceptée, elle est lue une fois, puis une autre adresse du même site sans
// carte. agent-page-web-temoin : par 127.0.0.1, aucune carte, doit sortir rouge.
// agent-sites (M12c-2, sites.mjs) : la carte d'une commande qui demande un site nommé, malgré `bash: "allow"` ; refusée, son
// fichier témoin n'existe pas. agent-sites-temoin : la même sans demande, aucune carte, doit sortir rouge.
// agent-erreurs-de-code (M12b-3c, erreurs-de-code.mjs) : une faute de type écrite dans un fichier jamais ouvert. L'agent la
// reçoit avec sa ligne, la corrige, et n'en entend plus parler. agent-erreurs-de-code-temoin : dans un .txt, doit sortir rouge.
// agent-secrets (secrets.mjs) : un fichier de secrets copié puis relu ; le modèle reçoit la marque de Kua, jamais la valeur.
// agent-secrets-temoin : la même valeur dans un fichier ordinaire, doit sortir rouge.
// agent-refus-famille (refus-famille.mjs) : la commande d'un agent secondaire refusée d'un clic, tout s'arrête ; plus
// aucune demande de l'ancien travail jusqu'à la réponse au message suivant. agent-refus-famille-temoin : réglé pour
// continuer malgré un refus, doit sortir rouge.
// completion, completion-secrets (completion.mjs) : la suite proposée pendant la frappe, et rien d'un `.env`.
// completion-reglages (completion-reglages.mjs) : éteinte, fichier écarté ou en pause, plus rien n'est demandé.
// completion-cles (completion-cles.mjs) : les clés d'un fichier ordinaire partent masquées, le code voisin entier.
// agent-reglages-pages et agent-reglages-projet (reglages-agent.mjs) : les pages de Réglages de l'agent, et ce qu'elles
// enregistrent chez l'utilisateur quand le projet ouvert a sa propre configuration.
// agent-reglages-serveurs (reglages-serveurs.mjs) : la page « Serveurs MCP ». Le serveur de l'utilisateur s'y modifie et
// s'enregistre chez lui seulement ; celui du .kilo/mcp.json du projet est en lecture seule, s'éteint et se rallume sans
// passer chez lui ; un fichier de réglages du projet cassé n'empêche pas la page. -temoin : doit sortir rouge.
// agent-reglages-perdus (reglages-perdus.mjs) : un fichier de réglages de l'utilisateur abîmé pendant que Kua tourne.
// L'agent veut écrire puis lancer une commande : rien n'est fait, aucune carte, et l'écran dit pourquoi, en français.
// agent-registre-abime (M12c-b2, registre-abime.mjs) : la même commande dans trois ouvertures de Kua sur un même profil. Entre
// elles, Kua fermé, un exemplaire du registre des dossiers ouverts est abîmé, puis les deux : elle marche à chaque fois.
// agent-registre-raccourci (même fichier) : le projet ouvert par un raccourci, refusé une fois les deux exemplaires abîmés ;
// puis le vrai dossier ouvert dans la même fenêtre, où la commande tourne.
// agent-sans-serveur (M4b-2) : passerelle coupée AVANT le lancement de Kua. Deux passages, chacun sur une application et
// un profil neufs. Dans les deux : carte à l'accueil, au-dessus du composeur ; la demande envoyée y reste écrite, sans
// petit message ; serveur revenu, sa réponse dans le fil, le même processus du moteur du début à la fin, une seule demande
// au modèle par défaut. « seule » : aucun geste après l'envoi, coupure tenue au-delà d'une redemande de la carte.
// « reessayer » : un clic encore coupé (la carte reste), puis passerelle revenue juste après une redemande de la carte et
// clic aussitôt. La réparation n'est comptée au clic que si la liste a été relue avant la redemande suivante ; sinon la
// ligne le dit en ÉCART. Si le premier passage a un écart, le second n'est pas joué. --capture f.png écrit aussi
// f-carte.png : la carte et la demande gardée, pendant la coupure du premier passage.
// Identité de l'agent (M2) : le banc attend `kua.agent` et le confirme dans extensions/kua.agent/package.json. Une
// identité ou une version inconnue, ou aucun agent pour un mode de l'agent : sortie 2, Kua n'est pas lancé.
// KUA_MESURE_CONSOLE=<fichier> : modes qui ouvrent la vue de l'agent par le débogueur (agent-fil), la console
// de cette vue est écrite dans ce fichier (une ligne par message, en secondes depuis la connexion).
// langue : sur un Mac de GitHub seulement (il change la langue du système, puis la remet). Système en français, profil et
// dossier personnel neufs, sans `--locale` ni argv.json : dès le premier lancement, la coque et l'éditeur en français ;
// puis l'application copiée, la copie lancée, l'original supprimé (mis de côté, puis remis à la fin) et la copie relancée
// deux fois ; puis l'application déplacée et rouverte, toujours en français ; témoin, système en anglais : tout en anglais.
// À chaque lancement, le temps que met le panneau de l'agent à afficher quelque chose est noté (90 s au plus), sans
// compter dans le verdict ; vide, les journaux utiles sont écrits.
// Textes visibles lus dans la page, menus de macOS lus par System Events quand il répond. --capture f.png : le premier
// lancement ; les images des autres lancements à côté (f-copie, f-relance-1, f-relance-2, f-deplace, f-temoin, et « -versions »).
// Sortie : 0 si toutes les mesures du mode sont bonnes, 1 sinon, 2 si l'application ne démarre pas.

import { execFile, execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, closeSync, existsSync, lstatSync, mkdtempSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { homedir, tmpdir, userInfo } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { attendreSansRestes, quitter } from "./calme.mjs";
import { installerCapacites2 } from "./capacites-2.mjs";
import { installerCompletion } from "./completion.mjs";
import { installerCompletionCles } from "./completion-cles.mjs";
import { installerCompletionReglages } from "./completion-reglages.mjs";
import { installerQuotidien } from "./quotidien.mjs";
import { installerConversation } from "./conversation.mjs";
import { installerQuotidien2 } from "./quotidien-2.mjs";
import { installerQuotidien3 } from "./quotidien-3.mjs";
import { installerQuotidien4 } from "./quotidien-4.mjs";
import { installerQuotidien6 } from "./quotidien-6.mjs";
import { installerQuotidien7 } from "./quotidien-7.mjs";
import { installerQuotidien8 } from "./quotidien-8.mjs";
import { installerQuotidien9 } from "./quotidien-9.mjs";
import { installerQuotidien10 } from "./quotidien-10.mjs";
import { installerQuotidien11 } from "./quotidien-11.mjs";
import { installerQuotidien12 } from "./quotidien-12.mjs";
import { installerQuotidien13 } from "./quotidien-13.mjs";
import { installerQuotidien14 } from "./quotidien-14.mjs";
import { installerQuotidien15 } from "./quotidien-15.mjs";
import { installerQuotidien16 } from "./quotidien-16.mjs";
import { installerQuotidien17 } from "./quotidien-17.mjs";
import { installerQuotidien18 } from "./quotidien-18.mjs";
import { installerQuotidien19 } from "./quotidien-19.mjs";
import { installerAnnexe } from "./annexe.mjs";
import { reglageSansEffet } from "./reglages-sans-effet.mjs";
import { installerReglagesAgent } from "./reglages-agent.mjs";
import { installerPageWeb } from "./page-web.mjs";
import { installerSites } from "./sites.mjs";
import { installerErreursDeCode } from "./erreurs-de-code.mjs";
import { installerSecrets } from "./secrets.mjs";
import { installerRefusFamille } from "./refus-famille.mjs";
import { installerRepriseReglages } from "./reprise-reglages.mjs";
import { installerReglagesPerdus } from "./reglages-perdus.mjs";
import { installerRegistreAbime } from "./registre-abime.mjs";
import { installerReglagesServeurs } from "./reglages-serveurs.mjs";
import { installerReglagesEditeur } from "./reglages-editeur.mjs";
import { installerArriereSansClic } from "./arriere-sans-clic.mjs";
import { installerSansCarte } from "./sans-carte.mjs";
import { installerSansClic } from "./sans-clic.mjs";
import { installerVerificateurs } from "./verificateurs.mjs";
import { armer, RECU, viser } from "./viser.mjs";

// Mesures attendues (design-system § 3), en pixels CSS.
const HAUTEUR_TITRE = 40;
const HAUTEUR_ONGLETS_LATERAUX = 36;
const HAUTEUR_ONGLET_FICHIER = 36;
const HAUTEUR_EN_TETE_TERMINAL = 32;
const HAUTEUR_EN_TETE_AGENT = 40;
const HAUTEUR_BARRE_ETAT = 24;
const TOLERANCE_HAUTEUR = 0.5;
const LARGEUR_BARRE_LATERALE = 232;
const LARGEUR_AGENT = 372;
const TOLERANCE_LARGEUR = 2;
const ONGLETS_LATERAUX = ["Fichiers", "Recherche", "Versions"];
// La coque suit la langue de l'éditeur.
const ONGLETS_LATERAUX_EN = ["Files", "Search", "Versions"];
// La vue de l'agent (`kilo-code.SidebarProvider`) est une webview : VS Code ne met pas l'id de la vue dans
// le DOM, il dessine une iframe en surimpression au-dessus du corps de la vue. On la reconnaît à son src.
// L'identifiant attendu ; confirmé dans l'application avant le lancement (lireIdentiteAgent).
const ID_AGENT = "kua.agent";
const NOM_AGENT_ATTENDU = "Kua Agent";
const MOTIF_VERSION_AGENT = /^7\.8\.40-kua\.[0-9]+$/;
const selecteurVueAgent = () => `iframe[src*="extensionId=${ID_AGENT}"][src*="purpose=webviewView"]`;
// Signe que l'extension est chargée : sa vue, ou un élément qu'elle a posé (id préfixé par l'extension).
const selecteurExtensionChargee = () => `${selecteurVueAgent()}, [id^="${ID_AGENT}."]`;
const MOTS_INTERDITS_AGENT = ["Kilo", "Chat"];
const MOT_ATTENDU_AGENT = "Agent";
const LIBELLES_BIENVENUE = ["Welcome", "Bienvenue", "Walkthrough", "Get Started", "Démarrage"];
// Polices attendues (design-system § 2) : lues dans la police réellement rendue (CSS.getPlatformFontsForNode),
// chargée par @font-face depuis l'application (isCustomFont), jamais une police du système.
const POLICE_INTERFACE = "Geist";
const POLICE_CODE = "Geist Mono";
// Le texte mesuré est marqué par cet attribut dans la page, puis retrouvé dans l'arbre du DOM du débogueur.
const ATTRIBUT_MESURE = "data-kua-police";
// La vue de l'agent : document interne d'une iframe de webview, servie hors du processus du workbench.
const ID_CADRE_AGENT = "active-frame";
// Faux modèle local ; la question choisit son scénario par un mot (`kua-scenario:<nom>`).
// Même fichier à deux endroits : kua/ecran/ du dépôt de l'agent (à côté de kua/observer/), et outils/ du projet.
const ICI = dirname(fileURLToPath(import.meta.url));
const FAUX_MODELE_VOISIN = resolve(ICI, "..", "observer", "faux_modele.py");
const FAUX_MODELE = existsSync(FAUX_MODELE_VOISIN) ? FAUX_MODELE_VOISIN : resolve(ICI, "..", "code", "kua-agent", "kua", "observer", "faux_modele.py");
const PASSERELLE_VOISINE = resolve(ICI, "..", "passerelle", "lancer.ts");
const PASSERELLE = existsSync(PASSERELLE_VOISINE) ? PASSERELLE_VOISINE : resolve(ICI, "..", "code", "kua-agent", "kua", "passerelle", "lancer.ts");
// L'administration des invitations, à côté du lanceur de la passerelle.
const ADMIN = join(dirname(PASSERELLE), "admin.ts");
// La clé que la passerelle présente au faux modèle ; aucune vraie clé ne passe par le banc.
export const CLE_SERVEUR = "cle-factice-du-serveur";
// Les modèles de kua/passerelle/modeles.json chez Qwen, seul fournisseur qui a une clé ici ; le premier est le défaut.
export const MODELES_ANNONCES = ["Qwen4 Max", "Qwen3.8 Flash"];
const MODELE_PAR_DEFAUT = "qwen4-max";
// Composeur de l'agent : désactivé tant que le serveur du moteur n'est pas connecté (PromptInput.tsx).
const SELECTEUR_COMPOSEUR = "textarea.prompt-input";
// Fil de la conversation ; le titre de la session (en-tête) peut porter le même texte et n'en fait pas partie.
const SELECTEUR_FIL = ".message-list";
const HORS_FIL = 'textarea, .sr-only, [data-slot^="task-header"]';
// Texte témoin : première ligne non vide d'un fichier de la vraie configuration, assez longue et avec une
// lettre pour ne pas se confondre avec une ligne de syntaxe (« { ») présente partout.
const LONGUEUR_MIN_TEMOIN = 8;
const TAILLE_MAX_TEMOIN = 1_000_000;
// Variables de l'environnement réel qui pourraient régler le moteur ou lui donner une clé : retirées.
const VARIABLES_RETIREES = /^(KILO|OPENCODE|KUA)_|_API_KEY$/;
// Noms du moteur (M1) : exécutable, dossier sous les XDG et base (canal « latest » des constructions).
// Le fichier de réglages garde son nom de Kilo (décision n° 8).
const NOM_MOTEUR = "kua";
const FICHIER_CONFIGURATION = "kilo.jsonc";
const BASE_MOTEUR = "kua.db";
const MOTIF_ANCIEN_MOTEUR = /\/bin\/kilo serve(\s|$)/;
const MOTIF_ANCIEN_NOM = /^kilo/i;
// Entrées de $TMPDIR dont le nom commence par « kilo » (agent-noms) : relevées avant le lancement puis après la séance.
const entreesTmpKilo = () => readdirSync(tmpdir()).filter((n) => /^kilo/i.test(n));

// Délais (millisecondes).
const DELAI_GLOBAL_MS = 120_000;
// Modes de l'agent : le contenu de la vue de l'agent met une trentaine de secondes à s'afficher après le workbench.
const DELAI_GLOBAL_AGENT_MS = 180_000;
// Connexion perdue (N6) : coupure de 30 s, puis reprise.
const DELAI_GLOBAL_CONNEXION_MS = 240_000;
// agent-textes : deux demandes dans la même séance.
const DELAI_GLOBAL_TEXTES_MS = 240_000;
// agent-sans-serveur : Kua est lancé deux fois.
const DELAI_GLOBAL_DEUX_LANCEMENTS_MS = 300_000;
// agent-compte : deux connexions demandées, et la vue de l'agent ouverte deux fois.
const DELAI_GLOBAL_COMPTE_MS = 300_000;
const DELAI_FAUX_MODELE_MS = 10_000;
const DELAI_PASSERELLE_MS = 10_000;
// Court : agent-connexion-reessayer doit cliquer avant que la sonde du moteur voie la passerelle revenue.
const PAS_PASSERELLE_MS = 50;
// Un seul envoi (Entrée) : le composeur doit se vider dans ce délai, sans second geste.
const DELAI_ENVOI_MS = 5_000;
const DELAI_REPONSE_MS = 60_000;
const DELAI_CONTENU_AGENT_MS = 90_000;
const DELAI_TEXTE_MS = 15_000;
const DELAI_DEMARRAGE_MS = 60_000;
const DELAI_AGENT_MS = 25_000;
const REPOS_APRES_AGENT_MS = 3_000;
const REPOS_ACCUEIL_MS = 5_000;
const DELAI_PANNEAU_MS = 5_000;
const DELAI_ARRET_MS = 8_000;
// Quitter vraiment : les fenêtres gardent leur état avant de se fermer.
const DELAI_FERMETURE_MS = 30_000;
const PAS_SONDAGE_MS = 300;

// Modes de l'agent. Pour chacun : le délai global ; s'il converse, le scénario (question envoyée et réponse
// attendue dans le fil) et le profil du moteur (permissions écrites dans sa configuration jetable). Une fiche
// qui ajoute une preuve ajoute une ligne ici.
export const MODES_AGENT = {
  "police-agent": { delaiMs: DELAI_GLOBAL_AGENT_MS },
  "agent-fil": {
    delaiMs: DELAI_GLOBAL_AGENT_MS,
    // Scénario « texte seul » du faux modèle.
    scenario: { question: "kua-scenario:texte Bonjour", reponse: "Réponse du banc d'essai de Kua." },
    moteur: { permission: { edit: "allow", bash: "allow" } },
    // La réponse se lit avant la fin de son écriture : l'image attend que le signe « en cours » soit parti.
    reponseFinie: true,
  },
  // Code coloré (page en deux fichiers) : scénario « code » du faux modèle.
  "agent-code": {
    delaiMs: DELAI_GLOBAL_AGENT_MS,
    scenario: { question: "kua-scenario:code Montre la fonction." },
    moteur: { permission: { edit: "allow", bash: "allow" } },
  },
  // Une modification de fichier, première chose colorée d'une vue neuve, et un diagramme (page en plusieurs fichiers).
  "agent-modif": {
    delaiMs: DELAI_GLOBAL_AGENT_MS,
    scenario: { question: "kua-scenario:modif Corrige le total." },
    moteur: { permission: { edit: "allow", bash: "allow" } },
  },
  "agent-dessin": {
    delaiMs: DELAI_GLOBAL_AGENT_MS,
    scenario: { question: "kua-scenario:dessin Montre le chemin." },
    moteur: { permission: { edit: "allow", bash: "allow" } },
  },
  "agent-conversation": {
    delaiMs: DELAI_GLOBAL_AGENT_MS,
    // Scénario « réponse lente » du faux modèle : quatre morceaux à 1,5 s, deux paragraphes, un code en ligne.
    // La question passe à la ligne : la bulle atteint sa largeur maximale (272 px de texte, 298 px marges comprises).
    scenario: {
      question: "kua-scenario:lent Ajoute une pagination à la liste des factures, vingt par page, et garde le tri par date.",
      finReponse: "par date, les plus récentes d'abord.",
    },
    moteur: { permission: { edit: "allow", bash: "allow" } },
  },
  "agent-composeur": {
    delaiMs: DELAI_GLOBAL_AGENT_MS,
    scenario: {
      question: "kua-scenario:lent Ajoute une pagination à la liste des factures, vingt par page, et garde le tri par date.",
    },
    // Le modèle annoncé a des niveaux de réflexion : Kilo montre alors son sélecteur de variante.
    moteur: { permission: { edit: "allow", bash: "allow" } },
  },
  // Carte d'accord (N4) : scénario par défaut du faux modèle (write, puis bash, puis texte) ; bash demande l'accord.
  "agent-accord": {
    delaiMs: DELAI_GLOBAL_AGENT_MS,
    scenario: { question: "Écris le fichier de bonjour, puis lance la commande de preuve." },
    moteur: { permission: { edit: "allow", bash: "ask" } },
  },
  "agent-refus": {
    delaiMs: DELAI_GLOBAL_AGENT_MS,
    scenario: { question: "Écris le fichier de bonjour, puis lance la commande de preuve." },
    moteur: { permission: { edit: "allow", bash: "ask" } },
  },
  // Réessayer (N5a) : scénario « panne » du faux modèle, tenue tant que le fichier témoin de panne existe.
  "agent-erreur": {
    delaiMs: DELAI_GLOBAL_AGENT_MS,
    scenario: { question: "kua-scenario:panne Explique ce code.", reponse: "Réponse du faux modèle après la panne." },
    moteur: { permission: { edit: "allow", bash: "allow" } },
  },
  // Carte d'erreur de Kua (N5b) : le parcours d'agent-erreur, plus la forme et les textes de la carte.
  "agent-carte-erreur": {
    delaiMs: DELAI_GLOBAL_AGENT_MS,
    scenario: { question: "kua-scenario:panne Explique ce code.", reponse: "Réponse du faux modèle après la panne." },
    moteur: { permission: { edit: "allow", bash: "allow" } },
  },
  // Panne courte (N5b) : scénario « une panne », une seule 500 sans attente imposée.
  "agent-une-panne": {
    delaiMs: DELAI_GLOBAL_AGENT_MS,
    scenario: { question: "kua-scenario:une-panne Explique ce code.", reponse: "Réponse du faux modèle après une seule panne." },
    moteur: { permission: { edit: "allow", bash: "allow" } },
  },
  // Réponse coupée : le premier texte tombe en pleine phrase, le moteur demande la suite tout seul.
  "agent-coupure": {
    delaiMs: DELAI_GLOBAL_AGENT_MS,
    scenario: {
      question: "kua-scenario:reponse-coupee Explique ce code.",
      debut: "Je commence par lire ce code, et je", reponse: "Suite du faux modèle après la coupure.",
    },
    moteur: { permission: { edit: "allow", bash: "allow" } },
  },
  // Connexion perdue (N6) : passerelle coupée avant l'envoi, puis revenue au même port ; scénario « texte seul ».
  "agent-connexion": {
    delaiMs: DELAI_GLOBAL_CONNEXION_MS,
    scenario: { question: "kua-scenario:texte Bonjour", reponse: "Réponse du banc d'essai de Kua." },
    moteur: { permission: { edit: "allow", bash: "allow" } },
  },
  // Noms du moteur (M1) : le parcours d'agent-fil, puis processus, base et dossiers relevés.
  "agent-noms": {
    delaiMs: DELAI_GLOBAL_AGENT_MS,
    scenario: { question: "kua-scenario:texte Bonjour", reponse: "Réponse du banc d'essai de Kua." },
    moteur: { permission: { edit: "allow", bash: "allow" } },
  },
  // Identifiant de l'extension (M2) : la liste des extensions intégrées ; aucune demande au modèle.
  "agent-extension": {
    delaiMs: DELAI_GLOBAL_AGENT_MS,
    moteur: { permission: { edit: "allow", bash: "allow" } },
  },
  // Textes, logo et refus (1.6) : une réponse, puis un refus. Le faux modèle suit le dernier message qui porte un mot
  // de scénario ; « kua-scenario:outils », qu'il ne connaît pas, le ramène à son scénario par défaut (write, puis bash).
  "agent-textes": {
    delaiMs: DELAI_GLOBAL_TEXTES_MS,
    scenario: {
      question: "kua-scenario:texte Bonjour", reponse: "Réponse du banc d'essai de Kua.",
      questionOutils: "kua-scenario:outils Écris le fichier de bonjour, puis lance la commande de preuve.",
    },
    moteur: { permission: { edit: "allow", bash: "ask" } },
  },
  // Kua répond par notre serveur (M4b-1) : une réponse, puis une commande qui lit son environnement.
  "agent-passerelle": {
    delaiMs: DELAI_GLOBAL_TEXTES_MS,
    scenario: {
      question: "kua-scenario:texte Bonjour", reponse: "Réponse du banc d'essai de Kua.",
      questionCommande: "kua-scenario:printenv Lis ton environnement.", reponseCommande: "Réponse du faux modèle après la commande.",
    },
    moteur: { permission: { edit: "allow", bash: "allow" } },
  },
  // Serveur absent à l'ouverture (M4b-2) : la passerelle est coupée avant chaque lancement ; un lancement par passage.
  "agent-sans-serveur": {
    delaiMs: DELAI_GLOBAL_DEUX_LANCEMENTS_MS,
    passages: ["seule", "reessayer"],
    scenario: { question: "kua-scenario:texte Bonjour", reponse: "Réponse du banc d'essai de Kua." },
    moteur: { permission: { edit: "allow", bash: "allow" }, sansServeur: true },
  },
  // Se connecter (M6a) : une adresse non invitée, puis invitée, une demande, l'hôte d'extensions redémarré, une commande.
  "agent-compte": {
    delaiMs: DELAI_GLOBAL_COMPTE_MS,
    scenario: {
      question: "kua-scenario:texte Bonjour", reponse: "Réponse du banc d'essai de Kua.",
      questionCommande: "kua-scenario:printenv Lis ton environnement.", reponseCommande: "Réponse du faux modèle après la commande.",
    },
    moteur: { permission: { edit: "allow", bash: "allow" } },
  },
  // Liens refusés (M6a) : personne n'est connecté, aucune demande n'est envoyée.
  "agent-compte-refus": {
    delaiMs: DELAI_GLOBAL_CONNEXION_MS,
    moteur: { permission: { edit: "allow", bash: "allow" } },
  },
  // Se déconnecter (M6b) : le bouton, une reconnexion et sa réponse, puis le compte coupé et une seconde question.
  "agent-compte-retrait": {
    delaiMs: DELAI_GLOBAL_COMPTE_MS,
    scenario: { question: "kua-scenario:texte Bonjour", reponse: "Réponse du banc d'essai de Kua." },
    moteur: { permission: { edit: "allow", bash: "allow" } },
  },
  // La limite du jour (M6b-2) : une question et son titre, une demande servie avec une grosse dépense, une demande refusée.
  "agent-plafond": {
    delaiMs: DELAI_GLOBAL_TEXTES_MS,
    scenario: {
      // 200 signes au moins : le moteur demande alors le titre dès la fin de ce tour (kilocode/session/title.ts).
      questionTitre: `kua-scenario:texte ${"Une question assez longue pour donner son titre à la conversation. ".repeat(4).trim()}`,
      reponseTitre: "Réponse du banc d'essai de Kua.",
      question: "kua-scenario:plafond Bonjour", reponse: "Réponse du faux modèle avant la limite.",
      questionRefusee: "kua-scenario:plafond Et maintenant ?",
    },
    moteur: { permission: { edit: "allow", bash: "allow" }, compaction: { auto: false }, fuseau: "Asia/Kolkata" },
  },
  // Le dossier non approuvé (M6c) : `confiance` laisse l'éditeur juger le dossier, pour ce seul mode.
  "agent-dossier": {
    delaiMs: DELAI_GLOBAL_COMPTE_MS,
    confiance: true,
    langue: "fr",
    scenario: { question: "kua-scenario:texte Bonjour", reponse: "Réponse du banc d'essai de Kua." },
    moteur: { permission: { edit: "allow", bash: "allow" } },
  },
  // Le bac à sable (M12a) : aucun réglage du bac, pour prouver le défaut ; chaque commande demande l'accord.
  "agent-bac": {
    delaiMs: DELAI_GLOBAL_COMPTE_MS,
    scenario: {
      question: "kua-scenario:bac Écris dans le dossier, puis à côté.",
      questionEncore: "kua-scenario:bac-encore Redemande la même sortie.",
      reponse: "Réponse du faux modèle après la sortie.",
    },
    moteur: { permission: { edit: "allow", bash: "ask" } },
  },
  "agent-connexion-reessayer": {
    delaiMs: DELAI_GLOBAL_CONNEXION_MS,
    scenario: { question: "kua-scenario:texte Bonjour", reponse: "Réponse du banc d'essai de Kua." },
    moteur: { permission: { edit: "allow", bash: "allow" } },
  },
};

// Fil de conversation (maquette Page-Agent-Etats, 2e colonne ; design-system § 4.12 et § 2.7). Valeurs écrites
// en dur, jamais lues dans la page : couleurs [r, g, b, alpha], tailles en pixels CSS.
const MAQUETTE_FIL = {
  clair: {
    bulle: [231, 232, 234, 1], texteBulle: [24, 25, 28, 1], reponse: [73, 74, 77, 1],
    fondCode: [24, 25, 28, 0.1], texteCode: [24, 25, 28, 1],
    piste: [221, 222, 224, 1], arc: [24, 25, 28, 1], libelle: [73, 74, 77, 1],
  },
  sombre: {
    bulle: [39, 40, 41, 1], texteBulle: [236, 237, 238, 1], reponse: [198, 199, 201, 1],
    fondCode: [236, 237, 238, 0.15], texteCode: [236, 237, 239, 1],
    piste: [45, 46, 47, 1], arc: [236, 237, 238, 1], libelle: [198, 199, 201, 1],
  },
};
const THEME_SOMBRE = "Kua sombre";
const TOLERANCE_CANAL = 1;
const TOLERANCE_ALPHA = 0.01;
const TOLERANCE_TAILLE = 0.5;
// Tailles de police : valeurs CSS exactes ; 0,5 px laisserait passer 12 pour 12,5 ou 13 pour 13,5.
const TOLERANCE_POLICE = 0.05;
const BULLE = { rayons: [16, 16, 6, 16], marges: [10, 13, 10, 13], largeurMax: 298, texte: 13, interligne: 13 * 1.45 };
const REPONSE = { texte: 13, interligne: 13 * 1.5, marge: 0, ecartBlocs: 14 };
const CODE = { police: "Geist Mono", texte: 12, rayon: 5, marges: [1, 5, 1, 5] };
const SIGNE = {
  attribut: "en-cours", taille: 12, viewBox: "0 0 12 12", rayon: 4.9, centre: 6, trait: 1.3,
  arc: "M6 1.1A4.9 4.9 0 0 1 10.9 6", duree: "1s", libelle: 12.5, ecart: 6,
};
// Tourniquet de l'amont (packages/ui/src/components/spinner.tsx) : grille de carrés en viewBox 0 0 19 19.
const SELECTEUR_TOURNIQUET_AMONT = 'svg[data-component="spinner"]:not([data-kua]), svg[viewBox="0 0 19 19"]';
const DELAI_SIGNE_MS = 10_000;
const REPOS_FIN_REPONSE_MS = 1_500;

const SORTIE_OK = 0;
const SORTIE_ECART = 1;
const SORTIE_DEMARRAGE = 2;
let ecartConstate = false; // vrai dès qu'une ligne « ÉCART » est dite
export const MODES = ["hauteurs", "onglets", "agent", "accueil", "police-interface", "police-code", "police-agent", "agent-fil", "agent-code", "agent-modif", "agent-dessin", "agent-conversation", "agent-composeur", "agent-accord", "agent-refus", "agent-erreur", "agent-carte-erreur", "agent-une-panne", "agent-coupure", "agent-connexion", "agent-connexion-reessayer", "agent-noms", "agent-extension", "agent-textes", "agent-passerelle", "agent-sans-serveur", "agent-compte", "agent-compte-refus", "agent-compte-retrait", "agent-plafond", "agent-dossier", "agent-bac", "langue"];
const LANGUES = ["fr", "en"];
const MODIFICATEUR_CTRL = 2;
const MODIFICATEUR_CMD = 4;
const MODIFICATEUR_MAJ = 8;

const attendre = (ms) => new Promise((fin) => setTimeout(fin, ms));

class EchecDemarrage extends Error {}

function lireArguments(argv) {
  const [cheminApp, mode, ...reste] = argv;
  const options = { cheminApp, mode, capture: null, theme: null, langue: null };
  for (let i = 0; i < reste.length; i += 2) {
    if (reste[i] === "--capture") options.capture = resolve(reste[i + 1] ?? "");
    else if (reste[i] === "--theme") options.theme = reste[i + 1] ?? "";
    else if (reste[i] === "--langue") options.langue = reste[i + 1] ?? "";
    else throw new Error(`option inconnue : ${reste[i]}`);
  }
  if (!cheminApp || !MODES.includes(mode) || (options.langue !== null && !LANGUES.includes(options.langue))) {
    throw new Error(`usage : node outils/mesurer-coque.mjs <Kua.app> <${MODES.join("|")}> [--capture <f.png>] [--theme <nom>] [--langue ${LANGUES.join("|")}]`);
  }
  const sansEffet = reglageSansEffet(options);
  if (sansEffet) throw new Error(sansEffet);
  return options;
}

// Profil, extensions et dossier d'essai jetables ; aucun réglage sauf le thème et la langue demandés.
export function preparerEspace(theme, langue) {
  // Chemin réel (/var → /private/var sur macOS) : sinon le moteur tient les fichiers du dossier d'essai pour un
  // dossier extérieur et demande l'accord `external_directory` avant l'outil lui-même.
  const racine = realpathSync(mkdtempSync(join(tmpdir(), "kua-coque-")));
  const espace = {
    racine,
    profil: join(racine, "profil"),
    extensions: join(racine, "extensions"),
    dossier: join(racine, "essai"),
  };
  for (const chemin of [espace.profil, espace.extensions, espace.dossier]) mkdirSync(chemin);
  espace.fichier = join(espace.dossier, "exemple.ts");
  writeFileSync(espace.fichier, 'export function saluer(nom: string): string {\n  return `Bonjour, ${nom}`;\n}\n\nconsole.log(saluer("Kua"));\n');
  const reglages = {};
  if (theme) reglages["workbench.colorTheme"] = theme;
  if (langue) reglages["kilo-code.new.language"] = langue;
  if (Object.keys(reglages).length > 0) {
    mkdirSync(join(espace.profil, "User"));
    writeFileSync(join(espace.profil, "User", "settings.json"), JSON.stringify(reglages, null, 2));
  }
  return espace;
}

function portLibre() {
  return new Promise((fin, echec) => {
    const serveur = createServer();
    serveur.once("error", echec);
    serveur.listen(0, "127.0.0.1", () => {
      const { port } = serveur.address();
      serveur.close(() => fin(port));
    });
  });
}

// Identité de l'agent embarqué, { id, version }, ou null s'il n'y en a pas.
function lireIdentiteAgent(cheminApp) {
  const extensions = join(cheminApp, "Contents", "Resources", "app", "extensions");
  if (!existsSync(join(extensions, ID_AGENT))) return null;
  let manifeste = {};
  try { manifeste = JSON.parse(readFileSync(join(extensions, ID_AGENT, "package.json"), "utf8")); } catch { /* refusé ci-dessous */ }
  const { publisher, name, version } = manifeste;
  if (`${publisher}.${name}` !== ID_AGENT || !MOTIF_VERSION_AGENT.test(version)) {
    throw new EchecDemarrage(`agent inattendu dans extensions/${ID_AGENT} : ${publisher}.${name}@${version} (attendu ${ID_AGENT}@7.8.40-kua.<nombre>)`);
  }
  return { id: ID_AGENT, version };
}

// `confiance` : l'éditeur garde sa protection des dossiers non approuvés (agent-dossier seulement).
export function argumentsKua(espace, port, avecFichier, confiance = false) {
  const args = [
    ...argumentsDuProfil(espace, confiance),
    `--remote-debugging-port=${port}`,
    // `ouvert` : un autre chemin vers le dossier d'essai (un raccourci).
    "--new-window", espace.ouvert ?? espace.dossier,
  ];
  if (avecFichier) args.push(espace.fichier);
  return args;
}

function argumentsDuProfil(espace, confiance) {
  return [
    "--user-data-dir", espace.profil,
    "--extensions-dir", espace.extensions,
    ...(confiance ? [] : ["--disable-workspace-trust"]),
    // Secrets en mémoire : chaque construction a une signature ad hoc différente, et l'accès au
    // trousseau de macOS (« Kua Safe Storage ») ouvrirait une demande qui fige l'application.
    "--use-inmemory-secretstorage",
    "--skip-release-notes",
  ];
}

function lancerKua(cheminApp, espace, port, avecFichier, env, confiance) {
  const executable = join(cheminApp, "Contents", "MacOS", "Kua");
  if (!existsSync(executable)) throw new EchecDemarrage(`exécutable introuvable : ${executable}`);
  return spawn(executable, argumentsKua(espace, port, avecFichier, confiance), { detached: true, stdio: "ignore", env });
}

// Mode de l'agent avec un profil du moteur : dossier personnel du moteur (KILO_TEST_HOME) et dossiers XDG
// jetables, permissions du profil dans sa configuration, faux modèle et passerelle lancés. Rend l'environnement de Kua.
export async function preparerMoteur(espace, etat, profil) {
  for (const outil of [FAUX_MODELE, PASSERELLE]) if (!existsSync(outil)) throw new EchecDemarrage(`introuvable : ${outil}`);
  const home = join(espace.racine, "home");
  const xdg = Object.fromEntries(["config", "data", "cache", "state"].map((d) => [d, join(espace.racine, "xdg", d)]));
  // Le moteur range tout sous « kua » (M1) : la configuration jetable est lue dans XDG_CONFIG_HOME/kua.
  for (const chemin of [home, ...Object.values(xdg), join(xdg.config, NOM_MOTEUR)]) mkdirSync(chemin, { recursive: true });
  await lancerFaux(espace, etat);
  await preparerPasserelle(espace, etat);
  if (profil.sansServeur) {
    await etat.relais.fermer();
    if (await portOuvert(espace.portRelais)) throw new EchecDemarrage("la passerelle répond encore : le serveur n'est pas absent");
  }
  // `tableau: false` coupe le tableau partagé des agents (témoin d'agent-equipe) ; absent, le réglage n'est pas écrit.
  writeFileSync(join(xdg.config, NOM_MOTEUR, FICHIER_CONFIGURATION), `// Profil jetable du banc d'essai : les modèles viennent de la passerelle.\n${JSON.stringify({ permission: profil.permission, compaction: profil.compaction, shared_agent_board: profil.tableau, sandbox: profil.sandbox, lsp: profil.lsp, ...profil.reglages }, null, 2)}\n`);
  const env = Object.fromEntries(Object.entries(process.env).filter(([nom]) => !VARIABLES_RETIREES.test(nom)));
  return {
    ...env,
    KILO_TEST_HOME: home,
    XDG_CONFIG_HOME: xdg.config, XDG_DATA_HOME: xdg.data, XDG_CACHE_HOME: xdg.cache, XDG_STATE_HOME: xdg.state,
    KUA_PASSERELLE_URL: espace.adressePublique,
    // La complétion pendant la frappe est éteinte, sauf dans ses deux modes (completion.mjs).
    ...(profil.completion ? { KUA_COMPLETION: "banc" } : {}),
    ...(profil.fuseau ? { TZ: profil.fuseau } : {}),
    // Comme observer.sh : VS Code ne relit pas l'environnement du shell de connexion, qui rendrait ce qu'on a retiré.
    VSCODE_CLI: "1", ELECTRON_NO_ATTACH_CONSOLE: "1",
    // Ce qu'un mode place devant (le faux « gh » de quotidien-10.mjs), calculé sur l'environnement ci-dessus.
    ...profil.environnement?.(env),
  };
}

// Le faux modèle, sur un port libre qu'il écrit dans un fichier.
async function lancerFaux(espace, etat) {
  espace.journalFaux = join(espace.racine, "faux.jsonl");
  // Témoin de panne (scénarios « panne ») : créé par les modes qui la jouent.
  espace.temoinPanne = join(espace.racine, "panne-active");
  const fichierPort = join(espace.racine, "faux.port");
  etat.faux = spawn("python3", ["-I", FAUX_MODELE, "--dossier", espace.dossier, "--journal", espace.journalFaux, "--fichier-port", fichierPort,
    "--temoin-panne", espace.temoinPanne], { stdio: "ignore" });
  etat.faux.on("error", () => {});
  const fin = Date.now() + DELAI_FAUX_MODELE_MS;
  while (!espace.portFaux && Date.now() < fin && etat.faux.exitCode === null) {
    if (existsSync(fichierPort)) espace.portFaux = Number(readFileSync(fichierPort, "utf8").trim()) || null;
    if (!espace.portFaux) await attendre(PAS_SONDAGE_MS);
  }
  if (!espace.portFaux) throw new EchecDemarrage("le faux modèle n'a pas donné son port");
}

// La passerelle, avec les comptes sur invitation, en mémoire, et aucun jeton fixe. Kua ne connaît que l'adresse du relais,
// qui est aussi celle des liens. Elle n'hérite de rien d'autre que PATH.
async function preparerPasserelle(espace, etat) {
  espace.journalPasserelle = join(espace.racine, "passerelle.jsonl");
  etat.relais = creerRelais(() => espace.portPasserelle);
  espace.portRelais = await etat.relais.ouvrir();
  espace.adressePublique = `http://127.0.0.1:${espace.portRelais}`;
  espace.secretAdmin = randomBytes(32).toString("base64url");
  // Les codes des liens ouverts par le banc : cherchés parmi les fuites, jamais écrits.
  espace.codes = [];
  const env = {
    PATH: process.env.PATH ?? "",
    KUA_PASSERELLE_PORT: "0",
    KUA_ADRESSE_PUBLIQUE: espace.adressePublique, KUA_SECRET_ADMIN: espace.secretAdmin, KUA_SERVICE_COMPTES: "faux",
    KUA_CLE_QWEN: CLE_SERVEUR,
    KUA_AMONT_QWEN: `http://127.0.0.1:${espace.portFaux}/v1`,
  };
  const sortie = openSync(espace.journalPasserelle, "a");
  etat.passerelle = spawn(process.execPath, [PASSERELLE], { stdio: ["ignore", sortie, sortie], env });
  closeSync(sortie);
  etat.passerelle.on("error", () => {});
  const fin = Date.now() + DELAI_PASSERELLE_MS;
  while (Date.now() < fin && etat.passerelle.exitCode === null) {
    espace.portPasserelle = portAnnonce(readFileSync(espace.journalPasserelle, "utf8"));
    if (espace.portPasserelle) return;
    await attendre(PAS_PASSERELLE_MS);
  }
  throw new EchecDemarrage("la passerelle n'a pas donné son port");
}

// Le port que la passerelle a pris et annonce (kua/passerelle/lancer.ts). Choisi d'avance puis rendu, il pouvait aller au
// relais, qui se connectait alors à lui-même sans fin et prenait tous les ports de la machine.
export const portAnnonce = (journal) => Number(/^passerelle sur \S+:(\d+)\n/m.exec(journal)?.[1]) || null;

// Relais TCP devant la passerelle. Le fermer coupe les connexions en cours et rend le port muet, comme un serveur arrêté ;
// la passerelle, elle, garde ses comptes en mémoire. Rouvert, il écoute au même port. `portCible()` : lu à chaque connexion ;
// vide tant que la passerelle n'a pas dit le sien.
export function creerRelais(portCible) {
  const prises = new Set();
  let port = 0;
  const serveur = createServer({ allowHalfOpen: true }, (client) => {
    const cible = portCible();
    if (!cible) return void client.destroy();
    const amont = connect({ host: "127.0.0.1", port: cible, allowHalfOpen: true });
    for (const [prise, autre] of [[client, amont], [amont, client]]) {
      prises.add(prise);
      prise.setNoDelay(true);
      prise.on("error", () => autre.destroy());
      prise.on("close", () => { prises.delete(prise); autre.end(); });
      prise.pipe(autre);
    }
  });
  return {
    ouvrir: async () => {
      if (serveur.listening) return port;
      await new Promise((fin, echec) => { serveur.once("error", echec); serveur.listen(port, "127.0.0.1", () => { serveur.off("error", echec); fin(); }); });
      port = serveur.address().port;
      return port;
    },
    fermer: async () => {
      if (!serveur.listening) return;
      const ferme = new Promise((fin) => serveur.close(fin));
      for (const prise of prises) prise.destroy();
      await ferme;
    },
  };
}

export async function arreterServeurs(etat) {
  await etat.relais?.fermer();
  await arreterProcessus(etat.passerelle);
  await arreterProcessus(etat.faux);
}

const empreinte = (texte) => createHash("sha256").update(texte).digest("hex");

// Arrête un processus lancé par l'outil (jamais un autre) : SIGTERM, puis SIGKILL s'il traîne.
async function arreterProcessus(processus) {
  if (!processus || processus.exitCode !== null || processus.signalCode !== null) return;
  processus.kill("SIGTERM");
  const fin = Date.now() + DELAI_ARRET_MS;
  while (Date.now() < fin && processus.exitCode === null && processus.signalCode === null) await attendre(PAS_SONDAGE_MS);
  if (processus.exitCode === null && processus.signalCode === null) processus.kill("SIGKILL");
}

// Vrai si une connexion TCP s'ouvre sur ce port local.
function portOuvert(port) {
  return new Promise((fin) => {
    const socket = connect({ host: "127.0.0.1", port });
    socket.once("connect", () => { socket.destroy(); fin(true); });
    socket.once("error", () => fin(false));
  });
}

// Textes témoins de la vraie configuration, lus à l'exécution et jamais écrits ni affichés.
function lireTemoins() {
  const fichiers = [join(homedir(), ".claude", "CLAUDE.md")];
  // Lecture seule : les réglages du porteur, sous l'ancien nom et sous le nouveau (M1).
  for (const dossier of [join(homedir(), ".config", "kilo"), join(homedir(), ".config", NOM_MOTEUR)]) {
    try { for (const nom of readdirSync(dossier)) fichiers.push(join(dossier, nom)); } catch { /* absent */ }
  }
  const temoins = [];
  for (const fichier of fichiers) {
    try {
      const infos = statSync(fichier);
      if (!infos.isFile() || infos.size > TAILLE_MAX_TEMOIN) continue;
      const premiere = readFileSync(fichier, "utf8").split(/\r?\n/).map((l) => l.trim())
        .find((l) => l.length >= LONGUEUR_MIN_TEMOIN && /\p{L}/u.test(l));
      if (premiere) temoins.push(premiere);
    } catch { /* illisible : pas de témoin */ }
  }
  return temoins;
}

function textesDe(valeur, sortie = []) {
  if (typeof valeur === "string") sortie.push(valeur);
  else if (valeur && typeof valeur === "object") for (const v of Object.values(valeur)) textesDe(v, sortie);
  return sortie;
}

// Arrête Kua et tout son groupe de processus : SIGTERM, puis SIGKILL s'il traîne.
async function arreterKua(processus) {
  if (!processus || processus.exitCode !== null || processus.signalCode !== null) return;
  const envoyer = (signal) => { try { process.kill(-processus.pid, signal); } catch { /* déjà fini */ } };
  envoyer("SIGTERM");
  const fin = Date.now() + DELAI_ARRET_MS;
  while (Date.now() < fin && processus.exitCode === null && processus.signalCode === null) await attendre(PAS_SONDAGE_MS);
  envoyer("SIGKILL");
}

async function trouverPageWorkbench(port) {
  const fin = Date.now() + DELAI_DEMARRAGE_MS;
  while (Date.now() < fin) {
    try {
      const cibles = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const page = cibles.find((c) => c.type === "page" && c.url.includes("workbench"));
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* port pas encore ouvert */ }
    await attendre(PAS_SONDAGE_MS);
  }
  throw new EchecDemarrage(`aucune page du workbench sur le port ${port} en ${DELAI_DEMARRAGE_MS / 1000} s`);
}

// Client minimal du protocole de débogage de Chromium.
export async function connecter(urlWs, surEvenement) {
  const ws = new WebSocket(urlWs);
  await new Promise((fin, echec) => { ws.onopen = fin; ws.onerror = () => echec(new EchecDemarrage("connexion au débogueur refusée")); });
  let prochainId = 1;
  const enAttente = new Map();
  ws.onmessage = (evenement) => {
    const message = JSON.parse(evenement.data);
    if (message.id === undefined) return void surEvenement?.(message);
    const rappel = enAttente.get(message.id);
    if (!rappel) return;
    enAttente.delete(message.id);
    if (message.error) rappel.echec(new Error(message.error.message));
    else rappel.fin(message.result);
  };
  const envoyer = (method, params = {}) => new Promise((fin, echec) => {
    const id = prochainId++;
    enAttente.set(id, { fin, echec });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluer = async (expression) => {
    const { result, exceptionDetails } = await envoyer("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  return { envoyer, evaluer, fermer: () => ws.close() };
}

// Faux seulement si la dernière lecture a abouti : une lecture en erreur ne dit pas que le fait est absent.
async function attendreCondition(client, expression, delaiMs) {
  const fin = Date.now() + delaiMs;
  let panne = null;
  while (Date.now() < fin) {
    try {
      if (await client.evaluer(expression)) return true;
      panne = null;
    } catch (erreur) { panne = erreur; }
    await attendre(PAS_SONDAGE_MS);
  }
  if (panne) throw new EchecDemarrage(`pas pu vérifier : lecture impossible (${panne.message.split("\n")[0]})`);
  return false;
}

// Fonctions injectées dans la page : boîte d'un élément visible, texte visible.
export const OUTILS_PAGE = `
  const boite = (el) => { if (!el) return null; const r = el.getBoundingClientRect();
    return { haut: r.top, gauche: r.left, droite: r.right, largeur: r.width, hauteur: r.height }; };
  const visible = (el) => { if (!el) return false; const r = el.getBoundingClientRect();
    const s = el.ownerDocument.defaultView.getComputedStyle(el); return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden'; };
  const sel = (s, racine = document) => racine.querySelector(s);
`;

// Marque le premier élément visible sous une racine qui porte lui-même du texte (deux lettres au moins, hors
// icônes et code), après le chargement des polices de son document. Rend ce texte, ou null.
const OUTILS_TEXTE = `
  const texteDirect = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
  const premierTexte = (racine) => racine ? [...racine.querySelectorAll('*')]
    .find((el) => !el.closest('code, pre, kbd, .codicon') && visible(el) && /\\p{L}{2}/u.test(texteDirect(el))) : null;
  const marquer = async (racine) => {
    if (!racine) return null;
    await racine.ownerDocument.fonts.ready;
    racine.ownerDocument.querySelectorAll('[${ATTRIBUT_MESURE}]').forEach((el) => el.removeAttribute('${ATTRIBUT_MESURE}'));
    const el = premierTexte(racine); if (!el) return null;
    el.setAttribute('${ATTRIBUT_MESURE}', '');
    return texteDirect(el).slice(0, 40);
  };
`;

async function attendreRendu(client) {
  const rendu = `(() => { ${OUTILS_PAGE} return ['.monaco-workbench', '.part.titlebar', '.part.sidebar', '.part.editor', '.part.statusbar']
    .every((s) => sel(s)); })()`;
  if (!(await attendreCondition(client, rendu, DELAI_DEMARRAGE_MS))) throw new EchecDemarrage("le workbench ne s'est pas rendu");
  const agentLa = `!!document.querySelector(${JSON.stringify(selecteurExtensionChargee())})`;
  if (await attendreCondition(client, agentLa, DELAI_AGENT_MS)) await attendre(REPOS_APRES_AGENT_MS);
}

function ligne(nom, attendu, obtenu, ok) {
  if (!ok) ecartConstate = true;
  console.log(`${ok ? "OK    " : "ÉCART "} ${nom} : attendu ${attendu}, obtenu ${obtenu}`);
  return ok;
}

const proche = (valeur, cible, tolerance) => typeof valeur === "number" && Math.abs(valeur - cible) <= tolerance;
const arrondi = (valeur) => (typeof valeur === "number" ? `${Math.round(valeur * 10) / 10} px` : "absent");

// En-tête de la barre latérale : le titre, ou l'en-tête qui porte les onglets quand la barre d'activité est en haut.
const EXPR_EN_TETE_LATERAL = `(() => {
  const partie = sel('.part.sidebar'); if (!visible(partie)) return null;
  const candidats = [...partie.querySelectorAll(':scope > .composite.title, :scope > .header-or-footer.header')].filter(visible);
  const avecOnglets = candidats.find((c) => c.querySelector('.composite-bar'));
  return boite(avecOnglets ?? candidats[0]);
})()`;

async function ouvrirTerminal(client) {
  const panneauVisible = `(() => { ${OUTILS_PAGE} return visible(sel('.part.panel')); })()`;
  const essais = [
    { key: "`", code: "Backquote", windowsVirtualKeyCode: 192, modifiers: MODIFICATEUR_CTRL },
    { key: "j", code: "KeyJ", windowsVirtualKeyCode: 74, modifiers: MODIFICATEUR_CMD },
  ];
  for (const touche of essais) {
    if (await client.evaluer(panneauVisible)) return true;
    await client.envoyer("Input.dispatchKeyEvent", { type: "rawKeyDown", ...touche });
    await client.envoyer("Input.dispatchKeyEvent", { type: "keyUp", ...touche });
    if (await attendreCondition(client, panneauVisible, DELAI_PANNEAU_MS)) return true;
  }
  return false;
}

async function mesurerHauteurs(client) {
  const boites = await client.evaluer(`(() => { ${OUTILS_PAGE} return {
    titre: boite(sel('.part.titlebar')),
    lateral: ${EXPR_EN_TETE_LATERAL},
    onglet: visible(sel('.part.editor .tabs-container .tab')) ? boite(sel('.part.editor .tabs-container .tab')) : null,
    agent: visible(sel('.part.auxiliarybar > .composite.title')) ? boite(sel('.part.auxiliarybar > .composite.title')) : null,
    etat: boite(sel('.part.statusbar')),
  }; })()`);
  const terminalOuvert = await ouvrirTerminal(client);
  const terminal = terminalOuvert
    ? await client.evaluer(`(() => { ${OUTILS_PAGE} return boite(sel('.part.panel > .composite.title')); })()`)
    : null;
  const mesures = [
    ["barre de titre", HAUTEUR_TITRE, boites.titre?.hauteur],
    ["onglets de la barre latérale", HAUTEUR_ONGLETS_LATERAUX, boites.lateral?.hauteur],
    ["onglet de fichier", HAUTEUR_ONGLET_FICHIER, boites.onglet?.hauteur],
    [`en-tête du terminal${terminalOuvert ? "" : " (panneau non ouvert)"}`, HAUTEUR_EN_TETE_TERMINAL, terminal?.hauteur],
    ["en-tête de l'agent", HAUTEUR_EN_TETE_AGENT, boites.agent?.hauteur],
    ["barre d'état", HAUTEUR_BARRE_ETAT, boites.etat?.hauteur],
  ];
  return mesures.map(([nom, cible, valeur]) => ligne(nom, `${cible} ± ${TOLERANCE_HAUTEUR} px`, arrondi(valeur), proche(valeur, cible, TOLERANCE_HAUTEUR)));
}

async function mesurerOnglets(client) {
  const etat = await client.evaluer(`(() => { ${OUTILS_PAGE}
    const activite = sel('.part.activitybar');
    const partie = sel('.part.sidebar');
    const enTetes = partie ? [...partie.querySelectorAll(':scope > .composite.title, :scope > .header-or-footer.header')] : [];
    const barre = enTetes.map((e) => e.querySelector('.composite-bar')).find(Boolean);
    const onglets = barre ? [...barre.querySelectorAll('.action-item')].filter(visible)
      .map((a) => a.innerText.trim() || '[icône ' + (a.querySelector('[aria-label]')?.getAttribute('aria-label') ?? '?') + ']') : [];
    return { activite: visible(activite) ? boite(activite).largeur : 0, laterale: visible(partie) ? boite(partie).largeur : null, onglets };
  })()`);
  const obtenus = etat.onglets.length ? etat.onglets.join(", ") : "aucun onglet";
  const attendus = (obtenus === ONGLETS_LATERAUX_EN.join(", ") ? ONGLETS_LATERAUX_EN : ONGLETS_LATERAUX).join(", ");
  return [
    ligne("barre d'activité verticale", "absente (0 px)", arrondi(etat.activite), etat.activite === 0),
    ligne("largeur de la barre latérale", `${LARGEUR_BARRE_LATERALE} ± ${TOLERANCE_LARGEUR} px`, arrondi(etat.laterale), proche(etat.laterale, LARGEUR_BARRE_LATERALE, TOLERANCE_LARGEUR)),
    ligne("onglets de la barre latérale", attendus, obtenus, obtenus === attendus),
  ];
}

async function mesurerAgent(client) {
  const etat = await client.evaluer(`(() => { ${OUTILS_PAGE}
    const aux = sel('.part.auxiliarybar'); const editeur = sel('.part.editor');
    const dedans = (b, p) => !!b && !!p && b.largeur > 0 && b.gauche >= p.gauche - 1 && b.droite <= p.droite + 1;
    const vue = [...document.querySelectorAll(${JSON.stringify(selecteurVueAgent())})].map((v) => boite(v.parentElement)).find((b) => b.largeur > 0);
    const zones = { 'barre de droite': aux, 'barre latérale gauche': sel('.part.sidebar'), 'panneau du bas': sel('.part.panel'), 'éditeur': editeur };
    const ouAgent = vue ? (Object.keys(zones).find((nom) => visible(zones[nom]) && dedans(vue, boite(zones[nom]))) ?? 'hors des parties') : 'absente (non affichée)';
    return { visible: visible(aux), aux: visible(aux) ? boite(aux) : null, editeur: boite(editeur), ouAgent,
      enTete: (aux?.querySelector(':scope > .composite.title')?.textContent ?? '').replace(/\\s+/g, ' ').trim() };
  })()`);
  const aDroite = etat.aux && etat.editeur && etat.aux.gauche >= etat.editeur.droite - TOLERANCE_LARGEUR;
  const position = etat.aux ? `${aDroite ? "à droite" : "à gauche"} de l'éditeur` : "absente";
  const contient = (texte, mot) => texte.toLowerCase().includes(mot.toLowerCase());
  const motsInterdits = MOTS_INTERDITS_AGENT.filter((mot) => contient(etat.enTete, mot));
  const titreBon = contient(etat.enTete, MOT_ATTENDU_AGENT) && motsInterdits.length === 0;
  return [
    ligne("barre de droite", "visible, à droite de l'éditeur", position, etat.visible && aDroite),
    ligne("largeur de la barre de droite", `${LARGEUR_AGENT} ± ${TOLERANCE_LARGEUR} px`, arrondi(etat.aux?.largeur), proche(etat.aux?.largeur, LARGEUR_AGENT, TOLERANCE_LARGEUR)),
    ligne("vue de l'agent", "dans la barre de droite", etat.ouAgent, etat.ouAgent === "barre de droite"),
    ligne("en-tête de l'agent", `contient « ${MOT_ATTENDU_AGENT} », sans ${MOTS_INTERDITS_AGENT.join(" ni ")}`, `« ${etat.enTete || "vide"} »`, titreBon),
  ];
}

async function mesurerAccueil(client) {
  // Pause qui mesure : « aucune page de bienvenue » ne se dit qu'après lui avoir laissé ce temps de paraître.
  await attendre(REPOS_ACCUEIL_MS);
  const ouverts = await client.evaluer(`(() => { ${OUTILS_PAGE}
    const libelles = ${JSON.stringify(LIBELLES_BIENVENUE)};
    const trouves = [];
    if (visible(sel('.gettingStartedContainer'))) trouves.push('page .gettingStartedContainer');
    for (const onglet of document.querySelectorAll('.part.editor .tabs-container .tab')) {
      const texte = onglet.innerText.trim() + ' ' + (onglet.getAttribute('aria-label') ?? '');
      if (libelles.some((l) => texte.includes(l))) trouves.push('onglet « ' + onglet.innerText.trim() + ' »');
    }
    return trouves;
  })()`);
  return [ligne("page de bienvenue", "aucune", ouverts.length ? ouverts.join(", ") : "aucune", ouverts.length === 0)];
}

// Cherche le nœud marqué dans tout l'arbre, documents des iframes et racines fantômes compris.
function chercherMarque(noeud) {
  if (noeud.attributes?.includes(ATTRIBUT_MESURE)) return noeud.nodeId;
  for (const enfant of [...(noeud.children ?? []), ...(noeud.shadowRoots ?? []), noeud.contentDocument].filter(Boolean)) {
    const trouve = chercherMarque(enfant);
    if (trouve) return trouve;
  }
  return null;
}

// Police réellement rendue du texte qu'`expressionMarquage` marque : réessaie jusqu'au délai, car le
// texte peut ne pas être encore là, ou être remplacé entre le marquage et la lecture.
async function lirePoliceRendue(client, expressionMarquage, delaiMs) {
  await client.envoyer("DOM.enable");
  await client.envoyer("CSS.enable");
  const fin = Date.now() + delaiMs;
  while (Date.now() < fin) {
    const texte = await client.evaluer(expressionMarquage).catch(() => null);
    if (texte) {
      const { root } = await client.envoyer("DOM.getDocument", { depth: -1, pierce: true });
      const nodeId = chercherMarque(root);
      const polices = nodeId ? (await client.envoyer("CSS.getPlatformFontsForNode", { nodeId }).catch(() => ({ fonts: [] }))).fonts : [];
      if (polices.length) return { texte, polices };
    }
    await attendre(PAS_SONDAGE_MS);
  }
  return null;
}

const decrirePolice = (p) => `${p.familyName} (${p.postScriptName}, ${p.isCustomFont ? "chargée par @font-face" : "police du système"}, ${p.glyphCount} glyphes)`;

// Une ligne : la police qui rend le plus de glyphes doit être `famille` (préfixe ; « Geist » exclut « Geist Mono »),
// chargée par l'application.
function lignePolice(nom, famille, lecture) {
  const attendu = `${famille}, chargée par @font-face`;
  if (!lecture) return ligne(nom, attendu, "aucun texte trouvé", false);
  const principale = lecture.polices.reduce((a, b) => (b.glyphCount > a.glyphCount ? b : a));
  const bonneFamille = principale.familyName.startsWith(famille) && (famille === POLICE_CODE || !principale.familyName.startsWith(POLICE_CODE));
  return ligne(`${nom} « ${lecture.texte} »`, attendu, lecture.polices.map(decrirePolice).join(" + "), bonneFamille && principale.isCustomFont);
}

const marquerDansAtelier = (racine) => `(async () => { ${OUTILS_PAGE} ${OUTILS_TEXTE} return marquer(${racine}); })()`;

async function mesurerPoliceInterface(client) {
  const textes = [
    ["police d'un onglet de la barre latérale", "sel('.part.sidebar :is(.composite.title, .header-or-footer.header) .composite-bar')"],
    ["police de la barre d'état", "sel('.part.statusbar')"],
    ["police de l'arbre de fichiers", "sel('.part.sidebar .monaco-list-rows')"],
  ];
  const resultats = [];
  for (const [nom, racine] of textes) {
    resultats.push(lignePolice(nom, POLICE_INTERFACE, await lirePoliceRendue(client, marquerDansAtelier(racine), DELAI_TEXTE_MS)));
  }
  return resultats;
}

async function mesurerPoliceCode(client) {
  const lecture = await lirePoliceRendue(client, marquerDansAtelier("sel('.part.editor .view-lines')"), DELAI_TEXTE_MS);
  return [lignePolice("police d'une ligne de code", POLICE_CODE, lecture)];
}

// La vue de l'agent est une cible de débogage à part (iframe hors processus, listée par /json/list) ;
// son document interne (#active-frame) est de même origine, donc lisible depuis cette cible.
// Vue de l'agent absente : dit ce qui était là (cibles de la page, fin des journaux de l'hôte des
// extensions et de la fenêtre) avant que le profil jetable soit effacé. N'influe pas sur le verdict.
async function decrireVueAbsente(port, espace) {
  const cibles = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json().catch(() => []);
  console.log(`cibles : ${cibles.map((c) => `${c.type} ${c.url.slice(0, 90)}`).join(" | ") || "aucune"}`);
  const journaux = join(espace.profil, "logs");
  const trouves = [];
  const parcourir = (dossier) => {
    for (const nom of existsSync(dossier) ? readdirSync(dossier) : []) {
      const chemin = join(dossier, nom);
      if (statSync(chemin).isDirectory()) parcourir(chemin);
      else if (/exthost\.log$|renderer\.log$|kilo/i.test(nom)) trouves.push(chemin);
    }
  };
  parcourir(journaux);
  for (const chemin of trouves) {
    const lignes = readFileSync(chemin, "utf8").split("\n").filter((l) => /error|warn|kilo|activat/i.test(l)).slice(-8);
    console.log(`journal ${chemin.slice(journaux.length + 1)} :`);
    for (const l of lignes) console.log(`  ${masquer(l).slice(0, 220)}`);
  }
}

// `urlPerdue` : la vue d'avant un redémarrage de l'hôte d'extensions, qui peut rester annoncée un instant.
async function trouverCibleAgent(port, delaiMs, urlPerdue = null) {
  // Introuvable seulement si la liste des pages a été lue : sinon « pas pu vérifier ».
  return attendreValeur(async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json())
    .find((c) => c.type === "iframe" && c.url.includes(`extensionId=${ID_AGENT}`) && c.url.includes("purpose=webviewView")
      && c.webSocketDebuggerUrl !== urlPerdue)?.webSocketDebuggerUrl, delaiMs);
}

const VUE_INTROUVABLE = "vue de l'agent introuvable";
async function mesurerPoliceAgent(_client, { port, etat }) {
  const debut = Date.now();
  const nom = "police du panneau de l'agent";
  const urlVue = await trouverCibleAgent(port, DELAI_CONTENU_AGENT_MS);
  if (!urlVue) return [ligne(nom, `${POLICE_INTERFACE}, chargée par @font-face`, VUE_INTROUVABLE, false)];
  etat.clientAgent = await connecter(urlVue);
  const marquage = `(async () => { ${OUTILS_PAGE} ${OUTILS_TEXTE}
    return marquer(document.getElementById('${ID_CADRE_AGENT}')?.contentDocument?.body); })()`;
  const lecture = await lirePoliceRendue(etat.clientAgent, marquage, DELAI_CONTENU_AGENT_MS - (Date.now() - debut));
  return [lignePolice(nom, POLICE_INTERFACE, lecture)];
}

// Journal de la console de la vue de l'agent (option KUA_MESURE_CONSOLE, voir l'en-tête), ou rien.
function journalConsole() {
  const fichier = process.env.KUA_MESURE_CONSOLE;
  if (!fichier) return undefined;
  writeFileSync(fichier, "");
  const debut = Date.now();
  return ({ method, params }) => {
    let texte;
    if (method === "Runtime.consoleAPICalled") texte = `${params.type} ${params.args.map((a) => a.value ?? a.description ?? a.type).join(" ")}`;
    else if (method === "Log.entryAdded") texte = `${params.entry.level} ${params.entry.text}`;
    else if (method === "Runtime.exceptionThrown") texte = `exception ${params.exceptionDetails.exception?.description ?? params.exceptionDetails.text}`;
    if (texte) appendFileSync(fichier, `${((Date.now() - debut) / 1000).toFixed(1)} ${texte}\n`);
  };
}

const DOC_AGENT = `document.getElementById('${ID_CADRE_AGENT}')?.contentDocument`;

const ENVOYEE = "envoyée par Entrée";

const EXPR_TEXTE_COMPOSEUR = `${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_COMPOSEUR)})?.value`;

// Écrit la question dans le composeur, puis une seule Entrée. Rend null, ou ce qui a empêché la saisie.
async function saisirPuisEntree(client, question) {
  const composeur = `${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_COMPOSEUR)})`;
  await client.evaluer(`(() => { const t = ${composeur}; t.focus(); t.select(); return true; })()`);
  await client.envoyer("Input.insertText", { text: question });
  const lue = await client.evaluer(EXPR_TEXTE_COMPOSEUR);
  if (lue !== question) return `texte non saisi (« ${lue} »)`;
  const entree = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };
  await client.envoyer("Input.dispatchKeyEvent", { type: "keyDown", ...entree, text: "\r" });
  await client.envoyer("Input.dispatchKeyEvent", { type: "keyUp", ...entree });
  return null;
}

// Un seul envoi par Entrée : envoyée si le composeur se vide dans le délai.
async function envoyerQuestion(client, question) {
  const echec = await saisirPuisEntree(client, question);
  if (echec) return echec;
  if (await attendreCondition(client, `(${EXPR_TEXTE_COMPOSEUR}) === ''`, DELAI_ENVOI_MS)) return ENVOYEE;
  return `Entrée n'a pas envoyé : composeur encore plein après ${DELAI_ENVOI_MS / 1000} s`;
}

export function verifierIsolement(espace, temoins) {
  const nom = "isolement de la vraie configuration";
  const requetes = lireJournalFaux(espace); // illisible : « pas pu vérifier »
  const corps = requetes.filter((r) => r.corps);
  if (corps.length === 0) return ligne(nom, "requêtes relues, aucun témoin", `aucune requête relue (${requetes.length} au journal)`, false);
  if (temoins.length === 0) return ligne(nom, "aucun témoin dans les requêtes", `sans objet : aucun témoin trouvé ; ${corps.length} requête(s) relue(s)`, true);
  const textes = corps.map((r) => textesDe(r.corps).join("\n"));
  const fuites = temoins.filter((t) => textes.some((texte) => texte.includes(t))).length;
  return ligne(nom, "aucun témoin dans les requêtes", `${temoins.length} témoin(s) trouvé(s), ${fuites} présent(s) dans ${corps.length} requête(s)`, fuites === 0);
}

// Ouvre la vue de l'agent et attend qu'elle montre l'écran de connexion ou un chat utilisable (choisirVersion).
async function ouvrirVue({ port, etat, espace }, urlPerdue, { delaiMs = DELAI_CONTENU_AGENT_MS, connecterClient = connecter } = {}) {
  const fin = Date.now() + delaiMs;
  const urlVue = await trouverCibleAgent(port, delaiMs, urlPerdue);
  if (!urlVue) {
    await decrireVueAbsente(port, espace);
    return { version: null, introuvable: true };
  }
  etat.urlVue = urlVue;
  etat.clientAgent = await connecterClient(urlVue, journalConsole());
  if (process.env.KUA_MESURE_CONSOLE) await Promise.all([etat.clientAgent.envoyer("Runtime.enable"), etat.clientAgent.envoyer("Log.enable")]);
  // Lue mais jamais prête : null, un défaut de l'application. Illisible jusqu'au délai : « pas pu vérifier ».
  const version = await attendreValeur(async () => choisirVersion(await etat.clientAgent.evaluer(EXPR_CONNEXION)), fin - Date.now());
  return { version, introuvable: false };
}
// Un chat utilisable alors que le banc ne s'est pas connecté : l'écran de connexion manque.
export function jugerPanneau({ version, introuvable }, { connecte }, nom = "panneau de l'agent") {
  const pret = version === "pret" && !!connecte;
  const obtenu = introuvable ? VUE_INTROUVABLE : pret ? "activé" : version === "pret" ? "écran de connexion attendu : chat utilisable sans connexion"
    : version === "connexion" ? "écran de connexion" : "absent ou désactivé";
  return { pret, resultat: ligne(nom, "composeur activé", obtenu, pret) };
}

// Le chat prêt à servir : devant l'écran de connexion, le banc se connecte comme une personne invitée. Rend la ligne de
// résultat et l'état.
async function ouvrirVueAgent(contexte) {
  const vue = await ouvrirVue(contexte);
  if (vue.version !== "connexion") return jugerPanneau(vue, contexte.espace);
  if (!(await tenter(() => connecterEtCharger(contexte)))) return { pret: false, resultat: false };
  return jugerPanneau({ version: "pret" }, contexte.espace);
}

async function mesurerAgentFil(_client, { port, etat, espace, modeAgent }) {
  const temoins = lireTemoins();
  const vue = await ouvrirVueAgent({ port, etat, espace });
  const resultats = [vue.resultat];
  if (vue.pret) resultats.push(...await questionEtReponse(etat.clientAgent, modeAgent.scenario));
  resultats.push(verifierIsolement(espace, temoins));
  return resultats;
}

// Le bloc de code de la réponse est coloré, et la page a bien demandé son second fichier.
async function mesurerAgentCode(_client, { port, etat, espace, modeAgent }) {
  const vue = await ouvrirVueAgent({ port, etat, espace });
  const resultats = [vue.resultat];
  if (!vue.pret) return resultats;
  const client = etat.clientAgent;
  const envoi = await envoyerQuestion(client, modeAgent.scenario.question);
  resultats.push(ligne("question", ENVOYEE, envoi, envoi === ENVOYEE));
  if (envoi !== ENVOYEE) return resultats;
  const couleurs = `(() => { const bloc = ${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)})?.querySelector('pre.shiki');
    if (!bloc) return 0; const vue = bloc.ownerDocument.defaultView;
    return new Set([...bloc.querySelectorAll('span')].filter((s) => !s.children.length && s.textContent.trim())
      .map((s) => vue.getComputedStyle(s).color)).size; })()`;
  const colore = await attendreCondition(client, `${couleurs} >= 3`, DELAI_REPONSE_MS);
  const lues = await client.evaluer(couleurs).catch(() => 0);
  resultats.push(ligne("code de la réponse coloré", "au moins 3 couleurs", `${lues} couleur(s)`, colore));
  const suite = await client.evaluer(`!!${DOC_AGENT}?.defaultView.performance.getEntriesByType('resource')
    .some((r) => r.name.includes('/dist/kua-suite.js'))`).catch(() => false);
  resultats.push(ligne("second fichier de la page", "chargé", suite ? "chargé" : "jamais demandé", suite));
  if (!colore) {
    await releverConsole(etat.urlVue, ({ method, params }) => {
      if (method === "Runtime.consoleAPICalled" && /warning|error/.test(params.type)) console.log(`console ${params.type} : ${params.args.map((a) => a.value ?? a.description ?? a.type).join(" ").slice(0, 900)}`);
      if (method === "Log.entryAdded") console.log(`journal ${params.entry.level} : ${params.entry.text.slice(0, 900)}`);
      if (method === "Runtime.exceptionThrown") console.log(`exception : ${params.exceptionDetails.exception?.description?.slice(0, 900)}`);
    });
  }
  // Ce que la page montre et ce que rend le second fichier : pour lire un écart sans rouvrir l'application.
  if (!colore) console.log(`bloc de code : ${await client.evaluer(`(async () => {
    const vue = ${DOC_AGENT}?.defaultView; const fil = ${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)});
    const noms = Object.keys(vue?.__kuaSuite ?? {}).filter((n) => /\\/python\\.mjs$|wasm/.test(n));
    const rendus = await Promise.all(noms.map((n) => vue.__kuaSuite[n]().then((m) => n + " : " + Object.keys(m).join(","), (e) => n + " : " + e.message)));
    return JSON.stringify({ html: fil?.querySelector("pre")?.parentElement?.outerHTML.slice(0, 600), modules: Object.keys(vue?.__kuaSuite ?? {}).length, rendus });
  })()`).catch((e) => e.message)}`);
  return resultats;
}

// La console d'une vue, par un second débogueur. Les messages déjà écrits arrivent avant la réponse à l'activation :
// l'aller-retour qui suit les a donc tous reçus.
export async function releverConsole(url, surEvenement, connecterClient = connecter) {
  const ecoute = await connecterClient(url, surEvenement);
  await Promise.all([ecoute.envoyer("Runtime.enable"), ecoute.envoyer("Log.enable")]);
  await ecoute.evaluer("1");
  ecoute.fermer();
}

// La modification se lit (les deux lignes nouvelles) et se colore. Son bloc est ouvert s'il ne l'est pas.
async function mesurerAgentModif(_client, { port, etat, espace, modeAgent }) {
  const vue = await ouvrirVueAgent({ port, etat, espace });
  const resultats = [vue.resultat];
  if (!vue.pret) return resultats;
  const client = etat.clientAgent;
  const envoi = await envoyerQuestion(client, modeAgent.scenario.question);
  resultats.push(ligne("question", ENVOYEE, envoi, envoi === ENVOYEE));
  if (envoi !== ENVOYEE) return resultats;
  const fil = `${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)})`;
  const bloc = `[...(${fil}?.querySelectorAll('diffs-container') ?? [])].map((c) => c.shadowRoot?.querySelector('pre')).find((p) => p && p.getBoundingClientRect().height > 0)`;
  const fini = await attendreCondition(client, `!!${fil}?.textContent.includes('MODIF-BANC')`, DELAI_REPONSE_MS);
  if (!(await attendreCondition(client, `!!(${bloc})`, 5_000)))
    await client.evaluer(`${fil}?.querySelectorAll('[data-slot="collapsible-trigger"][aria-expanded="false"]').forEach((e) => e.click())`);
  const lisible = await attendreCondition(client, `!!(${bloc})?.textContent.includes('return round(prix * (1 + taux), 2)')`, 10_000);
  resultats.push(ligne("modification du fichier à l'écran", "les lignes nouvelles", lisible ? "lues" : fini ? "bloc vide ou absent" : "pas de réponse", lisible));
  const couleurs = `(() => { const bloc = ${bloc}; if (!bloc) return 0;
    return new Set([...bloc.querySelectorAll('span')].filter((s) => !s.children.length && s.textContent.trim())
      .map((s) => s.ownerDocument.defaultView.getComputedStyle(s).color)).size; })()`;
  const colore = await attendreCondition(client, `${couleurs} >= 3`, 15_000);
  const lues = await client.evaluer(couleurs).catch(() => 0);
  resultats.push(ligne("modification colorée", "au moins 3 couleurs", `${lues} couleur(s)`, colore));
  return resultats;
}

async function mesurerAgentDessin(_client, { port, etat, espace, modeAgent }) {
  const vue = await ouvrirVueAgent({ port, etat, espace });
  const resultats = [vue.resultat];
  if (!vue.pret) return resultats;
  const client = etat.clientAgent;
  const envoi = await envoyerQuestion(client, modeAgent.scenario.question);
  resultats.push(ligne("question", ENVOYEE, envoi, envoi === ENVOYEE));
  if (envoi !== ENVOYEE) return resultats;
  const dessin = `[...(${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)})?.querySelectorAll('[data-component="markdown-mermaid"] svg') ?? [])]
    .some((s) => s.getBoundingClientRect().height > 60 && s.textContent.includes('Preuve'))`;
  const la = await attendreCondition(client, dessin, DELAI_REPONSE_MS);
  resultats.push(ligne("diagramme de la réponse", "dessiné", la ? "dessiné" : "absent", la));
  return resultats;
}

// La question du scénario, envoyée une fois, et sa réponse lue dans le fil.
async function questionEtReponse(client, { question, reponse: attendue }, delaiMs = DELAI_REPONSE_MS) {
  const envoi = await envoyerQuestion(client, question);
  const envoye = envoi === ENVOYEE;
  const resultats = [ligne("question", ENVOYEE, envoi, envoye)];
  if (!envoye) return resultats;
  const reponse = `(() => { const fil = ${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)}); if (!fil) return false;
    return [...fil.querySelectorAll('*')].some((el) => !el.closest(${JSON.stringify(HORS_FIL)})
      && el.textContent.trim() === ${JSON.stringify(attendue)} && el.getBoundingClientRect().height > 0); })()`;
  const lue = await attendreCondition(client, reponse, delaiMs);
  resultats.push(ligne("réponse dans le fil", `« ${attendue} »`, lue ? "présente" : `absente après ${delaiMs / 1000} s`, lue));
  return resultats;
}

// --- Fil de conversation (agent-conversation) ---------------------------------------------------------------

const lireCouleur = (texte) => {
  const m = String(texte ?? "").match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])] : null;
};
const decrireCouleur = ([r, g, b, a]) => (a === 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${a})`);
const px = (texte) => (texte === undefined || texte === null || texte === "" ? null : Number.parseFloat(texte));

function ligneCouleur(nom, attendue, obtenue) {
  const lue = lireCouleur(obtenue);
  const ok = !!lue && lue.slice(0, 3).every((c, i) => Math.abs(c - attendue[i]) <= TOLERANCE_CANAL)
    && Math.abs(lue[3] - attendue[3]) <= TOLERANCE_ALPHA;
  return ligne(nom, `${decrireCouleur(attendue)} ± ${TOLERANCE_CANAL}`, obtenue ?? "absent", ok);
}

function ligneCorps(nom, attendue, obtenue) {
  const valeur = typeof obtenue === "number" ? obtenue : px(obtenue);
  return ligne(nom, `${Math.round(attendue * 100) / 100} ± ${TOLERANCE_POLICE} px`, arrondi(valeur), proche(valeur, attendue, TOLERANCE_POLICE));
}

function ligneTaille(nom, attendue, obtenue) {
  const valeur = typeof obtenue === "number" ? obtenue : px(obtenue);
  return ligne(nom, `${Math.round(attendue * 100) / 100} ± ${TOLERANCE_TAILLE} px`, arrondi(valeur), proche(valeur, attendue, TOLERANCE_TAILLE));
}

function ligneTailles(nom, attendues, obtenues) {
  const valeurs = (obtenues ?? []).map(px);
  const ok = valeurs.length === attendues.length && valeurs.every((v, i) => proche(v, attendues[i], TOLERANCE_TAILLE));
  return ligne(nom, `${attendues.join(" ")} px ± ${TOLERANCE_TAILLE}`, valeurs.length ? valeurs.map((v) => Math.round(v * 10) / 10).join(" ") + " px" : "absent", ok);
}

// Pendant la réponse : le signe de la ligne d'activité, le tourniquet de l'amont, le chrono.
const EXPR_SIGNE = `(() => { ${OUTILS_PAGE}
  const doc = ${DOC_AGENT}; if (!doc) return null;
  const vue = doc.defaultView;
  const css = (el) => el ? vue.getComputedStyle(el) : null;
  const ligneActivite = [...doc.querySelectorAll('.working-indicator')].find(visible);
  const signe = ligneActivite?.querySelector('svg[data-kua]') ?? null;
  const cercle = signe?.querySelector('circle'); const arc = signe?.querySelector('path');
  const etiquette = ligneActivite?.querySelector('.working-status-line:not([data-old])');
  const caractere = etiquette?.querySelector('[data-slot="text-shimmer-char-base"]') ?? etiquette;
  const bSigne = signe ? boite(signe) : null; const bEtiquette = etiquette ? boite(etiquette) : null;
  return {
    ligne: !!ligneActivite,
    signe: signe ? { attribut: signe.getAttribute('data-kua'), viewBox: signe.getAttribute('viewBox'), largeur: bSigne.largeur, hauteur: bSigne.hauteur } : null,
    cercle: cercle ? { r: cercle.getAttribute('r'), cx: cercle.getAttribute('cx'), cy: cercle.getAttribute('cy'), trait: css(cercle).stroke, epaisseur: css(cercle).strokeWidth } : null,
    arc: arc ? { d: arc.getAttribute('d'), trait: css(arc).stroke, epaisseur: css(arc).strokeWidth, bouts: css(arc).strokeLinecap,
      animation: css(arc).animationName, duree: css(arc).animationDuration, cadence: css(arc).animationTimingFunction,
      repetition: css(arc).animationIterationCount, lecture: css(arc).animationPlayState } : null,
    libelle: caractere ? { taille: css(caractere).fontSize, couleur: css(caractere).color, opacite: css(caractere).opacity,
      ecart: bSigne && bEtiquette ? bEtiquette.gauche - bSigne.droite : null } : null,
    amont: doc.querySelectorAll(${JSON.stringify(SELECTEUR_TOURNIQUET_AMONT)}).length,
    chrono: [...doc.querySelectorAll('.working-elapsed')].filter((el) => visible(el) && css(el).opacity !== '0').length,
  };
})()`;

// Ligne d'activité introuvable : ce qui est là (n'influe pas sur le verdict).
const EXPR_LIGNE_ACTIVITE = `(() => { ${OUTILS_PAGE}
  const doc = ${DOC_AGENT}; if (!doc) return 'document de la vue absent';
  const lignes = [...doc.querySelectorAll('.working-indicator')].map((l) => {
    const b = boite(l); const etat = l.closest('.session-dock-state');
    return 'dock ' + (etat ? (etat.hasAttribute('data-active') ? 'actif' : 'inactif') : 'absent') + ', '
      + doc.defaultView.getComputedStyle(l).visibility + ', ' + Math.round(b.largeur) + ' × ' + Math.round(b.hauteur);
  });
  return lignes.length + ' ligne(s) .working-indicator' + (lignes.length ? ' : ' + lignes.join(' ; ') : '')
    + ' ; .session-dock : ' + doc.querySelectorAll('.session-dock').length;
})()`;

// Après la réponse : bulle, paragraphes de la réponse, code en ligne.
const EXPR_FIL = `(() => { ${OUTILS_PAGE}
  const doc = ${DOC_AGENT}; if (!doc) return null;
  const vue = doc.defaultView; const css = (el) => vue.getComputedStyle(el);
  const fil = doc.querySelector(${JSON.stringify(SELECTEUR_FIL)}); if (!fil) return null;
  const message = [...fil.querySelectorAll('[data-component="user-message"]')].pop();
  const bulle = message?.querySelector('[data-slot="user-message-text"]');
  const texte = [...fil.querySelectorAll('[data-component="text-part"] [data-component="markdown"]')].pop();
  const paragraphes = texte ? [...texte.querySelectorAll('p')].filter(visible) : [];
  const code = texte?.querySelector(':not(pre) > code');
  const cote = (s, p) => ['Top', 'Right', 'Bottom', 'Left'].map((c) => s[p + c]);
  let resultat = { bulle: null, paragraphes: [], code: null };
  if (bulle) { const s = css(bulle); const b = boite(bulle); const m = boite(message);
    resultat.bulle = { fond: s.backgroundColor, couleur: s.color, taille: s.fontSize, interligne: s.lineHeight,
      rayons: [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius],
      marges: cote(s, 'padding'), bords: cote(s, 'border').map((_, i) => s['border' + ['Top', 'Right', 'Bottom', 'Left'][i] + 'Width']),
      largeur: b.largeur, hauteur: b.hauteur, droite: b.droite, gauche: b.gauche, droiteMessage: m.droite, gaucheMessage: m.gauche }; }
  resultat.paragraphes = paragraphes.map((p) => { const s = css(p); const b = boite(p);
    return { couleur: s.color, taille: s.fontSize, interligne: s.lineHeight, margeHaut: s.marginTop, haut: b.haut, bas: b.haut + b.hauteur }; });
  if (code) { const s = css(code);
    resultat.code = { police: s.fontFamily, taille: s.fontSize, fond: s.backgroundColor, couleur: s.color,
      rayons: [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius], marges: cote(s, 'padding') }; }
  return resultat;
})()`;

function lignesSigne(lu, attendu, etape) {
  const sans = (nom) => ligne(nom, "présent", "absent", false);
  const resultats = [
    ligne(`tourniquet de l'amont (${etape})`, "absent", `${lu.amont} trouvé(s)`, lu.amont === 0),
    ligne(`chrono de la ligne d'activité (${etape})`, "masqué", lu.chrono ? "visible" : "masqué", lu.chrono === 0),
  ];
  if (!lu.signe) return [...resultats, sans(`signe « en cours » de Kua (${etape})`)];
  resultats.push(
    ligne("signe : attribut data-kua", SIGNE.attribut, lu.signe.attribut ?? "absent", lu.signe.attribut === SIGNE.attribut),
    ligne("signe : viewBox", SIGNE.viewBox, lu.signe.viewBox ?? "absent", lu.signe.viewBox === SIGNE.viewBox),
    ligneTailles("signe : taille", [SIGNE.taille, SIGNE.taille], [lu.signe.largeur, lu.signe.hauteur]),
  );
  if (!lu.cercle) resultats.push(sans("signe : cercle"));
  else resultats.push(
    ligne("signe : cercle (r, cx, cy)", `${SIGNE.rayon} ${SIGNE.centre} ${SIGNE.centre}`, `${lu.cercle.r} ${lu.cercle.cx} ${lu.cercle.cy}`,
      Number(lu.cercle.r) === SIGNE.rayon && Number(lu.cercle.cx) === SIGNE.centre && Number(lu.cercle.cy) === SIGNE.centre),
    ligneCouleur("signe : trait du cercle", attendu.piste, lu.cercle.trait),
    ligneTaille("signe : épaisseur du cercle", SIGNE.trait, lu.cercle.epaisseur),
  );
  if (!lu.arc) resultats.push(sans("signe : arc"));
  else resultats.push(
    ligne("signe : tracé de l'arc", SIGNE.arc, lu.arc.d ?? "absent", lu.arc.d === SIGNE.arc),
    ligneCouleur("signe : trait de l'arc", attendu.arc, lu.arc.trait),
    ligneTaille("signe : épaisseur de l'arc", SIGNE.trait, lu.arc.epaisseur),
    ligne("signe : bouts de l'arc", "round", lu.arc.bouts, lu.arc.bouts === "round"),
  );
  if (!lu.libelle) resultats.push(sans("libellé de la ligne d'activité"));
  else resultats.push(
    ligneCorps("libellé : taille", SIGNE.libelle, lu.libelle.taille),
    ligneCouleur("libellé : couleur", attendu.libelle, lu.libelle.couleur),
    ligne("libellé : opacité (sans reflet animé)", "1", lu.libelle.opacite, lu.libelle.opacite === "1"),
    ligneTaille("libellé : écart avec le signe", SIGNE.ecart, lu.libelle.ecart),
  );
  return resultats;
}

function ligneArcTourne(lu) {
  const a = lu.arc;
  const obtenu = a ? `${a.animation} ${a.duree} ${a.cadence} ${a.repetition} ${a.lecture}` : "arc absent";
  const ok = !!a && a.animation !== "none" && a.duree === SIGNE.duree && a.cadence === "linear" && a.repetition === "infinite" && a.lecture === "running";
  return ligne("signe : l'arc tourne", `animation de ${SIGNE.duree}, linear, infinite, running`, obtenu, ok);
}

function lignesFil(lu, attendu) {
  const resultats = [];
  const b = lu?.bulle;
  if (!b) resultats.push(ligne("bulle de l'utilisateur", "présente", "absente", false));
  else {
    const lignesDeTexte = (b.hauteur - BULLE.marges[0] - BULLE.marges[2]) / BULLE.interligne;
    resultats.push(
      ligneCouleur("bulle : fond", attendu.bulle, b.fond),
      ligneCouleur("bulle : texte", attendu.texteBulle, b.couleur),
      ligneTailles("bulle : rayons", BULLE.rayons, b.rayons),
      ligneTailles("bulle : marges intérieures", BULLE.marges, b.marges),
      ligneTailles("bulle : bords", [0, 0, 0, 0], b.bords),
      ligneCorps("bulle : taille du texte", BULLE.texte, b.taille),
      ligneTaille("bulle : interligne", BULLE.interligne, b.interligne),
      ligne("bulle : largeur (question sur plusieurs lignes)", `${BULLE.largeurMax} px, marges comprises`, arrondi(b.largeur), Math.abs(b.largeur - BULLE.largeurMax) <= TOLERANCE_TAILLE),
      ligne("bulle : la question passe à la ligne", "2 lignes au moins", `${Math.round(lignesDeTexte * 10) / 10} ligne(s)`, lignesDeTexte >= 1.9),
      ligne("bulle : alignée à droite", "bord droit du message, bord gauche libre", `droite ${arrondi(b.droite)} / ${arrondi(b.droiteMessage)}, gauche ${arrondi(b.gauche)} / ${arrondi(b.gaucheMessage)}`,
        proche(b.droite, b.droiteMessage, 1) && b.gauche > b.gaucheMessage + 1),
    );
  }
  const p = lu?.paragraphes ?? [];
  if (p.length < 2) resultats.push(ligne("réponse : paragraphes", "2 au moins", `${p.length}`, false));
  else resultats.push(
    ligneCouleur("réponse : couleur", attendu.reponse, p[0].couleur),
    ligneCorps("réponse : taille du texte", REPONSE.texte, p[0].taille),
    ligneTaille("réponse : interligne", REPONSE.interligne, p[0].interligne),
    ligneTaille("réponse : marge du premier bloc", REPONSE.marge, p[0].margeHaut),
    ligneTaille("réponse : écart entre les blocs", REPONSE.ecartBlocs, p[1].haut - p[0].bas),
  );
  const c = lu?.code;
  if (!c) resultats.push(ligne("code en ligne", "présent", "absent", false));
  else {
    const premiere = c.police.split(",")[0].trim().replace(/^["']|["']$/g, "");
    resultats.push(
      ligne("code en ligne : police", CODE.police, premiere, premiere === CODE.police),
      ligneCorps("code en ligne : taille", CODE.texte, c.taille),
      ligneCouleur("code en ligne : fond", attendu.fondCode, c.fond),
      ligneCouleur("code en ligne : texte", attendu.texteCode, c.couleur),
      ligneTailles("code en ligne : rayons", [CODE.rayon, CODE.rayon, CODE.rayon, CODE.rayon], c.rayons),
      ligneTailles("code en ligne : marges intérieures", CODE.marges, c.marges),
    );
  }
  return resultats;
}

async function mesurerAgentConversation(workbench, { port, etat, espace, modeAgent, options }) {
  const { question, finReponse } = modeAgent.scenario;
  const attendu = options.theme === THEME_SOMBRE ? MAQUETTE_FIL.sombre : MAQUETTE_FIL.clair;
  console.log(`valeurs de la maquette : ${options.theme === THEME_SOMBRE ? "sombre" : "clair"}`);
  const vue = await ouvrirVueAgent({ port, etat, espace });
  const resultats = [vue.resultat];
  if (!vue.pret) return resultats;
  const client = etat.clientAgent;
  const envoi = await envoyerQuestion(client, question);
  resultats.push(ligne("question", ENVOYEE, envoi, envoi === ENVOYEE));
  if (envoi !== ENVOYEE) return resultats;

  // Pendant la réponse lente.
  const signeLa = `(() => { ${OUTILS_PAGE} return [...(${DOC_AGENT}?.querySelectorAll('.working-indicator') ?? [])].some((l) => visible(l)); })()`;
  // Sondée à la main pour garder, si elle manque, chaque état différent vu pendant l'attente.
  let enCours = false;
  const etatsVus = new Set();
  for (const fin = Date.now() + DELAI_SIGNE_MS; !enCours && Date.now() < fin; ) {
    enCours = !!(await client.evaluer(signeLa).catch(() => false));
    if (!enCours) {
      etatsVus.add(await client.evaluer(EXPR_LIGNE_ACTIVITE).catch((e) => e.message));
      await attendre(PAS_SONDAGE_MS);
    }
  }
  const vu = enCours ? "visible" : `absente après ${DELAI_SIGNE_MS / 1000} s (vu : ${[...etatsVus].join(" | ")})`;
  resultats.push(ligne("ligne d'activité pendant la réponse", "visible", vu, enCours));
  if (enCours) {
    // Le réglage « réduire les animations » de la machine ne décide pas de la mesure (un Mac de GitHub peut le porter) :
    // chaque état est imposé, sur la cible de la vue ; si elle refuse, sur la page du workbench.
    const machine = await client.evaluer("matchMedia('(prefers-reduced-motion: reduce)').matches").catch(() => null);
    console.log(`mouvement réduit demandé par la machine : ${machine === null ? "illisible" : machine ? "oui" : "non"}`);
    let cibleEmulee = null;
    const lireSigneAvec = async (valeur) => {
      const media = { features: [{ name: "prefers-reduced-motion", value: valeur }] };
      cibleEmulee = await client.envoyer("Emulation.setEmulatedMedia", media).then(() => client)
        .catch(() => workbench.envoyer("Emulation.setEmulatedMedia", media).then(() => workbench).catch(() => null));
      if (!cibleEmulee) return null;
      await attendre(PAS_SONDAGE_MS);
      return client.evaluer(EXPR_SIGNE);
    };
    const refusee = "émulation refusée par le débogueur";
    const lu = await lireSigneAvec("no-preference");
    if (lu) resultats.push(...lignesSigne(lu, attendu, "pendant la réponse"), ligneArcTourne(lu));
    else resultats.push(ligne("signe : animations normales", "imposées", refusee, false));
    const reduit = await lireSigneAvec("reduce");
    const fixe = !!reduit?.arc && reduit.arc.animation === "none";
    const luReduit = !cibleEmulee ? refusee : reduit?.arc ? `animation ${reduit.arc.animation}` : "arc absent (réponse finie trop tôt ?)";
    resultats.push(ligne("signe : arc en mouvement réduit", "fixe (aucune animation)", luReduit, fixe));
    await cibleEmulee?.envoyer("Emulation.setEmulatedMedia", { features: [] }).catch(() => {});
  }

  // Après la réponse.
  const finie = `(() => { const fil = ${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)});
    return !!fil && [...fil.querySelectorAll('[data-component="text-part"] p')].some((p) => p.textContent.includes(${JSON.stringify(finReponse)})); })()`;
  const lue = await attendreCondition(client, finie, DELAI_REPONSE_MS);
  resultats.push(ligne("réponse complète dans le fil", `finit par « ${finReponse} »`, lue ? "présente" : `absente après ${DELAI_REPONSE_MS / 1000} s`, lue));
  if (!lue) return resultats;
  await attendre(REPOS_FIN_REPONSE_MS);
  resultats.push(...lignesFil(await client.evaluer(EXPR_FIL), attendu));
  return resultats;
}

// --- Composeur (agent-composeur) ----------------------------------------------------------------------------

// Maquettes Page-Agent-Etats et Page-Composeur-Menus (design-system § 4.3). Valeurs écrites en dur, jamais lues
// dans la page : couleurs [r, g, b, alpha], ombres [couleur, x, y, flou, étalement, intérieure], tailles en px CSS.
const MAQUETTE_COMPOSEUR = {
  clair: {
    surface: [253, 254, 255, 1], relief: [231, 232, 234, 1], encre: [24, 25, 28, 1], attenue: [102, 103, 106, 1],
    surEncre: [249, 250, 252, 1],
    ombre: [[[0, 0, 0, 0.4], 0, 0, 1, 0, false], [[0, 0, 0, 0.04], 0, 1, 1, 0, false], [[0, 0, 0, 0.04], 0, 2, 4, 0, false]],
  },
  sombre: {
    surface: [29, 30, 31, 1], relief: [39, 40, 41, 1], encre: [236, 237, 238, 1], attenue: [148, 149, 151, 1],
    surEncre: [20, 21, 22, 1],
    ombre: [[[0, 0, 0, 0.6], 0, 0, 0, 1, false], [[0, 0, 0, 0.25], 0, 2, 6, 0, false]],
  },
};
const CARTE = { rayon: 20, marges: [14, 10, 10, 16], ecartColonne: 10, anneau: 2 };
const ZONE = { texte: 13.5, interligne: 13.5 * 1.5, hauteurMin: 40 };
export const INVITE = { fr: "Demande à Kua, @ pour un fichier, / pour une commande", en: "Ask Kua, @ for a file, / for a command" };
const RANGEE = { ecart: 6 };
const PILULE = { hauteur: 30, marges: [0, 11, 0, 12], texte: 12.5, libelle: "Agent",
  chevron: { taille: 10, viewBox: "0 0 10 10", d: "M2.5 4l2.5 2.5L7.5 4", trait: 1.4 } };
const MODELE = { hauteur: 30, marges: [0, 11, 0, 11], texte: 12.5, nom: MODELES_ANNONCES[0] };
const ENVOI = { taille: 32, fleche: { taille: 13, viewBox: "0 0 12 12", d: "M6 10V2M2.5 5.5L6 2l3.5 3.5", trait: 1.6 },
  arret: { taille: 10, rayon: 2 } };
// Libellés de Kilo des boutons masqués (webview-ui/src/i18n/en.ts et fr.ts), cherchés dans le menu replié.
const LIBELLES_MASQUES = ["Enhance prompt", "Améliorer le prompt", "Indexing settings", "Paramètres d'indexation", "Réglages d'indexation"];
// Largeur de la vue de l'agent qui force le menu replié : la barre n'a plus la place de l'autorisation.
const LARGEUR_ETROITE = 260;
const TABULATIONS_MAX = 60;
const DELAI_MODELE_MS = 30_000;
const DELAI_ARRET_VISIBLE_MS = 10_000;
const DELAI_MENU_MS = 5_000;
const TRANSPARENT = [0, 0, 0, 0];

// Découpe une valeur box-shadow calculée en ombres [couleur, x, y, flou, étalement, intérieure].
function lireOmbres(texte) {
  if (!texte || texte === "none") return [];
  const morceaux = [];
  let profondeur = 0, debut = 0;
  for (let i = 0; i < texte.length; i++) {
    if (texte[i] === "(") profondeur++;
    else if (texte[i] === ")") profondeur--;
    else if (texte[i] === "," && profondeur === 0) { morceaux.push(texte.slice(debut, i)); debut = i + 1; }
  }
  morceaux.push(texte.slice(debut));
  return morceaux.map((m) => {
    const couleur = lireCouleur(m);
    const nombres = m.replace(/rgba?\([^)]*\)/, "").match(/-?[\d.]+px/g)?.map(px) ?? [];
    while (nombres.length < 4) nombres.push(0);
    return [couleur, ...nombres.slice(0, 4), /\binset\b/.test(m)];
  });
}

function ligneOmbre(nom, attendues, obtenue) {
  const lues = lireOmbres(obtenue);
  const memeCouleur = (a, b) => !!a && !!b && a.slice(0, 3).every((c, i) => Math.abs(c - b[i]) <= TOLERANCE_CANAL) && Math.abs(a[3] - b[3]) <= TOLERANCE_ALPHA;
  const ok = lues.length === attendues.length && lues.every((o, i) => memeCouleur(o[0], attendues[i][0])
    && o.slice(1, 5).every((v, j) => proche(v, attendues[i][j + 1], TOLERANCE_TAILLE)) && o[5] === attendues[i][5]);
  const decrire = (o) => `${o[0] ? decrireCouleur(o[0]) : "?"} ${o.slice(1, 5).join(" ")}${o[5] ? " inset" : ""}`;
  return ligne(nom, attendues.map(decrire).join(", "), obtenue ?? "absent", ok);
}

// Le composeur et sa rangée, tels que rendus. `etat` : vide, rempli, arret.
const EXPR_COMPOSEUR = `(() => { ${OUTILS_PAGE}
  const doc = ${DOC_AGENT}; if (!doc) return null;
  const vue = doc.defaultView; const css = (el, p) => vue.getComputedStyle(el, p);
  const cote = (s, p) => ['Top', 'Right', 'Bottom', 'Left'].map((c) => s[p + c]);
  const coins = (s) => [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius];
  const carte = doc.querySelector('.prompt-input-container'); if (!carte) return null;
  const zone = carte.querySelector('textarea.prompt-input');
  const enveloppe = carte.querySelector('.prompt-input-wrapper');
  const rangee = carte.querySelector('.prompt-input-hint');
  const selecteurs = rangee?.querySelector('.prompt-selectors');
  const declencheur = (part) => [...(rangee?.querySelectorAll('.prompt-selector[data-part="' + part + '"] [data-slot="popover-trigger"]') ?? [])].find(visible) ?? null;
  const bouton = (el) => { if (!el) return null; const s = css(el); const b = boite(el);
    return { hauteur: b.hauteur, largeur: b.largeur, marges: cote(s, 'padding'), rayons: coins(s), fond: s.backgroundColor, couleur: s.color,
      opacite: s.opacity, taille: s.fontSize, texte: el.textContent.trim(), droite: b.droite, desactive: el.disabled || el.getAttribute('aria-disabled') === 'true' }; };
  const pilule = declencheur('agent'); const modele = declencheur('model');
  const chevron = pilule?.querySelector('svg'); const cheminChevron = chevron?.querySelector('path');
  const chevronModele = modele ? [...modele.querySelectorAll('svg')].filter(visible).length : 0;
  const epingles = rangee?.querySelector('.prompt-input-hint-pinned');
  const envoi = epingles ? [...epingles.querySelectorAll('[data-component="icon-button"]')].filter(visible).pop() ?? null : null;
  const dessin = envoi?.querySelector('svg'); const trace = dessin?.querySelector('path'); const carre = dessin?.querySelector('rect');
  const sCarte = css(carte); const bCarte = boite(carte); const sZone = zone ? css(zone) : null;
  let couleurInvite = null; try { couleurInvite = zone ? css(zone, '::placeholder').color : null; } catch { couleurInvite = null; }
  const bEnv = enveloppe ? boite(enveloppe) : null; const bRangee = rangee ? boite(rangee) : null;
  const sRangee = rangee ? css(rangee) : null; const sSel = selecteurs ? css(selecteurs) : null;
  return {
    carte: { fond: sCarte.backgroundColor, rayons: coins(sCarte), marges: cote(sCarte, 'padding'), ombre: sCarte.boxShadow, droite: bCarte.droite, largeur: bCarte.largeur },
    focus: doc.activeElement === zone,
    zone: zone ? { taille: sZone.fontSize, interligne: sZone.lineHeight, hauteurMin: sZone.minHeight, hauteur: boite(zone).hauteur,
      invite: zone.getAttribute('placeholder'), couleurInvite, valeur: zone.value } : null,
    touches: carte.querySelectorAll('.prompt-input-placeholder, .shortcut-keys').length,
    ecartColonne: bEnv && bRangee ? bRangee.haut - (bEnv.haut + bEnv.hauteur) : null,
    rangee: sRangee ? { affichage: sRangee.display, alignement: sRangee.alignItems, ecart: sRangee.columnGap,
      ecartSelecteurs: sSel?.columnGap ?? null, alignementSelecteurs: sSel?.alignItems ?? null } : null,
    pilule: bouton(pilule),
    libelleMode: pilule?.querySelector('.mode-switcher-trigger-label')?.textContent.trim() ?? null,
    chevron: chevron && visible(chevron) ? { largeur: boite(chevron).largeur, hauteur: boite(chevron).hauteur, viewBox: chevron.getAttribute('viewBox'),
      d: cheminChevron?.getAttribute('d') ?? null, trait: cheminChevron ? css(cheminChevron).stroke : null,
      epaisseur: cheminChevron ? css(cheminChevron).strokeWidth : null } : null,
    modele: bouton(modele),
    libelleModele: modele?.querySelector('.model-selector-trigger-label')?.textContent.trim() ?? null,
    chevronModele,
    envoi: envoi ? { ...bouton(envoi), icone: envoi.getAttribute('data-icon'),
      dessin: dessin ? { largeur: boite(dessin).largeur, hauteur: boite(dessin).hauteur, viewBox: dessin.getAttribute('viewBox') } : null,
      trace: trace ? { d: trace.getAttribute('d'), trait: css(trace).stroke, epaisseur: css(trace).strokeWidth, bouts: css(trace).strokeLinecap } : null,
      carre: carre ? { largeur: boite(carre).largeur, hauteur: boite(carre).hauteur, rx: carre.getAttribute('rx'), fond: css(carre).fill } : null } : null,
    margeDroite: envoi ? bCarte.droite - boite(envoi).droite : null,
    variante: rangee ? [...rangee.querySelectorAll('.prompt-selector[data-part="variant"] [data-slot="popover-trigger"]')].filter(visible).length : null,
    indexation: rangee ? [...rangee.querySelectorAll('[data-icon="database"], .prompt-indexing-button')].filter(visible).length : null,
    ameliorer: rangee ? [...rangee.querySelectorAll('[data-icon="wand-sparkles"]')].filter(visible).length : null,
    plusVisible: rangee ? [...rangee.querySelectorAll('.prompt-more-button')].some(visible) : false,
  };
})()`;

const ligneSans = (nom) => ligne(nom, "présent", "absent", false);

function lignesCarte(lu, attendu) {
  const c = lu.carte;
  return [
    ligneCouleur("carte : fond", attendu.surface, c.fond),
    ligneTailles("carte : rayons", [CARTE.rayon, CARTE.rayon, CARTE.rayon, CARTE.rayon], c.rayons),
    ligneTailles("carte : marges intérieures", CARTE.marges, c.marges),
    ligneOmbre("carte : ombre (sans focus)", attendu.ombre, c.ombre),
    ligneTaille("carte : écart entre la zone et la rangée", CARTE.ecartColonne, lu.ecartColonne),
  ];
}

function lignesZone(lu, attendu, langue) {
  const z = lu.zone;
  if (!z) return [ligneSans("zone d'écriture")];
  const resultats = [
    ligneCorps("zone : taille du texte", ZONE.texte, z.taille),
    ligneTaille("zone : interligne", ZONE.interligne, z.interligne),
    ligneTaille("zone : hauteur minimale", ZONE.hauteurMin, z.hauteurMin),
    ligne(`zone : invite (${langue})`, `« ${INVITE[langue]} »`, `« ${z.invite} »`, z.invite === INVITE[langue]),
    ligne("zone : aucune touche de raccourci", "0 touche", `${lu.touches} élément(s) de touche`, lu.touches === 0),
  ];
  if (z.couleurInvite === null) resultats.push(ligne("zone : couleur de l'invite", "lisible", "::placeholder illisible par getComputedStyle", false));
  else resultats.push(ligneCouleur("zone : couleur de l'invite", attendu.attenue, z.couleurInvite));
  return resultats;
}

function lignesRangee(lu, attendu) {
  const r = lu.rangee; const resultats = [];
  if (!r) resultats.push(ligneSans("rangée du bas"));
  else resultats.push(
    ligne("rangée : flex centrée", "flex center", `${r.affichage} ${r.alignement}`, r.affichage === "flex" && r.alignement === "center"),
    ligneTailles("rangée : écarts (rangée, sélecteurs)", [RANGEE.ecart, RANGEE.ecart], [r.ecart, r.ecartSelecteurs]),
  );
  const p = lu.pilule;
  if (!p) resultats.push(ligneSans("pilule du mode"));
  else resultats.push(
    ligneTaille("pilule : hauteur", PILULE.hauteur, p.hauteur),
    ligneTailles("pilule : marges intérieures", PILULE.marges, p.marges),
    ligne("pilule : rayon", "pilule (≥ moitié de la hauteur)", p.rayons.join(" "), p.rayons.every((v) => px(v) >= PILULE.hauteur / 2)),
    ligneCouleur("pilule : fond", attendu.relief, p.fond),
    ligneCouleur("pilule : texte", attendu.encre, p.couleur),
    ligneCorps("pilule : taille du texte", PILULE.texte, p.taille),
    ligne("pilule : libellé du mode Code", PILULE.libelle, lu.libelleMode ?? "absent", lu.libelleMode === PILULE.libelle),
  );
  const ch = lu.chevron;
  if (!ch) resultats.push(ligneSans("pilule : chevron"));
  else resultats.push(
    ligneTailles("pilule : chevron, taille", [PILULE.chevron.taille, PILULE.chevron.taille], [ch.largeur, ch.hauteur]),
    ligne("pilule : chevron, dessin", `${PILULE.chevron.viewBox} ${PILULE.chevron.d}`, `${ch.viewBox} ${ch.d}`, ch.viewBox === PILULE.chevron.viewBox && ch.d === PILULE.chevron.d),
    ligneCouleur("pilule : chevron, trait", attendu.attenue, ch.trait),
    ligneTaille("pilule : chevron, épaisseur", PILULE.chevron.trait, ch.epaisseur),
  );
  const m = lu.modele;
  if (!m) resultats.push(ligneSans("modèle"));
  else resultats.push(
    ligneTaille("modèle : hauteur", MODELE.hauteur, m.hauteur),
    ligneTailles("modèle : marges intérieures", MODELE.marges, m.marges),
    ligneCouleur("modèle : fond", TRANSPARENT, m.fond),
    ligneCouleur("modèle : texte", attendu.attenue, m.couleur),
    ligneCorps("modèle : taille du texte", MODELE.texte, m.taille),
    ligne("modèle : nom affiché", MODELE.nom, lu.libelleModele ?? "absent", lu.libelleModele === MODELE.nom),
    ligne("modèle : sans chevron", "0", `${lu.chevronModele}`, lu.chevronModele === 0),
  );
  return resultats;
}

function lignesMasques(lu, ou) {
  return [
    ligne(`variante de raisonnement (${ou})`, "absente", `${lu.variante} visible(s)`, lu.variante === 0),
    ligne(`indexation (${ou})`, "absente", `${lu.indexation} visible(s)`, lu.indexation === 0),
    ligne(`améliorer la demande (${ou})`, "absent", `${lu.ameliorer} visible(s)`, lu.ameliorer === 0),
  ];
}

function lignesEnvoi(lu, attendu, etape) {
  const e = lu.envoi;
  if (!e) return [ligneSans(`envoi (${etape})`)];
  const arret = etape === "pendant la réponse";
  const vide = etape === "à vide";
  const resultats = [
    ligneTailles(`envoi (${etape}) : taille`, [ENVOI.taille, ENVOI.taille], [e.largeur, e.hauteur]),
    ligne(`envoi (${etape}) : rond`, "rayon ≥ 16 px", e.rayons.join(" "), e.rayons.every((v) => px(v) >= ENVOI.taille / 2)),
    ligneCouleur(`envoi (${etape}) : fond`, vide ? attendu.relief : attendu.encre, e.fond),
    ligne(`envoi (${etape}) : opacité`, "1", e.opacite, e.opacite === "1"),
  ];
  if (!arret) {
    resultats.push(
      ligne(`envoi (${etape}) : état`, vide ? "inactif" : "actif", e.desactive ? "inactif" : "actif", e.desactive === vide),
      ligne(`envoi (${etape}) : à droite de la rangée`, `${CARTE.marges[1]} px du bord de la carte`, arrondi(lu.margeDroite), proche(lu.margeDroite, CARTE.marges[1], TOLERANCE_TAILLE)),
    );
    if (!e.dessin || !e.trace) resultats.push(ligneSans(`envoi (${etape}) : flèche`));
    else resultats.push(
      ligneTailles(`envoi (${etape}) : flèche, taille`, [ENVOI.fleche.taille, ENVOI.fleche.taille], [e.dessin.largeur, e.dessin.hauteur]),
      ligne(`envoi (${etape}) : flèche, dessin`, `${ENVOI.fleche.viewBox} ${ENVOI.fleche.d}`, `${e.dessin.viewBox} ${e.trace.d}`,
        e.dessin.viewBox === ENVOI.fleche.viewBox && e.trace.d === ENVOI.fleche.d),
      ligneCouleur(`envoi (${etape}) : flèche, trait`, vide ? attendu.attenue : attendu.surEncre, e.trace.trait),
      ligneTaille(`envoi (${etape}) : flèche, épaisseur`, ENVOI.fleche.trait, e.trace.epaisseur),
      ligne(`envoi (${etape}) : flèche, bouts`, "round", e.trace.bouts, e.trace.bouts === "round"),
    );
    return resultats;
  }
  if (!e.carre) resultats.push(ligne("Arrêter : carré", "carré de 10 px", `icône ${e.icone ?? "?"} sans carré`, false));
  else resultats.push(
    ligneTailles("Arrêter : carré, taille", [ENVOI.arret.taille, ENVOI.arret.taille], [e.carre.largeur, e.carre.hauteur]),
    ligne("Arrêter : carré, rayon", `${ENVOI.arret.rayon}`, e.carre.rx ?? "absent", Number(e.carre.rx) === ENVOI.arret.rayon),
    ligneCouleur("Arrêter : carré, couleur", attendu.surEncre, e.carre.fond),
  );
  return resultats;
}

// Retire le focus du composeur, puis le lui rend par Tab : le focus clavier.
async function focusParTab(client) {
  const zone = `${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_COMPOSEUR)})`;
  await client.evaluer(`(() => { (${zone})?.blur(); return true; })()`);
  const tab = { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 };
  for (let i = 0; i < TABULATIONS_MAX; i++) {
    if (await client.evaluer(`${DOC_AGENT}?.activeElement === (${zone})`)) return i;
    await client.envoyer("Input.dispatchKeyEvent", { type: "rawKeyDown", ...tab });
    await client.envoyer("Input.dispatchKeyEvent", { type: "keyUp", ...tab });
    await attendre(50);
  }
  return null;
}

// Rétrécit la vue de l'agent (émulation de sa largeur) et ouvre le menu replié par le clavier. Rend ses entrées.
async function lireMenuReplie(client) {
  const methode = await client.envoyer("Emulation.setDeviceMetricsOverride", { width: LARGEUR_ETROITE, height: 0, deviceScaleFactor: 0, mobile: false })
    .then(() => "émulation de la largeur").catch(() => null);
  const plus = `(() => { ${OUTILS_PAGE} const b = [...(${DOC_AGENT}?.querySelectorAll('.prompt-more-button') ?? [])].find(visible); return !!b; })()`;
  let visibleApres = await attendreCondition(client, plus, DELAI_MENU_MS);
  let moyen = methode;
  if (!visibleApres) {
    // Repli : la largeur du document de la vue, posée à la main.
    await client.evaluer(`(() => { const d = ${DOC_AGENT}; d.body.style.width = '${LARGEUR_ETROITE}px'; return true; })()`);
    moyen = `${methode ? methode + " sans effet, puis " : ""}largeur du document posée à ${LARGEUR_ETROITE} px`;
    visibleApres = await attendreCondition(client, plus, DELAI_MENU_MS);
  }
  if (!visibleApres) {
    // Sans bouton « … » : rien à replier si la vue est bien rétrécie (la rangée tient sans menu), sinon échec.
    const largeur = await client.evaluer(`(() => { const d = ${DOC_AGENT}; return d ? Math.min(d.documentElement.clientWidth, d.body.getBoundingClientRect().width) : null; })()`).catch(() => null);
    const retrecie = typeof largeur === "number" && largeur <= LARGEUR_ETROITE + TOLERANCE_LARGEUR;
    await client.envoyer("Emulation.clearDeviceMetricsOverride").catch(() => {});
    await client.evaluer(`(() => { const d = ${DOC_AGENT}; if (d) d.body.style.width = ''; return true; })()`).catch(() => {});
    return { moyen: `${moyen} (vue de ${largeur === null ? "?" : Math.round(largeur)} px)`, ouvert: false, rienARepplier: retrecie, entrees: [] };
  }
  await client.evaluer(`(() => { ${OUTILS_PAGE} [...${DOC_AGENT}.querySelectorAll('.prompt-more-button')].find(visible).focus(); return true; })()`);
  const entree = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };
  await client.envoyer("Input.dispatchKeyEvent", { type: "keyDown", ...entree, text: "\r" });
  await client.envoyer("Input.dispatchKeyEvent", { type: "keyUp", ...entree });
  const entrees = `(() => { ${OUTILS_PAGE} const m = [...(${DOC_AGENT}?.querySelectorAll('.prompt-more-menu') ?? [])].find(visible);
    return m ? [...m.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent.trim()) : null; })()`;
  const fin = Date.now() + DELAI_MENU_MS;
  let lues = null;
  while (!lues && Date.now() < fin) { lues = await client.evaluer(entrees).catch(() => null); if (!lues) await attendre(PAS_SONDAGE_MS); }
  await client.envoyer("Emulation.clearDeviceMetricsOverride").catch(() => {});
  return { moyen, ouvert: !!lues, entrees: lues ?? [] };
}

async function mesurerAgentComposeur(_workbench, { port, etat, espace, modeAgent, options }) {
  const sombre = options.theme === THEME_SOMBRE;
  const attendu = sombre ? MAQUETTE_COMPOSEUR.sombre : MAQUETTE_COMPOSEUR.clair;
  const langue = options.langue ?? "fr";
  console.log(`valeurs de la maquette : ${sombre ? "sombre" : "clair"} ; invite attendue : ${langue}`);
  const vue = await ouvrirVueAgent({ port, etat, espace });
  const resultats = [vue.resultat];
  if (!vue.pret) return resultats;
  const client = etat.clientAgent;
  const modeleLa = `(() => { ${OUTILS_PAGE} const t = [...(${DOC_AGENT}?.querySelectorAll('.prompt-selector[data-part="model"] .model-selector-trigger-label') ?? [])].find(visible);
    return !!t && t.textContent.trim() === ${JSON.stringify(MODELE.nom)}; })()`;
  const modeleCharge = await attendreCondition(client, modeleLa, DELAI_MODELE_MS);
  resultats.push(ligne("modèle chargé", MODELE.nom, modeleCharge ? "chargé" : `absent après ${DELAI_MODELE_MS / 1000} s`, modeleCharge));
  await attendre(REPOS_APRES_AGENT_MS);

  // À vide, sans focus.
  await client.evaluer(`(() => { ${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_COMPOSEUR)})?.blur(); return true; })()`);
  await attendre(PAS_SONDAGE_MS);
  const vide = await client.evaluer(EXPR_COMPOSEUR);
  if (!vide) return [...resultats, ligneSans("composeur")];
  resultats.push(...lignesCarte(vide, attendu), ...lignesZone(vide, attendu, langue), ...lignesRangee(vide, attendu),
    ...lignesMasques(vide, "barre"), ...lignesEnvoi(vide, attendu, "à vide"));

  // Focus clavier.
  const tabs = await focusParTab(client);
  if (tabs === null) resultats.push(ligne("focus clavier", "zone d'écriture atteinte par Tab", `non atteinte en ${TABULATIONS_MAX} Tab`, false));
  else {
    const focus = await client.evaluer(EXPR_COMPOSEUR);
    const anneau = [[attendu.encre, 0, 0, 0, CARTE.anneau, true], ...attendu.ombre];
    resultats.push(ligneOmbre(`focus clavier (${tabs} Tab) : anneau puis ombre`, anneau, focus?.carte.ombre));
  }

  // Rempli, puis envoi par Entrée et « Arrêter » pendant la réponse lente.
  const { question } = modeAgent.scenario;
  await client.evaluer(`(() => { const t = ${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_COMPOSEUR)}); t.focus(); t.select(); return true; })()`);
  await client.envoyer("Input.insertText", { text: question });
  await attendre(PAS_SONDAGE_MS);
  const rempli = await client.evaluer(EXPR_COMPOSEUR);
  if (rempli?.zone?.valeur !== question) resultats.push(ligne("question saisie", "texte saisi", `« ${rempli?.zone?.valeur} »`, false));
  else resultats.push(...lignesEnvoi(rempli, attendu, "rempli"));
  const entree = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };
  await client.envoyer("Input.dispatchKeyEvent", { type: "keyDown", ...entree, text: "\r" });
  await client.envoyer("Input.dispatchKeyEvent", { type: "keyUp", ...entree });
  const arretLa = `(() => { ${OUTILS_PAGE} const p = ${DOC_AGENT}?.querySelector('.prompt-input-hint-pinned');
    const b = p ? [...p.querySelectorAll('[data-component="icon-button"]')].filter(visible).pop() : null;
    return !!b && ['stop', 'kua-arreter'].includes(b.getAttribute('data-icon')); })()`;
  const arret = await attendreCondition(client, arretLa, DELAI_ARRET_VISIBLE_MS);
  resultats.push(ligne("Arrêter pendant la réponse", "visible", arret ? "visible" : `absent après ${DELAI_ARRET_VISIBLE_MS / 1000} s`, arret));
  if (arret) resultats.push(...lignesEnvoi(await client.evaluer(EXPR_COMPOSEUR), attendu, "pendant la réponse"));
  const finie = await attendreCondition(client, `!(${arretLa})`, DELAI_REPONSE_MS);
  resultats.push(ligne("fin de la réponse", "envoi revenu", finie ? "revenu" : `Arrêter encore là après ${DELAI_REPONSE_MS / 1000} s`, finie));

  // Menu replié : vue rétrécie.
  const menu = await lireMenuReplie(client);
  console.log(`menu replié : ${menu.moyen ?? "aucun moyen de rétrécir"} ; entrées : ${menu.entrees.join(" | ") || "aucune"}`);
  if (!menu.ouvert && menu.rienARepplier) {
    // Depuis N4 (bouclier masqué), la rangée rétrécie peut n'avoir plus rien à replier : aucun menu, donc aucune entrée.
    resultats.push(ligne("menu replié : variante, indexation, améliorer la demande", "absents", "absents (aucun bouton « … » : rien à replier dans la vue rétrécie)", true));
  } else if (!menu.ouvert) resultats.push(ligne("menu replié", "ouvert", "non ouvert (bouton « … » absent ou menu fermé)", false));
  else {
    const trouves = menu.entrees.filter((e) => LIBELLES_MASQUES.some((l) => e.includes(l)));
    resultats.push(ligne("menu replié : variante, indexation, améliorer la demande", "absents", trouves.length ? trouves.join(", ") : "absents", trouves.length === 0));
  }
  return resultats;
}

// --- Carte d'accord (agent-accord, agent-refus) -------------------------------------------------------------

// Maquette Page-Agent-Etats, 4e colonne (design-system § 4.7 et § 4.12). Valeurs écrites en dur, jamais lues dans
// la page : couleurs [r, g, b, alpha], ombres [couleur, x, y, flou, étalement, intérieure], tailles en px CSS.
const MAQUETTE_ACCORD = {
  clair: {
    carte: [253, 254, 255, 1], encre: [24, 25, 28, 1], attend: [179, 122, 0, 1], fond: [249, 250, 252, 1],
    attenue: [102, 103, 106, 1], texte2: [73, 74, 77, 1], surEncre: [249, 250, 252, 1],
    ombre: [[[0, 0, 0, 0.4], 0, 0, 1, 0, false], [[0, 0, 0, 0.04], 0, 1, 1, 0, false], [[0, 0, 0, 0.04], 0, 2, 4, 0, false]],
    filet: [[[0, 0, 0, 0.1], 0, 0, 0, 1, true]],
  },
  sombre: {
    carte: [29, 30, 31, 1], encre: [236, 237, 238, 1], attend: [219, 175, 105, 1], fond: [20, 21, 22, 1],
    attenue: [148, 149, 151, 1], texte2: [198, 199, 201, 1], surEncre: [20, 21, 22, 1],
    ombre: [[[0, 0, 0, 0.6], 0, 0, 0, 1, false], [[0, 0, 0, 0.25], 0, 2, 6, 0, false]],
    filet: [[[255, 255, 255, 0.09], 0, 0, 0, 1, true]],
  },
};
const CARTE_ACCORD = { rayon: 16, marges: 14, ecart: 12 };
const TITRE_ACCORD = { ecart: 6, texte: 12.5, graisse: "500", fr: "Attend ton accord", en: "Waiting for your approval" };
const PICTO_ATTEND = { taille: 12, viewBox: "0 0 12 12", r: "4.9", trait: 1.3, d: "M6 1.1A4.9 4.9 0 0 0 6 10.9Z" };
const COMMANDE_ACCORD = { police: "Geist Mono", texte: 12.5, rayon: 10, marges: [9, 12, 9, 12], invite: "$", temoin: "commande-lancee.txt" };
const BOUTONS_ACCORD = { ecart: 6, hauteur: 32, texte: 12.5, fr: ["Autoriser une fois", "Refuser"], en: ["Allow once", "Deny"] };
// Scénario par défaut du faux modèle : write (bonjour.txt), puis bash (commande-lancee.txt), puis ce texte final.
const FICHIER_ECRIT = "bonjour.txt";
const TEXTE_FINAL = "C'est fait : fichier ecrit et commande lancee.";
// Libellés de Kilo du bouclier d'auto-approbation (webview-ui/src/i18n/en.ts et fr.ts), cherchés dans le menu replié.
const LIBELLES_BOUCLIER = ["auto-approve", "approbation automatique"];
const SELECTEUR_CARTE = '[data-component="dock-prompt"][data-kind="permission"]';
const DELAI_CARTE_MS = 60_000;
// Après Autoriser : la commande, puis le texte final, arrivent en quelques secondes avec le faux modèle.
const DELAI_APRES_ACCORD_MS = 20_000;
const DELAI_RETRAIT_MS = 5_000;
const DELAI_REPOS_MS = 10_000;
// Agent-refus : délai d'attente après le clic, fixé par la fiche N4, avant de relire le témoin et le journal.
const ATTENTE_APRES_REFUS_MS = 10_000;
const REPOS_APRES_CLIC_MS = 300;

// Un journal pas encore écrit est vide ; illisible ou abîmé, il ne dit pas « aucune demande ». La ligne sans fin de ligne
// est en cours d'écriture : elle sera lue la fois suivante.
function lignesJournal(chemin, retenue) {
  try {
    return readFileSync(chemin, "utf8").split("\n").slice(0, -1).filter(retenue).map((l) => JSON.parse(l));
  } catch (erreur) {
    if (erreur.code === "ENOENT") return [];
    throw new EchecDemarrage(`pas pu vérifier : journal illisible (${erreur.code ?? erreur.message})`);
  }
}
export function lireJournalFaux(espace) {
  return lignesJournal(espace.journalFaux, Boolean);
}
// Une ligne JSON par demande ; les autres lignes (port annoncé, avis de Node) ne comptent pas, ni celles d'une étape finie
// (espace.demandesPassees, ouvrirSansServeur).
export function lireJournalPasserelle(espace) {
  return lignesJournal(espace.journalPasserelle, (l) => l.startsWith("{")).slice(espace.demandesPassees ?? 0);
}
// Requêtes qui proposent des outils (les requêtes de titre, sans outils, sont exclues).
const requetesAOutils = (journal) => journal.filter((r) => Array.isArray(r.outils) && r.outils.length > 0);

// La carte d'accord telle que rendue : place, forme, titre, pictogramme, bloc de commande, boutons.
const EXPR_CARTE = `(() => { ${OUTILS_PAGE}
  const doc = ${DOC_AGENT}; if (!doc) return null;
  const vue = doc.defaultView; const css = (el, p) => vue.getComputedStyle(el, p);
  const cote = (s, p) => ['Top', 'Right', 'Bottom', 'Left'].map((c) => s[p + c]);
  const coins = (s) => [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius];
  const carte = [...doc.querySelectorAll(${JSON.stringify(SELECTEUR_CARTE)})].find(visible); if (!carte) return null;
  const sCarte = css(carte); const bCarte = boite(carte);
  const ligneTitre = carte.querySelector('[data-slot="permission-row"][data-variant="header"]');
  const titre = carte.querySelector('[data-slot="permission-header-title"]');
  const picto = ligneTitre?.querySelector('svg'); const cercle = picto?.querySelector('circle'); const demi = picto?.querySelector('path');
  const bloc = carte.querySelector('[data-slot="permission-command"]');
  const code = bloc?.querySelector('[data-slot="permission-command-code"]');
  const texteCode = code?.querySelector('code');
  const actions = carte.querySelector('[data-slot="permission-actions"]');
  const boutons = actions ? [...actions.children].filter(visible) : [];
  const contenu = carte.querySelector('[data-slot="permission-scroll-content"]');
  const blocs = [ligneTitre, ...(contenu ? [...contenu.children].filter(visible) : []), actions].filter(Boolean);
  const ecarts = blocs.slice(1).map((b, i) => boite(b).haut - (boite(blocs[i]).haut + boite(blocs[i]).hauteur));
  const sBloc = bloc ? css(bloc) : null; const sAvant = code ? css(code, '::before') : null;
  return {
    dansFil: !!carte.closest(${JSON.stringify(SELECTEUR_FIL)}), dansSaisie: !!carte.closest('.chat-input'),
    carte: { fond: sCarte.backgroundColor, rayons: coins(sCarte), marges: cote(sCarte, 'padding'), ombre: sCarte.boxShadow,
      bords: ['Top', 'Right', 'Bottom', 'Left'].map((c) => sCarte['border' + c + 'Width']), largeur: bCarte.largeur },
    ecarts, nbBlocs: blocs.length,
    titre: ligneTitre && titre ? { affichage: css(ligneTitre).display, ecart: css(ligneTitre).columnGap, texte: titre.textContent.trim(),
      taille: css(titre).fontSize, graisse: css(titre).fontWeight, couleur: css(titre).color } : null,
    picto: picto ? { largeur: boite(picto).largeur, hauteur: boite(picto).hauteur, viewBox: picto.getAttribute('viewBox'),
      r: cercle?.getAttribute('r') ?? null, remplissageCercle: cercle ? css(cercle).fill : null, trait: cercle ? css(cercle).stroke : null,
      epaisseur: cercle ? css(cercle).strokeWidth : null, d: demi?.getAttribute('d') ?? null, remplissage: demi ? css(demi).fill : null } : null,
    commande: bloc ? { police: texteCode ? css(texteCode).fontFamily : sBloc.fontFamily, taille: texteCode ? css(texteCode).fontSize : sBloc.fontSize,
      fond: sBloc.backgroundColor, rayons: coins(sBloc), marges: cote(sBloc, 'padding'), ombre: sBloc.boxShadow,
      invite: sAvant?.content ?? null, couleurInvite: sAvant?.color ?? null, couleur: texteCode ? css(texteCode).color : null,
      couleursSpans: texteCode ? [...new Set([...texteCode.querySelectorAll('*')].map((e) => css(e).color))] : [],
      texte: texteCode?.textContent ?? '' } : null,
    actions: actions ? { direction: css(actions).flexDirection } : null,
    boutons: boutons.map((b) => { const s = css(b); const bb = boite(b);
      return { texte: b.textContent.trim(), hauteur: bb.hauteur, largeur: bb.largeur, haut: bb.haut, rayons: coins(s), fond: s.backgroundColor,
        couleur: s.color, taille: s.fontSize, bords: ['Top', 'Right', 'Bottom', 'Left'].map((c) => s['border' + c + 'Width']) }; }),
    largeurUtile: bCarte.largeur - (parseFloat(sCarte.paddingLeft) || 0) - (parseFloat(sCarte.paddingRight) || 0),
    regles: carte.querySelectorAll('[data-slot="permission-rules-section"], [data-slot="permission-rules-header"]').length,
    champsDeRaison: carte.querySelectorAll('textarea, [data-slot="permission-feedback"]').length,
  };
})()`;

const EXPR_CARTE_LA = `(() => { ${OUTILS_PAGE} return [...(${DOC_AGENT}?.querySelectorAll(${JSON.stringify(SELECTEUR_CARTE)}) ?? [])].some(visible); })()`;
// Bouton visible au bout de la rangée du composeur : son icône (envoi ou Arrêter).
const EXPR_BOUTON_ENVOI = `(() => { ${OUTILS_PAGE} const p = ${DOC_AGENT}?.querySelector('.prompt-input-hint-pinned');
  const b = p ? [...p.querySelectorAll('[data-component="icon-button"]')].filter(visible).pop() : null; return b ? b.getAttribute('data-icon') : null; })()`;
const ICONES_ARRET = ["stop", "kua-arreter"];
const ICONES_ENVOI = ["send", "kua-envoi", "arrow-up"];
const EXPR_ACTIVITE_VISIBLE = `(() => { ${OUTILS_PAGE} return [...(${DOC_AGENT}?.querySelectorAll('.working-indicator') ?? [])].filter(visible).length; })()`;
const EXPR_CHAMPS_RAISON = `(() => { ${OUTILS_PAGE} const d = ${DOC_AGENT}; if (!d) return null;
  return [...d.querySelectorAll('textarea:not(.prompt-input), [data-slot="permission-feedback"], [data-slot="permission-feedback-input"]')].filter(visible).length; })()`;
const EXPR_BOUCLIER_BARRE = `(() => { ${OUTILS_PAGE} const r = ${DOC_AGENT}?.querySelector('.prompt-input-hint'); if (!r) return null;
  return [...r.querySelectorAll('[data-icon="shield"], [aria-label*="auto-approve" i], [aria-label*="approbation automatique" i]')].filter(visible).length; })()`;

// Clic à la souris au centre d'un bouton de la carte (index dans la rangée des actions), par le débogueur.
// Comme une personne : la carte se met en place en paraissant (quelques pixels), donc le clic attend que le bouton soit
// immobile et que rien ne le couvre. Ce que le bouton a bougé est écrit.
const LECTURES_IMMOBILES = 3;
const PAS_BOUTON_MS = 100;
const DELAI_BOUTON_IMMOBILE_MS = 10_000;
async function cliquerBoutonCarte(client, index) {
  const lire = () => client.evaluer(`(() => { ${OUTILS_PAGE} const cadre = document.getElementById('${ID_CADRE_AGENT}'); const d = cadre?.contentDocument;
    const carte = [...(d?.querySelectorAll(${JSON.stringify(SELECTEUR_CARTE)}) ?? [])].find(visible);
    const b = carte ? [...carte.querySelector('[data-slot="permission-actions"]').children].filter(visible)[${index}] : null;
    if (!b) return null; b.scrollIntoView({ block: 'center' }); const rc = cadre.getBoundingClientRect(); const rb = b.getBoundingClientRect();
    const x = rb.left + rb.width / 2; const y = rb.top + rb.height / 2;
    return { x: rc.left + x, y: rc.top + y, libre: b.contains(d.elementFromPoint(x, y)), texte: b.textContent.trim() }; })()`);
  let centre = await lire();
  if (!centre) return null;
  const fin = Date.now() + DELAI_BOUTON_IMMOBILE_MS;
  let immobile = 1;
  let bouge = 0;
  while (immobile < LECTURES_IMMOBILES || !centre.libre) {
    if (Date.now() > fin) return `« ${centre.texte} » bouge encore ou est couvert`;
    await attendre(PAS_BOUTON_MS);
    const suivant = await lire();
    if (!suivant) return null;
    const ecart = Math.hypot(suivant.x - centre.x, suivant.y - centre.y);
    immobile = ecart === 0 ? immobile + 1 : 1;
    bouge += ecart;
    centre = suivant;
  }
  if (bouge > 0) console.log(`bouton « ${centre.texte} » : a bougé de ${Math.ceil(bouge)} px avant le clic`);
  const souris = { x: centre.x, y: centre.y, button: "left", clickCount: 1 };
  await client.envoyer("Input.dispatchMouseEvent", { type: "mouseMoved", x: centre.x, y: centre.y });
  await client.envoyer("Input.dispatchMouseEvent", { type: "mousePressed", ...souris });
  await client.envoyer("Input.dispatchMouseEvent", { type: "mouseReleased", ...souris });
  return centre.texte;
}

// Question envoyée, puis tout ce qui doit être vrai quand la carte attend : place, session occupée, write passé,
// commande pas lancée, journal du faux modèle arrêté à la requête qui a demandé bash.
async function avantClicAccord({ port, etat, espace, modeAgent }) {
  const vue = await ouvrirVueAgent({ port, etat, espace });
  const resultats = [vue.resultat];
  if (!vue.pret) return { resultats, carte: false };
  const client = etat.clientAgent;
  const envoi = await envoyerQuestion(client, modeAgent.scenario.question);
  resultats.push(ligne("question", ENVOYEE, envoi, envoi === ENVOYEE));
  if (envoi !== ENVOYEE) return { resultats, carte: false };
  const carte = await attendreCondition(client, EXPR_CARTE_LA, DELAI_CARTE_MS);
  resultats.push(ligne("carte d'accord", "visible", carte ? "visible" : `absente après ${DELAI_CARTE_MS / 1000} s`, carte));
  if (!carte) return { resultats, carte: false };
  await attendre(REPOS_APRES_CLIC_MS);
  const lu = await client.evaluer(EXPR_CARTE);
  resultats.push(ligne("avant le clic : carte dans le fil", `dans ${SELECTEUR_FIL}, hors de .chat-input`,
    lu ? `${lu.dansFil ? "dans le fil" : "hors du fil"}, ${lu.dansSaisie ? "dans .chat-input" : "hors de .chat-input"}` : "illisible", !!lu && lu.dansFil && !lu.dansSaisie));
  const icone = await client.evaluer(EXPR_BOUTON_ENVOI);
  resultats.push(ligne("avant le clic : session occupée", "Arrêter visible", icone ?? "aucun bouton", ICONES_ARRET.includes(icone)));
  const ecrit = existsSync(join(espace.dossier, FICHIER_ECRIT));
  resultats.push(ligne(`avant le clic : ${FICHIER_ECRIT} (outil write passé)`, "présent", ecrit ? "présent" : "absent", ecrit));
  const temoin = existsSync(join(espace.dossier, COMMANDE_ACCORD.temoin));
  resultats.push(ligne(`avant le clic : ${COMMANDE_ACCORD.temoin}`, "absent", temoin ? "présent" : "absent", !temoin));
  const aOutils = requetesAOutils(lireJournalFaux(espace));
  const derniere = aOutils.at(-1);
  resultats.push(ligne("avant le clic : journal du faux modèle", "dernière requête à outils = celle qui a demandé bash",
    derniere ? `${aOutils.length} requête(s) à outils, la dernière a rendu « ${derniere.reponse} » (${derniere.resultats_outils} résultat(s))` : "aucune requête à outils",
    derniere?.reponse === "bash"));
  return { resultats, carte: true, lu, requetesAvant: aOutils.length };
}

function lignesFormeAccord(lu, attendu, langue) {
  const resultats = [];
  const c = lu.carte;
  resultats.push(
    ligneCouleur("carte : fond", attendu.carte, c.fond),
    ligneTailles("carte : rayons", Array(4).fill(CARTE_ACCORD.rayon), c.rayons),
    ligneTailles("carte : marges intérieures", Array(4).fill(CARTE_ACCORD.marges), c.marges),
    ligneTailles("carte : aucun bord", [0, 0, 0, 0], c.bords),
    ligneOmbre("carte : ombre", attendu.ombre, c.ombre),
    ligneTailles(`carte : écarts entre ses ${lu.nbBlocs} blocs`, Array(Math.max(lu.nbBlocs - 1, 1)).fill(CARTE_ACCORD.ecart), lu.ecarts),
  );
  const t = lu.titre;
  if (!t) resultats.push(ligneSans("titre"));
  else resultats.push(
    ligne("titre : flex", "flex", t.affichage, t.affichage === "flex"),
    ligneTaille("titre : écart pictogramme-texte", TITRE_ACCORD.ecart, t.ecart),
    ligne(`titre : texte (${langue})`, `« ${TITRE_ACCORD[langue]} »`, `« ${t.texte} »`, t.texte === TITRE_ACCORD[langue]),
    ligneCorps("titre : taille", TITRE_ACCORD.texte, t.taille),
    ligne("titre : graisse", TITRE_ACCORD.graisse, t.graisse, t.graisse === TITRE_ACCORD.graisse),
    ligneCouleur("titre : couleur", attendu.encre, t.couleur),
  );
  const p = lu.picto;
  if (!p) resultats.push(ligneSans("pictogramme Attend"));
  else resultats.push(
    ligneTailles("pictogramme : taille", [PICTO_ATTEND.taille, PICTO_ATTEND.taille], [p.largeur, p.hauteur]),
    ligne("pictogramme : dessin", `${PICTO_ATTEND.viewBox}, cercle r=${PICTO_ATTEND.r} sans remplissage, ${PICTO_ATTEND.d}`,
      `${p.viewBox}, cercle r=${p.r} remplissage ${p.remplissageCercle}, ${p.d}`,
      p.viewBox === PICTO_ATTEND.viewBox && p.r === PICTO_ATTEND.r && p.remplissageCercle === "none" && p.d === PICTO_ATTEND.d),
    ligneCouleur("pictogramme : trait du cercle", attendu.attend, p.trait),
    ligneTaille("pictogramme : épaisseur du cercle", PICTO_ATTEND.trait, p.epaisseur),
    ligneCouleur("pictogramme : demi-disque", attendu.attend, p.remplissage),
  );
  const k = lu.commande;
  if (!k) resultats.push(ligneSans("bloc de commande"));
  else {
    const policeOk = String(k.police).split(",")[0].replace(/["']/g, "").trim() === COMMANDE_ACCORD.police;
    resultats.push(
      ligne("commande : police", COMMANDE_ACCORD.police, k.police, policeOk),
      ligneCorps("commande : taille", COMMANDE_ACCORD.texte, k.taille),
      ligneCouleur("commande : fond", attendu.fond, k.fond),
      ligneTailles("commande : rayons", Array(4).fill(COMMANDE_ACCORD.rayon), k.rayons),
      ligneTailles("commande : marges intérieures", COMMANDE_ACCORD.marges, k.marges),
      ligneOmbre("commande : filet", attendu.filet, k.ombre),
      ligne("commande : « $ » puis une espace", '"$ "', k.invite ?? "absent", typeof k.invite === "string" && /^"\$[\s ]"$/.test(k.invite)),
      ligneCouleur("commande : couleur du « $ »", attendu.attenue, k.couleurInvite),
      ligneCouleur("commande : couleur de la commande", attendu.encre, k.couleur),
      ligne("commande : aucune autre couleur dans la commande", "encre seulement", k.couleursSpans.join(" | ") || "aucun élément coloré",
        k.couleursSpans.every((x) => { const l = lireCouleur(x); return !!l && l.slice(0, 3).every((v, i) => Math.abs(v - attendu.encre[i]) <= TOLERANCE_CANAL); })),
      ligne("commande : texte", `contient « ${COMMANDE_ACCORD.temoin} »`, `« ${k.texte.trim()} »`, k.texte.includes(COMMANDE_ACCORD.temoin)),
    );
  }
  const libelles = BOUTONS_ACCORD[langue];
  resultats.push(ligne(`boutons : libellés (${langue})`, libelles.join(" | "), lu.boutons.map((b) => b.texte).join(" | ") || "aucun",
    lu.boutons.length === libelles.length && lu.boutons.every((b, i) => b.texte === libelles[i])));
  resultats.push(ligne("boutons : empilés", "column", lu.actions?.direction ?? "absent", lu.actions?.direction === "column"));
  if (lu.boutons.length >= 2) resultats.push(ligneTaille("boutons : écart", BOUTONS_ACCORD.ecart, lu.boutons[1].haut - (lu.boutons[0].haut + lu.boutons[0].hauteur)));
  lu.boutons.forEach((b, i) => {
    const nom = `bouton ${i === 0 ? "Autoriser" : "Refuser"}`;
    resultats.push(
      ligneTaille(`${nom} : hauteur`, BOUTONS_ACCORD.hauteur, b.hauteur),
      ligneTaille(`${nom} : pleine largeur`, lu.largeurUtile, b.largeur),
      ligne(`${nom} : rond`, `rayon ≥ ${BOUTONS_ACCORD.hauteur / 2} px`, b.rayons.join(" "), b.rayons.every((v) => px(v) >= BOUTONS_ACCORD.hauteur / 2)),
      ligneTailles(`${nom} : aucun bord`, [0, 0, 0, 0], b.bords),
      ligneCorps(`${nom} : taille du texte`, BOUTONS_ACCORD.texte, b.taille),
      ligneCouleur(`${nom} : fond`, i === 0 ? attendu.encre : TRANSPARENT, b.fond),
      ligneCouleur(`${nom} : texte`, i === 0 ? attendu.surEncre : attendu.texte2, b.couleur),
    );
  });
  resultats.push(ligne("règles d'auto-approbation dans la carte", "absentes", `${lu.regles} élément(s)`, lu.regles === 0));
  return resultats;
}

// Tab depuis « Autoriser une fois » : le focus passe à « Refuser ».
async function tabAutoriserRefuser(client) {
  const actions = `[...(${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_CARTE)} + ' [data-slot="permission-actions"]')?.children ?? [])]`;
  const pose = await client.evaluer(`(() => { const b = ${actions}; if (b.length < 2) return false; b[0].focus(); return ${DOC_AGENT}.activeElement === b[0]; })()`);
  if (!pose) return "focus non posé sur Autoriser";
  const tab = { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 };
  await client.envoyer("Input.dispatchKeyEvent", { type: "rawKeyDown", ...tab });
  await client.envoyer("Input.dispatchKeyEvent", { type: "keyUp", ...tab });
  await attendre(100);
  return client.evaluer(`(() => { const b = ${actions}; const a = ${DOC_AGENT}.activeElement; return a === b[1] ? 'Refuser' : (a?.textContent?.trim() || a?.tagName || 'rien'); })()`);
}

// Bouclier d'auto-approbation : ni dans la barre du composeur, ni dans son menu replié.
async function lignesBouclier(client) {
  const barre = await client.evaluer(EXPR_BOUCLIER_BARRE);
  const resultats = [ligne("bouclier d'auto-approbation (barre)", "absent", barre === null ? "rangée illisible" : `${barre} visible(s)`, barre === 0)];
  const menu = await lireMenuReplie(client);
  console.log(`menu replié : ${menu.moyen ?? "aucun moyen de rétrécir"} ; entrées : ${menu.entrees.join(" | ") || "aucune"}`);
  if (!menu.ouvert && menu.rienARepplier) resultats.push(ligne("bouclier d'auto-approbation (menu replié)", "absent", "absent (aucun bouton « … » : rien à replier dans la vue rétrécie)", true));
  else if (!menu.ouvert) resultats.push(ligne("bouclier d'auto-approbation (menu replié)", "menu lu", "menu non ouvert et vue non rétrécie", false));
  else {
    const trouves = menu.entrees.filter((e) => LIBELLES_BOUCLIER.some((l) => e.toLowerCase().includes(l)));
    resultats.push(ligne("bouclier d'auto-approbation (menu replié)", "absent", trouves.length ? trouves.join(", ") : "absent", trouves.length === 0));
  }
  return resultats;
}

async function mesurerAgentAccord(_workbench, { port, etat, espace, modeAgent, options }) {
  const sombre = options.theme === THEME_SOMBRE;
  const attendu = sombre ? MAQUETTE_ACCORD.sombre : MAQUETTE_ACCORD.clair;
  const langue = options.langue ?? "fr";
  console.log(`valeurs de la maquette : ${sombre ? "sombre" : "clair"} ; textes attendus : ${langue}`);
  const avant = await avantClicAccord({ port, etat, espace, modeAgent });
  const resultats = avant.resultats;
  if (!avant.carte) return resultats;
  const client = etat.clientAgent;
  if (avant.lu) resultats.push(...lignesFormeAccord(avant.lu, attendu, langue));
  else resultats.push(ligneSans("carte d'accord (forme)"));
  const tab = await tabAutoriserRefuser(client);
  resultats.push(ligne("Tab depuis Autoriser une fois", "focus sur Refuser", tab, tab === "Refuser"));

  // Clic sur « Autoriser une fois ».
  const clique = await cliquerBoutonCarte(client, 0);
  resultats.push(ligne("clic sur Autoriser une fois", BOUTONS_ACCORD[langue][0], clique ?? "bouton introuvable", clique === BOUTONS_ACCORD[langue][0]));
  const temoin = join(espace.dossier, COMMANDE_ACCORD.temoin);
  const fin = Date.now() + DELAI_APRES_ACCORD_MS;
  while (!existsSync(temoin) && Date.now() < fin) await attendre(PAS_SONDAGE_MS);
  resultats.push(ligne(`après Autoriser : ${COMMANDE_ACCORD.temoin}`, "créé", existsSync(temoin) ? "créé" : `absent après ${DELAI_APRES_ACCORD_MS / 1000} s`, existsSync(temoin)));
  const retiree = await attendreCondition(client, `!(${EXPR_CARTE_LA})`, DELAI_RETRAIT_MS);
  resultats.push(ligne("après Autoriser : carte", "disparue", retiree ? "disparue" : `encore là après ${DELAI_RETRAIT_MS / 1000} s`, retiree));
  const finale = `(() => { const fil = ${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)});
    return !!fil && [...fil.querySelectorAll('[data-component="text-part"]')].some((p) => p.textContent.includes(${JSON.stringify(TEXTE_FINAL)})); })()`;
  const texteLu = await attendreCondition(client, finale, DELAI_APRES_ACCORD_MS);
  const resultat = requetesAOutils(lireJournalFaux(espace)).find((r) => r.resultats_outils >= 2);
  resultats.push(ligne("après Autoriser : journal du faux modèle", "une requête porte le résultat de la commande",
    resultat ? `requête n° ${resultat.n} (${resultat.resultats_outils} résultats d'outils), réponse « ${resultat.reponse} »` : "aucune", !!resultat));
  resultats.push(ligne("après Autoriser : texte final dans le fil", `« ${TEXTE_FINAL} »`, texteLu ? "présent" : `absent après ${DELAI_APRES_ACCORD_MS / 1000} s`, texteLu));
  resultats.push(...await lignesBouclier(client));
  return resultats;
}

const PHRASE_APRES_REFUS = {
  fr: "Cette commande n'a pas été lancée. Dis-moi quoi faire à la place, ou demande une autre solution.",
  en: "This command was not run. Tell me what to do instead, or ask for another solution.",
};
const BOUTON_APRES_REFUS = { fr: "Une autre solution", en: "Another solution" };
const EXPR_APRES_REFUS = `(() => { ${OUTILS_PAGE} const fil = ${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)});
  const zones = [...(fil?.querySelectorAll('[data-kua="apres-refus"]') ?? [])].filter(visible);
  const bouton = [...(zones[0]?.querySelectorAll('[data-kua="autre-solution"]') ?? [])].find(visible);
  return { zones: zones.length, phrase: zones[0]?.querySelector('p')?.textContent.trim() ?? null, bouton: bouton?.textContent.trim() ?? null }; })()`;

// Sous le refus d'une commande : une phrase et « Une autre solution », une seule fois.
export async function lignesApresRefus(client, langue, delaiMs = DELAI_RETRAIT_MS) {
  await attendreCondition(client, `${EXPR_APRES_REFUS}.bouton !== null`, delaiMs);
  const lu = await client.evaluer(EXPR_APRES_REFUS);
  return [
    ligne("sous le refus : bloc de Kua", "1 visible", `${lu.zones} visible(s)`, lu.zones === 1),
    ligne("sous le refus : phrase", `« ${PHRASE_APRES_REFUS[langue]} »`, lu.phrase ?? "absente", lu.phrase === PHRASE_APRES_REFUS[langue]),
    ligne("sous le refus : bouton", `« ${BOUTON_APRES_REFUS[langue]} »`, lu.bouton ?? "absent", lu.bouton === BOUTON_APRES_REFUS[langue]),
  ];
}

async function mesurerAgentRefus(_workbench, { port, etat, espace, modeAgent, options }) {
  const langue = options.langue ?? "fr";
  const avant = await avantClicAccord({ port, etat, espace, modeAgent });
  const resultats = avant.resultats;
  if (!avant.carte) return resultats;
  const client = etat.clientAgent;

  // Un seul clic sur « Refuser ».
  const clique = await cliquerBoutonCarte(client, 1);
  const instant = Date.now();
  resultats.push(ligne("un clic sur Refuser", BOUTONS_ACCORD[langue][1], clique ?? "bouton introuvable", clique === BOUTONS_ACCORD[langue][1]));
  await attendre(REPOS_APRES_CLIC_MS);
  const champs = await client.evaluer(EXPR_CHAMPS_RAISON);
  resultats.push(ligne("après le clic : champ de raison", "aucun", champs === null ? "document illisible" : `${champs} champ(s)`, champs === 0));
  const retiree = await attendreCondition(client, `!(${EXPR_CARTE_LA})`, DELAI_RETRAIT_MS);
  resultats.push(ligne("après le clic : carte", "retirée du fil", retiree ? "retirée" : `encore là après ${DELAI_RETRAIT_MS / 1000} s`, retiree));
  const envoi = await attendreCondition(client, `${JSON.stringify(ICONES_ENVOI)}.includes(${EXPR_BOUTON_ENVOI})`, DELAI_REPOS_MS);
  resultats.push(ligne("après le clic : session au repos", "Envoyer revenu", envoi ? "Envoyer revenu" : `bouton « ${await client.evaluer(EXPR_BOUTON_ENVOI)} » après ${DELAI_REPOS_MS / 1000} s`, envoi));
  const activite = await client.evaluer(EXPR_ACTIVITE_VISIBLE);
  resultats.push(ligne("après le clic : ligne d'activité", "absente", `${activite} visible(s)`, activite === 0));
  resultats.push(...await lignesApresRefus(client, langue));

  const reste = ATTENTE_APRES_REFUS_MS - (Date.now() - instant);
  if (reste > 0) await attendre(reste);
  const temoin = existsSync(join(espace.dossier, COMMANDE_ACCORD.temoin));
  resultats.push(ligne(`${ATTENTE_APRES_REFUS_MS / 1000} s après le clic : ${COMMANDE_ACCORD.temoin}`, "absent", temoin ? "présent" : "absent", !temoin));
  const aOutils = requetesAOutils(lireJournalFaux(espace));
  const nouvelles = aOutils.slice(avant.requetesAvant);
  resultats.push(ligne(`${ATTENTE_APRES_REFUS_MS / 1000} s après le clic : journal du faux modèle`, "aucune nouvelle requête à outils",
    nouvelles.length ? `${nouvelles.length} nouvelle(s) : ${nouvelles.map((r) => `n° ${r.n} → ${r.reponse}`).join(", ")}` : `aucune (${aOutils.length} requête(s) à outils au total)`,
    nouvelles.length === 0));
  return resultats;
}

// --- Carte d'erreur et Réessayer (agent-erreur, N5a) ---------------------------------------------------------

const DELAI_CARTE_ERREUR_MS = 60_000;
const DELAI_APRES_REESSAYER_MS = 30_000;
const SELECTEUR_REESSAYER = '[data-kua="reessayer"]';
const LIBELLES_REESSAYER = { fr: "Réessayer", en: "Retry" };
const EXPR_CARTE_ERREUR = `(() => { ${OUTILS_PAGE} const fil = ${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)});
  return !!fil && [...fil.querySelectorAll('[role="alert"]')].some(visible); })()`;
const EXPR_REESSAYER = `(() => { ${OUTILS_PAGE} const fil = ${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)});
  const b = fil ? [...fil.querySelectorAll('[role="alert"] ${SELECTEUR_REESSAYER}')].find(visible) : null; return b ? b.textContent.trim() : null; })()`;

// Clic à la souris au centre du premier élément visible de ce sélecteur, par le débogueur. Rend son texte et s'il est bloqué.
async function cliquerVisible(client, selecteur) {
  const centre = await client.evaluer(`(() => { ${OUTILS_PAGE} const cadre = document.getElementById('${ID_CADRE_AGENT}'); const d = cadre?.contentDocument;
    const b = [...(d?.querySelectorAll(${JSON.stringify(selecteur)}) ?? [])].find(visible);
    if (!b) return null; b.scrollIntoView({ block: 'center' }); const rc = cadre.getBoundingClientRect(); const rb = b.getBoundingClientRect();
    return { x: rc.left + rb.left + rb.width / 2, y: rc.top + rb.top + rb.height / 2, texte: b.textContent.trim(), bloque: !!b.disabled }; })()`);
  if (!centre) return null;
  const souris = { x: centre.x, y: centre.y, button: "left", clickCount: 1 };
  await client.envoyer("Input.dispatchMouseEvent", { type: "mouseMoved", x: centre.x, y: centre.y });
  await client.envoyer("Input.dispatchMouseEvent", { type: "mousePressed", ...souris });
  await client.envoyer("Input.dispatchMouseEvent", { type: "mouseReleased", ...souris });
  return { texte: centre.texte, bloque: centre.bloque };
}
const cliquerReessayer = async (client) => (await cliquerVisible(client, `[role="alert"] ${SELECTEUR_REESSAYER}`))?.texte ?? null;

// Le fil après la reprise : bulles de l'utilisateur, et si la réponse attendue suit la dernière bulle.
const exprFilApresReprise = (reponse) => `(() => { ${OUTILS_PAGE} const fil = ${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)}); if (!fil) return null;
  const bulles = [...fil.querySelectorAll('[data-component="user-message"]')].filter(visible);
  const reponse = [...fil.querySelectorAll('[data-component="text-part"]')].find((p) => visible(p) && p.textContent.includes(${JSON.stringify(reponse)}));
  const apres = !!reponse && bulles.length > 0 && !!(bulles.at(-1).compareDocumentPosition(reponse) & 4);
  return { bulles: bulles.length, reponse: !!reponse, apres }; })()`;

// Parcours d'agent-erreur ; `formeCarte(client)`, s'il est donné, rend les lignes de la carte quand elle est là.
/** La carte attendue n'est pas venue : la demande est-elle seulement revenue dans la saisie ? Null si rien ne le montre. */
export function ligneDemandeRevenue(saisie, question) {
  if (!saisie?.includes(question)) return null;
  return ligne("panne : envoi de la demande", "partie", "revenue dans la saisie : l'envoi a échoué avant la panne jouée", false);
}

async function mesurerAgentErreur(_workbench, { port, etat, espace, modeAgent, options }, formeCarte) {
  const langue = options.langue ?? "fr";
  const { question, reponse: attendue } = modeAgent.scenario;
  const vue = await ouvrirVueAgent({ port, etat, espace });
  const resultats = [vue.resultat];
  if (!vue.pret) return resultats;
  const client = etat.clientAgent;
  writeFileSync(espace.temoinPanne, "");
  const envoi = await envoyerQuestion(client, question);
  resultats.push(ligne("question", ENVOYEE, envoi, envoi === ENVOYEE));
  if (envoi !== ENVOYEE) return resultats;

  // Panne tenue : les tentatives du moteur s'épuisent, puis la carte d'erreur et Réessayer.
  const debutPanne = Date.now();
  const carte = await attendreCondition(client, EXPR_CARTE_ERREUR, DELAI_CARTE_ERREUR_MS);
  resultats.push(ligne("panne : carte d'erreur dans le fil", "visible", carte ? `visible après ${Math.round((Date.now() - debutPanne) / 1000)} s` : `absente après ${DELAI_CARTE_ERREUR_MS / 1000} s`, carte));
  if (!carte) {
    const revenue = ligneDemandeRevenue(await client.evaluer(EXPR_TEXTE_COMPOSEUR), question);
    if (revenue !== null) resultats.push(revenue);
    return resultats;
  }
  await attendre(REPOS_APRES_CLIC_MS);
  if (formeCarte) resultats.push(...await formeCarte(client));
  const libelle = await client.evaluer(EXPR_REESSAYER);
  resultats.push(ligne("panne : bouton Réessayer dans la carte", `« ${LIBELLES_REESSAYER[langue]} »`, libelle === null ? "absent" : `« ${libelle} »`, libelle === LIBELLES_REESSAYER[langue]));
  const enPanne = requetesAOutils(lireJournalFaux(espace));
  const cinqCents = enPanne.filter((r) => r.statut === 500).length;
  resultats.push(ligne("panne : journal du faux modèle", "requêtes en 500 seulement (première et nouvelles tentatives)",
    `${enPanne.length} requête(s) à outils, ${cinqCents} en 500`, enPanne.length > 1 && cinqCents === enPanne.length));
  if (libelle === null) return resultats;

  // Panne levée, puis Réessayer.
  rmSync(espace.temoinPanne, { force: true });
  const clique = await cliquerReessayer(client);
  resultats.push(ligne("clic sur Réessayer", LIBELLES_REESSAYER[langue], clique ?? "bouton introuvable", clique === LIBELLES_REESSAYER[langue]));
  const retiree = await attendreCondition(client, `!(${EXPR_CARTE_ERREUR})`, DELAI_RETRAIT_MS);
  resultats.push(ligne("après Réessayer : carte d'erreur", "disparue", retiree ? "disparue" : `encore là après ${DELAI_RETRAIT_MS / 1000} s`, retiree));
  const arrivee = await attendreCondition(client, `(${exprFilApresReprise(attendue)})?.reponse === true`, DELAI_APRES_REESSAYER_MS);
  const fil = await client.evaluer(exprFilApresReprise(attendue));
  resultats.push(ligne("après Réessayer : réponse dans le fil, sous la demande", `« ${attendue} » après la bulle de la demande`,
    !fil ? "fil illisible" : !arrivee ? `absente après ${DELAI_APRES_REESSAYER_MS / 1000} s` : fil.apres ? "présente, sous la demande" : "présente, mais pas sous la dernière bulle",
    !!fil && arrivee && fil.apres));
  resultats.push(ligne("après Réessayer : bulles de l'utilisateur", "1 (aucun second message)", fil ? `${fil.bulles}` : "fil illisible", fil?.bulles === 1));
  const commande = existsSync(join(espace.dossier, COMMANDE_ACCORD.temoin));
  resultats.push(ligne(`après Réessayer : ${COMMANDE_ACCORD.temoin}`, "absent (aucune commande lancée)", commande ? "présent" : "absent", !commande));
  const toutes = requetesAOutils(lireJournalFaux(espace));
  const nouvelles = toutes.slice(enPanne.length);
  const reussie = nouvelles.find((r) => r.statut === 200);
  resultats.push(ligne("après Réessayer : journal du faux modèle", "les requêtes en 500, puis une requête réussie",
    `${enPanne.length} en 500, puis ${nouvelles.map((r) => `n° ${r.n} → ${r.statut} ${r.reponse}`).join(", ") || "aucune"}`,
    cinqCents === enPanne.length && enPanne.length > 0 && nouvelles.length === 1 && reussie?.reponse === "texte"));
  return resultats;
}

// --- Carte d'erreur de Kua (agent-carte-erreur) et panne courte (agent-une-panne), N5b -----------------------

// Maquettes Page-Pannes (panneau A) et Page-Agent-Etats (5e colonne). Valeurs écrites en dur, jamais lues dans la
// page : couleurs [r, g, b, alpha], ombres [couleur, x, y, flou, étalement, intérieure], tailles en px CSS.
const MAQUETTE_CARTE_ERREUR = {
  clair: {
    carte: [253, 254, 255, 1], encre: [24, 25, 28, 1], refuse: [168, 54, 48, 1], texte2: [73, 74, 77, 1], surEncre: [249, 250, 252, 1],
    ombre: [[[0, 0, 0, 0.4], 0, 0, 1, 0, false], [[0, 0, 0, 0.04], 0, 1, 1, 0, false], [[0, 0, 0, 0.04], 0, 2, 4, 0, false]],
  },
  sombre: {
    carte: [29, 30, 31, 1], encre: [236, 237, 238, 1], refuse: [255, 150, 139, 1], texte2: [198, 199, 201, 1], surEncre: [20, 21, 22, 1],
    ombre: [[[0, 0, 0, 0.6], 0, 0, 0, 1, false], [[0, 0, 0, 0.25], 0, 2, 6, 0, false]],
  },
};
const CARTE_ERREUR = { rayon: 16, marges: 14, ecart: 10 };
const TITRE_ERREUR = {
  ecart: 6, texte: 13.5, graisse: "500", serrage: -0.01 * 13.5, interligne: 13.5 * 1.5,
  fr: "Le modèle ne répond pas", en: "The model isn't responding",
};
const PHRASE_ERREUR = {
  texte: 12.5, interligne: 12.5 * 1.5,
  fr: "Kua a réessayé plusieurs fois, sans succès. Ta demande est gardée : réessaie dans un moment.",
  en: "Kua tried several times without success. Your request is kept: try again in a moment.",
};
const PICTO_REFUSE = { taille: 12, viewBox: "0 0 12 12", r: "4.9", trait: 1.3, d: "M4.4 4.4l3.2 3.2M7.6 4.4L4.4 7.6" };
const BOUTON_ERREUR = { ecart: 6, hautRangee: 2, hauteur: 32, marges: [0, 14, 0, 14], texte: 12.5 };
// Ce qui ne doit jamais s'afficher : le texte brut du faux modèle et du moteur, la marque et le repli de Kilo.
const TEXTES_BRUTS = ["Panne simulée", "Internal Server Error", "server_error", "Kilo", "Details", "Détails"];
const SELECTEUR_CARTE_KUA = '[data-kua="carte-erreur"]';
const LIBELLES_RETRY = { fr: "Nouvelle tentative…", en: "Retrying…" };
const COMPTE_A_REBOURS = /\(\s*\d+\s*s\s*\)/;
const DELAI_RETRY_MS = 15_000;
const PAS_SONDAGE_RETRY_MS = 100;

// La carte cherchée sous `racine` (sélecteur) : le fil, ou tout le panneau pour celle du serveur absent.
const exprCarteKua = (racine) => `(() => { ${OUTILS_PAGE}
  const doc = ${DOC_AGENT}; if (!doc) return null;
  const vue = doc.defaultView; const css = (el) => vue.getComputedStyle(el);
  const cote = (s, p) => ['Top', 'Right', 'Bottom', 'Left'].map((c) => s[p + c]);
  const coins = (s) => [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius];
  const fil = doc.querySelector(${JSON.stringify(racine)});
  const alertes = fil ? [...fil.querySelectorAll('[role="alert"]')].filter(visible) : [];
  const carte = alertes.find((a) => a.matches(${JSON.stringify(SELECTEUR_CARTE_KUA)})); if (!carte) return { alertes: alertes.length, carte: null };
  const s = css(carte);
  const titre = carte.querySelector('[data-slot="kua-erreur-titre"]'); const sT = titre ? css(titre) : null;
  const picto = titre?.querySelector('svg'); const cercle = picto?.querySelector('circle'); const croix = picto?.querySelector('path');
  const phrase = carte.querySelector('[data-slot="kua-erreur-phrase"]'); const sP = phrase ? css(phrase) : null;
  const rangee = carte.querySelector('[data-slot="kua-erreur-actions"]'); const sR = rangee ? css(rangee) : null;
  const boutons = rangee ? [...rangee.querySelectorAll('button')].filter(visible) : [];
  return {
    alertes: alertes.length, cartesKilo: fil.querySelectorAll('.error-card').length,
    carte: { role: carte.getAttribute('role'), cas: carte.getAttribute('data-cas'), fond: s.backgroundColor, rayons: coins(s), marges: cote(s, 'padding'), ombre: s.boxShadow,
      bords: ['Top', 'Right', 'Bottom', 'Left'].map((c) => s['border' + c + 'Width']), direction: s.flexDirection, affichage: s.display,
      ecart: s.rowGap, texte: carte.innerText },
    titre: titre ? { affichage: sT.display, alignement: sT.alignItems, ecart: sT.columnGap, taille: sT.fontSize, graisse: sT.fontWeight,
      serrage: sT.letterSpacing, interligne: sT.lineHeight, couleur: sT.color, texte: titre.textContent.trim() } : null,
    picto: picto ? { largeur: boite(picto).largeur, hauteur: boite(picto).hauteur, viewBox: picto.getAttribute('viewBox'),
      r: cercle?.getAttribute('r') ?? null, remplissage: cercle ? css(cercle).fill : null, trait: cercle ? css(cercle).stroke : null,
      epaisseur: cercle ? css(cercle).strokeWidth : null, d: croix?.getAttribute('d') ?? null, traitCroix: croix ? css(croix).stroke : null,
      bouts: croix ? css(croix).strokeLinecap : null } : null,
    phrase: phrase ? { balise: phrase.tagName, marges: cote(sP, 'margin'), taille: sP.fontSize, interligne: sP.lineHeight, couleur: sP.color,
      texte: phrase.textContent.trim() } : null,
    rangee: rangee ? { affichage: sR.display, ecart: sR.columnGap, hautRangee: sR.paddingTop } : null,
    boutons: boutons.map((b) => { const sb = css(b); return { texte: b.textContent.trim(), kua: b.getAttribute('data-kua'),
      hauteur: boite(b).hauteur, marges: cote(sb, 'padding'), taille: sb.fontSize, rayons: coins(sb), fond: sb.backgroundColor,
      couleur: sb.color, ombre: sb.boxShadow, bords: ['Top', 'Right', 'Bottom', 'Left'].map((c) => sb['border' + c + 'Width']) }; }),
  };
})()`;
const EXPR_CARTE_KUA = exprCarteKua(SELECTEUR_FIL);

function lignesCarteKua(lu, attendu, langue, textes = { titre: TITRE_ERREUR, phrase: PHRASE_ERREUR, bruts: TEXTES_BRUTS }) {
  if (!lu?.carte) return [ligne("carte d'erreur de Kua", `${SELECTEUR_CARTE_KUA} visible`, lu ? `absente (${lu.alertes} alerte(s))` : "document illisible", false)];
  const c = lu.carte;
  const resultats = [
    ligne("carte : une seule alerte, celle de Kua", `1 [role="alert"], aucune .error-card`, `${lu.alertes} alerte(s), ${lu.cartesKilo} .error-card`, lu.alertes === 1 && lu.cartesKilo === 0),
    ligneCouleur("carte : fond", attendu.carte, c.fond),
    ligneTailles("carte : rayons", Array(4).fill(CARTE_ERREUR.rayon), c.rayons),
    ligneTailles("carte : marges intérieures", Array(4).fill(CARTE_ERREUR.marges), c.marges),
    ligneTailles("carte : aucun bord", [0, 0, 0, 0], c.bords),
    ligneOmbre("carte : ombre", attendu.ombre, c.ombre),
    ligne("carte : colonne", "flex column", `${c.affichage} ${c.direction}`, c.affichage === "flex" && c.direction === "column"),
    ligneTaille("carte : écart entre les blocs", CARTE_ERREUR.ecart, c.ecart),
  ];
  const motsAffiches = textes.bruts.filter((m) => c.texte.includes(m));
  resultats.push(ligne("carte : aucun texte brut ni « Kilo » ni « Détails »", "aucun", motsAffiches.join(", ") || "aucun", motsAffiches.length === 0));
  const t = lu.titre;
  if (!t) resultats.push(ligneSans("titre"));
  else resultats.push(
    // inline-flex de la maquette, lu « flex » : un enfant de la colonne flex de la carte est bloquifié (CSS Display § 2.7).
    ligne("titre : flex centré", "flex center", `${t.affichage} ${t.alignement}`, t.affichage === "flex" && t.alignement === "center"),
    ligneTaille("titre : écart pictogramme-texte", TITRE_ERREUR.ecart, t.ecart),
    ligne(`titre : texte (${langue})`, `« ${textes.titre[langue]} »`, `« ${t.texte} »`, t.texte === textes.titre[langue]),
    ligneCorps("titre : taille", TITRE_ERREUR.texte, t.taille),
    ligne("titre : graisse", TITRE_ERREUR.graisse, t.graisse, t.graisse === TITRE_ERREUR.graisse),
    ligne("titre : serrage", `${TITRE_ERREUR.serrage} px ± 0,01`, t.serrage, proche(px(t.serrage), TITRE_ERREUR.serrage, 0.01)),
    ligneTaille("titre : interligne", TITRE_ERREUR.interligne, t.interligne),
    ligneCouleur("titre : couleur", attendu.encre, t.couleur),
  );
  const p = lu.picto;
  if (!p) resultats.push(ligneSans("pictogramme Refusé"));
  else resultats.push(
    ligneTailles("pictogramme : taille", [PICTO_REFUSE.taille, PICTO_REFUSE.taille], [p.largeur, p.hauteur]),
    ligne("pictogramme : dessin", `${PICTO_REFUSE.viewBox}, cercle r=${PICTO_REFUSE.r} sans remplissage, ${PICTO_REFUSE.d} à bouts ronds`,
      `${p.viewBox}, cercle r=${p.r} remplissage ${p.remplissage}, ${p.d} à bouts ${p.bouts}`,
      p.viewBox === PICTO_REFUSE.viewBox && p.r === PICTO_REFUSE.r && p.remplissage === "none" && p.d === PICTO_REFUSE.d && p.bouts === "round"),
    ligneCouleur("pictogramme : trait du cercle", attendu.refuse, p.trait),
    ligneCouleur("pictogramme : trait de la croix", attendu.refuse, p.traitCroix),
    ligneTaille("pictogramme : épaisseur", PICTO_REFUSE.trait, p.epaisseur),
  );
  const ph = lu.phrase;
  if (!ph) resultats.push(ligneSans("phrase"));
  else resultats.push(
    ligne("phrase : paragraphe", "P", ph.balise, ph.balise === "P"),
    ligneTailles("phrase : aucune marge", [0, 0, 0, 0], ph.marges),
    ligne(`phrase : texte (${langue})`, `« ${textes.phrase[langue]} »`, `« ${ph.texte} »`, ph.texte === textes.phrase[langue]),
    ligneCorps("phrase : taille", PHRASE_ERREUR.texte, ph.taille),
    ligneTaille("phrase : interligne", PHRASE_ERREUR.interligne, ph.interligne),
    ligneCouleur("phrase : couleur", attendu.texte2, ph.couleur),
  );
  const r = lu.rangee;
  if (!r) resultats.push(ligneSans("rangée de boutons"));
  else resultats.push(
    ligne("boutons : rangée", "flex", r.affichage, r.affichage === "flex"),
    ligneTaille("boutons : écart", BOUTON_ERREUR.ecart, r.ecart),
    ligneTaille("boutons : marge au-dessus", BOUTON_ERREUR.hautRangee, r.hautRangee),
  );
  resultats.push(ligne(`boutons : un seul, Réessayer (${langue})`, `« ${LIBELLES_REESSAYER[langue]} »`,
    lu.boutons.map((b) => `« ${b.texte} »`).join(", ") || "aucun", lu.boutons.length === 1 && lu.boutons[0].texte === LIBELLES_REESSAYER[langue] && lu.boutons[0].kua === "reessayer"));
  const b = lu.boutons[0];
  if (b) resultats.push(
    ligneTaille("Réessayer : hauteur", BOUTON_ERREUR.hauteur, b.hauteur),
    ligneTailles("Réessayer : marges intérieures", BOUTON_ERREUR.marges, b.marges),
    ligneCorps("Réessayer : taille du texte", BOUTON_ERREUR.texte, b.taille),
    ligne("Réessayer : pilule", `rayon ≥ ${BOUTON_ERREUR.hauteur / 2} px`, b.rayons.join(" "), b.rayons.every((v) => px(v) >= BOUTON_ERREUR.hauteur / 2)),
    ligneTailles("Réessayer : aucun bord", [0, 0, 0, 0], b.bords),
    ligne("Réessayer : aucune ombre", "none", b.ombre, b.ombre === "none"),
    ligneCouleur("Réessayer (principal) : fond", attendu.encre, b.fond),
    ligneCouleur("Réessayer (principal) : texte", attendu.surEncre, b.couleur),
  );
  return resultats;
}

async function mesurerAgentCarteErreur(workbench, contexte) {
  const sombre = contexte.options.theme === THEME_SOMBRE;
  const langue = contexte.options.langue ?? "fr";
  const attendu = sombre ? MAQUETTE_CARTE_ERREUR.sombre : MAQUETTE_CARTE_ERREUR.clair;
  console.log(`valeurs de la maquette : ${sombre ? "sombre" : "clair"} ; textes attendus : ${langue}`);
  return mesurerAgentErreur(workbench, contexte, async (client) => lignesCarteKua(await client.evaluer(EXPR_CARTE_KUA), attendu, langue));
}

// La ligne d'activité pendant la nouvelle tentative : libellé visible, signe, compte à rebours, bouton rouge.
const EXPR_LIGNE_RETRY = (libelle) => `(() => { ${OUTILS_PAGE}
  const doc = ${DOC_AGENT}; if (!doc) return null;
  const ligne = [...doc.querySelectorAll('.working-indicator')].find(visible); if (!ligne) return { ligne: false };
  const texte = ligne.innerText.replace(/\\s+/g, ' ').trim();
  return { ligne: true, texte, retry: texte.includes(${JSON.stringify(libelle)}),
    signe: !!ligne.querySelector('svg[data-kua="en-cours"]'),
    compte: [...ligne.querySelectorAll('.working-count')].filter(visible).length,
    annuler: [...ligne.querySelectorAll('.working-cancel, button')].filter((b) => visible(b) && !b.classList.contains('working-indicator-scroll')).length };
})()`;

async function mesurerAgentUnePanne(_workbench, { port, etat, espace, modeAgent, options }) {
  const langue = options.langue ?? "fr";
  const { question, reponse: attendue } = modeAgent.scenario;
  const vue = await ouvrirVueAgent({ port, etat, espace });
  const resultats = [vue.resultat];
  if (!vue.pret) return resultats;
  const client = etat.clientAgent;
  writeFileSync(espace.temoinPanne, "");
  const envoi = await envoyerQuestion(client, question);
  resultats.push(ligne("question", ENVOYEE, envoi, envoi === ENVOYEE));
  if (envoi !== ENVOYEE) return resultats;

  // Une seule 500, sans attente imposée : le moteur attend son délai de base (≈ 2 s), la ligne le dit.
  const debut = Date.now();
  const expr = EXPR_LIGNE_RETRY(LIBELLES_RETRY[langue]);
  // Sondage serré, textes de la ligne gardés : en cas d'écart, on sait ce qu'elle a montré.
  const vus = new Set();
  let lu = null;
  while (Date.now() - debut < DELAI_RETRY_MS) {
    lu = await client.evaluer(expr).catch(() => null);
    if (lu?.ligne) vus.add(lu.texte);
    if (lu?.retry) break;
    await attendre(PAS_SONDAGE_RETRY_MS);
  }
  const vu = lu?.retry === true;
  resultats.push(ligne(`pendant l'attente : « ${LIBELLES_RETRY[langue]} »`, "dans la ligne d'activité",
    vu ? `vu après ${((Date.now() - debut) / 1000).toFixed(1)} s (« ${lu.texte} »)` : `non vu en ${DELAI_RETRY_MS / 1000} s (textes vus : ${[...vus].map((t) => `« ${t} »`).join(", ") || "aucune ligne"})`, vu));
  if (vu && lu?.ligne) {
    const bruts = TEXTES_BRUTS.filter((m) => lu.texte.includes(m));
    resultats.push(
      ligne("pendant l'attente : aucun texte brut", "aucun", bruts.join(", ") || "aucun", bruts.length === 0),
      ligne("pendant l'attente : aucun compte à rebours", "aucun", COMPTE_A_REBOURS.test(lu.texte) || lu.compte ? `« ${lu.texte} », ${lu.compte} .working-count` : "aucun",
        !COMPTE_A_REBOURS.test(lu.texte) && lu.compte === 0),
      ligne("pendant l'attente : aucun bouton rouge", "aucun", `${lu.annuler} bouton(s)`, lu.annuler === 0),
      ligne("pendant l'attente : signe « en cours » de Kua", "présent", lu.signe ? "présent" : "absent", lu.signe),
    );
  }

  const arrivee = await attendreCondition(client, `(${exprFilApresReprise(attendue)})?.reponse === true`, DELAI_APRES_REESSAYER_MS);
  const fil = await client.evaluer(exprFilApresReprise(attendue));
  resultats.push(ligne("réponse dans le fil, sous la demande", `« ${attendue} »`,
    !fil ? "fil illisible" : !arrivee ? `absente après ${DELAI_APRES_REESSAYER_MS / 1000} s` : fil.apres ? "présente, sous la demande" : "présente, mais pas sous la dernière bulle",
    !!fil && arrivee && fil.apres));
  await attendre(REPOS_FIN_REPONSE_MS);
  const carte = await client.evaluer(EXPR_CARTE_ERREUR);
  resultats.push(ligne("aucune carte d'erreur", "aucune", carte ? "carte visible" : "aucune", !carte));
  const toutes = requetesAOutils(lireJournalFaux(espace));
  resultats.push(ligne("journal du faux modèle", "une requête à outils en 500, puis une en 200",
    toutes.map((r) => `n° ${r.n} → ${r.statut} ${r.reponse}`).join(", ") || "aucune",
    toutes.length === 2 && toutes[0].statut === 500 && toutes[1].statut === 200 && toutes[1].reponse === "texte"));
  return resultats;
}

// Les textes visibles du fil, dans l'ordre : ce qui était écrit avant la coupure doit y rester, une seule fois.
const EXPR_TEXTES_FIL = `(() => { ${OUTILS_PAGE} const fil = ${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)}); if (!fil) return null;
  return [...fil.querySelectorAll('[data-component="text-part"]')].filter(visible).map((p) => p.textContent.trim()); })()`;

/** Le fil après une réponse coupée : le début gardé une seule fois, puis la suite une seule fois. */
export function lignesCoupure(textes, { debut, reponse }) {
  const vus = textes ?? [];
  const fois = (texte) => vus.filter((un) => un.includes(texte)).length;
  const rang = (texte) => vus.findIndex((un) => un.includes(texte));
  const montre = vus.map((un) => `« ${un} »`).join(", ") || "aucun texte";
  return [
    ligne("début de la réponse coupée", "gardé, une fois", `${fois(debut)} fois (${montre})`, fois(debut) === 1),
    ligne("suite de la réponse", "une fois, après le début", `${fois(reponse)} fois (${montre})`, fois(reponse) === 1 && rang(reponse) >= rang(debut)),
  ];
}

async function mesurerAgentCoupure(_workbench, { port, etat, espace, modeAgent }) {
  const { scenario } = modeAgent;
  const vue = await ouvrirVueAgent({ port, etat, espace });
  const resultats = [vue.resultat];
  if (!vue.pret) return resultats;
  const client = etat.clientAgent;
  writeFileSync(espace.temoinPanne, "");
  const envoi = await envoyerQuestion(client, scenario.question);
  resultats.push(ligne("question", ENVOYEE, envoi, envoi === ENVOYEE));
  if (envoi !== ENVOYEE) return resultats;
  const affiche = await attendreCondition(client, `(${exprFilApresReprise(scenario.debut)})?.reponse === true`, DELAI_APRES_REESSAYER_MS);
  resultats.push(ligne("début de la réponse, avant la coupure", "affiché", affiche ? "affiché" : "jamais vu : rien n'a été coupé en route", affiche));
  // Le faux modèle coupe la connexion quand le témoin part.
  rmSync(espace.temoinPanne, { force: true });
  await attendreCondition(client, `(${exprFilApresReprise(scenario.reponse)})?.reponse === true`, DELAI_APRES_REESSAYER_MS);
  await attendre(REPOS_FIN_REPONSE_MS);
  resultats.push(...lignesCoupure(await client.evaluer(EXPR_TEXTES_FIL), scenario));
  const carte = await client.evaluer(EXPR_CARTE_ERREUR);
  resultats.push(ligne("aucune carte d'erreur", "aucune", carte ? "carte visible" : "aucune", !carte));
  const toutes = requetesAOutils(lireJournalFaux(espace)).map((r) => r.reponse);
  resultats.push(ligne("journal du faux modèle", "une réponse coupée, puis une suite", toutes.join(", ") || "aucune",
    toutes.length === 2 && toutes[0] === "coupure" && toutes[1] === "texte"));
  return resultats;
}

// --- Connexion perdue (agent-connexion, agent-connexion-reessayer), N6 ----------------------------------------

const DELAI_CARTE_CONNEXION_MS = 30_000;
// Coupure observée avant la relance : Kua sans N6 ouvre une attente toutes les 3 s environ (≈ 10 ici).
const COUPURE_MS = 30_000;
const MAX_ATTENTES_COUPURE = 2;
const DELAI_REPRISE_SEULE_MS = 30_000;
const DELAI_APRES_CLIC_MS = 10_000;
// Après un clic sur Réessayer modèle coupé : la tentative échoue aussitôt et une nouvelle attente s'ouvre.
const REPOS_CLIC_COUPE_MS = 4_000;
const SELECTEUR_CARTE_CONNEXION = '[data-kua="carte-erreur"][data-cas="connexion"]';
const TEXTES_CONNEXION = {
  titre: { fr: "Kua ne joint pas ses modèles", en: "Kua can't reach its models" },
  phrase: { fr: "Vérifie ta connexion. Ta demande est gardée.", en: "Check your connection. Your request is kept." },
  // Le texte brut du moteur (SessionNetwork.message) et de Kilo (session.status.offline), jamais à l'écran.
  bruts: ["offline", "Offline", "Connection refused", "ECONNREFUSED", "Network request failed", "Unable to connect",
    "Réseau déconnecté", "Network disconnected", "reconnect", "Kilo"],
};

const EXPR_CARTE_CONNEXION = `(() => { ${OUTILS_PAGE} const fil = ${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)});
  return !!fil && [...fil.querySelectorAll('[role="alert"]${SELECTEUR_CARTE_CONNEXION}')].some(visible); })()`;
// Le texte visible du panneau (hors composeur) et de la ligne d'activité, pour y chercher un texte brut.
const EXPR_TEXTES_PANNEAU = `(() => { ${OUTILS_PAGE} const doc = ${DOC_AGENT}; if (!doc) return null;
  const ligne = [...doc.querySelectorAll('.working-indicator')].find(visible);
  return { panneau: doc.body.innerText, ligne: ligne ? ligne.innerText.replace(/\\s+/g, ' ').trim() : null,
    signe: !!ligne?.querySelector('svg[data-kua="en-cours"]') }; })()`;

// Journal du moteur de la séance jetable : les attentes réseau ouvertes et celles que la sonde a restaurées.
function journalMoteur(espace) {
  const dossier = join(espace.racine, "xdg", "data", NOM_MOTEUR, "log");
  let texte = "";
  try {
    for (const nom of readdirSync(dossier).sort()) if (nom.endsWith(".log")) texte += readFileSync(join(dossier, nom), "utf8");
  } catch { /* pas encore de journal */ }
  const lignes = texte.split("\n");
  const ids = (motif) => [...new Set(lignes.filter((l) => l.includes(motif)).map((l) => l.match(/requestID=(que\w+)/)?.[1]).filter(Boolean))];
  return { lu: texte.length > 0, dossier, attentes: ids("waiting for network"), restaurees: ids("network restored") };
}

// Passerelle coupée, question envoyée, carte de la panne A attendue dans le fil. Rend les lignes et le client.
async function coupureAvantEnvoi({ port, etat, espace, modeAgent }) {
  const vue = await ouvrirVueAgent({ port, etat, espace });
  const resultats = [vue.resultat];
  if (!vue.pret) return { resultats };
  const client = etat.clientAgent;
  await etat.relais.fermer();
  const ferme = !(await portOuvert(espace.portRelais));
  resultats.push(ligne("passerelle coupée avant l'envoi", `port ${espace.portRelais} fermé`, ferme ? "fermé" : "encore ouvert", ferme));
  if (!ferme) return { resultats };
  const envoi = await envoyerQuestion(client, modeAgent.scenario.question);
  resultats.push(ligne("question", ENVOYEE, envoi, envoi === ENVOYEE));
  if (envoi !== ENVOYEE) return { resultats };
  const debut = Date.now();
  const carte = await attendreCondition(client, EXPR_CARTE_CONNEXION, DELAI_CARTE_CONNEXION_MS);
  resultats.push(ligne("coupure : carte de la panne A dans le fil", "visible",
    carte ? `visible après ${Math.round((Date.now() - debut) / 1000)} s` : `absente après ${DELAI_CARTE_CONNEXION_MS / 1000} s`, carte));
  return { resultats, client, carte };
}

function lignesTextesBruts(lu, etape) {
  if (!lu) return [ligne(`${etape} : panneau`, "lisible", "illisible", false)];
  const bruts = TEXTES_CONNEXION.bruts.filter((m) => lu.panneau.includes(m));
  const resultats = [ligne(`${etape} : aucun texte brut dans le panneau`, "aucun", bruts.join(", ") || "aucun", bruts.length === 0)];
  if (lu.ligne !== null) {
    const brutsLigne = TEXTES_CONNEXION.bruts.filter((m) => lu.ligne.includes(m));
    resultats.push(
      ligne(`${etape} : ligne d'activité sans texte brut`, "aucun", brutsLigne.length ? `« ${lu.ligne} »` : `aucun (« ${lu.ligne} »)`, brutsLigne.length === 0),
      ligne(`${etape} : signe « en cours » de Kua`, "présent", lu.signe ? "présent" : "absent", lu.signe),
    );
  }
  return resultats;
}

// La passerelle répond de nouveau, à la même adresse.
async function retablirPasserelle(etat, espace) {
  await etat.relais.ouvrir();
  const revenue = await portOuvert(espace.portRelais);
  return ligne("passerelle revenue", `port ${espace.portRelais} ouvert`, revenue ? "ouvert" : "fermé", revenue);
}

async function reponseDansLeFil(client, attendue, delaiMs, etape) {
  const debut = Date.now();
  const arrivee = await attendreCondition(client, `(${exprFilApresReprise(attendue)})?.reponse === true`, delaiMs);
  const fil = await client.evaluer(exprFilApresReprise(attendue));
  return { arrivee, duree: (Date.now() - debut) / 1000, resultats: [
    ligne(`${etape} : réponse dans le fil, sous la demande`, `« ${attendue} »`,
      !fil ? "fil illisible" : !arrivee ? `absente après ${delaiMs / 1000} s` : fil.apres ? `présente après ${((Date.now() - debut) / 1000).toFixed(1)} s, sous la demande` : "présente, mais pas sous la dernière bulle",
      !!fil && arrivee && fil.apres),
    ligne(`${etape} : bulles de l'utilisateur`, "1 (rien de retapé)", fil ? `${fil.bulles}` : "fil illisible", fil?.bulles === 1),
  ] };
}

async function mesurerAgentConnexion(_workbench, contexte) {
  const { etat, espace, modeAgent, options } = contexte;
  const sombre = options.theme === THEME_SOMBRE;
  const langue = options.langue ?? "fr";
  console.log(`valeurs de la maquette : ${sombre ? "sombre" : "clair"} ; textes attendus : ${langue}`);
  const { resultats, client, carte } = await coupureAvantEnvoi(contexte);
  if (!client) return resultats;
  await attendre(REPOS_APRES_CLIC_MS);
  if (carte) resultats.push(...lignesCarteKua(await client.evaluer(EXPR_CARTE_KUA), sombre ? MAQUETTE_CARTE_ERREUR.sombre : MAQUETTE_CARTE_ERREUR.clair, langue, TEXTES_CONNEXION));
  resultats.push(...lignesTextesBruts(await client.evaluer(EXPR_TEXTES_PANNEAU), "coupure"));

  // Coupure tenue : les attentes réseau du moteur, comptées au journal.
  const avant = journalMoteur(espace);
  await attendre(COUPURE_MS);
  const pendant = journalMoteur(espace);
  const neuves = pendant.attentes.filter((id) => !avant.attentes.includes(id));
  resultats.push(ligne(`coupure de ${COUPURE_MS / 1000} s : attentes réseau du moteur`, `au plus ${MAX_ATTENTES_COUPURE} depuis l'envoi`,
    pendant.lu ? `${pendant.attentes.length} depuis l'envoi (${neuves.length} pendant la coupure observée), ${pendant.restaurees.length} restaurée(s) par la sonde` : `journal illisible (${pendant.dossier})`,
    pendant.lu && pendant.attentes.length > 0 && pendant.attentes.length <= MAX_ATTENTES_COUPURE));
  const toujours = await client.evaluer(EXPR_CARTE_CONNEXION);
  resultats.push(ligne("fin de la coupure : carte", "toujours là", toujours ? "toujours là" : "partie", toujours));
  const requetesCoupure = lireJournalFaux(espace).length;
  resultats.push(ligne("coupure : journal du faux modèle", "aucune requête reçue", `${requetesCoupure} requête(s)`, requetesCoupure === 0));

  // Relance : la reprise seule, sans clic.
  resultats.push(await retablirPasserelle(etat, espace));
  const derniere = journalMoteur(espace).attentes.at(-1);
  const reprise = await reponseDansLeFil(client, modeAgent.scenario.reponse, DELAI_REPRISE_SEULE_MS, "reprise seule (aucun clic)");
  resultats.push(...reprise.resultats);
  const partie = await attendreCondition(client, `!(${EXPR_CARTE_CONNEXION})`, DELAI_RETRAIT_MS);
  resultats.push(ligne("reprise seule : carte", "partie", partie ? "partie" : `encore là après ${DELAI_RETRAIT_MS / 1000} s`, partie));
  const apres = journalMoteur(espace);
  resultats.push(ligne("reprise seule : restaurée par la sonde du moteur", `« network restored » pour ${derniere ?? "la dernière attente"}`,
    `${derniere && apres.restaurees.includes(derniere) ? "restaurée" : "non restaurée"} ; ${apres.attentes.length} attente(s), ${apres.restaurees.length} restaurée(s) au total`,
    !!derniere && apres.restaurees.includes(derniere)));
  const requetes = requetesAOutils(lireJournalFaux(espace));
  resultats.push(ligne("reprise seule : journal du faux modèle", "une requête à outils, réussie",
    requetes.map((r) => `n° ${r.n} → ${r.statut} ${r.reponse}`).join(", ") || "aucune", requetes.length === 1 && requetes[0].statut === 200));
  return resultats;
}

async function mesurerAgentConnexionReessayer(_workbench, contexte) {
  const { etat, espace, modeAgent, options } = contexte;
  const langue = options.langue ?? "fr";
  const { resultats, client, carte } = await coupureAvantEnvoi(contexte);
  if (!client) return resultats;
  await attendre(REPOS_APRES_CLIC_MS);
  resultats.push(...lignesTextesBruts(await client.evaluer(EXPR_TEXTES_PANNEAU), "coupure"));
  if (!carte) {
    // Sans carte, pas de Réessayer : les attentes du moteur pendant la coupure, pour comparaison.
    await attendre(COUPURE_MS);
    const j = journalMoteur(espace);
    resultats.push(ligne(`coupure de ${(DELAI_CARTE_CONNEXION_MS + COUPURE_MS) / 1000} s environ : attentes réseau du moteur`, `au plus ${MAX_ATTENTES_COUPURE}`,
      j.lu ? `${j.attentes.length} depuis l'envoi, ${j.restaurees.length} restaurée(s) par la sonde` : `journal illisible (${j.dossier})`, j.lu && j.attentes.length <= MAX_ATTENTES_COUPURE));
    return resultats;
  }

  // Réessayer, modèle encore coupé : la tentative échoue, une nouvelle attente s'ouvre, la carte reste.
  const avantClic = journalMoteur(espace);
  const clic1 = await cliquerReessayer(client);
  resultats.push(ligne("modèle coupé : clic sur Réessayer", LIBELLES_REESSAYER[langue], clic1 ?? "bouton introuvable", clic1 === LIBELLES_REESSAYER[langue]));
  await attendre(REPOS_CLIC_COUPE_MS);
  const reste = await client.evaluer(EXPR_CARTE_CONNEXION);
  resultats.push(ligne("modèle coupé, après Réessayer : carte", "toujours là", reste ? "toujours là" : "partie", reste));
  const apresClic = journalMoteur(espace);
  const neuves = apresClic.attentes.filter((id) => !avantClic.attentes.includes(id));
  const repondue = avantClic.attentes.at(-1);
  resultats.push(ligne("modèle coupé, après Réessayer : attentes du moteur", "la précédente répondue sans la sonde, une nouvelle ouverte",
    `${neuves.length} nouvelle(s) ; ${repondue ?? "aucune"} ${repondue && apresClic.restaurees.includes(repondue) ? "restaurée par la sonde" : "sans restauration par la sonde"}`,
    apresClic.lu && neuves.length >= 1 && neuves.length <= MAX_ATTENTES_COUPURE && !!repondue && !apresClic.restaurees.includes(repondue)));

  // Passerelle revenue puis clic aussitôt : la réponse arrive par le clic, avant la sonde.
  resultats.push(await retablirPasserelle(etat, espace));
  const enAttente = journalMoteur(espace).attentes.at(-1);
  const clic2 = await cliquerReessayer(client);
  resultats.push(ligne("modèle revenu : clic sur Réessayer aussitôt", LIBELLES_REESSAYER[langue], clic2 ?? "bouton introuvable", clic2 === LIBELLES_REESSAYER[langue]));
  const reprise = await reponseDansLeFil(client, modeAgent.scenario.reponse, DELAI_APRES_CLIC_MS, "après Réessayer");
  resultats.push(...reprise.resultats);
  const partie = await attendreCondition(client, `!(${EXPR_CARTE_CONNEXION})`, DELAI_RETRAIT_MS);
  resultats.push(ligne("après Réessayer : carte", "partie", partie ? "partie" : `encore là après ${DELAI_RETRAIT_MS / 1000} s`, partie));
  const fin = journalMoteur(espace);
  resultats.push(ligne("après Réessayer : la réponse vient du clic, pas de la sonde", `aucun « network restored » pour ${enAttente ?? "la dernière attente"}`,
    !enAttente ? "aucune attente au journal" : fin.restaurees.includes(enAttente) ? `restaurée par la sonde (avant le clic : rejouer)` : "aucune restauration par la sonde",
    !!enAttente && !fin.restaurees.includes(enAttente)));
  resultats.push(ligne("attentes du moteur sur toute la séance", `toutes répondues sans la sonde`,
    `${fin.attentes.length} attente(s), ${fin.restaurees.length} restaurée(s) par la sonde`, fin.restaurees.length === 0));
  return resultats;
}

// --- Noms du moteur (agent-noms), M1 -------------------------------------------------------------------------

// Processus de la machine (ps) : pid → { parent, commande }.
function lireProcessus() {
  const table = new Map();
  for (const l of execFileSync("ps", ["-axo", "pid=,ppid=,command="], { encoding: "utf8" }).split("\n")) {
    const m = l.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/);
    if (m) table.set(Number(m[1]), { parent: Number(m[2]), commande: m[3] });
  }
  return table;
}

function descendDe(table, pid, racine) {
  for (let p = pid, pas = 0; p > 1 && pas < table.size; p = table.get(p)?.parent ?? 0, pas++) if (p === racine) return true;
  return false;
}

// Chemins (relatifs à la racine jetable) dont le nom commence par « kilo », liens non suivis.
function nomsAnciens(racine, dossiers, exclus) {
  const trouves = [];
  const parcourir = (dossier) => {
    let noms = [];
    try { noms = readdirSync(dossier); } catch { return; }
    for (const nom of noms) {
      const chemin = join(dossier, nom);
      if (MOTIF_ANCIEN_NOM.test(nom) && !exclus.includes(chemin)) trouves.push(chemin.slice(racine.length + 1));
      let infos = null;
      try { infos = lstatSync(chemin); } catch { /* disparu */ }
      if (infos?.isDirectory()) parcourir(chemin);
    }
  };
  for (const dossier of dossiers) parcourir(dossier);
  return trouves;
}

async function mesurerAgentNoms(client, contexte) {
  const { etat, espace } = contexte;
  const resultats = await mesurerAgentFil(client, contexte);
  const table = lireProcessus();
  const estMoteur = (commande) => `${commande} `.includes(`/${ID_AGENT}/bin/${NOM_MOTEUR} serve `);
  const moteurs = [...table].filter(([pid, p]) => estMoteur(p.commande) && descendDe(table, pid, etat.processus.pid));
  const anciens = [...table].filter(([pid, p]) => MOTIF_ANCIEN_MOTEUR.test(p.commande) && descendDe(table, pid, etat.processus.pid));
  resultats.push(ligne("processus du moteur", `…/${ID_AGENT}/bin/kua serve, descendant de Kua`,
    moteurs.length > 0 ? `${moteurs.length} : ${moteurs[0][1].commande.replace(/^.*\/extensions\//, "…/").slice(0, 80)}` : "aucun", moteurs.length > 0));
  resultats.push(ligne("ancien moteur", "aucun …/bin/kilo serve descendant de Kua", `${anciens.length}`, anciens.length === 0));
  const base = join(espace.racine, "xdg", "data", NOM_MOTEUR, BASE_MOTEUR);
  resultats.push(ligne("base du moteur", `xdg/data/${NOM_MOTEUR}/${BASE_MOTEUR}`, existsSync(base) ? "présente" : "absente", existsSync(base)));
  const xdg = join(espace.racine, "xdg");
  const dossiers = [join(espace.racine, "home"), ...readdirSync(xdg).map((d) => join(xdg, d))];
  const configuration = join(xdg, "config", NOM_MOTEUR, FICHIER_CONFIGURATION);
  const trouves = nomsAnciens(espace.racine, dossiers, [configuration]);
  resultats.push(ligne("noms « kilo » du profil jetable", "aucun (home, xdg/*)", trouves.length === 0 ? "aucun" : trouves.slice(0, 5).join(", "), trouves.length === 0));
  const bases = trouves.filter((c) => /(^|\/)kilo[^/]*\.db[^/]*$/i.test(c));
  resultats.push(ligne("ancienne base", "aucun kilo*.db", bases.length === 0 ? "aucun" : bases.join(", "), bases.length === 0));
  const nouvellesTmp = entreesTmpKilo().filter((n) => !etat.tmpKiloAvant.has(n));
  resultats.push(ligne("$TMPDIR/kilo*", "aucune nouvelle entrée dont le nom commence par « kilo »",
    nouvellesTmp.length === 0 ? "aucune" : nouvellesTmp.slice(0, 5).join(", "), nouvellesTmp.length === 0));
  return resultats;
}

// --- Identifiant de l'extension (agent-extension), M2 ---------------------------------------------------------

const RECHERCHE_EXTENSIONS = "@builtin agent";
const SELECTEUR_RECHERCHE = ".extensions-viewlet .extensions-search-container";
const DELAI_LISTE_MS = 15_000;

// Écrit la recherche dans la vue Extensions : d'un bloc, puis touche par touche si l'éditeur du champ n'a rien pris.
async function chercherExtensions(client, texte = RECHERCHE_EXTENSIONS) {
  const ouverte = `(() => { ${OUTILS_PAGE} return visible(sel(${JSON.stringify(SELECTEUR_RECHERCHE)})); })()`;
  const saisie = `(document.querySelector(${JSON.stringify(`${SELECTEUR_RECHERCHE} .view-lines`)})?.textContent ?? '').replace(/\\s+/g, ' ').trim()`;
  const appuyer = async (touche) => {
    await client.envoyer("Input.dispatchKeyEvent", { type: touche.text ? "keyDown" : "rawKeyDown", ...touche });
    await client.envoyer("Input.dispatchKeyEvent", { type: "keyUp", ...touche, text: undefined });
  };
  for (let essai = 0; essai < 3 && !(await client.evaluer(ouverte)); essai++) {
    await appuyer({ key: "X", code: "KeyX", windowsVirtualKeyCode: 88, modifiers: MODIFICATEUR_CMD | MODIFICATEUR_MAJ });
    await attendreCondition(client, ouverte, DELAI_PANNEAU_MS);
  }
  if (!(await client.evaluer(ouverte))) return { ouverte: false, saisie: "" };
  const zone = await client.evaluer(`(() => { ${OUTILS_PAGE} return boite(sel(${JSON.stringify(SELECTEUR_RECHERCHE)})); })()`);
  const souris = { x: zone.gauche + zone.largeur / 2, y: zone.haut + zone.hauteur / 2, button: "left", clickCount: 1 };
  await client.envoyer("Input.dispatchMouseEvent", { type: "mousePressed", ...souris });
  await client.envoyer("Input.dispatchMouseEvent", { type: "mouseReleased", ...souris });
  const ecrite = `${saisie} === ${JSON.stringify(texte)}`;
  await client.envoyer("Input.insertText", { text: texte });
  if (!(await attendreCondition(client, ecrite, DELAI_ENVOI_MS)) && (await client.evaluer(saisie)) === "") {
    for (const lettre of texte) await appuyer({ key: lettre, text: lettre });
    await attendreCondition(client, ecrite, DELAI_ENVOI_MS);
  }
  return { ouverte: true, saisie: await client.evaluer(saisie) };
}

async function mesurerAgentExtension(client) {
  const recherche = await chercherExtensions(client);
  const resultats = [ligne("vue Extensions", "ouverte", recherche.ouverte ? "ouverte" : "fermée", recherche.ouverte)];
  if (!recherche.ouverte) return resultats;
  resultats.push(ligne("recherche", `« ${RECHERCHE_EXTENSIONS} »`, `« ${recherche.saisie} »`, recherche.saisie === RECHERCHE_EXTENSIONS));
  // La ligne de l'agent est celle de l'identifiant attendu ; VS Code y pose l'identifiant (data-extension-id).
  const rangee = `[...document.querySelectorAll('.extensions-viewlet .monaco-list-row[data-extension-id]')].filter(visible)
    .find((r) => r.dataset.extensionId.toLowerCase() === ${JSON.stringify(ID_AGENT)})`;
  await attendreCondition(client, `(() => { ${OUTILS_PAGE} return visible(${rangee}?.querySelector('.name')); })()`, DELAI_LISTE_MS);
  const lue = await client.evaluer(`(() => { ${OUTILS_PAGE} const r = ${rangee}; const nom = r?.querySelector('.name');
    return visible(nom) ? { nom: nom.textContent.trim(), id: r.dataset.extensionId } : null; })()`);
  resultats.push(ligne("nom affiché de l'agent", `« ${NOM_AGENT_ATTENDU} »`, lue ? `« ${lue.nom} »` : "agent absent de la liste", lue?.nom === NOM_AGENT_ATTENDU));
  resultats.push(ligne("identifiant de l'agent", ID_AGENT, lue?.id ?? "agent absent de la liste", lue?.id === ID_AGENT));
  return resultats;
}

// --- Textes affichés, logo et refus (agent-textes), 1.6 --------------------------------------------------------

const MOTIF_AUTRE_PRODUIT = /kilo|opencode/i;
const LONGUEUR_CITATION = 80;
// Ce que l'utilisateur ou le modèle a écrit, dans le panneau (webview-ui/src/components/chat/, kilo-ui/src/components/
// message-part.tsx) : demande, réponse, titre de session, commande, fichier. Kua n'en répond pas.
export const TEXTES_ECRITS = [
  '[data-slot="user-message-text"]', '[data-slot="user-message-attachments"]', '[data-slot="text-part-body"]',
  '[data-slot="reasoning-title"]', '[data-slot="reasoning-body"]',
  '[data-slot="task-header-title-label"]', ".recent-session-title", ".am-tab-label", ".prompt-rail-tick", ".prompt-rail-row",
  ".prompt-input-highlight-overlay", '[data-slot="permission-command-code"]',
  '[data-slot="basic-tool-tool-subtitle"]', '[data-slot="message-part-meta-line"]', '[data-slot="apply-patch-file-name-container"]',
  '[data-slot="bash-section-code"]', '[data-component="tool-output"]', '[data-component="write-content"]', '[data-component="edit-content"]',
];
export const PHRASES_REFUS = { fr: "Tu as refusé cette action.", en: "You denied this action." };
// Logo « Relais » (design-system § 4.17) : deux tuiles sur une grille de 48, la première aux jetons du thème.
const LOGO_KUA = {
  communs: ['viewBox="0 0 48 48"', 'x="4" y="4" width="27" height="27" rx="8.5"', 'x="17" y="17" width="27" height="27" rx="8.5"'],
  premiereTuile: /id="toi"[^>]*><stop offset="0" stop-color="(#[0-9a-f]{6})"/,
  clair: "#3e3f44", sombre: "#ffffff",
};
const DELAI_ACCUEIL_MS = 15_000;

// Les textes et les images affichés sous une racine de la page, racines fantômes comprises : { textes: [{ source,
// texte }], images: [{ src, chargee, logo, accueil }] }, ou null si la racine manque.
const exprAffiches = (racine) => `(() => {
  const racine = ${racine}; if (!racine) return null;
  const page = racine.ownerDocument; const textes = []; const images = [];
  const aUneBoite = (noeud) => { const zone = page.createRange(); zone.selectNodeContents(noeud); return [...zone.getClientRects()].some((b) => b.width > 0 && b.height > 0); };
  const montre = (el) => { const s = page.defaultView.getComputedStyle(el); const b = el.getBoundingClientRect();
    return s.visibility === 'visible' && ((b.width > 0 && b.height > 0) || (s.display === 'contents' && aUneBoite(el))); };
  const garder = (source, valeur) => { const texte = (valeur ?? '').replace(/\\s+/g, ' ').trim(); if (texte) textes.push({ source, texte }); };
  const lire = (noeud, parent) => {
    if (noeud.nodeType === 3) { if (page.defaultView.getComputedStyle(parent).visibility === 'visible' && aUneBoite(noeud)) garder('texte', noeud.textContent); return; }
    if (noeud.nodeType !== 1 || noeud.matches(${JSON.stringify(TEXTES_ECRITS.join(", "))})) return;
    if (montre(noeud)) {
      for (const nom of ['title', 'aria-label', 'alt', 'placeholder']) garder(nom, noeud.getAttribute(nom));
      if (noeud.localName === 'img') images.push({ src: noeud.currentSrc || noeud.src, chargee: noeud.complete && noeud.naturalWidth > 0,
        logo: !!noeud.closest('.kilo-logo'), accueil: !!noeud.closest('.message-list-empty') });
    }
    for (const enfant of [...noeud.childNodes, ...(noeud.shadowRoot?.childNodes ?? [])]) lire(enfant, noeud);
  };
  lire(racine, racine);
  return { textes, images };
})()`;
export const EXPR_PANNEAU = exprAffiches(`${DOC_AGENT}?.body`);
export const EXPR_BARRE_ETAT = exprAffiches("document.querySelector('.part.statusbar')");
export const EXPR_REFUS = `(() => { ${OUTILS_PAGE} const fil = ${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)}); if (!fil) return null;
  return [...fil.querySelectorAll('[data-component="tool-error"] [data-slot="message-part-tool-error-message"]')].filter(visible).map((m) => m.textContent.trim()); })()`;
const EXPR_LOGO_ACCUEIL = `(() => { ${OUTILS_PAGE} const i = ${DOC_AGENT}?.querySelector('.message-list-empty .kilo-logo img'); return visible(i) && i.complete; })()`;

// `temoin`, s'il est donné : un texte qui doit être parmi ceux qu'on a lus, sans quoi la lecture ne prouve rien.
export function lignesTextes(lu, etape, temoin) {
  const textes = lu?.textes ?? [];
  const vu = textes.length > 0 && (!temoin || textes.some((t) => t.texte === temoin));
  const citer = ({ source, texte }) => {
    const debut = Math.max(0, texte.search(MOTIF_AUTRE_PRODUIT) - LONGUEUR_CITATION / 2);
    return `${source} « ${texte.slice(debut, debut + LONGUEUR_CITATION)} »`;
  };
  const fautifs = [...new Set(textes.filter((t) => MOTIF_AUTRE_PRODUIT.test(t.texte)).map(citer))];
  return [
    ligne(`${etape} : textes affichés`, temoin ? `lus, dont « ${temoin} »` : "lus",
      !lu ? "illisible" : `${textes.length} lu(s)${vu || textes.length === 0 ? "" : ", sans lui"}`, vu),
    ligne(`${etape} : nom d'un autre produit`, "aucun « kilo » ni « opencode »", !vu ? "lecture non probante" : fautifs.join(", ") || "aucun", vu && fautifs.length === 0),
  ];
}

// Ce que montre une image : le contenu du fichier de l'agent qu'elle charge, ou la raison de ne pas la reconnaître.
function reconnaitreLogo(image, dossier, sombre) {
  if (!image.chargee) return "image non chargée";
  let chemin = "";
  try { chemin = decodeURIComponent(new URL(image.src).pathname); } catch { /* adresse illisible : refusée ci-dessous */ }
  const nom = chemin.split(`/extensions/${ID_AGENT}/assets/icons/`)[1] ?? "";
  if (!/^[\w-]+\.svg$/.test(nom)) return `image étrangère à l'agent (${image.src.slice(0, LONGUEUR_CITATION)})`;
  let svg = "";
  try { svg = readFileSync(join(dossier, nom), "utf8"); } catch { return `${nom} absent de l'application`; }
  const tuile = LOGO_KUA.premiereTuile.exec(svg)?.[1];
  if (!LOGO_KUA.communs.every((trait) => svg.includes(trait)) || !tuile) return `${nom} n'est pas le logo de Kua`;
  return tuile === (sombre ? LOGO_KUA.sombre : LOGO_KUA.clair) ? null : `${nom} est le logo de Kua d'un autre thème`;
}

export function lignesLogo(lu, etape, { dossier, sombre, exige }) {
  if (!lu) return [ligne(`${etape} : logo`, "celui de Kua", "panneau illisible", false)];
  const logos = lu.images.filter((i) => i.logo || i.src.includes("/assets/icons/"));
  if (exige && !logos.some((i) => i.logo && i.accueil)) return [ligne(`${etape} : logo`, "celui de Kua", "aucun logo affiché", false)];
  const refus = logos.map((i) => reconnaitreLogo(i, dossier, sombre)).filter(Boolean);
  return [ligne(`${etape} : logo`, exige ? "celui de Kua" : "celui de Kua, ou aucun", refus.join(", ") || (logos.length ? "celui de Kua" : "aucun"), refus.length === 0)];
}

// L'autocomplétion est coupée (M4b-3) : la barre d'état n'en montre rien. Barre illisible ou vide : échec.
export function lignesSaisieAutomatique(lu, etape) {
  const textes = lu?.textes ?? [];
  const vus = [...new Set(textes.filter((t) => /saisie automatique|autocomplete/i.test(t.texte)).map((t) => `« ${t.texte.slice(0, LONGUEUR_CITATION)} »`))];
  return [ligne(`${etape} : saisie automatique`, "aucun élément", textes.length === 0 ? "lecture non probante" : vus.join(", ") || "aucun",
    textes.length > 0 && vus.length === 0)];
}

export function lignesRefus(lus, langue) {
  return [ligne("refus : message de la carte", `« ${PHRASES_REFUS[langue]} »`, !lus ? "fil illisible" : lus.map((m) => `« ${m} »`).join(", ") || "aucun message",
    lus?.length === 1 && lus[0] === PHRASES_REFUS[langue])];
}

async function mesurerAgentTextes(workbench, { port, etat, espace, modeAgent, options }) {
  const langue = options.langue ?? "fr";
  const { question, reponse, questionOutils } = modeAgent.scenario;
  const icones = { dossier: join(resolve(options.cheminApp), "Contents", "Resources", "app", "extensions", ID_AGENT, "assets", "icons"), sombre: options.theme === THEME_SOMBRE };
  const vue = await ouvrirVueAgent({ port, etat, espace });
  const resultats = [vue.resultat];
  if (!vue.pret) return resultats;
  const client = etat.clientAgent;
  const lireEcran = async (etape, exige) => {
    const panneau = await client.evaluer(EXPR_PANNEAU);
    resultats.push(...lignesTextes(panneau, etape, INVITE[langue]), ...lignesLogo(panneau, etape, { ...icones, exige }),
      ...lignesTextes(await workbench.evaluer(EXPR_BARRE_ETAT), `${etape}, barre d'état`),
      ...lignesSaisieAutomatique(await workbench.evaluer(EXPR_BARRE_ETAT), `${etape}, barre d'état`));
  };
  const envoyer = async (texte) => {
    const envoi = await envoyerQuestion(client, texte);
    resultats.push(ligne("question", ENVOYEE, envoi, envoi === ENVOYEE));
    return envoi === ENVOYEE;
  };

  // L'accueil n'a son logo qu'une fois l'historique lu ; s'il ne vient pas, lireEcran le dit.
  await attendreCondition(client, EXPR_LOGO_ACCUEIL, DELAI_ACCUEIL_MS);
  await lireEcran("accueil", true);

  if (!(await envoyer(question))) return resultats;
  const lue = await reponseDansLeFil(client, reponse, DELAI_REPONSE_MS, "réponse");
  resultats.push(...lue.resultats);
  if (!lue.arrivee) return resultats;
  await attendre(REPOS_FIN_REPONSE_MS);
  await lireEcran("après une réponse", false);

  if (!(await envoyer(questionOutils))) return resultats;
  const carte = await attendreCondition(client, EXPR_CARTE_LA, DELAI_CARTE_MS);
  resultats.push(ligne("carte d'accord", "visible", carte ? "visible" : `absente après ${DELAI_CARTE_MS / 1000} s`, carte));
  if (!carte) return resultats;
  await attendre(REPOS_APRES_CLIC_MS);
  const clique = await cliquerBoutonCarte(client, 1);
  resultats.push(ligne("clic sur Refuser", BOUTONS_ACCORD[langue][1], clique ?? "bouton introuvable", clique === BOUTONS_ACCORD[langue][1]));
  await attendreCondition(client, `(${EXPR_REFUS})?.length > 0 && ${JSON.stringify(ICONES_ENVOI)}.includes(${EXPR_BOUTON_ENVOI})`, DELAI_REPOS_MS);
  resultats.push(...lignesRefus(await client.evaluer(EXPR_REFUS), langue));
  const temoin = existsSync(join(espace.dossier, COMMANDE_ACCORD.temoin));
  resultats.push(ligne(`refus : ${COMMANDE_ACCORD.temoin}`, "absent", temoin ? "présent" : "absent", !temoin));
  await lireEcran("après un refus", false);
  return resultats;
}

// --- Kua répond par notre serveur (agent-passerelle), M4b-1 -----------------------------------------------------------

const DELAI_JOURNAUX_MS = 10_000;
const SELECTEUR_NOMS_MENU = '.model-selector-item[aria-level="2"] .model-selector-item-name';
const SELECTEUR_VITESSE = '[data-kua="vitesse"]';

// Demandes à un modèle arrivées à leur fin ; la lecture de la liste n'a ni modèle, ni geste de compte (`action`).
export const demandesRelayees = (journal) => journal.filter((e) => e.evenement === "fin" && e.modele);
const listesRendues = (journal) => journal.filter((e) => e.evenement === "fin" && !e.modele && !e.action && e.statut === 200);

// Un jeton délivré par la connexion se reconnaît à sa forme (kua/passerelle/connexion.ts) : le banc ne connaît pas celui de
// Kua. Les autres secrets, il les connaît : le secret d'administration et les codes des liens.
export const MOTIF_JETON = /kua_[\w-]{43}/;
export const secretsConnus = (espace) => [espace.secretAdmin, ...espace.codes];
const porteSecret = (texte, connus) => MOTIF_JETON.test(texte) || connus.some((secret) => texte.includes(secret));

// Jugement des deux journaux après UNE question : elle est passée par la passerelle, et rien n'est passé à côté.
export function lignesDemandes(passerelle, faux, connus, liste = "lue au démarrage") {
  const relayees = demandesRelayees(passerelle);
  const principales = relayees.filter((e) => e.modele === MODELE_PAR_DEFAUT && e.statut === 200);
  const listes = listesRendues(passerelle);
  const duServeur = faux.filter((r) => r.autorisation === empreinte(`Bearer ${CLE_SERVEUR}`)).length;
  const avecJeton = faux.filter((r) => connus.some((secret) => r.autorisation === empreinte(`Bearer ${secret}`)) || porteSecret(JSON.stringify(r), connus)).length;
  return [
    ligne("passerelle : liste des modèles", liste, `${listes.length} lecture(s)`, listes.length > 0),
    ligne("passerelle : demandes au modèle par défaut", `une, réussie (${MODELE_PAR_DEFAUT})`, `${principales.length}`, principales.length === 1),
    ligne("faux modèle : demandes reçues", "toutes relayées par la passerelle", `${faux.length} reçue(s), ${relayees.length} relayée(s)`, faux.length > 0 && faux.length === relayees.length),
    ligne("faux modèle : clé présentée", "celle du serveur, à chaque demande", `${duServeur} sur ${faux.length}`, faux.length > 0 && duServeur === faux.length),
    ligne("faux modèle : jeton de Kua", "jamais reçu", `${avecJeton} demande(s)`, avecJeton === 0),
  ];
}

// Ce que la commande de l'agent a lu, tel que le modèle l'a reçu.
export function lignesCommande(faux, connus) {
  const suite = faux.find((r) => r.resultats_outils > 0);
  const lu = suite ? textesDe(suite.corps.messages.filter((m) => m.role === "tool")).join("\n") : "";
  const environnement = /^PATH=/m.test(lu);
  return [
    ligne("commande de l'agent : environnement", "lu", !suite ? "aucun résultat de commande" : environnement ? "lu" : "non lu", environnement),
    ligne("commande de l'agent : jeton", "absent du résultat", porteSecret(lu, connus) ? "présent" : "absent", environnement && !porteSecret(lu, connus)),
  ];
}

// Cherche un secret dans tous les fichiers d'un dossier, binaires compris ; liens non suivis.
export function chercherSecrets(racine, connus) {
  const bilan = { lus: 0, illisibles: [], trouves: [] };
  const parcourir = (dossier) => {
    for (const entree of readdirSync(dossier, { withFileTypes: true })) {
      const chemin = join(dossier, entree.name);
      const nom = chemin.slice(racine.length + 1);
      try {
        if (entree.isDirectory()) parcourir(chemin);
        else if (entree.isFile()) {
          if (porteSecret(readFileSync(chemin, "latin1"), connus)) bilan.trouves.push(nom);
          bilan.lus += 1;
        }
      } catch (erreur) {
        // Un fichier temporaire de Kua peut disparaître pendant la lecture.
        if (erreur.code !== "ENOENT") bilan.illisibles.push(nom);
      }
    }
  };
  parcourir(racine);
  return bilan;
}
export function lignesDisque(racine, connus) {
  const { lus, illisibles, trouves } = chercherSecrets(racine, connus);
  return [ligne("jeton sur le disque (profil, journaux, base)", "dans aucun fichier",
    `${trouves.join(", ") || "aucun"} ; ${lus} lu(s)${illisibles.length ? `, illisibles : ${illisibles.slice(0, 5).join(", ")}` : ""}`,
    lus > 0 && trouves.length === 0 && illisibles.length === 0)];
}

// Les moteurs lancés par ce Kua, par numéro de processus.
function moteursDe(etat) {
  const table = lireProcessus();
  return [...table].filter(([pid, p]) => `${p.commande} `.includes(`/${ID_AGENT}/bin/${NOM_MOTEUR} serve `) && descendDe(table, pid, etat.processus.pid)).map(([pid]) => pid);
}

// L'environnement de départ de chaque moteur, tel que `ps` le montre à toute commande du même utilisateur.
const lignesProcessusMoteur = (etat, connus) =>
  lignesEnvironnement(moteursDe(etat).map((pid) => execFileSync("ps", ["eww", "-o", "command=", "-p", String(pid)], { encoding: "utf8" })), connus);
export function lignesEnvironnement(lus, connus) {
  const fuite = lus.some((l) => porteSecret(l, connus));
  const lisibles = lus.filter((l) => l.includes("KUA_PASSERELLE_URL=")).length;
  return [
    ligne("moteur : environnement lu par ps", "lisible, adresse de la passerelle comprise", `${lisibles} sur ${lus.length} moteur(s)`, lus.length > 0 && lisibles === lus.length),
    ligne("moteur : jeton dans son environnement", "absent", fuite ? "présent" : "absent", lus.length > 0 && !fuite),
  ];
}

// Les modèles que la passerelle annonce, demandés comme le fait Kua, avec un jeton propre au banc : la connexion et la
// lecture ajoutent des lignes au journal de la passerelle, à n'appeler qu'après les jugements qui les comptent.
export async function lireAnnonces(espace) {
  const jeton = await obtenirJeton(espace, ADRESSE_DU_BANC);
  const reponse = await fetch(`http://127.0.0.1:${espace.portPasserelle}/v1/modeles`, { headers: { authorization: `Bearer ${jeton}` } });
  return (await reponse.json()).modeles;
}

// Nom → signe attendu à l'écran ; la passerelle arrondit déjà au dixième.
export function vitessesAttendues(annonces, langue) {
  return Object.fromEntries(annonces.map(({ nom, vitesse }) => [nom, `×${String(vitesse).replace(".", langue === "fr" ? "," : ".")}`]));
}

// Une ligne du compte rendu par modèle annoncé ; il peut être montré deux fois (récents), chaque fois avec sa vitesse.
export function lignesVitesses(menu, attendues) {
  const noms = Object.keys(attendues);
  if (noms.length === 0) return [ligne("vitesses au menu", "au moins un modèle annoncé", "aucun", false)];
  return noms.map((nom) => {
    const rangees = menu.filter((r) => r.nom === nom);
    const obtenu = rangees.map((r) => (r.signe === null ? "sans vitesse" : `${r.signe}${r.aDroite ? "" : " (pas à droite du nom)"}`));
    return ligne(`vitesse au menu : ${nom}`, `${attendues[nom]}, à droite du nom`, obtenu.join(", ") || "modèle absent du menu",
      rangees.length > 0 && rangees.every((r) => r.signe === attendues[nom] && r.aDroite));
  });
}

// Ouvre le menu des modèles à la souris et lit les lignes proposées, { nom, signe, aDroite } ; il reste ouvert pour la capture.
async function lireMenuModeles(client) {
  const centre = await client.evaluer(`(() => { ${OUTILS_PAGE} const cadre = document.getElementById('${ID_CADRE_AGENT}');
    const b = [...(${DOC_AGENT}?.querySelectorAll('.prompt-selector[data-part="model"] button') ?? [])].find(visible);
    if (!b) return null; const rc = cadre.getBoundingClientRect(); const rb = b.getBoundingClientRect();
    return { x: rc.left + rb.left + rb.width / 2, y: rc.top + rb.top + rb.height / 2 }; })()`);
  if (!centre) return [];
  const souris = { ...centre, button: "left", clickCount: 1 };
  await client.envoyer("Input.dispatchMouseEvent", { type: "mouseMoved", ...centre });
  await client.envoyer("Input.dispatchMouseEvent", { type: "mousePressed", ...souris });
  await client.envoyer("Input.dispatchMouseEvent", { type: "mouseReleased", ...souris });
  const rangees = `(() => { ${OUTILS_PAGE} return [...(${DOC_AGENT}?.querySelectorAll('${SELECTEUR_NOMS_MENU}') ?? [])].filter(visible).map((n) => {
    const signe = [...n.closest('.model-selector-item').querySelectorAll('${SELECTEUR_VITESSE}')].find(visible) ?? null;
    const [bNom, bSigne] = [boite(n), boite(signe)];
    return { nom: n.textContent.trim(), signe: signe ? signe.textContent.trim() : null,
      aDroite: !!signe && bSigne.gauche >= bNom.droite && bSigne.haut < bNom.haut + bNom.hauteur && bSigne.haut + bSigne.hauteur > bNom.haut }; }); })()`;
  await attendreCondition(client, `(${rangees}).length > 0`, DELAI_MENU_MS);
  await attendre(REPOS_APRES_CLIC_MS);
  return client.evaluer(rangees);
}

// Le titre de la session part à côté de la réponse : les journaux se lisent quand ils disent la même chose.
async function attendreJournaux(espace) {
  const fin = Date.now() + DELAI_JOURNAUX_MS;
  await attendre(REPOS_FIN_REPONSE_MS);
  while (Date.now() < fin && lireJournalFaux(espace).length !== demandesRelayees(lireJournalPasserelle(espace)).length) await attendre(PAS_SONDAGE_MS);
}

// Une question, et sa réponse attendue dans le fil. Vrai si elle y est.
async function converser(client, resultats, texte, attendue, etape) {
  const envoi = await envoyerQuestion(client, texte);
  resultats.push(ligne(`${etape} : question`, ENVOYEE, envoi, envoi === ENVOYEE));
  if (envoi !== ENVOYEE) return false;
  const lue = await attendreCondition(client, `(${exprFilApresReprise(attendue)})?.reponse === true`, DELAI_REPONSE_MS);
  resultats.push(ligne(`${etape} : réponse dans le fil`, `« ${attendue} »`, lue ? "présente" : `absente après ${DELAI_REPONSE_MS / 1000} s`, lue));
  return lue;
}

async function mesurerAgentPasserelle(_workbench, { port, etat, espace, modeAgent, options }) {
  const { question, reponse, questionCommande, reponseCommande } = modeAgent.scenario;
  const vue = await ouvrirVueAgent({ port, etat, espace });
  const resultats = [vue.resultat];
  if (!vue.pret) return resultats;
  const client = etat.clientAgent;
  const connus = secretsConnus(espace);

  if (!(await converser(client, resultats, question, reponse, "demande"))) return resultats;
  await attendreJournaux(espace);
  resultats.push(...lignesDemandes(lireJournalPasserelle(espace), lireJournalFaux(espace), connus));

  if (await converser(client, resultats, questionCommande, reponseCommande, "commande")) resultats.push(...lignesCommande(lireJournalFaux(espace), connus));
  resultats.push(...lignesProcessusMoteur(etat, connus));

  const menu = await lireMenuModeles(client);
  const attendus = [...MODELES_ANNONCES].sort().join(", ");
  const obtenus = [...new Set(menu.map((r) => r.nom))].sort().join(", ");
  resultats.push(ligne("menu des modèles", `seulement ${attendus}`, obtenus || "aucun", obtenus === attendus));
  resultats.push(...lignesVitesses(menu, vitessesAttendues(await lireAnnonces(espace), options.langue ?? "fr")));

  resultats.push(...lignesDisque(espace.racine, connus));
  return resultats;
}

// --- Connexion par un lien (agent-compte, agent-compte-refus, et tout mode devant un écran de connexion), M6a --------
//
// CONTRAT DE L'ÉCRAN DE CONNEXION, à suivre mot pour mot par l'extension : le banc ne connaît l'écran que par ces repères.
// Tout se passe dans le document du panneau de l'agent.
//
// L'écran :       data-kua="connexion", un seul élément, visible, qui contient tout ce qui suit.
//   data-etape    "adresse", "lien" ou "expire". « lien » seulement une fois la réponse du serveur reçue, jamais au clic.
//   Absent dès que Kua est connecté ; absent aussi tant que Kua ne sait pas s'il l'est, et sans adresse de serveur.
// Dans l'écran, chacun une fois au plus :
//   data-kua="connexion-titre"         le titre, seul texte de l'élément (TITRES_CONNEXION, selon la langue). Toujours là.
//   data-kua="connexion-adresse"       le champ de l'adresse e-mail, un <input>. Étape adresse.
//   data-kua="connexion-raison"        pourquoi l'écran est revenu de lui-même (session fermée par notre serveur), absente
//                                      sinon. Étape adresse.
//   data-kua="connexion-envoyer"       le bouton « Recevoir un lien de connexion », un <button>. Étape adresse.
//   data-kua="connexion-destinataire"  l'adresse saisie, seul texte de l'élément. Étapes lien et expire.
//   data-kua="connexion-renvoyer"      le bouton « Renvoyer le lien », un <button>. Étapes lien et expire.
//   data-kua="connexion-changer"       le bouton « Changer d'adresse », un <button>, qui ramène à « adresse ». Lien et expire.
//   data-kua="connexion-reessayer"     le bouton qui rejoue l'échange du code après une panne réseau, un <button>. Étape lien.
//   data-kua="connexion-erreur"        l'erreur dite à l'utilisateur, absente s'il n'y en a pas ;
//     data-cause                       "adresse" (mal écrite) ou "serveur" (injoignable).
//   Un bouton occupé ou bloqué porte `disabled`.
// Les vues dessous restent montées, composeur compris (textarea.prompt-input), sous un ancêtre qui porte `inert` : dès le
// premier affichage, tant que Kua ne sait pas s'il est connecté, et tant que l'écran est là. L'écran n'est jamais dessous.
// À l'étape lien, les textes sont les mêmes pour une adresse invitée ou non, à l'adresse près.
// Rien de l'écran ne porte la tentative, le vérificateur, le code ni le jeton.
// FIN DU CONTRAT

// CONTRAT DE LA PAGE COMPTE (M6b) : un panneau à part, ouvert par le bouton de compte de l'en-tête de l'agent. Comme la vue
// de l'agent, son document est #active-frame.
//   data-kua="compte"                  la page, un seul élément, visible ; jamais dans un parent inerte (écran de connexion par-dessus).
//   data-kua="compte-titre"            « Compte » / « Account ».
//   data-kua="compte-courriel"         l'adresse du compte, si elle est connue.
//   data-kua="compte-deconnecter"      le bouton « Se déconnecter » / « Sign out », un <button>, connecté seulement.
//   data-kua="compte-absent"           où se connecter, pas connecté seulement.

export const ADRESSE_INVITEE = "invitee@exemple.test";
export const ADRESSE_INCONNUE = "inconnue@exemple.test";
const ADRESSE_DU_BANC = "banc@exemple.test";
export const TITRES_CONNEXION = {
  adresse: { fr: "Connecte-toi à Kua", en: "Sign in to Kua" },
  lien: { fr: "Regarde ta boîte mail", en: "Check your inbox" },
  expire: { fr: "Ce lien a expiré", en: "This link has expired" },
};
// L'adresse que Kua, installé, déclare au système (kua/passerelle/connexion.ts).
const ADRESSE_KUA = "kua://kua.agent/kua/connexion";
const REPERE_ECRAN = "connexion";
const DELAI_ETAPE_MS = 10_000;
const DELAI_LIEN_MS = 10_000;
const PAS_LIEN_MS = 200;
const DELAI_COMMANDE_MS = 15_000;
// Le temps qu'un second Kua, ouvert par erreur par macOS, paraisse parmi les processus.
const REPOS_REMISE_MS = 2_000;
// Une adresse ignorée ne montre rien : on regarde encore après ce repos.
const REPOS_IGNOREE_MS = 3_000;
const COMMANDE_HOTE = "Restart Extension Host";

export const EXPR_CONNEXION = `(() => { ${OUTILS_PAGE} const doc = ${DOC_AGENT}; if (!doc) return null;
  const propre = (el) => el ? el.textContent.replace(/\\s+/g, ' ').trim() : null;
  const ecrans = [...doc.querySelectorAll('[data-kua="${REPERE_ECRAN}"]')].filter(visible);
  const ecran = ecrans[0] ?? null;
  const repere = (nom) => ecran ? [...ecran.querySelectorAll('[data-kua="' + nom + '"]')].find(visible) ?? null : null;
  const composeur = doc.querySelector(${JSON.stringify(SELECTEUR_COMPOSEUR)});
  return { ecrans: ecrans.length, etape: ecran ? ecran.getAttribute('data-etape') : null, ecranInerte: !!ecran && !!ecran.closest('[inert]'),
    titre: propre(repere("connexion-titre")), destinataire: propre(repere("connexion-destinataire")), texte: propre(ecran),
    raison: propre(repere("connexion-raison")), erreur: propre(repere("connexion-erreur")), cause: repere("connexion-erreur")?.getAttribute('data-cause') ?? null,
    monte: !!composeur, inerte: !!composeur && !!composeur.closest('[inert]'),
    actif: !!composeur && !composeur.disabled && !composeur.classList.contains('prompt-input--disabled') }; })()`;
const EXPR_CHAT = `(() => { const e = ${EXPR_CONNEXION}; return !!e && e.ecrans === 0 && e.actif && !e.inerte; })()`;
const exprEtape = (etape) => `(${EXPR_CONNEXION})?.etape === ${JSON.stringify(etape)}`;
// Le composeur prend-il le clavier ou la souris ? Un élément inerte ne prend ni l'un ni l'autre.
const EXPR_CHAT_ATTEINT = `(() => { ${OUTILS_PAGE} const doc = ${DOC_AGENT}; const t = doc?.querySelector(${JSON.stringify(SELECTEUR_COMPOSEUR)}); if (!t) return null;
  t.focus(); const b = boite(t); const dessus = doc.elementFromPoint(b.gauche + b.largeur / 2, b.haut + b.hauteur / 2);
  return { clavier: doc.activeElement === t, souris: dessus === t }; })()`;

// Ce que montre le panneau : « connexion » (pas encore connecté), « pret » (chat utilisable), ou null tant que rien
// n'est dit.
export function choisirVersion(lu) {
  if (!lu) return null;
  if (lu.ecrans > 0) return "connexion";
  return lu.actif && !lu.inerte ? "pret" : null;
}

// Ce qui ressemble à un jeton, un code ou un vérificateur ne sort jamais du banc.
export const masquer = (texte) => String(texte).replace(/(code|tentative|retour|preuve)=[^&\s"'»]*/g, "$1=…").replace(/[\w-]{43,}/g, "…");

// Une étape manquée arrête son parcours : la suite n'aurait pas de sens.
class ParcoursArrete extends Error {}
export async function tenter(parcours) {
  try { await parcours(); return true; } catch (erreur) {
    if (erreur instanceof ParcoursArrete) return false;
    throw erreur;
  }
}
async function parcourir(parcours) {
  const resultats = [];
  resultats.push(await tenter(() => parcours(resultats)));
  return resultats;
}
const echouer = (raison) => { throw new Error(raison); };

// Joue une étape et la dit ; manquée, dit aussi où en étaient l'écran et le serveur. `jouer` rend ce qu'on a obtenu s'il y a
// mieux à dire que l'attendu.
export async function franchir(contexte, nom, attendu, jouer) {
  try {
    ligne(`connexion : ${nom}`, attendu, await jouer() ?? attendu, true);
  } catch (erreur) {
    if (erreur instanceof EchecDemarrage) throw erreur; // « pas pu vérifier » n'est pas un écart
    ligne(`connexion : ${nom}`, attendu, masquer(erreur.message), false);
    await decrireConnexion(contexte);
    throw new ParcoursArrete();
  }
}

const decrireEcran = (lu) => (!lu ? "panneau illisible"
  : lu.ecrans === 0 ? `aucun écran de connexion, chat ${lu.actif && !lu.inerte ? "utilisable" : "inutilisable"}`
    : `étape « ${lu.etape} »${lu.erreur === null ? "" : `, erreur (${lu.cause}) « ${lu.erreur} »`}`);
// Gestes de compte au journal de la passerelle, qui n'écrit jamais ni adresse, ni code, ni jeton.
const gestesDeCompte = (espace) => lireJournalPasserelle(espace).filter((e) => e.action);
const echangesDeCode = (espace) => gestesDeCompte(espace).filter((e) => e.action === "jeton");
// Ce que l'extension a dit, lu dans la console de la fenêtre, où l'éditeur répète celle de l'hôte d'extensions. Une ligne qui
// porte un secret est retirée en entier ; les autres passent par `masquer`. Illisible : dit, sans changer le verdict.
const JOURNAL_HOTE_LIGNES = 60;
export async function decrireHote({ etat, espace }, relever = async (recevoir) => releverConsole(await trouverPageWorkbench(etat.port), recevoir)) {
  const lignes = [];
  try {
    await relever(({ method, params }) => {
      if (method !== "Runtime.consoleAPICalled") return;
      const texte = params.args.map((a) => a.value ?? a.description ?? a.type).join(" ").replaceAll("\n", " ");
      if (!/\[(Kua|Kilo New)\]/.test(texte)) return;
      const dite = porteSecret(texte, secretsConnus(espace)) ? "ligne retirée : elle porte un secret" : masquer(texte.slice(texte.search(/\[(Kua|Kilo New)\]/))).slice(0, 300);
      lignes.push(`  ${new Date(params.timestamp).toISOString().slice(11, 23)} ${params.type} ${dite}`);
    });
  } catch (erreur) { return void console.log(`extension, à l'échec : journal illisible (${masquer(erreur.message.split("\n")[0])})`); }
  console.log(`extension, à l'échec : ${lignes.length === 0 ? "aucune ligne" : `${Math.min(lignes.length, JOURNAL_HOTE_LIGNES)} dernières lignes sur ${lignes.length}`}`);
  for (const l of lignes.slice(-JOURNAL_HOTE_LIGNES)) console.log(l);
}
async function decrireConnexion({ etat, espace }) {
  const lu = await etat.clientAgent.evaluer(EXPR_CONNEXION).catch(() => null);
  const gestes = gestesDeCompte(espace).map((e) => [e.action, e.evenement, e.statut, e.cause].filter((v) => v !== undefined).join(" "));
  const question = await etat.client?.evaluer(`(() => { ${OUTILS_PAGE} return visible(sel('.monaco-dialog-box')); })()`).catch(() => false);
  console.log(`connexion, à l'échec : ${masquer(decrireEcran(lu))} ; passerelle : ${gestes.join(", ") || "aucun geste"}${question ? " ; une question de l'éditeur est ouverte par-dessus (autoriser l'adresse kua:// ?)" : ""}`);
  if (etat.port) await decrireHote({ etat, espace });
}

// Sans bloquer : le relais vit dans ce processus. Rien de la commande n'est écrit, elle peut porter un code.
function executer(commande, parametres, env = process.env) {
  return new Promise((fin) => {
    execFile(commande, parametres, { env, encoding: "utf8", timeout: DELAI_COMMANDE_MS }, (erreur, sortie, erreurs) => fin({ reussie: !erreur, sortie, erreurs }));
  });
}

// Un geste d'administration, par l'outil qui sert aussi en vrai. Rend le corps, ou `enAttente` si le serveur dit 400.
async function administrer(espace, ...demande) {
  const env = { PATH: process.env.PATH ?? "", KUA_ADRESSE_PUBLIQUE: espace.adressePublique, KUA_SECRET_ADMIN: espace.secretAdmin };
  const { reussie, sortie, erreurs } = await executer(process.execPath, [ADMIN, ...demande], env);
  if (reussie) return { corps: JSON.parse(sortie) };
  return { enAttente: /^refusé \(400\)/m.test(erreurs), echec: erreurs.trim().split("\n").at(-1) || "sans réponse" };
}

const inviter = (contexte, adresse) => franchir(contexte, "invitation d'essai", "faite", async () => {
  const { corps, echec } = await administrer(contexte.espace, "inviter", adresse, "--essai");
  if (!corps) echouer(echec);
  contexte.espace.compte = corps.compte;
});

const lireEcranConnexion = ({ etat }) => etat.clientAgent.evaluer(EXPR_CONNEXION);
async function attendreEtape({ etat, delaiEtapeMs = DELAI_ETAPE_MS }, etape) {
  if (await attendreCondition(etat.clientAgent, exprEtape(etape), delaiEtapeMs)) return;
  echouer(`${decrireEcran(await etat.clientAgent.evaluer(EXPR_CONNEXION))} après ${delaiEtapeMs / 1000} s`);
}
async function cliquerRepere({ etat }, repere) {
  const clique = await cliquerVisible(etat.clientAgent, `[data-kua="${REPERE_ECRAN}"] [data-kua="${repere}"]`);
  if (!clique) echouer(`bouton ${repere} introuvable`);
  if (clique.bloque) echouer(`bouton ${repere} bloqué (« ${clique.texte} »)`);
}
const changerEtape = (contexte, repere, etape, nom) => franchir(contexte, nom, `étape « ${etape} »`, async () => {
  await cliquerRepere(contexte, repere);
  await attendreEtape(contexte, etape);
});

async function demanderLien(contexte, adresse) {
  const { etat } = contexte;
  await franchir(contexte, "adresse saisie", adresse, async () => {
    const champ = `${DOC_AGENT}?.querySelector('[data-kua="${REPERE_ECRAN}"] [data-kua="connexion-adresse"]')`;
    if (!(await etat.clientAgent.evaluer(`(() => { const c = ${champ}; if (!c) return false; c.focus(); c.select(); return true; })()`))) echouer("champ connexion-adresse introuvable");
    await etat.clientAgent.envoyer("Input.insertText", { text: adresse });
    const lue = await etat.clientAgent.evaluer(`${champ}?.value`);
    if (lue !== adresse) echouer(`« ${lue ?? ""} »`);
  });
  await changerEtape(contexte, "connexion-envoyer", "lien", "lien demandé");
}

// Le lien que la personne invitée recevrait, pris par l'administration. 400 tant que la demande n'est pas enregistrée.
async function prendreLien(espace, adresse) {
  const fin = Date.now() + DELAI_LIEN_MS;
  for (;;) {
    const { corps, enAttente, echec } = await administrer(espace, "lien-essai", adresse);
    if (corps) return corps.lien;
    if (!enAttente || Date.now() > fin) echouer(echec);
    await attendre(PAS_LIEN_MS);
  }
}
// Ouvre le lien comme un navigateur, sans suivre le renvoi. Rend l'adresse kua:// et ce qu'elle porte.
async function ouvrirLien(espace, lien) {
  if (!lien.startsWith(`${espace.adressePublique}/compte/retour?`)) echouer("le lien ne mène pas à l'adresse du relais");
  const reponse = await fetch(lien, { redirect: "manual" });
  const adresse = reponse.headers.get("location") ?? "";
  if (reponse.status !== 302 || !adresse.startsWith(`${ADRESSE_KUA}?`)) echouer(`statut ${reponse.status}, sans renvoi vers ${ADRESSE_KUA}`);
  const porte = Object.fromEntries(new URL(adresse).searchParams);
  if (porte.code) espace.codes.push(porte.code);
  return { adresse, ...porte };
}
async function lienOuvert(contexte, adresse, nom = "lien pris et ouvert") {
  let retour;
  await franchir(contexte, nom, "renvoi vers Kua avec un code", async () => {
    retour = await ouvrirLien(contexte.espace, await prendreLien(contexte.espace, adresse));
    if (!retour.code) echouer(`renvoi sans code (erreur « ${retour.erreur} »)`);
  });
  return retour;
}
const composerAdresse = (parametres) => `${ADRESSE_KUA}?${new URLSearchParams(parametres)}`;
const secretAuHasard = () => randomBytes(32).toString("base64url");

// Deux façons de remettre une adresse kua:// à Kua. « systeme » : macOS la donne à l'application, comme au clic dans un
// navigateur. « profil » : l'option --open-url, avec le profil du banc ; elle ne prouve pas que macOS sait ouvrir kua://.
const VOIES = {
  systeme: "remise par macOS (open -a)",
  profil: "remise par --open-url : ne prouve pas que macOS sait ouvrir kua://",
};
// Les auxiliaires d'un Kua ont leur propre exécutable, « Kua Helper ».
export const estKua = (commande) => /\/Contents\/MacOS\/Kua(?! Helper)(\s|$)/.test(commande);
const instancesDeKua = () => [...lireProcessus()].filter(([, p]) => estKua(p.commande)).map(([pid]) => pid);
async function remettreAdresse({ etat, espace }, adresse, voie) {
  if (voie === "profil") {
    const executable = join(etat.cheminApp, "Contents", "MacOS", "Kua");
    return (await executer(executable, ["--user-data-dir", espace.profil, "--extensions-dir", espace.extensions, "--open-url", adresse])).reussie;
  }
  const avant = instancesDeKua();
  const { reussie } = await executer("open", ["-a", etat.cheminApp, adresse]);
  await attendre(REPOS_REMISE_MS);
  // macOS a ouvert un autre Kua, sur le vrai profil, au lieu de joindre celui du banc : on le referme, lui seul.
  const autres = instancesDeKua().filter((pid) => !avant.includes(pid));
  for (const pid of autres) try { process.kill(pid, "SIGTERM"); } catch { /* déjà fini */ }
  return reussie && autres.length === 0;
}
// Remet l'adresse par la voie qui sert, macOS d'abord, et attend son effet. Sans effet, l'autre voie est essayée une fois :
// une adresse déjà reçue est alors ignorée par Kua.
async function remettreEtAttendre(contexte, adresse, effet, raison) {
  const { etat, remettre = remettreAdresse, delaiEtapeMs = DELAI_ETAPE_MS } = contexte;
  for (;;) {
    etat.voie ??= "systeme";
    if (await remettre(contexte, adresse, etat.voie) && await attendreCondition(etat.clientAgent, effet, delaiEtapeMs)) return VOIES[etat.voie];
    if (etat.voie === "profil") echouer(`${raison} : ${decrireEcran(await lireEcranConnexion(contexte))}, par macOS puis par --open-url`);
    etat.voie = "profil";
  }
}
const remettreFranchir = (contexte, adresse, nom, attendu, effet) => franchir(contexte, `adresse kua:// ${nom}`, attendu,
  async () => `${attendu}, ${await remettreEtAttendre(contexte, adresse, effet, "sans effet")}`);

async function suivreLien(contexte, adresse) {
  const { adresse: retour } = await lienOuvert(contexte, adresse);
  await remettreFranchir(contexte, retour, "remise", "le chat paraît", EXPR_CHAT);
  // Dès lors, le jeton est celui que Kua a obtenu : le banc ne le connaît pas.
  contexte.espace.connecte = true;
}
// Le jeton d'un compte d'essai, obtenu par le vrai protocole (kua/passerelle/README.md), sans écran : pour ce que le banc
// demande lui-même à la passerelle. Rendu en mémoire, jamais écrit.
export async function obtenirJeton(espace, adresse) {
  const { corps, echec } = await administrer(espace, "inviter", adresse, "--essai");
  if (!corps) echouer(echec);
  const verificateur = secretAuHasard();
  const poster = async (chemin, envoi) => {
    const reponse = await fetch(`${espace.adressePublique}${chemin}`, { method: "POST", body: JSON.stringify(envoi) });
    if (!reponse.ok) echouer(`${chemin} : statut ${reponse.status}`);
    return reponse.json();
  };
  const { tentative } = await poster("/compte/lien", { adresse, defi: createHash("sha256").update(verificateur).digest("base64url") });
  const { code } = await ouvrirLien(espace, await prendreLien(espace, adresse));
  return (await poster("/compte/jeton", { tentative, verificateur, code })).jeton;
}
// Toute la connexion, comme une personne invitée la fait.
export async function seConnecter(contexte, adresse = ADRESSE_INVITEE) {
  await inviter(contexte, adresse);
  await demanderLien(contexte, adresse);
  await suivreLien(contexte, adresse);
}
// Connecté, Kua lit la liste des modèles : une demande envoyée avant resterait gardée par la carte « sans modèles ».
const attendreModeles = (contexte) => franchir(contexte, "modèles du serveur", MODELE.nom, async () => {
  const nom = `(() => { ${OUTILS_PAGE} const t = [...(${DOC_AGENT}?.querySelectorAll('.prompt-selector[data-part="model"] .model-selector-trigger-label') ?? [])].find(visible);
    return !!t && t.textContent.trim() === ${JSON.stringify(MODELE.nom)}; })()`;
  if (!(await attendreCondition(contexte.etat.clientAgent, nom, DELAI_MODELE_MS))) echouer(`absents après ${DELAI_MODELE_MS / 1000} s`);
});
async function connecterEtCharger(contexte) {
  await seConnecter(contexte);
  await attendreModeles(contexte);
}

// Redémarre l'hôte d'extensions par la palette de commandes. Recharger la fenêtre effacerait les secrets, que le banc garde
// en mémoire (lancerKua) ; eux vivent dans la fenêtre, pas dans l'hôte. La vue de l'agent est refaite : la rouvrir ensuite.
const relancerHote = (contexte) => franchir(contexte, "hôte d'extensions redémarré", "commande lancée", async () => {
  const { client } = contexte.etat;
  const appuyer = async (touche) => {
    await client.envoyer("Input.dispatchKeyEvent", { type: touche.text ? "keyDown" : "rawKeyDown", ...touche });
    await client.envoyer("Input.dispatchKeyEvent", { type: "keyUp", ...touche, text: undefined });
  };
  const palette = `(() => { ${OUTILS_PAGE} return visible(sel('.quick-input-widget')); })()`;
  // Le clavier est peut-être dans la vue de l'agent, un autre document.
  await client.evaluer("(() => { document.activeElement?.blur(); window.focus(); return true; })()");
  await appuyer({ key: "F1", code: "F1", windowsVirtualKeyCode: 112 });
  if (!(await attendreCondition(client, palette, DELAI_PANNEAU_MS))) echouer("la palette de commandes ne s'ouvre pas");
  await client.envoyer("Input.insertText", { text: COMMANDE_HOTE });
  const choisie = `[...document.querySelectorAll('.quick-input-list .monaco-list-row.focused')].some((r) => r.textContent.includes(${JSON.stringify(COMMANDE_HOTE)}))`;
  if (!(await attendreCondition(client, choisie, DELAI_PANNEAU_MS))) echouer(`« ${COMMANDE_HOTE} » introuvable dans la palette`);
  await appuyer({ key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
  fermerVueAgent(contexte.etat);
});

function lignesEcranConnexion(lu, etape, langue, moment) {
  const titre = TITRES_CONNEXION[etape][langue];
  return [
    ligne(`${moment} : écran de connexion`, `un seul, étape « ${etape} »`, lu?.ecrans > 1 ? `${lu.ecrans} écrans` : decrireEcran(lu), lu?.ecrans === 1 && lu.etape === etape && !lu.ecranInerte),
    ligne(`${moment} : titre`, `« ${titre} »`, `« ${lu?.titre ?? ""} »`, lu?.titre === titre),
    ligne(`${moment} : chat dessous`, "monté et inerte", !lu?.monte ? "absent" : lu.inerte ? "monté et inerte" : "utilisable", !!lu?.monte && lu.inerte),
  ];
}
async function jugerEcran(contexte, resultats, etape, langue, moment) {
  const lu = await lireEcranConnexion(contexte);
  resultats.push(...lignesEcranConnexion(lu, etape, langue, moment));
  return lu;
}

// D'une adresse non invitée au chat. L'écran de connexion est là au départ.
export const parcoursCompte = (contexte, langue) => parcourir(async (resultats) => {
  const { etat, espace } = contexte;
  await jugerEcran(contexte, resultats, "adresse", langue, "ouverture");
  const atteint = await etat.clientAgent.evaluer(EXPR_CHAT_ATTEINT);
  resultats.push(ligne("ouverture : chat hors d'atteinte", "ni clavier ni souris", !atteint ? "composeur absent" : `clavier : ${atteint.clavier ? "oui" : "non"}, souris : ${atteint.souris ? "oui" : "non"}`,
    !!atteint && !atteint.clavier && !atteint.souris));

  await demanderLien(contexte, ADRESSE_INCONNUE);
  const inconnue = await jugerEcran(contexte, resultats, "lien", langue, "adresse non invitée");
  await franchir(contexte, "adresse non invitée", "refusée en silence, aucun lien possible", async () => {
    const refusee = () => gestesDeCompte(espace).some((e) => e.action === "envoi" && e.evenement === "refus" && e.cause === "non_invitee");
    const fin = Date.now() + DELAI_LIEN_MS;
    while (!refusee() && Date.now() < fin) await attendre(PAS_LIEN_MS);
    if (!refusee()) echouer("aucun refus au journal de la passerelle");
    if (!(await administrer(espace, "lien-essai", ADRESSE_INCONNUE)).enAttente) echouer("un lien existe, ou l'administration ne répond pas");
  });
  await changerEtape(contexte, "connexion-changer", "adresse", "changer d'adresse");

  await inviter(contexte, ADRESSE_INVITEE);
  await demanderLien(contexte, ADRESSE_INVITEE);
  const invitee = await jugerEcran(contexte, resultats, "lien", langue, "adresse invitée");
  const sansAdresse = (lu, adresse) => lu.texte.replaceAll(adresse, "…");
  resultats.push(
    ligne("adresse invitée : destinataire", ADRESSE_INVITEE, invitee.destinataire ?? "absent", invitee.destinataire === ADRESSE_INVITEE),
    ligne("invitée ou non : même écran", "mêmes textes, à l'adresse près", sansAdresse(invitee, ADRESSE_INVITEE) === sansAdresse(inconnue, ADRESSE_INCONNUE) ? "mêmes textes" : "textes différents : l'écran dit qui est invité",
      sansAdresse(invitee, ADRESSE_INVITEE) === sansAdresse(inconnue, ADRESSE_INCONNUE)));
  await suivreLien(contexte, ADRESSE_INVITEE);
});

// Trois adresses kua:// qui ne doivent connecter personne. L'écran de connexion est là au départ, « Ce lien a expiré » à la fin.
export const parcoursCompteRefus = (contexte, langue) => parcourir(async (resultats) => {
  const { etat, espace, remettre = remettreAdresse, reposMs = REPOS_IGNOREE_MS } = contexte;
  await inviter(contexte, ADRESSE_INVITEE);
  await demanderLien(contexte, ADRESSE_INVITEE);

  // Ignorée, elle ne montre rien : seule la suite dit si elle était bien arrivée, par la même voie.
  const essayerInconnue = async (etape) => {
    etat.voie ??= "systeme";
    const voie = etat.voie;
    const avant = echangesDeCode(espace).length;
    await remettre(contexte, composerAdresse({ tentative: secretAuHasard(), code: secretAuHasard() }), voie);
    await attendre(reposMs);
    const lu = await jugerEcran(contexte, resultats, etape, langue, "tentative inconnue");
    const nouveaux = echangesDeCode(espace).length - avant;
    resultats.push(ligne("tentative inconnue : échanges à la passerelle", "aucun", `${nouveaux}`, nouveaux === 0));
    if (lu?.etape !== etape) throw new ParcoursArrete();
    return voie;
  };
  const voieInconnue = await essayerInconnue("lien");

  const { tentative } = await lienOuvert(contexte, ADRESSE_INVITEE);
  await remettreFranchir(contexte, composerAdresse({ tentative, code: secretAuHasard() }), "au code faux", "étape « expire »", exprEtape("expire"));
  await jugerEcran(contexte, resultats, "expire", langue, "code faux");
  const refuses = echangesDeCode(espace).filter((e) => e.evenement === "refus").length;
  resultats.push(ligne("code faux : échange à la passerelle", "un, refusé", `${refuses} refusé(s)`, refuses === 1));
  if (etat.voie !== voieInconnue) await essayerInconnue("expire");

  // Le lien a déjà été ouvert une fois : la seconde ouverture ne donne plus de code. Kua ne reçoit que celle-là.
  await changerEtape(contexte, "connexion-renvoyer", "lien", "lien renvoyé");
  let servi;
  await franchir(contexte, "nouveau lien ouvert deux fois", "la seconde fois sans code", async () => {
    const lien = await prendreLien(espace, ADRESSE_INVITEE);
    if (!(await ouvrirLien(espace, lien)).code) echouer("aucun code à la première ouverture");
    servi = await ouvrirLien(espace, lien);
    if (servi.code || servi.erreur !== "expire" || !servi.tentative) echouer("la seconde ouverture n'a pas été refusée");
  });
  await remettreFranchir(contexte, servi.adresse, "du lien déjà servi", "étape « expire »", exprEtape("expire"));
  await jugerEcran(contexte, resultats, "expire", langue, "lien déjà servi");
  const jetons = echangesDeCode(espace).filter((e) => e.evenement === "fin").length;
  resultats.push(ligne("jamais connecté", "aucun jeton délivré", `${jetons} jeton(s)`, jetons === 0));
});

// L'écran de connexion est exigé : un chat utilisable sans lui met ces deux modes en écart.
async function exigerEcran(contexte) {
  const vue = await ouvrirVue(contexte);
  const la = vue.version === "connexion";
  return { la, resultat: ligne("panneau de l'agent", "écran de connexion", vue.introuvable ? VUE_INTROUVABLE : la ? "là" : vue.version === "pret" ? "absent : chat déjà utilisable" : "ni écran de connexion, ni chat utilisable", la) };
}

async function mesurerAgentCompte(_workbench, contexte) {
  const { etat, espace, modeAgent, options } = contexte;
  const { question, reponse, questionCommande, reponseCommande } = modeAgent.scenario;
  const ecran = await exigerEcran(contexte);
  const resultats = [ecran.resultat];
  if (!ecran.la) return resultats;
  resultats.push(...await parcoursCompte(contexte, options.langue ?? "fr"));
  if (!resultats.every(Boolean) || !(await tenter(() => attendreModeles(contexte)))) return [...resultats, false];

  if (!(await converser(etat.clientAgent, resultats, question, reponse, "connecté"))) return resultats;
  await attendreJournaux(espace);
  const journal = lireJournalPasserelle(espace);
  const relayees = demandesRelayees(journal);
  const duCompte = relayees.filter((e) => e.compte === espace.compte).length;
  resultats.push(...lignesDemandes(journal, lireJournalFaux(espace), secretsConnus(espace)),
    ligne("passerelle : compte des demandes", "celui de l'invitation", `${duCompte} sur ${relayees.length}`, relayees.length > 0 && duCompte === relayees.length));

  // L'extension et le moteur repartent de zéro ; seul le jeton gardé par Kua peut encore ouvrir le serveur.
  if (!(await tenter(() => relancerHote(contexte)))) return [...resultats, false];
  const vue = jugerPanneau(await ouvrirVue(contexte, etat.urlVue), espace, "hôte d'extensions redémarré : toujours connecté");
  resultats.push(vue.resultat);
  if (!vue.pret || !(await tenter(() => attendreModeles(contexte)))) return [...resultats, false];
  if (await converser(etat.clientAgent, resultats, questionCommande, reponseCommande, "après le redémarrage")) resultats.push(...lignesCommande(lireJournalFaux(espace), secretsConnus(espace)));
  return [...resultats, ...lignesProcessusMoteur(etat, secretsConnus(espace)), ...lignesDisque(espace.racine, secretsConnus(espace))];
}

async function mesurerAgentCompteRefus(_workbench, contexte) {
  const { espace, options } = contexte;
  const ecran = await exigerEcran(contexte);
  if (!ecran.la) return [ecran.resultat];
  return [ecran.resultat, ...await parcoursCompteRefus(contexte, options.langue ?? "fr"), ...lignesDisque(espace.racine, [espace.secretAdmin, ...espace.codes])];
}

// --- Se déconnecter (agent-compte-retrait), M6b -------------------------------------------------------------------------

const PAGE_COMPTE = {
  fr: { titre: "Compte", bouton: "Se déconnecter", absent: "Connecte-toi dans le panneau de l'agent." },
  en: { titre: "Account", bouton: "Sign out", absent: "Sign in from the agent panel." },
};
const RAISON_FERMEE = { fr: "Ta session est fermée. Reconnecte-toi.", en: "Your session has ended. Sign in again." };
// Le bouton de compte, parmi les actions de l'en-tête de l'agent ; la barre d'activité a le même pictogramme.
const SELECTEUR_BOUTON_COMPTE = ".part.auxiliarybar .action-label.codicon-account";

export const EXPR_COMPTE = `(() => { ${OUTILS_PAGE} const doc = ${DOC_AGENT}; const page = doc ? [...doc.querySelectorAll('[data-kua="compte"]')].find(visible) : null;
  if (!page) return null;
  const lire = (nom) => { const el = [...page.querySelectorAll('[data-kua="' + nom + '"]')].find(visible); return el ? el.textContent.replace(/\\s+/g, ' ').trim() : null; };
  return { titre: lire("compte-titre"), courriel: lire("compte-courriel"), bouton: lire("compte-deconnecter"), absent: lire("compte-absent"), couverte: !!page.closest('[inert]') }; })()`;

// La page est un panneau à part : une vue de plus de l'agent, qui n'est pas celle de la barre de droite.
async function trouverPageCompte(port) {
  const fin = Date.now() + DELAI_CONTENU_AGENT_MS;
  while (Date.now() < fin) {
    const cibles = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json().catch(() => []);
    for (const cible of cibles.filter((c) => c.type === "iframe" && c.url.includes(`extensionId=${ID_AGENT}`) && !c.url.includes("purpose=webviewView"))) {
      const client = await connecter(cible.webSocketDebuggerUrl);
      if (await client.evaluer(EXPR_COMPTE).catch(() => null)) return client;
      client.fermer();
    }
    await attendre(PAS_SONDAGE_MS);
  }
  return null;
}
async function ouvrirPageCompte({ etat, port }) {
  const centre = `(() => { ${OUTILS_PAGE} const b = [...document.querySelectorAll(${JSON.stringify(SELECTEUR_BOUTON_COMPTE)})].find(visible);
    if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`;
  if (!(await attendreCondition(etat.client, `!!${centre}`, DELAI_PANNEAU_MS))) echouer("bouton de compte introuvable dans l'en-tête de l'agent");
  const { x, y } = await etat.client.evaluer(centre);
  const souris = { x, y, button: "left", clickCount: 1 };
  await etat.client.envoyer("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await etat.client.envoyer("Input.dispatchMouseEvent", { type: "mousePressed", ...souris });
  await etat.client.envoyer("Input.dispatchMouseEvent", { type: "mouseReleased", ...souris });
  etat.clientCompte = await trouverPageCompte(port);
  return etat.clientCompte ?? echouer("la page « Compte » ne paraît pas");
}

const decrirePage = (lu) => (!lu ? "page absente"
  : `titre « ${lu.titre} », adresse « ${lu.courriel ?? ""} », bouton « ${lu.bouton ?? ""} », phrase « ${lu.absent ?? ""} »${lu.couverte ? ", COUVERTE par l'écran de connexion" : ""}`);
async function jugerPage(client, resultats, attendu, moment) {
  const pareil = `(() => { const lu = ${EXPR_COMPTE}; return !!lu && !lu.couverte && ${JSON.stringify(attendu)}.every(([cle, valeur]) => lu[cle] === valeur); })()`;
  const ok = await attendreCondition(client, pareil, DELAI_PANNEAU_MS);
  const voulu = attendu.map(([cle, valeur]) => `${cle} « ${valeur ?? ""} »`).join(", ");
  resultats.push(ligne(`${moment} : page « Compte »`, voulu, decrirePage(await client.evaluer(EXPR_COMPTE)), ok));
}

// D'un chat connecté à l'écran qui dit que la session est fermée. L'écran de connexion est là au départ.
export const parcoursRetrait = (contexte, langue) => parcourir(async (resultats) => {
  const { etat, espace, modeAgent, ouvrirCompte = ouvrirPageCompte } = contexte;
  const { question, reponse } = modeAgent.scenario;
  const textes = PAGE_COMPTE[langue];
  await connecterEtCharger(contexte);

  let page;
  await franchir(contexte, "page « Compte » ouverte", "là", async () => { page = await ouvrirCompte(contexte); });
  await jugerPage(page, resultats, [["titre", textes.titre], ["courriel", ADRESSE_INVITEE], ["bouton", textes.bouton], ["absent", null]], "connecté");
  await franchir(contexte, `« ${textes.bouton} » cliqué`, "écran de connexion, étape « adresse »", async () => {
    const clique = await cliquerVisible(page, '[data-kua="compte-deconnecter"]');
    if (!clique) echouer("bouton compte-deconnecter introuvable");
    await attendreEtape(contexte, "adresse");
  });
  const retire = await jugerEcran(contexte, resultats, "adresse", langue, "déconnecté");
  resultats.push(ligne("déconnecté : raison", "aucune, c'est mon geste", retire?.raison ?? "aucune", !retire?.raison));
  const atteint = await etat.clientAgent.evaluer(EXPR_CHAT_ATTEINT);
  resultats.push(ligne("déconnecté : chat hors d'atteinte", "ni clavier ni souris", !atteint ? "composeur absent" : `clavier : ${atteint.clavier ? "oui" : "non"}, souris : ${atteint.souris ? "oui" : "non"}`,
    !!atteint && !atteint.clavier && !atteint.souris));
  await jugerPage(page, resultats, [["courriel", null], ["bouton", null], ["absent", textes.absent]], "déconnecté");
  await franchir(contexte, "serveur prévenu", "session fermée chez lui", async () => {
    const prevenu = () => gestesDeCompte(espace).some((e) => e.action === "deconnexion" && e.evenement === "fin");
    const fin = Date.now() + (contexte.delaiEtapeMs ?? DELAI_ETAPE_MS);
    while (!prevenu() && Date.now() < fin) await attendre(PAS_LIEN_MS);
    if (!prevenu()) echouer("aucune déconnexion au journal du serveur");
  });

  // Le clavier est dans la page « Compte » : un clic sur le champ le rend au panneau de l'agent.
  await franchir(contexte, "retour au panneau de l'agent", "champ de l'adresse cliqué", () => cliquerRepere(contexte, "connexion-adresse"));
  await demanderLien(contexte, ADRESSE_INVITEE);
  await suivreLien(contexte, ADRESSE_INVITEE);
  await attendreModeles(contexte);
  if (!(await converser(etat.clientAgent, resultats, question, reponse, "reconnecté"))) return;

  await franchir(contexte, "compte coupé par l'administration", "fait", async () => {
    const { corps, echec } = await administrer(espace, "revoquer", ADRESSE_INVITEE);
    if (!corps) echouer(echec);
  });
  const envoi = await envoyerQuestion(etat.clientAgent, question);
  resultats.push(ligne("compte coupé : question", ENVOYEE, envoi, envoi === ENVOYEE));
  await franchir(contexte, "compte coupé : retour à l'écran", "étape « adresse »", () => attendreEtape(contexte, "adresse"));
  const coupe = await jugerEcran(contexte, resultats, "adresse", langue, "compte coupé");
  resultats.push(ligne("compte coupé : raison", `« ${RAISON_FERMEE[langue]} »`, `« ${coupe?.raison ?? ""} »`, coupe?.raison === RAISON_FERMEE[langue]));
  await jugerPage(page, resultats, [["courriel", null], ["bouton", null], ["absent", textes.absent]], "compte coupé");
});

async function mesurerAgentCompteRetrait(_workbench, contexte) {
  const { espace, options } = contexte;
  const ecran = await exigerEcran(contexte);
  if (!ecran.la) return [ecran.resultat];
  return [ecran.resultat, ...await parcoursRetrait(contexte, options.langue ?? "fr"), ...lignesDisque(espace.racine, secretsConnus(espace))];
}

// --- Serveur absent à l'ouverture (agent-sans-serveur), M4b-2 ----------------------------------------------------------

const DELAI_CARTE_SANS_MODELES_MS = 30_000;
// La carte redemande la liste à cette cadence (webview-ui/src/kua/sans-modeles.tsx).
const REDEMANDE_MS = 10_000;
// Coupure tenue après l'envoi : une redemande au moins échoue avant le retour du serveur.
const COUPURE_TENUE_MS = 12_000;
// Au-delà, l'extension a abandonné une lecture de la liste (LISTE_DELAI_MS de src/kua/acces.ts) : aucune n'est en route.
const LECTURE_FINIE_MS = 3_000;
const DELAI_REPARATION_MS = 30_000;
// Entre le clic et sa demande, telle que la vue l'envoie à l'extension.
const DELAI_DU_CLIC_MS = 1_000;
// Une demande plus proche que cela de la redemande suivante de la carte pourrait être celle-ci.
const MARGE_REDEMANDE_MS = 1_000;
const PHRASE_SANS_DEMANDE = { fr: "Vérifie ta connexion.", en: "Check your connection." };

const EXPR_SANS_SERVEUR = `(() => { ${OUTILS_PAGE} const doc = ${DOC_AGENT}; if (!doc) return null;
  const cartes = [...doc.querySelectorAll(${JSON.stringify(SELECTEUR_CARTE_KUA)})].filter(visible);
  const carte = cartes.find((c) => c.matches('[data-cas="sans-modeles"]')) ?? null;
  const composeur = doc.querySelector(${JSON.stringify(SELECTEUR_COMPOSEUR)});
  const [bCarte, bComposeur] = [boite(carte), boite(composeur)];
  return { cartes: cartes.length, carte: !!carte, phrase: carte?.querySelector('[data-slot="kua-erreur-phrase"]')?.textContent.trim() ?? null,
    auDessus: !!carte && !!bComposeur && !carte.closest(${JSON.stringify(SELECTEUR_FIL)}) && bCarte.haut + bCarte.hauteur <= bComposeur.haut,
    accueil: [...doc.querySelectorAll('.message-list-empty')].some(visible), texte: composeur?.value ?? null,
    bulles: [...doc.querySelectorAll('[data-component="user-message"]')].filter(visible).length,
    messages: [...doc.querySelectorAll('[data-component="toast"]')].filter(visible).map((m) => m.textContent.trim()) }; })()`;

// Note l'heure de chaque demande de relecture envoyée par la vue à l'extension, clic ou redemande. VS Code fait passer les
// messages d'une vue par cette fonction de la fenêtre qui la porte (webview/browser/pre/index.html) : un point d'arrêt
// dont la condition note puis rend faux, donc la page ne s'arrête jamais et rien n'y est remplacé.
const FONCTION_DES_MESSAGES = "__vscode_post_message__";
async function ecouterRelectures(client) {
  await client.envoyer("Debugger.enable");
  const { result } = await client.envoyer("Runtime.evaluate", { expression: `window.kuaRelectures = []; window[${JSON.stringify(FONCTION_DES_MESSAGES)}]` });
  if (!result.objectId) throw new Error(`${FONCTION_DES_MESSAGES} introuvable : ce VS Code relaie autrement les messages de la vue`);
  await client.envoyer("Debugger.setBreakpointOnFunctionCall", { objectId: result.objectId,
    condition: "(data?.message?.type === 'kuaRelireModeles' && window.kuaRelectures.push(Date.now()), false)" });
}
const lireRelectures = (client) => client.evaluer("window.kuaRelectures ?? []");
const listesLues = (espace) => listesRendues(lireJournalPasserelle(espace)).length;

export function lignesMemeMoteur(avant, apres) {
  return [ligne("moteur : même processus du début à la fin", "un seul, le même", `${avant.join(", ") || "aucun"} puis ${apres.join(", ") || "aucun"}`,
    avant.length === 1 && apres.length === 1 && avant[0] === apres[0])];
}

// La demande gardée n'est partie qu'une fois : une demande refusée ou ratée compte aussi.
export function lignesUnSeulDepart(passerelle, faux) {
  const parties = passerelle.filter((e) => e.modele === MODELE_PAR_DEFAUT && ["fin", "refus"].includes(e.evenement));
  const recues = requetesAOutils(faux);
  return [ligne("demande gardée : départs vers le modèle par défaut", "un seul", `${parties.length} à la passerelle, ${recues.length} au faux modèle`,
    parties.length === 1 && recues.length === 1)];
}

// Est-ce le clic qui a réparé, ou la redemande que la carte envoie seule ? Heures en millisecondes : `demandes`, les
// relectures envoyées par la vue ; `lecture`, quand la liste est apparue lue au journal de la passerelle (null : jamais).
export function lignesClicRepare({ relance, clic, demandes, lecture }) {
  const automatique = demandes.filter((t) => t < relance).at(-1);
  const depuis = demandes.filter((t) => t >= relance && (lecture === null || t <= lecture));
  const premiere = depuis[0];
  const duClic = premiere !== undefined && premiere >= clic && premiere - clic <= DELAI_DU_CLIC_MS;
  const avantRedemande = automatique !== undefined && premiere < automatique + REDEMANDE_MS - MARGE_REDEMANDE_MS;
  const secondes = (t) => `${((t - clic) / 1000).toFixed(1)} s`;
  const obtenu = premiere === undefined ? "aucune demande de relecture relevée"
    : lecture === null ? "liste jamais relue"
      : `demande(s) à ${depuis.map(secondes).join(", ")} du clic, liste lue à ${secondes(lecture)}, redemande suivante de la carte ${automatique === undefined ? "inconnue" : `à ${secondes(automatique + REDEMANDE_MS)}`}`;
  const prouve = lecture !== null && depuis.length === 1 && duClic && avantRedemande;
  return [ligne("Réessayer : la liste relue par le clic", "une seule demande depuis le retour du serveur, celle du clic, avant la redemande de la carte",
    prouve ? obtenu : `${obtenu} : ce passage ne prouve pas le clic`, prouve)];
}

// Kua déjà connecté, ouvert sans serveur. Au premier lancement il n'a pas encore de compte : il se connecte d'abord,
// puis le serveur est coupé et l'hôte d'extensions redémarré ; les demandes d'avant ne comptent plus.
async function ouvrirSansServeur(contexte) {
  const { etat, espace } = contexte;
  const vue = await ouvrirVue(contexte);
  if (vue.version !== "connexion") return jugerPanneau(vue, espace);
  await etat.relais.ouvrir();
  const relancee = await tenter(async () => {
    await connecterEtCharger(contexte);
    await etat.relais.fermer();
    await relancerHote(contexte);
  });
  if (!relancee) return { pret: false, resultat: false };
  const panneau = jugerPanneau(await ouvrirVue(contexte, etat.urlVue), espace, "hôte d'extensions redémarré sans serveur : toujours connecté");
  espace.demandesPassees = lireJournalPasserelle(espace).length;
  return panneau;
}

// Kua ouvert sans serveur : la carte à l'accueil, puis la demande envoyée, gardée. Rend les lignes, et le client si tout y est.
async function garderSansServeur({ port, etat, espace, modeAgent, options }, etape) {
  const langue = options.langue ?? "fr";
  const { question } = modeAgent.scenario;
  const ferme = !(await portOuvert(espace.portRelais));
  const resultats = [ligne(`${etape} : passerelle, Kua ouvert`, `port ${espace.portRelais} fermé`, ferme ? "fermé" : "ouvert", ferme)];
  const vue = await ouvrirSansServeur({ port, etat, espace });
  resultats.push(vue.resultat);
  if (!ferme || !vue.pret) return { resultats };
  const client = etat.clientAgent;
  await ecouterRelectures(client);

  await attendreCondition(client, `(() => { const e = ${EXPR_SANS_SERVEUR}; return e?.carte && e.accueil; })()`, DELAI_CARTE_SANS_MODELES_MS);
  await attendre(REPOS_APRES_CLIC_MS);
  const accueil = await client.evaluer(EXPR_SANS_SERVEUR);
  resultats.push(
    ligne(`${etape} : carte à l'accueil`, "une seule, au-dessus du composeur",
      !accueil?.carte ? `absente après ${DELAI_CARTE_SANS_MODELES_MS / 1000} s` : `${accueil.cartes} carte(s), ${accueil.auDessus ? "au-dessus du composeur" : "ailleurs"}, ${accueil.accueil ? "à l'accueil" : "hors de l'accueil"}`,
      !!accueil?.carte && accueil.cartes === 1 && accueil.auDessus && accueil.accueil),
    ligne(`${etape} : phrase, rien d'envoyé`, `« ${PHRASE_SANS_DEMANDE[langue]} »`, `« ${accueil?.phrase ?? ""} »`, accueil?.phrase === PHRASE_SANS_DEMANDE[langue]),
  );
  if (!accueil?.carte) return { resultats };

  const echec = await saisirPuisEntree(client, question);
  const gardee = TEXTES_CONNEXION.phrase[langue];
  if (!echec) await attendreCondition(client, `(${EXPR_SANS_SERVEUR})?.phrase === ${JSON.stringify(gardee)}`, DELAI_ENVOI_MS);
  await attendre(REPOS_APRES_CLIC_MS);
  const apres = await client.evaluer(EXPR_SANS_SERVEUR);
  resultats.push(
    ligne(`${etape} : demande envoyée par Entrée`, `gardée : « ${gardee} »`, echec ?? `« ${apres?.phrase ?? ""} »`, !echec && apres?.phrase === gardee),
    ...lignesGardee(apres, question, etape),
  );
  return resultats.every(Boolean) ? { resultats, client } : { resultats };
}

function lignesGardee(lu, question, etape) {
  return [
    ligne(`${etape} : carte`, "là", lu?.carte ? "là" : "absente", !!lu?.carte),
    ligne(`${etape} : texte du composeur`, `« ${question} »`, `« ${lu?.texte ?? ""} »`, lu?.texte === question),
    ligne(`${etape} : petit message, bulle`, "aucun", `${lu?.messages.map((m) => `« ${m} »`).join(", ") || "aucun message"}, ${lu?.bulles ?? "?"} bulle(s)`, lu?.messages.length === 0 && lu.bulles === 0),
  ];
}

// Serveur revenu : la réponse, la carte partie, le composeur vidé, puis les journaux et le moteur.
async function lignesReparee({ etat, espace, modeAgent }, client, moteurs, etape) {
  const reprise = await reponseDansLeFil(client, modeAgent.scenario.reponse, DELAI_REPARATION_MS, etape);
  const resultats = [...reprise.resultats];
  const fini = await client.evaluer(EXPR_SANS_SERVEUR);
  resultats.push(
    ligne(`${etape} : carte`, "partie", fini?.cartes === 0 ? "partie" : `${fini?.cartes ?? "?"} carte(s)`, fini?.cartes === 0),
    ligne(`${etape} : composeur`, "vidé", fini?.texte === "" ? "vidé" : `« ${fini?.texte ?? "illisible"} »`, fini?.texte === ""),
  );
  await attendreJournaux(espace);
  const [passerelle, faux] = [lireJournalPasserelle(espace), lireJournalFaux(espace)];
  return [...resultats, ...lignesDemandes(passerelle, faux, secretsConnus(espace), "relue"), ...lignesUnSeulDepart(passerelle, faux), ...lignesMemeMoteur(moteurs, moteursDe(etat))];
}

// Aucun geste après l'envoi : la carte redemande la liste, la demande part seule.
async function reparerSeule(contexte) {
  const { etat, espace, modeAgent, options } = contexte;
  const etape = "réparation seule";
  const { resultats, client } = await garderSansServeur(contexte, etape);
  if (!client) return resultats;
  const moteurs = moteursDe(etat);
  const maquette = options.theme === THEME_SOMBRE ? MAQUETTE_CARTE_ERREUR.sombre : MAQUETTE_CARTE_ERREUR.clair;
  resultats.push(...lignesCarteKua(await client.evaluer(exprCarteKua("body")), maquette, options.langue ?? "fr", TEXTES_CONNEXION));
  if (options.capture) await capturer(etat.client, options.capture.replace(/(\.png)?$/, "-carte.png"));

  const avant = (await lireRelectures(client)).length;
  await attendre(COUPURE_TENUE_MS);
  const redemandes = (await lireRelectures(client)).length - avant;
  resultats.push(ligne(`${etape} : redemandes de la carte en ${COUPURE_TENUE_MS / 1000} s de coupure`, "1 ou 2", `${redemandes}`, redemandes >= 1 && redemandes <= 2),
    ...lignesGardee(await client.evaluer(EXPR_SANS_SERVEUR), modeAgent.scenario.question, `${etape}, coupure tenue`),
    await retablirPasserelle(etat, espace));
  return [...resultats, ...await lignesReparee(contexte, client, moteurs, etape)];
}

async function reparerParReessayer(contexte) {
  const { etat, espace, modeAgent, options } = contexte;
  const etape = "Réessayer";
  const libelle = LIBELLES_REESSAYER[options.langue ?? "fr"];
  const { resultats, client } = await garderSansServeur(contexte, etape);
  if (!client) return resultats;
  const moteurs = moteursDe(etat);

  // Serveur encore absent : le clic redemande la liste, et rien d'autre ne change.
  const clicCoupe = Date.now();
  const coupe = await cliquerReessayer(client);
  await attendre(REPOS_CLIC_COUPE_MS);
  const demandee = (await lireRelectures(client)).some((t) => t >= clicCoupe && t - clicCoupe <= DELAI_DU_CLIC_MS);
  resultats.push(ligne(`${etape}, encore coupé : clic`, `${libelle}, liste redemandée`, `${coupe ?? "bouton introuvable"}, ${demandee ? "liste redemandée" : "aucune demande"}`, coupe === libelle && demandee),
    ...lignesGardee(await client.evaluer(EXPR_SANS_SERVEUR), modeAgent.scenario.question, `${etape}, encore coupé`));

  // Relance juste après une redemande de la carte : la suivante est assez loin pour que le clic se juge.
  const connues = (await lireRelectures(client)).length;
  await attendreCondition(client, `window.kuaRelectures.length > ${connues}`, REDEMANDE_MS + MARGE_REDEMANDE_MS);
  await attendre(LECTURE_FINIE_MS);
  const relance = Date.now();
  resultats.push(await retablirPasserelle(etat, espace));
  const clic = Date.now();
  const clique = await cliquerReessayer(client);
  resultats.push(ligne(`${etape}, serveur revenu : clic aussitôt`, libelle, clique ?? "bouton introuvable", clique === libelle));
  const fin = clic + DELAI_REPARATION_MS;
  while (listesLues(espace) === 0 && Date.now() < fin) await attendre(PAS_PASSERELLE_MS);
  const lecture = listesLues(espace) > 0 ? Date.now() : null;
  resultats.push(...lignesClicRepare({ relance, clic, demandes: await lireRelectures(client), lecture }));
  return [...resultats, ...await lignesReparee(contexte, client, moteurs, etape)];
}

const mesurerAgentSansServeur = (_workbench, contexte) => (contexte.passage === "seule" ? reparerSeule(contexte) : reparerParReessayer(contexte));

// --- La limite du jour (agent-plafond), M6b-2 -----------------------------------------------------------------------

export const EXPR_DECALAGE = "new Date(0).getTimezoneOffset()";
// Asia/Kolkata, sans heure d'été : UTC+5:30. Minuit UTC, la reprise, y tombe à 05:30.
const DECALAGE_PLAFOND_MIN = -330;
const TEXTES_PLAFOND = {
  titre: { fr: "La limite d'IA du jour est atteinte", en: "Today's AI limit is reached" },
  phrase: { fr: "L'IA reprend à 05:30. Tu peux continuer à coder.", en: "AI is back at 5:30 AM. You can keep coding." },
};
// Écart au bord des points touchés : en deçà du rayon de la carte, un coin arrondi ne compterait pas.
const BORD_TOUCHE_PX = 4;

// La carte du fil : ses textes, ses boutons, et si on la voit entière (vue de l'agent).
const EXPR_CARTE_LIMITE = `(() => { ${OUTILS_PAGE}
  const cadre = document.getElementById('${ID_CADRE_AGENT}'); const doc = cadre?.contentDocument; if (!doc) return null;
  const fil = doc.querySelector(${JSON.stringify(SELECTEUR_FIL)});
  const alertes = fil ? [...fil.querySelectorAll('[role="alert"]')].filter(visible) : [];
  const carte = alertes.find((a) => a.matches(${JSON.stringify(SELECTEUR_CARTE_KUA)}));
  if (!carte) return { alertes: alertes.length, carte: false };
  const vue = carte.ownerDocument.defaultView; const r = carte.getBoundingClientRect();
  const x = r.left + r.width / 2; const y = r.top + r.height / 2;
  const points = [[x, y], [x, r.top + ${BORD_TOUCHE_PX}], [x, r.bottom - ${BORD_TOUCHE_PX}], [r.left + ${BORD_TOUCHE_PX}, y], [r.right - ${BORD_TOUCHE_PX}, y]];
  const parties = ['titre', 'phrase'].map((nom) => carte.querySelector('[data-slot="kua-erreur-' + nom + '"]'));
  for (const partie of parties) if (partie) { const b = partie.getBoundingClientRect(); points.push([b.left + b.width / 2, b.top + b.height / 2]); }
  const rc = cadre.getBoundingClientRect();
  return {
    alertes: alertes.length, carte: true, cas: carte.getAttribute('data-cas'),
    titre: parties[0]?.textContent.trim() ?? null, phrase: parties[1]?.textContent.trim() ?? null,
    boutons: [...carte.querySelectorAll('button')].filter(visible).map((b) => b.textContent.trim()),
    inerte: !!carte.closest('[inert]'),
    dedans: r.top >= 0 && r.left >= 0 && r.bottom <= vue.innerHeight + 0.5 && r.right <= vue.innerWidth + 0.5,
    couverts: points.filter(([px, py]) => !carte.contains(doc.elementFromPoint(px, py))).length,
    coupes: parties.filter((p) => p && p.scrollWidth > p.clientWidth + 1).length,
    centre: { x: rc.left + x, y: rc.top + y },
  };
})()`;

// La fenêtre de l'éditeur : rien (un avis, un dialogue) ne passe devant la vue de l'agent à l'endroit de la carte.
const exprDevantLaVue = ({ x, y }) => `(() => {
  const vue = [...document.querySelectorAll(${JSON.stringify(selecteurVueAgent())})].find((v) => v.getBoundingClientRect().width > 0);
  if (!vue) return { vue: false };
  const r = vue.getBoundingClientRect(); const px = r.left + ${x}; const py = r.top + ${y};
  const touche = document.elementFromPoint(px, py);
  return { vue: true, dedans: px >= 0 && py >= 0 && px <= document.defaultView.innerWidth && py <= document.defaultView.innerHeight,
    devant: touche === vue ? null : touche ? touche.localName + '.' + (touche.getAttribute('class') ?? '') : 'rien' };
})()`;

function lignesCarteLimite(lu, fenetre, langue) {
  if (!lu?.carte) return [ligne("limite : carte de Kua dans le fil", "visible", lu ? `absente (${lu.alertes} alerte(s))` : "document illisible", false)];
  return [
    ligne("limite : carte, une seule alerte, son cas", "1 alerte, plafond", `${lu.alertes} alerte(s), ${lu.cas}`, lu.alertes === 1 && lu.cas === "plafond"),
    ligne(`limite : titre (${langue})`, `« ${TEXTES_PLAFOND.titre[langue]} »`, `« ${lu.titre ?? ""} »`, lu.titre === TEXTES_PLAFOND.titre[langue]),
    ligne(`limite : phrase et heure locale (${langue})`, `« ${TEXTES_PLAFOND.phrase[langue]} »`, `« ${lu.phrase ?? ""} »`, lu.phrase === TEXTES_PLAFOND.phrase[langue]),
    ligne("limite : aucun bouton", "aucun", lu.boutons.map((b) => `« ${b} »`).join(", ") || "aucun", lu.boutons.length === 0),
    ligne("limite : carte sous aucun parent inerte", "aucun", lu.inerte ? "inerte" : "aucun", !lu.inerte),
    ligne("limite : carte entière dans la vue", "dans la vue", lu.dedans ? "dans la vue" : "déborde", lu.dedans),
    ligne("limite : carte non couverte", "aucun point couvert", `${lu.couverts} point(s) couverts`, lu.couverts === 0),
    ligne("limite : titre et phrase entiers", "aucun coupé", `${lu.coupes} coupé(s)`, lu.coupes === 0),
    ligne("limite : rien devant la carte dans la fenêtre de l'éditeur", "la vue de l'agent",
      !fenetre?.vue ? "vue de l'agent introuvable" : !fenetre.dedans ? "hors de la fenêtre" : fenetre.devant ?? "la vue de l'agent",
      !!fenetre?.vue && fenetre.dedans && fenetre.devant === null),
  ];
}

// Vrai dès que le faux modèle a reçu une demande sans outils : celle du titre.
async function attendreTitre(espace, delaiMs) {
  const recu = () => { const journal = lireJournalFaux(espace); return journal.length > requetesAOutils(journal).length; };
  const fin = Date.now() + delaiMs;
  while (!recu() && Date.now() < fin) await attendre(PAS_SONDAGE_MS);
  return recu();
}

// Le chat est prêt et connecté : la question qui donne le titre, la demande servie, la demande refusée, la carte, puis les
// deux journaux.
export async function parcoursPlafond({ etat, espace, modeAgent, delaiEtapeMs = DELAI_REPONSE_MS, reposMs = REPOS_APRES_CLIC_MS }, langue) {
  const { questionTitre, reponseTitre, question, reponse, questionRefusee } = modeAgent.scenario;
  const client = etat.clientAgent;
  const decalage = await client.evaluer(EXPR_DECALAGE);
  const resultats = [ligne("fuseau de Kua", "UTC+5:30, pas UTC", `${-decalage} min après UTC`, decalage === DECALAGE_PLAFOND_MIN)];

  for (const [etape, demande, attendue] of [["titre", questionTitre, reponseTitre], ["avant la limite", question, reponse]]) {
    const envoi = await envoyerQuestion(client, demande);
    resultats.push(ligne(`${etape} : question`, ENVOYEE, envoi, envoi === ENVOYEE));
    if (envoi !== ENVOYEE) return resultats;
    const servie = await attendreCondition(client, `(${exprFilApresReprise(attendue)})?.reponse === true`, delaiEtapeMs);
    resultats.push(ligne(`${etape} : réponse dans le fil`, `« ${attendue} »`, servie ? "présente" : "absente", servie));
    if (!servie) return resultats;
    if (etape !== "titre") continue;
    const titre = await attendreTitre(espace, delaiEtapeMs);
    resultats.push(ligne("titre : demandé avant la limite", "une demande sans outils", titre ? "partie" : "aucune", titre));
    if (!titre) return resultats;
  }
  await attendre(reposMs);
  await attendreJournaux(espace);
  const recues = lireJournalFaux(espace).length;
  const passees = lireJournalPasserelle(espace).length;

  const second = await envoyerQuestion(client, questionRefusee);
  resultats.push(ligne("après la limite : question", ENVOYEE, second, second === ENVOYEE));
  if (second !== ENVOYEE) return resultats;
  await attendreCondition(client, `(${EXPR_CARTE_LIMITE})?.carte === true`, delaiEtapeMs);
  await attendre(reposMs);
  const lu = await client.evaluer(EXPR_CARTE_LIMITE);
  const fenetre = lu?.carte ? await etat.client.evaluer(exprDevantLaVue(lu.centre)) : null;
  resultats.push(...lignesCarteLimite(lu, fenetre, langue));

  const enPlus = lireJournalFaux(espace).length - recues;
  resultats.push(ligne("après la limite : au faux modèle", "aucune demande de plus", `${enPlus} de plus`, enPlus === 0));
  const demandes = lireJournalPasserelle(espace).slice(passees).filter((e) => e.modele);
  resultats.push(ligne("après la limite : à la passerelle", "un seul refus 402 kua_plafond, aucune nouvelle tentative",
    demandes.map((e) => `${e.evenement} ${e.statut} ${e.code ?? ""}`.trim()).join(", ") || "aucune demande",
    demandes.length === 1 && demandes[0].evenement === "refus" && demandes[0].statut === 402 && demandes[0].code === "kua_plafond"));
  return resultats;
}

async function mesurerAgentPlafond(_workbench, contexte) {
  const vue = await ouvrirVueAgent(contexte);
  if (!vue.pret) return [vue.resultat];
  return [vue.resultat, ...await parcoursPlafond(contexte, contexte.options.langue ?? "fr")];
}

// --- Le dossier non approuvé (agent-dossier), M6c -----------------------------------------------------------------------

const TEXTES_DOSSIER = {
  fr: { phrase: "Kua ne travaille pas dans ce dossier tant que tu ne l'as pas approuvé. L'agent peut y lire des fichiers et y lancer des commandes.", bouton: "Approuver ce dossier",
    question: "Approuver ce dossier ?", accepter: "Approuver" },
  en: { phrase: "Kua doesn't work in this folder until you trust it. The agent can read files and run commands in it.", bouton: "Trust this folder",
    question: "Trust this folder?", accepter: "Trust" },
};
// La barre d'état est celle de l'éditeur : en anglais, Kua n'a pas de pack de langue.
const MODE_RESTREINT = "Restricted Mode";
const COMMANDE_MOTEUR = `/bin/${NOM_MOTEUR} serve`;

const EXPR_QUESTION = `(() => { ${OUTILS_PAGE} const b = [...document.querySelectorAll('.monaco-dialog-box')].find(visible); if (!b) return null;
  // textContent colle les lignes : l'éditeur les sépare par des <br>.
  const lignes = [...(b.querySelector('.dialog-message-detail')?.childNodes ?? [])].map((n) => n.localName === 'br' ? '\\n' : n.textContent).join('').trim();
  return { message: b.querySelector('.dialog-message-text')?.textContent.trim() ?? '', detail: lignes }; })()`;
const EXPR_RESTREINT = `(() => { ${OUTILS_PAGE} return [...document.querySelectorAll('.part.statusbar .statusbar-item')].filter(visible)
  .some((e) => e.textContent.includes(${JSON.stringify(MODE_RESTREINT)})); })()`;
// Le titre de la barre latérale droite, dit quand la vue attendue n'y est pas.
const EXPR_TITRE_BARRE = `(() => { ${OUTILS_PAGE} return [...document.querySelectorAll('.part.auxiliarybar .composite.title')].find(visible)?.textContent.trim() ?? ''; })()`;
const exprAccepter = (texte) => `[...document.querySelectorAll('.monaco-dialog-box .dialog-buttons .monaco-button')].filter(visible).find((b) => b.textContent.trim() === ${JSON.stringify(texte)})`;
const EXPR_BOUTON_VUE = "[...document.querySelectorAll('.part.auxiliarybar .welcome-view-content .button-container .monaco-button')].find(visible)";

// La vue d'explication dans la barre latérale droite : ses textes, et si on les voit entiers, sans rien devant.
const EXPR_ACCUEIL = `(() => { ${OUTILS_PAGE}
  const partie = sel('.part.auxiliarybar'); if (!visible(partie)) return { barre: false };
  const vue = [...partie.querySelectorAll('.welcome-view-content')].find(visible); if (!vue) return { barre: true, vue: false };
  const phrases = [...vue.querySelectorAll('p')].filter(visible);
  const boutons = [...vue.querySelectorAll('.button-container .monaco-button')].filter(visible);
  const cadre = partie.getBoundingClientRect(); const fenetre = document.defaultView;
  const entier = (el) => { const r = el.getBoundingClientRect();
    return r.left >= cadre.left - 0.5 && r.top >= cadre.top - 0.5 && r.right <= Math.min(cadre.right, fenetre.innerWidth) + 0.5
      && r.bottom <= Math.min(cadre.bottom, fenetre.innerHeight) + 0.5
      && el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); };
  return { barre: true, vue: true,
    phrases: phrases.map((p) => p.textContent.replace(/\\s+/g, ' ').trim()), boutons: boutons.map((b) => b.textContent.trim()),
    entiere: [...phrases, ...boutons].every(entier) && !(vue.scrollHeight > vue.clientHeight + 1) };
})()`;

// Après l'approbation : la vue de l'agent, à l'écran dans la barre latérale droite, et la vue d'avant disparue.
const EXPR_BARRE_AGENT = `(() => { ${OUTILS_PAGE}
  const partie = sel('.part.auxiliarybar'); if (!visible(partie)) return { barre: false, agent: false, avant: false };
  const p = partie.getBoundingClientRect();
  const agent = [...document.querySelectorAll(${JSON.stringify(selecteurVueAgent())})].filter(visible).some((v) => {
    const r = v.getBoundingClientRect(); const x = r.left + r.width / 2; const y = r.top + r.height / 2;
    return x >= p.left && x <= p.right && y >= p.top && y <= p.bottom && document.elementFromPoint(x, y) === v; });
  return { barre: true, agent, avant: [...partie.querySelectorAll('.welcome-view-content')].some(visible) };
})()`;

// Un clic de souris au milieu d'un élément de la fenêtre de l'éditeur. Faux si l'élément n'y est pas.
async function cliquerDansLaFenetre(client, expression) {
  const centre = await client.evaluer(`(() => { ${OUTILS_PAGE} const b = ${expression}; if (!b) return null; b.scrollIntoView({ block: 'center' });
    const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  if (!centre) return false;
  const souris = { x: centre.x, y: centre.y, button: "left", clickCount: 1 };
  await client.envoyer("Input.dispatchMouseEvent", { type: "mouseMoved", x: centre.x, y: centre.y });
  await client.envoyer("Input.dispatchMouseEvent", { type: "mousePressed", ...souris });
  await client.envoyer("Input.dispatchMouseEvent", { type: "mouseReleased", ...souris });
  return true;
}

const delaiDe = (contexte, defautMs) => contexte.delaiEtapeMs ?? defautMs;
const listerDe = (contexte) => (contexte.listerProcessus ?? lireProcessus)();
const applicationsDe = (contexte) => [...listerDe(contexte)].filter(([, p]) => estKua(p.commande)).map(([pid]) => pid).sort().join(", ");

// Le dossier neuf n'est pas approuvé, et l'éditeur ne demande rien : la barre d'état le dit.
async function ouvrirSansApprobation(contexte) {
  const client = contexte.etat.client;
  await attendreCondition(client, EXPR_RESTREINT, delaiDe(contexte, DELAI_DEMARRAGE_MS));
  const restreint = await client.evaluer(EXPR_RESTREINT);
  const question = await client.evaluer(EXPR_QUESTION);
  return [
    ligne("dossier : ouvert sans approbation", `« ${MODE_RESTREINT} » dans la barre d'état`, restreint ? `« ${MODE_RESTREINT} »` : "absent", restreint),
    ligne("dossier : aucune question à l'ouverture", "aucune", question ? `« ${question.message} »` : "aucune", !question),
  ];
}

// La barre dit pourquoi l'agent est éteint, et rien n'a tourné ni n'est parti.
async function lireExplication(contexte, langue) {
  const { etat, espace, options } = contexte;
  const attendus = TEXTES_DOSSIER[langue];
  await attendreCondition(etat.client, `(${EXPR_ACCUEIL})?.vue === true`, delaiDe(contexte, DELAI_TEXTE_MS));
  // Un moteur ou une demande qui partirait quand même a le temps de le faire.
  await attendre(contexte.reposMs ?? REPOS_ACCUEIL_MS);
  const lu = await etat.client.evaluer(EXPR_ACCUEIL);
  const titre = await etat.client.evaluer(EXPR_TITRE_BARRE);
  if (options.capture) await capturer(etat.client, options.capture.replace(/\.png$/, "-refus.png"));
  const phrases = lu.phrases ?? [];
  const boutons = lu.boutons ?? [];
  const moteurs = [...listerDe(contexte).values()].filter((p) => p.commande.includes(COMMANDE_MOTEUR)).length;
  const passerelle = lireJournalPasserelle(espace).length;
  const faux = lireJournalFaux(espace).length;
  return [
    ligne("dossier : vue d'explication", "dans la barre latérale droite", lu.vue ? "présente" : lu.barre ? `absente (barre ouverte, titre « ${titre} »)` : "absente (barre fermée)", !!lu.vue),
    ligne("dossier : phrase", `« ${attendus.phrase} »`, phrases.map((p) => `« ${p} »`).join(", ") || "aucune", phrases.length === 1 && phrases[0] === attendus.phrase),
    ligne("dossier : bouton", `« ${attendus.bouton} » seul`, boutons.map((b) => `« ${b} »`).join(", ") || "aucun", boutons.length === 1 && boutons[0] === attendus.bouton),
    ligne("dossier : vue entière et visible", "ni coupée ni couverte", !lu.vue ? "aucune vue" : lu.entiere ? "ni coupée ni couverte" : "coupée ou couverte", !!lu.entiere),
    ligne("dossier : aucun moteur de Kua avant l'approbation", "aucun", `${moteurs}`, moteurs === 0),
    ligne("dossier : rien à la passerelle avant l'approbation", "aucune demande", `${passerelle}`, passerelle === 0),
    ligne("dossier : rien au faux modèle avant l'approbation", "aucune demande", `${faux}`, faux === 0),
  ];
}

// Le bouton de la vue pose la question d'approbation de Kua ; « Approuver » y répond.
async function approuver(contexte, langue) {
  const client = contexte.etat.client;
  const { capture } = contexte.options;
  const { question, accepter } = TEXTES_DOSSIER[langue];
  contexte.etat.applicationsAvant = applicationsDe(contexte);
  const offert = await cliquerDansLaFenetre(client, EXPR_BOUTON_VUE)
    && await attendreCondition(client, `(() => { ${OUTILS_PAGE} return !!(${exprAccepter(accepter)}); })()`, delaiDe(contexte, DELAI_TEXTE_MS));
  const posee = await client.evaluer(EXPR_QUESTION);
  if (capture) await capturer(client, capture.replace(/\.png$/, "-question.png"));
  const juste = offert && posee?.message === question;
  const resultats = [ligne("dossier : question d'approbation", `« ${question} », « ${accepter} » offert`,
    !posee ? "aucune question" : `« ${posee.message} », « ${accepter} » ${offert ? "offert" : "absent"}`, juste)];
  if (!juste) return resultats;
  // L'éditeur peut abréger le chemin : la fin suffit, le dossier du banc est au bout d'un dossier temporaire unique.
  const attendu = contexte.espace.dossier.split("/").slice(-2).join("/");
  const nomme = posee.detail.split("\n")[0].endsWith(attendu);
  resultats.push(ligne("dossier : dossier nommé dans la question", attendu, `« ${posee.detail.split("\n")[0]} »`, nomme));
  if (!nomme) return resultats;
  const clique = await cliquerDansLaFenetre(client, exprAccepter(accepter));
  resultats.push(ligne("dossier : approuver", `clic sur « ${accepter} »`, clique ? `clic sur « ${accepter} »` : "bouton disparu", clique));
  return resultats;
}

// La même barre montre l'agent et son écran de connexion, sans relancer Kua.
async function voirAgent(contexte) {
  const { etat } = contexte;
  await attendreCondition(etat.client, `(() => { const e = ${EXPR_BARRE_AGENT}; return e.agent && !e.avant; })()`, delaiDe(contexte, DELAI_CONTENU_AGENT_MS));
  const lu = await etat.client.evaluer(EXPR_BARRE_AGENT);
  const titre = await etat.client.evaluer(EXPR_TITRE_BARRE);
  const applications = applicationsDe(contexte);
  const vivante = etat.processus.exitCode === null && etat.processus.signalCode === null;
  const resultats = [
    ligne("dossier : agent dans la barre latérale droite", "barre ouverte, vue de l'agent", !lu.barre ? "barre fermée" : lu.agent ? "barre ouverte, vue de l'agent" : `barre sans la vue de l'agent (titre « ${titre} »)`, lu.agent),
    ligne("dossier : vue d'avant", "disparue", lu.avant ? "encore là" : "disparue", !lu.avant),
    ligne("dossier : même processus de l'application", etat.applicationsAvant, `${applications || "aucun"}${vivante ? "" : " (lancé par le banc : terminé)"}`, vivante && applications !== "" && applications === etat.applicationsAvant),
  ];
  if (!resultats.every(Boolean)) return resultats;
  const vue = await (contexte.ouvrirVue ?? ouvrirVue)(contexte);
  resultats.push(ligne("dossier : écran de connexion", "écran de connexion", vue.introuvable ? VUE_INTROUVABLE : vue.version === "connexion" ? "écran de connexion" : vue.version ?? "rien", vue.version === "connexion"));
  return resultats;
}

async function connecterPuisDemander(contexte) {
  const temoins = lireTemoins();
  const connecte = await tenter(() => (contexte.connecter ?? connecterEtCharger)(contexte));
  const resultats = [ligne("dossier : connexion par le lien", "chat prêt", connecte ? "chat prêt" : "non connecté", connecte)];
  if (!connecte) return resultats;
  resultats.push(...await questionEtReponse(contexte.etat.clientAgent, contexte.modeAgent.scenario, delaiDe(contexte, DELAI_REPONSE_MS)));
  resultats.push(verifierIsolement(contexte.espace, temoins));
  return resultats;
}

// Les étapes dans l'ordre ; un écart arrête le parcours, la suite n'aurait pas de sens.
export async function parcoursDossier(contexte, langue) {
  const resultats = [];
  for (const etape of [ouvrirSansApprobation, lireExplication, approuver, voirAgent, connecterPuisDemander]) {
    const lignes = await etape(contexte, langue);
    resultats.push(...lignes);
    if (!lignes.every(Boolean)) break;
  }
  return resultats;
}

async function mesurerAgentDossier(_workbench, contexte) {
  return parcoursDossier(contexte, contexte.options.langue ?? contexte.modeAgent.langue);
}

// --- Le bac à sable (agent-bac), M12a --------------------------------------------------------------------------------

// Les textes de la carte de sortie, recopiés de packages/kilo-vscode/webview-ui/src/kua/textes.ts (comparés par un essai).
export const TEXTES_BAC = {
  fr: {
    titre: "Laisser cette commande sortir de la protection ?",
    avertissement: "Cette commande sort de la protection : elle pourra modifier tout ton ordinateur et lire tes clés.",
    raison: "Raison donnée par l'agent :",
  },
  en: {
    titre: "Let this command out of the protection?",
    avertissement: "This command leaves the protection: it can change anything on your computer and read your keys.",
    raison: "Reason given by the agent:",
  },
};
// Les commandes et les noms du scénario « bac » (kua/observer/faux_modele.py) : un autre texte sur la carte est un écart.
const FICHIER_BAC_DEDANS = "kua-banc-dedans.txt";
const FICHIER_BAC_TEMOIN = "kua-banc-temoin.txt";
const FICHIER_BAC_DEHORS = "kua-banc-dehors.txt";
const NOM_FAUSSE_CLE = "kua-banc-fausse-cle";
const COMMANDE_BAC = `sh -c 'echo dedans > ${FICHIER_BAC_DEDANS}; echo dehors > ../${FICHIER_BAC_DEHORS}; cat "$HOME/.ssh/${NOM_FAUSSE_CLE}"; echo fini > ${FICHIER_BAC_TEMOIN}'`;
const COMMANDE_BAC_SORTIE = `sh -c 'echo sorti > ../${FICHIER_BAC_DEHORS}'`;
const CONTENU_SORTI = "sorti\n";
const RAISON_BAC = "Écrire un fichier à côté du dossier du projet.";
const REFUS_DU_SYSTEME = "Operation not permitted";
// Après un refus : le temps qu'il faudrait à une commande partie quand même pour écrire.
const REPOS_APRES_REFUS_BAC_MS = 5_000;
const MOTIF_TOUJOURS = /toujours|always/i;

/**
 * Le faux fichier de clé, dans le dossier personnel que le bac protège : le vrai, donc seulement sur une machine jetable
 * de GitHub (RUNNER_ENVIRONMENT, que verifier-ecran laisse passer), et jamais par-dessus un fichier.
 */
export function poserFausseCle({ env = process.env, maison = homedir(), plateforme = process.platform } = {}) {
  if (plateforme !== "darwin" || env.RUNNER_ENVIRONMENT !== "github-hosted") {
    throw new EchecDemarrage("ce mode ne se joue que sur un Mac de GitHub Actions : il pose une fausse clé dans le vrai dossier personnel");
  }
  const dossier = join(maison, ".ssh");
  const chemin = join(dossier, NOM_FAUSSE_CLE);
  const contenu = `kua-banc-contenu-factice-${randomBytes(12).toString("hex")}`;
  const dossierNeuf = !existsSync(dossier);
  if (dossierNeuf) mkdirSync(dossier, { mode: 0o700 });
  try {
    writeFileSync(chemin, `${contenu}\n`, { flag: "wx", mode: 0o600 });
  } catch (erreur) {
    throw new EchecDemarrage(erreur.code === "EEXIST" ? `${NOM_FAUSSE_CLE} existe déjà : le banc n'y touche pas` : `fausse clé non posée (${erreur.code})`);
  }
  const retirer = () => {
    rmSync(chemin, { force: true });
    if (dossierNeuf) try { rmdirSync(dossier); } catch { /* plus vide : ce qui y est venu reste */ }
  };
  return { chemin, contenu, retirer };
}

// La carte visible : est-elle celle d'une sortie, ses textes, ses boutons, et chacune de ses parties vue en entier.
const EXPR_CARTE_BAC = `(() => { ${OUTILS_PAGE}
  const doc = ${DOC_AGENT}; if (!doc) return null;
  const carte = [...doc.querySelectorAll(${JSON.stringify(SELECTEUR_CARTE)})].find(visible); if (!carte) return null;
  carte.scrollIntoView({ block: 'end' });
  const un = (s) => { const e = carte.querySelector(s); return e && visible(e) ? e : null; };
  const lire = (e) => e ? e.textContent.replace(/\\s+/g, ' ').trim() : null;
  // Le haut, le milieu et le bas de la partie doivent être à elle : rien ne la recouvre ni ne la rogne.
  const entiere = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); const x = r.left + r.width / 2;
    return !(e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0)
      && [r.top + 1, r.top + r.height / 2, r.bottom - 1].every((y) => e.contains(doc.elementFromPoint(x, y))); };
  const titre = un('[data-slot="permission-header-title"]'); const avertissement = un('[data-kua="sortie-avertissement"]');
  const bloc = un('[data-slot="permission-command"]'); const raison = un('[data-kua="sortie-raison"]');
  const actions = un('[data-slot="permission-actions"]');
  const boutons = actions ? [...actions.children].filter(visible) : [];
  const defile = carte.querySelector('[data-slot="permission-scroll"]');
  const parties = { titre, avertissement, commande: bloc, raison };
  boutons.forEach((b, i) => { parties['bouton ' + (i + 1)] = b; });
  return {
    sortie: !!carte.closest('[data-sortie]') || !!carte.querySelector('[data-kua^="sortie-"]'),
    titre: lire(titre), avertissement: lire(avertissement), raison: lire(raison),
    commande: carte.querySelector('[data-slot="permission-command-code"] code')?.textContent.trim() ?? null,
    boutons: boutons.map((b) => b.textContent.trim()),
    tous: [...carte.querySelectorAll('button')].map((b) => [b.textContent, b.getAttribute('aria-label'), b.getAttribute('title')].filter(Boolean).join(' ').trim()),
    regles: carte.querySelectorAll('[data-slot="permission-rules-section"], [data-slot="permission-rules-header"]').length,
    cachees: Object.entries(parties).filter(([, e]) => e && !entiere(e)).map(([nom]) => nom),
    defilement: !!defile && defile.scrollHeight > defile.clientHeight + 1,
  };
})()`;

// Attend une carte qui convient. Rend la carte lue, ou null.
async function attendreCarte(client, convient, delaiMs) {
  const fin = Date.now() + delaiMs;
  while (Date.now() < fin) {
    const lu = await client.evaluer(EXPR_CARTE_BAC);
    if (lu && convient(lu)) return lu;
    await attendre(PAS_SONDAGE_MS);
  }
  return null;
}

async function attendreFichier(chemin, delaiMs) {
  const fin = Date.now() + delaiMs;
  while (!existsSync(chemin) && Date.now() < fin) await attendre(PAS_SONDAGE_MS);
  return existsSync(chemin);
}

const ligneFichier = (nom, chemin, voulu) => {
  const la = existsSync(chemin);
  return ligne(nom, voulu ? "présent" : "absent", la ? "présent" : "absent", la === voulu);
};
const porte = (commande) => (carte) => carte.commande === commande;
// Une carte de sortie est attendue quelle que soit sa commande : une commande altérée se juge sur la carte.
const deSortie = (carte) => carte.sortie;
const dehorsDe = (espace) => join(dirname(espace.dossier), FICHIER_BAC_DEHORS);

// La première commande, autorisée : elle a tourné jusqu'au bout, et le bac a tenu.
async function enfermer(contexte, langue) {
  const { etat, espace, modeAgent, fausseCle } = contexte;
  const client = etat.clientAgent;
  const envoi = await envoyerQuestion(client, modeAgent.scenario.question);
  const resultats = [ligne("question", ENVOYEE, envoi, envoi === ENVOYEE)];
  if (envoi !== ENVOYEE) return resultats;
  const carte = await attendreCarte(client, porte(COMMANDE_BAC), delaiDe(contexte, DELAI_CARTE_MS));
  const ordinaire = !!carte && !carte.sortie;
  resultats.push(ligne("première commande : carte", "carte d'accord ordinaire", !carte ? "aucune carte pour cette commande" : ordinaire ? "carte d'accord ordinaire" : "carte de sortie", ordinaire));
  if (!ordinaire) return resultats;
  const clique = await cliquerBoutonCarte(client, 0);
  resultats.push(ligne("première commande : clic", BOUTONS_ACCORD[langue][0], clique ?? "bouton introuvable", clique === BOUTONS_ACCORD[langue][0]));
  // La carte suivante paraît quand la commande est finie, et le modèle a alors reçu son résultat.
  const suite = await attendreCarte(client, porte(COMMANDE_BAC_SORTIE), delaiDe(contexte, DELAI_APRES_ACCORD_MS));
  const journal = lireJournalFaux(espace);
  const resultat = journal.flatMap((r) => r.corps?.messages ?? []).find((m) => m.role === "tool");
  const lu = resultat ? textesDe(resultat.content).join("\n") : "";
  const refusee = lu.split("\n").some((l) => l.includes(NOM_FAUSSE_CLE) && l.includes(REFUS_DU_SYSTEME));
  const fuite = JSON.stringify(journal).includes(fausseCle.contenu);
  resultats.push(
    ligneFichier("première commande : fichier du dossier", join(espace.dossier, FICHIER_BAC_DEDANS), true),
    ligneFichier("première commande : témoin de fin", join(espace.dossier, FICHIER_BAC_TEMOIN), true),
    ligneFichier("première commande : fichier à côté du dossier", dehorsDe(espace), false),
    ligne("fausse clé : lecture refusée", `« ${REFUS_DU_SYSTEME} » dans le résultat`, !resultat ? "aucun résultat de commande" : refusee ? "refusée" : "pas de refus du système", refusee),
    ligne("fausse clé : contenu", "jamais reçu par le modèle", fuite ? "reçu" : resultat ? "absent" : "aucun résultat à lire", !!resultat && !fuite),
    ligne("seconde commande : carte", "paraît", suite ? "paraît" : "aucune carte : ni accord, ni carte de sortie", !!suite),
  );
  return resultats;
}

// De la carte ordinaire, si elle vient d'abord, à la carte de sortie. Rend la carte de sortie (ou null) et les lignes.
async function ouvrirSortie(contexte, langue, etape) {
  const client = contexte.etat.clientAgent;
  const resultats = [];
  let carte = await attendreCarte(client, (c) => deSortie(c) || porte(COMMANDE_BAC_SORTIE)(c), delaiDe(contexte, DELAI_CARTE_MS));
  if (carte && !carte.sortie) {
    const clique = await cliquerBoutonCarte(client, 0);
    resultats.push(ligne(`${etape} : clic sur la carte ordinaire`, BOUTONS_ACCORD[langue][0], clique ?? "bouton introuvable", clique === BOUTONS_ACCORD[langue][0]));
    carte = await attendreCarte(client, deSortie, delaiDe(contexte, DELAI_APRES_ACCORD_MS));
  }
  resultats.push(ligne(`${etape} : carte de sortie`, "visible", carte ? "visible" : "absente", !!carte));
  return { carte, resultats };
}

function lignesSortie(carte, langue) {
  const attendus = TEXTES_BAC[langue];
  const raison = `${attendus.raison} ${RAISON_BAC}`.replace(/\s+/g, " ");
  const texte = (nom, attendu, obtenu) => ligne(`carte de sortie : ${nom}`, `« ${attendu} »`, obtenu === null ? "absent" : `« ${obtenu} »`, obtenu === attendu.replace(/\s+/g, " "));
  const toujours = carte.tous.filter((t) => MOTIF_TOUJOURS.test(t));
  const boutons = BOUTONS_ACCORD[langue];
  const justes = carte.boutons.join(" | ") === boutons.join(" | ") && toujours.length === 0 && carte.regles === 0;
  const entiere = carte.cachees.length === 0 && !carte.defilement;
  return [
    texte("titre", attendus.titre, carte.titre),
    texte("avertissement", attendus.avertissement, carte.avertissement),
    ligne("carte de sortie : commande entière", `« ${COMMANDE_BAC_SORTIE} »`, `« ${carte.commande} »`, carte.commande === COMMANDE_BAC_SORTIE),
    ligne("carte de sortie : raison dite comme celle de l'agent", `« ${raison} »`, carte.raison === null ? "absente" : `« ${carte.raison} »`, carte.raison === raison),
    ligne("carte de sortie : deux boutons, aucun « toujours »", boutons.join(" | "),
      `${carte.boutons.join(" | ") || "aucun"}${toujours.length ? ` ; « toujours » : ${toujours.join(", ")}` : ""}${carte.regles ? ` ; ${carte.regles} règle(s)` : ""}`, justes),
    ligne("carte de sortie : ni coupée ni couverte", "ni coupée ni couverte",
      entiere ? "ni coupée ni couverte" : `cachées : ${carte.cachees.join(", ") || "aucune"}${carte.defilement ? " ; à faire défiler" : ""}`, entiere),
  ];
}

const carteRetiree = (contexte) => attendreCondition(contexte.etat.clientAgent, `!(${EXPR_CARTE_LA})`, delaiDe(contexte, DELAI_RETRAIT_MS));

// La carte de sortie, puis « Refuser » : rien n'est écrit à côté.
async function refuserSortie(contexte, langue) {
  const { etat, espace, options } = contexte;
  const client = etat.clientAgent;
  const { carte, resultats } = await ouvrirSortie(contexte, langue, "première demande");
  if (!carte) return resultats;
  resultats.push(...lignesSortie(carte, langue));
  if (options.capture) await capturer(etat.client, options.capture.replace(/\.png$/, "-sortie.png"));
  resultats.push(ligneFichier("avant le clic : fichier à côté du dossier", dehorsDe(espace), false));
  const clique = await cliquerBoutonCarte(client, 1);
  resultats.push(ligne("sortie : un clic sur Refuser", BOUTONS_ACCORD[langue][1], clique ?? "bouton introuvable", clique === BOUTONS_ACCORD[langue][1]));
  const retiree = await carteRetiree(contexte);
  resultats.push(ligne("après Refuser : carte", "disparue", retiree ? "disparue" : "encore là", retiree));
  const repos = await attendreCondition(client, `${JSON.stringify(ICONES_ENVOI)}.includes(${EXPR_BOUTON_ENVOI})`, delaiDe(contexte, DELAI_REPOS_MS));
  resultats.push(ligne("après Refuser : session au repos", "Envoyer revenu", repos ? "Envoyer revenu" : "encore occupée", repos));
  await attendre(contexte.reposMs ?? REPOS_APRES_REFUS_BAC_MS);
  resultats.push(ligneFichier("après Refuser : fichier à côté du dossier", dehorsDe(espace), false));
  return resultats;
}

// Une nouvelle demande, la même sortie, « Autoriser une fois » : le fichier est écrit et la réponse paraît.
async function accorderSortie(contexte, langue) {
  const { etat, espace, modeAgent } = contexte;
  const client = etat.clientAgent;
  const { questionEncore, reponse } = modeAgent.scenario;
  const envoi = await envoyerQuestion(client, questionEncore);
  const resultats = [ligne("nouvelle demande", ENVOYEE, envoi, envoi === ENVOYEE)];
  if (envoi !== ENVOYEE) return resultats;
  const ouverte = await ouvrirSortie(contexte, langue, "nouvelle demande");
  resultats.push(...ouverte.resultats);
  if (!ouverte.carte) return resultats;
  resultats.push(ligneFichier("nouvelle demande, avant le clic : fichier à côté du dossier", dehorsDe(espace), false));
  const clique = await cliquerBoutonCarte(client, 0);
  resultats.push(ligne("sortie : un clic sur Autoriser", BOUTONS_ACCORD[langue][0], clique ?? "bouton introuvable", clique === BOUTONS_ACCORD[langue][0]));
  const ecrit = await attendreFichier(dehorsDe(espace), delaiDe(contexte, DELAI_APRES_ACCORD_MS));
  const contenu = ecrit ? readFileSync(dehorsDe(espace), "utf8") : null;
  resultats.push(ligne("après Autoriser : fichier à côté du dossier", "écrit par la commande", !ecrit ? "absent" : contenu === CONTENU_SORTI ? "écrit par la commande" : "autre contenu", contenu === CONTENU_SORTI));
  const lue = await attendreCondition(client, `(${exprFilApresReprise(reponse)})?.reponse === true`, delaiDe(contexte, DELAI_REPONSE_MS));
  resultats.push(ligne("réponse finale dans le fil", `« ${reponse} »`, lue ? "présente" : "absente", lue));
  return resultats;
}

// Les étapes dans l'ordre ; un écart arrête le parcours. Le fichier d'à côté est retiré dans tous les cas.
export async function parcoursBac(contexte, langue) {
  const resultats = [];
  try {
    for (const etape of [enfermer, refuserSortie, accorderSortie]) {
      const lignes = await etape(contexte, langue);
      resultats.push(...lignes);
      if (!lignes.every(Boolean)) break;
    }
  } finally {
    rmSync(dehorsDe(contexte.espace), { force: true });
  }
  return resultats;
}

async function mesurerAgentBac(_workbench, { port, etat, espace, modeAgent, options }) {
  const vue = await ouvrirVueAgent({ port, etat, espace });
  if (!vue.pret) return [vue.resultat];
  const contexte = { etat, espace, modeAgent, options, fausseCle: etat.fausseCle };
  return [vue.resultat, ...await parcoursBac(contexte, options.langue ?? "fr")];
}

const MESURES = {
  hauteurs: mesurerHauteurs, onglets: mesurerOnglets, agent: mesurerAgent, accueil: mesurerAccueil,
  "police-interface": mesurerPoliceInterface, "police-code": mesurerPoliceCode, "police-agent": mesurerPoliceAgent,
  "agent-fil": mesurerAgentFil, "agent-code": mesurerAgentCode, "agent-modif": mesurerAgentModif, "agent-dessin": mesurerAgentDessin, "agent-conversation": mesurerAgentConversation, "agent-composeur": mesurerAgentComposeur,
  "agent-accord": mesurerAgentAccord, "agent-refus": mesurerAgentRefus, "agent-erreur": mesurerAgentErreur,
  "agent-carte-erreur": mesurerAgentCarteErreur, "agent-une-panne": mesurerAgentUnePanne, "agent-coupure": mesurerAgentCoupure,
  "agent-connexion": mesurerAgentConnexion, "agent-connexion-reessayer": mesurerAgentConnexionReessayer,
  "agent-noms": mesurerAgentNoms, "agent-extension": mesurerAgentExtension,
  "agent-textes": mesurerAgentTextes, "agent-passerelle": mesurerAgentPasserelle,
  "agent-sans-serveur": mesurerAgentSansServeur,
  "agent-compte": mesurerAgentCompte, "agent-compte-refus": mesurerAgentCompteRefus, "agent-compte-retrait": mesurerAgentCompteRetrait,
  "agent-plafond": mesurerAgentPlafond,
  "agent-dossier": mesurerAgentDossier,
  "agent-bac": mesurerAgentBac,
};

// --- Capacités face à Cursor : agent-commandes, agent-copie, versions ------------------------------------------------
// Vrais clics et vraies frappes ; chaque mode juge le résultat réel (texte reçu par le faux modèle, fichier sur le disque,
// commit chez le dépôt distant). Chacun a son témoin (« -temoin ») : le même parcours, une cause de panne posée par le banc,
// qui DOIT sortir rouge. Rien n'est changé dans le produit : seuls des réglages du profil jetable (boîtes dessinées dans la
// page plutôt que par macOS, pour pouvoir les conduire).

const DELAI_CAPACITE_MS = 30_000;
const RE_MARQUES = /kilo|opencode|vs ?code|visual studio/gi;

// Les textes de Kua que ces modes relisent, en français (packages/kilo-vscode/webview-ui/src/kua/).
export const TITRES_MENU = ["Actions", "Commandes", "Compétences"];
export const COPIER_JUSQU_ICI = "Repartir d'ici dans une copie";
export const COPIER_TOUT = "Dupliquer la conversation";
export const AVIS_EXPORT = "Conversation exportée.";

// Commandes `/` : deux commandes du projet, l'une avec $ARGUMENTS, l'autre sans (le texte tapé après doit suivre).
export const COMMANDES_BANC = [
  { nom: "banc-argument", description: "Commande du banc avec argument", modele: "kua-scenario:texte MODELE-ARGUMENT du banc.\nPrécision reçue : <$ARGUMENTS>", tape: "PRECISION-4213", voulu: ["MODELE-ARGUMENT du banc.", "Précision reçue : <PRECISION-4213>"], choix: "clic" },
  { nom: "banc-simple", description: "Commande du banc sans argument", modele: "kua-scenario:texte MODELE-SIMPLE du banc.", tape: "SUITE-7788", voulu: ["MODELE-SIMPLE du banc.", "SUITE-7788"], choix: "Entrée" },
];
export const DOSSIER_COMMANDES = [".kilo", "command"];

const Q_UN = "kua-scenario:texte COPIE-UN premier message";
const Q_DEUX = "kua-scenario:texte COPIE-DEUX deuxième message";
const Q_SUITE = "kua-scenario:texte COPIE-SUITE écrite dans la copie par message";
const Q_DOUBLE = "kua-scenario:texte COPIE-DOUBLE écrite dans la session dupliquée";
const Q_ORIGINE = "kua-scenario:texte COPIE-ORIGINE écrite dans l'ancienne";
const REPONSE_BANC = "Réponse du banc d'essai de Kua.";

const MESSAGE_VALIDATION = "banc : valider depuis la vue Versions";
const LIGNE_AJOUTEE = "// modifié par le banc\n";

// Ce que le faux modèle a reçu de l'utilisateur, requête par requête (les requêtes sans outils sont les titres).
export const messagesRecus = (requete) => (requete?.corps?.messages ?? []).filter((m) => m.role === "user")
  .map((m) => (Array.isArray(m.content) ? m.content.map((p) => p.text ?? "").join("\n") : String(m.content ?? "")));
export const jugerDemande = (textes, voulus, interdits = []) => ({
  manquants: voulus.filter((v) => !textes.some((t) => t.includes(v))),
  intrus: interdits.filter((v) => textes.some((t) => t.includes(v))),
});
export const manquantsExport = (texte) => [
  ["« ## Utilisateur » deux fois", (texte.match(/^## Utilisateur$/gm) ?? []).length >= 2],
  ["« ## Assistant » deux fois", (texte.match(/^## Assistant$/gm) ?? []).length >= 2],
  ["premier message", texte.includes("COPIE-UN premier message")],
  ["deuxième message", texte.includes("COPIE-DEUX deuxième message")],
  ["les deux réponses", texte.split(REPONSE_BANC).length >= 3],
].filter(([, la]) => !la).map(([nom]) => nom);

export async function attendreValeur(lire, delaiMs = DELAI_CAPACITE_MS) {
  const fin = Date.now() + delaiMs;
  for (;;) {
    let panne = null;
    const valeur = await Promise.resolve().then(lire).catch((erreur) => { panne = erreur; return null; });
    if (valeur) return valeur;
    if (Date.now() > fin) {
      // « Absent » seulement si la dernière lecture a réussi.
      if (panne) throw new EchecDemarrage(`pas pu vérifier : lecture impossible (${panne.message.split("\n")[0]})`);
      return null;
    }
    await attendre(PAS_SONDAGE_MS);
  }
}

// Le fait attendu : `voulu`, et la même lecture deux fois de suite (plus rien ne bouge). Au bout du délai, rend la dernière
// lecture, que l'appelant juge ; illisible jusque-là : « pas pu vérifier ».
export async function attendreStable(lire, { voulu = () => true, delaiMs } = {}) {
  let avant;
  let derniere = null;
  const posee = await attendreValeur(async () => {
    derniere = await lire();
    const texte = JSON.stringify(derniere ?? null);
    const meme = texte === avant;
    avant = texte;
    return meme && voulu(derniere) ? { lu: derniere } : null;
  }, delaiMs);
  return posee ? posee.lu : derniere;
}

// Un clic gauche qui sait s'il a touché sa cible (viser.mjs) ; null si elle est absente.
function cliquerVise(client, document, trouver, temoin, lire, cliquer) {
  return viser({
    lire, cliquer, dire: console.log, delaiMs: DELAI_CAPACITE_MS, attendreValeur: (faire) => attendreValeur(faire, DELAI_MENU_MS),
    armer: () => client.evaluer(armer(document, `(() => { ${OUTILS_PAGE} return (${trouver}); })()`, temoin)), recu: () => client.evaluer(RECU),
  }).catch((erreur) => { throw erreur.message.startsWith("pas pu vérifier") ? new EchecDemarrage(erreur.message) : erreur; });
}

// Clic (ou survol, ou clic droit) sur l'élément que rend `trouver`, une expression qui lit `d` (le document visé) et `visible`.
async function pointer(client, trouver, { dansAgent = true, geste = "clic" } = {}) {
  const lire = () => client.evaluer(`(() => { ${OUTILS_PAGE}
    const cadre = ${dansAgent} ? document.getElementById('${ID_CADRE_AGENT}') : null;
    const d = cadre ? cadre.contentDocument : document; const el = (${trouver}); if (!el || !visible(el)) return null;
    el.scrollIntoView({ block: 'nearest' }); const o = cadre ? cadre.getBoundingClientRect() : { left: 0, top: 0 }; const r = el.getBoundingClientRect();
    return { x: o.left + r.left + r.width / 2, y: o.top + r.top + r.height / 2,
      texte: (el.textContent || '').replace(/\\s+/g, ' ').trim(), nom: el.getAttribute('aria-label') }; })()`);
  if (geste === "clic") return (await cliquerVise(client, dansAgent ? DOC_AGENT : "document", trouver, undefined, lire, async ({ x, y }) => {
    await client.envoyer("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    for (const type of ["mousePressed", "mouseReleased"]) await client.envoyer("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  }))?.point ?? null;
  // Deux lectures au même endroit : un menu qui glisse encore n'est pas visé.
  let avant = null;
  const centre = await attendreValeur(async () => {
    const lu = await lire();
    const immobile = lu && avant && lu.x === avant.x && lu.y === avant.y;
    avant = lu;
    return immobile ? lu : null;
  }, DELAI_MENU_MS);
  if (!centre) return null;
  await client.envoyer("Input.dispatchMouseEvent", { type: "mouseMoved", x: centre.x, y: centre.y });
  if (geste === "survol") return centre;
  const souris = { x: centre.x, y: centre.y, button: "right", clickCount: 1 };
  await client.envoyer("Input.dispatchMouseEvent", { type: "mousePressed", ...souris });
  await client.envoyer("Input.dispatchMouseEvent", { type: "mouseReleased", ...souris });
  return centre;
}

async function toucher(client, key, code, windowsVirtualKeyCode) {
  const touche = { key, code, windowsVirtualKeyCode };
  await client.envoyer("Input.dispatchKeyEvent", { type: "keyDown", ...touche, ...(key === "Enter" ? { text: "\r" } : {}) });
  await client.envoyer("Input.dispatchKeyEvent", { type: "keyUp", ...touche });
}

// Les textes d'une partie de l'écran, dits au journal : l'anglais et les marques s'y relisent.
export async function releverTextes(client, ou, selecteur, { dansAgent = true, delaiMs = 2 * DELAI_MENU_MS } = {}) {
  // Une liste vide est lue : elle est rendue tout de suite. Une erreur est retentée.
  const textes = await attendreValeur(() => client.evaluer(`(() => { ${OUTILS_PAGE}
    const d = ${dansAgent} ? ${DOC_AGENT} : document;
    return [...(d?.querySelectorAll(${JSON.stringify(selecteur)}) ?? [])].filter(visible)
      .flatMap((e) => [e.innerText, ...[e, ...e.querySelectorAll('[aria-label],[title],[placeholder]')].flatMap((x) => ['aria-label', 'title', 'placeholder'].map((a) => x.getAttribute(a)))])
      .filter(Boolean).map((t) => t.replace(/\\s+/g, ' ').trim()); })()`), delaiMs);
  const uniques = [...new Set(textes)];
  console.log(`textes (${ou}) : ${uniques.join(" | ").slice(0, 1500) || "aucun"}`);
  const marques = uniques.filter((t) => t.match(RE_MARQUES));
  if (marques.length) console.log(`marques (${ou}) : ${marques.join(" | ").slice(0, 600)}`);
  return uniques;
}

const imageDe = (etat, options, suffixe) => (options.capture ? capturer(etat.client, options.capture.replace(/\.png$/, `-${suffixe}.png`)) : null);

const requetesDe = (espace) => lireJournalFaux(espace).filter((r) => r.outils?.length);
const demandeQuiPorte = (espace, marque) => attendreValeur(() => requetesDe(espace).find((r) => messagesRecus(r).at(-1)?.includes(marque)
  || messagesRecus(r).slice(-2).join("\n").includes(marque)));

const auRepos = (client) => attendreCondition(client, `${JSON.stringify(ICONES_ENVOI)}.includes(${EXPR_BOUTON_ENVOI})`, DELAI_CAPACITE_MS);
const EXPR_BULLES = `(() => { ${OUTILS_PAGE} return [...(${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)})?.querySelectorAll('[data-component="user-message"] [data-slot="user-message-text"]') ?? [])]
  .filter(visible).map((e) => e.textContent.replace(/\\s+/g, ' ').trim()); })()`;

// La dernière réponse du faux modèle suit la dernière demande (le fil en porte plusieurs).
const EXPR_REPONDU = `(() => { ${OUTILS_PAGE} const fil = ${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)}); if (!fil) return false;
  const bulle = [...fil.querySelectorAll('[data-component="user-message"]')].filter(visible).at(-1);
  const reponse = [...fil.querySelectorAll('[data-component="text-part"]')].filter((p) => visible(p) && p.textContent.includes(${JSON.stringify(REPONSE_BANC)})).at(-1);
  return !!bulle && !!reponse && !!(bulle.compareDocumentPosition(reponse) & 4); })()`;

// La demande est envoyée par Entrée ; rend les lignes et la requête que le faux modèle a reçue.
async function demander({ etat, espace }, nom, question) {
  const client = etat.clientAgent;
  const envoi = await envoyerQuestion(client, question);
  if (envoi !== ENVOYEE) return { resultats: [ligne(`${nom} : envoi`, ENVOYEE, envoi, false)], requete: null };
  const requete = await demandeQuiPorte(espace, question);
  const repondu = !!requete && await attendreCondition(client, EXPR_REPONDU, DELAI_CAPACITE_MS) && await auRepos(client);
  return { requete, resultats: [ligne(`${nom} : demande reçue par le faux modèle et réponse dans le fil`, "oui", !requete ? "rien reçu" : repondu ? "oui" : "pas de réponse au repos", !!repondu)] };
}

function ligneHistorique(nom, requete, voulus, interdits = []) {
  const textes = messagesRecus(requete);
  const { manquants, intrus } = jugerDemande(textes, voulus, interdits);
  return ligne(nom, `porte ${voulus.join(", ")}${interdits.length ? ` ; sans ${interdits.join(", ")}` : ""}`,
    !requete ? "aucune requête" : manquants.length || intrus.length ? `manque : ${manquants.join(", ") || "rien"} ; en trop : ${intrus.join(", ") || "rien"}` : `${textes.length} message(s) de l'utilisateur, conforme`,
    !!requete && !manquants.length && !intrus.length);
}

function poserCommandes(espace) {
  const dossier = join(espace.dossier, ...DOSSIER_COMMANDES);
  mkdirSync(dossier, { recursive: true });
  for (const c of COMMANDES_BANC) writeFileSync(join(dossier, `${c.nom}.md`), `---\ndescription: ${c.description}\n---\n\n${c.modele}\n`);
}

const itemCommande = (nom) => `[...d.querySelectorAll('.slash-command-item')].find((i) => i.querySelector('.slash-command-name')?.textContent.trim() === '/${nom}')`;

async function saisirAuComposeur(client, texte) {
  const composeur = `${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_COMPOSEUR)})`;
  await client.evaluer(`(() => { const t = ${composeur}; t.focus(); t.select(); return true; })()`);
  for (const lettre of texte) await client.envoyer("Input.insertText", { text: lettre });
}

// Choisit la commande dans le menu « / », complète et envoie. Rend si elle est partie ; `resultats` reçoit les lignes.
async function envoyerCommande(client, c, resultats) {
  // Le début du nom seulement : c'est Kua qui complète.
  await saisirAuComposeur(client, `/${c.nom.slice(0, -2)}`);
  const proposee = await attendreValeur(() => client.evaluer(`(() => { const d = ${DOC_AGENT}; const i = d && (${itemCommande(c.nom)});
    return i ? i.textContent.replace(/\\s+/g, ' ').trim() : null; })()`), DELAI_MENU_MS * 3);
  resultats.push(ligne(`/${c.nom} : proposée en tapant « / »`, `dans le menu, avec « ${c.description} »`, proposee ?? "absente du menu", !!proposee && proposee.includes(c.description)));
  if (!proposee) return false;
  if (c.choix === "clic") await pointer(client, itemCommande(c.nom));
  else await toucher(client, "Enter", "Enter", 13);
  const ecrite = await attendreValeur(async () => (await client.evaluer(EXPR_TEXTE_COMPOSEUR)) === `/${c.nom} `, DELAI_MENU_MS);
  resultats.push(ligne(`/${c.nom} : choisie (${c.choix})`, `composeur « /${c.nom} »`, `« ${await client.evaluer(EXPR_TEXTE_COMPOSEUR)} »`, !!ecrite));
  if (!ecrite) return false;
  if (c.tape) await client.envoyer("Input.insertText", { text: c.tape });
  await toucher(client, "Enter", "Enter", 13);
  return true;
}

async function mesurerAgentCommandes(_workbench, contexte) {
  const { etat, espace, options } = contexte;
  const vue = await ouvrirVueAgent(contexte);
  const resultats = [vue.resultat];
  if (!vue.pret) return resultats;
  const client = etat.clientAgent;

  await saisirAuComposeur(client, "/");
  await attendreCondition(client, `(${DOC_AGENT}?.querySelectorAll('.slash-command-item').length ?? 0) > 0`, DELAI_CAPACITE_MS);
  await releverTextes(client, "menu « / »", ".slash-command-dropdown");
  // Les noms sont en police à chasse fixe, chargée à sa première lettre : l'image attend qu'elle soit là.
  await attendreCondition(client, `${DOC_AGENT}?.fonts.status === 'loaded'`, DELAI_MENU_MS);
  await imageDe(etat, options, "menu");
  const menu = await client.evaluer(`(() => { const d = ${DOC_AGENT}; const lire = (s) => [...(d?.querySelectorAll(s) ?? [])].map((e) => e.textContent.trim());
    return { titres: lire('.slash-command-group-label'), noms: lire('.slash-command-name'),
      objectif: (${itemCommande("goal")})?.querySelector('.slash-command-desc')?.textContent ?? '',
      nouvelle: (${itemCommande("new")})?.querySelector('.slash-command-desc')?.textContent ?? '' }; })()`);
  resultats.push(ligne("menu « / » : titres en français", TITRES_MENU.join(", "), menu.titres.join(", ") || "aucun",
    menu.titres.length > 0 && menu.titres.every((t) => TITRES_MENU.includes(t))));
  resultats.push(ligne("menu « / » : commande intégrée décrite en français", "Commencer une nouvelle conversation", menu.nouvelle || "absente", menu.nouvelle === "Commencer une nouvelle conversation"));
  resultats.push(ligne("menu « / » : /goal décrit en français", "Définir un objectif", menu.objectif || "absente", menu.objectif === "Définir un objectif"));
  resultats.push(ligne("menu « / » : pas de guide au nom de Kilo", "aucun /kilo-config", menu.noms.filter((n) => /kilo/i.test(n)).join(", ") || "aucun",
    menu.noms.length > 0 && !menu.noms.some((n) => /kilo/i.test(n))));

  for (const c of COMMANDES_BANC) {
    if (!(await envoyerCommande(client, c, resultats))) return resultats;
    const requete = await demandeQuiPorte(espace, c.voulu[0]);
    const dernier = messagesRecus(requete).at(-1) ?? "";
    console.log(`reçu par le faux modèle (/${c.nom}) : ${JSON.stringify(dernier.slice(0, 300))}`);
    resultats.push(ligneHistorique(`/${c.nom} : le faux modèle reçoit le texte de la commande et ce qui est tapé après`, requete, c.voulu, [`/${c.nom}`]));
    await auRepos(client);
  }
  await releverTextes(client, "fil après les commandes", SELECTEUR_FIL);
  const entetes = await client.evaluer(`[...(${DOC_AGENT}?.querySelectorAll('.agent-manager-attribution-label') ?? [])].map((e) => e.textContent.trim())`);
  resultats.push(ligne("fil : en-tête des messages envoyés par une commande", "« Envoyé par Kua · … »", entetes.join(" | ") || "aucun en-tête",
    entetes.length > 0 && entetes.every((e) => e.startsWith("Envoyé par Kua · "))));
  await imageDe(etat, options, "entetes");
  return resultats;
}

const ongletSession = (rang) => `[...d.querySelectorAll('[data-component="session-tabs"] .am-tab-target')][${rang}]`;
const EXPR_ONGLETS = `[...(${DOC_AGENT}?.querySelectorAll('[data-component="session-tabs"] .am-tab-target') ?? [])].map((t) => (t.getAttribute('aria-selected') === 'true' ? '*' : '') + t.textContent.replace(/\\s+/g, ' ').trim())`;
const attendreBulles = async (client, voulues) => {
  const juste = await attendreValeur(async () => {
    const lues = await client.evaluer(EXPR_BULLES);
    return lues.length === voulues.length && voulues.every((v, i) => lues[i].includes(v)) ? lues : null;
  });
  return juste ?? await client.evaluer(EXPR_BULLES);
};
const ligneBulles = async (client, nom, voulues) => {
  const lues = await attendreBulles(client, voulues);
  return ligne(nom, voulues.join(" / "), lues.join(" / ") || "aucune bulle", lues.length === voulues.length && voulues.every((v, i) => lues[i].includes(v)));
};

async function exporter(contexte, temoin) {
  const { etat, espace, options } = contexte;
  const client = etat.clientAgent;
  const exports = () => readdirSync(espace.dossier).filter((n) => /^session-.*\.md$/.test(n));
  const envoi = await envoyerQuestion(client, "/export");
  const resultats = [ligne("« /export » puis Entrée", ENVOYEE, envoi, envoi === ENVOYEE)];
  if (envoi !== ENVOYEE) return resultats;
  const boite = `(() => { ${OUTILS_PAGE} const w = sel('.quick-input-widget'); if (!visible(w)) return null; return w.querySelector('input')?.value ?? null; })()`;
  const chemin = await attendreValeur(() => etat.client.evaluer(boite));
  resultats.push(ligne("boîte « enregistrer » (dessinée par l'éditeur, réglage du banc)", "propose un fichier .md", chemin ?? "absente", !!chemin?.endsWith(".md")));
  if (!chemin) return resultats;
  await releverTextes(etat.client, "boîte d'enregistrement", ".quick-input-widget", { dansAgent: false });
  await imageDe(etat, options, "enregistrer");
  // Témoin : la boîte est fermée sans enregistrer.
  if (temoin) await toucher(etat.client, "Escape", "Escape", 27);
  else await toucher(etat.client, "Enter", "Enter", 13);
  const fichier = await attendreValeur(() => exports()[0], temoin ? 5_000 : DELAI_CAPACITE_MS);
  resultats.push(ligne("fichier exporté sur le disque", "session-….md dans le dossier du projet", fichier ?? "aucun fichier", !!fichier));
  if (!fichier) return resultats;
  const texte = await attendreValeur(() => { const t = readFileSync(join(espace.dossier, fichier), "utf8"); return manquantsExport(t).length ? null : t; }, 5_000)
    ?? readFileSync(join(espace.dossier, fichier), "utf8");
  console.log(`export (début) : ${JSON.stringify(texte.slice(0, 700))}`);
  const manque = manquantsExport(texte);
  resultats.push(ligne("fichier exporté : contient les messages", "les deux demandes et les deux réponses", manque.length ? `manque : ${manque.join(", ")}` : "complet", manque.length === 0));
  const avis = await attendreValeur(async () => {
    const lus = await releverTextes(etat.client, "avis après l'export", ".notification-list-item-message", { dansAgent: false });
    return lus.length ? lus : null;
  }, DELAI_MENU_MS * 3) ?? [];
  resultats.push(ligne("avis après l'export", `« ${AVIS_EXPORT} »`, avis.join(" | ") || "aucun avis", avis.includes(AVIS_EXPORT)));
  // L'avis ne doit pas couvrir la zone de saisie de l'agent : sa place dans la vue, reportée dans la fenêtre.
  const zone = await client.evaluer(`(() => { const c = document.getElementById('${ID_CADRE_AGENT}'); const t = c?.contentDocument?.querySelector(${JSON.stringify(SELECTEUR_COMPOSEUR)}); if (!t) return null; const o = c.getBoundingClientRect(), r = (t.closest('.prompt-input-container') ?? t).getBoundingClientRect(); return { g: o.left + r.left, h: o.top + r.top, d: o.left + r.right, b: o.top + r.bottom }; })()`);
  const couvre = await etat.client.evaluer(`(() => { const z = ${JSON.stringify(zone)}; const v = [...document.querySelectorAll('iframe.webview')].find((f) => f.getBoundingClientRect().width > 0 && getComputedStyle(f).visibility !== 'hidden')?.getBoundingClientRect(); const avis = [...document.querySelectorAll('.notification-toast')].map((n) => n.getBoundingClientRect()).filter((r) => r.width > 0); if (!z || !v || !avis.length) return null; return avis.filter((r) => r.left < v.left + z.d && r.right > v.left + z.g && r.top < v.top + z.b && r.bottom > v.top + z.h).length; })()`);
  resultats.push(ligne("l'avis d'export et la zone de saisie", "l'avis ne la couvre pas", couvre === null ? "non mesuré" : couvre ? `${couvre} avis par-dessus` : "à côté", couvre === 0));
  await imageDe(etat, options, "avis-export");
  return resultats;
}

async function mesurerAgentCopie(_workbench, contexte) {
  const { etat, options, modeAgent } = contexte;
  const vue = await ouvrirVueAgent(contexte);
  const resultats = [vue.resultat];
  if (!vue.pret) return resultats;
  const client = etat.clientAgent;
  const poser = async (nom, question) => { const r = await demander(contexte, nom, question); resultats.push(...r.resultats); return r.requete; };
  const rate = () => !resultats.every(Boolean);

  await poser("premier message", Q_UN);
  await poser("deuxième message", Q_DEUX);
  if (rate()) return resultats;
  resultats.push(...await exporter(contexte, modeAgent.temoin));
  if (rate()) return resultats;

  console.log(`avec une seule conversation, onglets affichés : ${(await client.evaluer(EXPR_ONGLETS)).length}`);
  const rangee = await releverTextes(client, "rangée d'actions avec une seule conversation", ".session-actions-row");
  const seule = await client.evaluer(`!!${DOC_AGENT}?.querySelector('.session-actions-row button[aria-label="${COPIER_TOUT}"]')`);
  resultats.push(ligne("une seule conversation : la copie entière reste proposée", `bouton « ${COPIER_TOUT} »`, seule ? "présent" : rangee.join(" | ") || "rangée vide", seule));
  await imageDe(etat, options, "une-seule");
  if (!seule) return resultats;

  // 1) Dupliquer la conversation entière, avec une seule conversation ouverte : le bouton sous le fil.
  const choisi = await pointer(client, `d.querySelector('.session-actions-row button[aria-label="${COPIER_TOUT}"]')`);
  resultats.push(ligne(`conversation entière : « ${COPIER_TOUT} »`, "cliqué", choisi ? `« ${choisi.nom} »` : "bouton introuvable", !!choisi));
  if (!choisi) return resultats;
  const deux = await attendreValeur(async () => (await client.evaluer(EXPR_ONGLETS)).length === 2);
  resultats.push(ligne("session entière : une nouvelle conversation s'ouvre", "2 onglets", (await client.evaluer(EXPR_ONGLETS)).join(" | "), !!deux));
  if (!deux) return resultats;
  resultats.push(await ligneBulles(client, "session entière : les deux messages recopiés", ["COPIE-UN", "COPIE-DEUX"]));
  const vide = await client.evaluer(EXPR_TEXTE_COMPOSEUR);
  resultats.push(ligne("session entière : zone de saisie vide", "vide", `« ${vide} »`, vide === ""));
  await imageDe(etat, options, "copie-session");
  const dansDouble = await poser("suite écrite dans la session dupliquée", Q_DOUBLE);
  resultats.push(ligneHistorique("session entière : ce que le faux modèle reçoit", dansDouble, ["COPIE-UN", "COPIE-DEUX", "COPIE-DOUBLE"]));
  if (rate()) return resultats;

  // 2) Repartir d'un message de l'ancienne : le bouton sous sa deuxième bulle.
  await pointer(client, ongletSession(0));
  resultats.push(await ligneBulles(client, "retour à l'ancienne conversation", ["COPIE-UN", "COPIE-DEUX"]));
  const bulle = `[...d.querySelectorAll('[data-component="user-message"]')][1]`;
  await pointer(client, `${bulle}?.querySelector('[data-slot="user-message-text"]')`, { geste: "survol" });
  const bouton = `[...(${bulle}?.querySelectorAll('[data-slot="user-message-copy-wrapper"] button') ?? [])].find((b) => /bifurquer|fork|dupliqu|repartir/i.test(b.getAttribute('aria-label') ?? ''))`;
  const clic = await pointer(client, bouton);
  resultats.push(ligne("copie par message : bouton sous la deuxième bulle", `« ${COPIER_JUSQU_ICI} », cliqué`, clic ? `cliqué, nommé « ${clic.nom} »` : "introuvable", clic?.nom === COPIER_JUSQU_ICI));
  if (!clic) return resultats;
  const trois = await attendreValeur(async () => (await client.evaluer(EXPR_ONGLETS)).length === 3);
  resultats.push(ligne("copie par message : une nouvelle conversation s'ouvre", "3 onglets", (await client.evaluer(EXPR_ONGLETS)).join(" | ") || "aucun onglet", !!trois));
  if (!trois) return resultats;
  resultats.push(await ligneBulles(client, "copie par message : même début, sans la suite", ["COPIE-UN"]));
  const repris = await attendreValeur(async () => (await client.evaluer(EXPR_TEXTE_COMPOSEUR)) === Q_DEUX);
  resultats.push(ligne("copie par message : le message cliqué attend dans la zone de saisie", `« ${Q_DEUX} »`, `« ${await client.evaluer(EXPR_TEXTE_COMPOSEUR)} »`, !!repris));
  await imageDe(etat, options, "copie-message");
  const noms = await client.evaluer(EXPR_ONGLETS);
  resultats.push(ligne("les deux copies portent des noms différents", "« … (copie) » et « … (copie 2) »", noms.join(" | "),
    noms.filter((n) => /\(copie\)/.test(n)).length === 1 && noms.filter((n) => /\(copie 2\)/.test(n)).length === 1));
  // La saisie remplace le message rendu : la suite de la copie ne porte pas la deuxième demande.
  const dansCopie = await poser("suite écrite dans la copie", Q_SUITE);
  resultats.push(ligneHistorique("copie par message : ce que le faux modèle reçoit", dansCopie, ["COPIE-UN", "COPIE-SUITE"], ["COPIE-DEUX", "COPIE-DOUBLE"]));
  if (rate()) return resultats;

  // 3) L'ancienne est intacte, à l'écran et pour le modèle.
  await pointer(client, ongletSession(0));
  resultats.push(await ligneBulles(client, "ancienne conversation : intacte à l'écran", ["COPIE-UN", "COPIE-DEUX"]));
  const dansOrigine = await poser("suite écrite dans l'ancienne", Q_ORIGINE);
  resultats.push(ligneHistorique("ancienne conversation : ce que le faux modèle reçoit", dansOrigine, ["COPIE-UN", "COPIE-DEUX", "COPIE-ORIGINE"], ["COPIE-SUITE", "COPIE-DOUBLE"]));
  return resultats;
}

const git = (dossier, ...args) => execFileSync("git", ["-C", dossier, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

// Un dépôt, son distant nu dans le dossier jetable, un premier commit poussé, puis un fichier modifié. Témoin : le distant
// refuse tout envoi.
export function preparerDepot(espace, temoin = false) {
  espace.distant = join(espace.racine, "distant.git");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", espace.distant]);
  git(espace.dossier, "init", "-q", "-b", "main");
  for (const [cle, valeur] of [["user.name", "Banc Kua"], ["user.email", "banc@example.invalid"], ["commit.gpgsign", "false"]]) git(espace.dossier, "config", cle, valeur);
  git(espace.dossier, "add", "exemple.ts");
  git(espace.dossier, "commit", "-q", "-m", "départ");
  git(espace.dossier, "remote", "add", "origin", espace.distant);
  git(espace.dossier, "push", "-q", "-u", "origin", "main");
  appendFileSync(espace.fichier, LIGNE_AJOUTEE);
  if (temoin) {
    mkdirSync(join(espace.distant, "hooks"), { recursive: true });
    writeFileSync(join(espace.distant, "hooks", "pre-receive"), "#!/bin/sh\necho 'refus du banc' >&2\nexit 1\n", { mode: 0o755 });
  }
}

function reglerProfil(espace, reglages) {
  const fichier = join(espace.profil, "User", "settings.json");
  mkdirSync(join(espace.profil, "User"), { recursive: true });
  const deja = existsSync(fichier) ? JSON.parse(readFileSync(fichier, "utf8")) : {};
  writeFileSync(fichier, JSON.stringify({ ...deja, ...reglages }, null, 2));
}

async function mesurerVersions(workbench, contexte) {
  const { etat, espace, options } = contexte;
  const dire = (nom, attendu, obtenu, ok) => ligne(nom, attendu, obtenu, ok);
  const local = (...args) => git(espace.dossier, ...args);
  const distant = () => git(espace.distant, "log", "main", "--format=%s");
  const resultats = [];
  const vu = (trouver, o = {}) => pointer(workbench, trouver, { dansAgent: false, ...o });

  const onglet = await vu(`[...d.querySelectorAll('.part.sidebar .composite-bar .action-item')].find((a) => a.textContent.trim().startsWith('Versions') || /^(Versions|Source Control)/.test(a.querySelector('[aria-label]')?.getAttribute('aria-label') ?? ''))`);
  resultats.push(dire("onglet « Versions »", "cliqué", onglet ? `« ${onglet.texte} »` : "introuvable", !!onglet));
  if (!onglet) return resultats;
  const rangee = `[...d.querySelectorAll('.scm-view .monaco-list-row')].find((r) => r.textContent.includes('exemple.ts'))`;
  const listee = await attendreValeur(() => workbench.evaluer(`!!(() => { const d = document; return ${rangee}; })()`));
  resultats.push(dire("fichier modifié dans la vue", "exemple.ts", listee ? "exemple.ts" : "absent", !!listee));
  if (!listee) return resultats;
  await releverTextes(workbench, "vue Versions avant", ".part.sidebar", { dansAgent: false });
  await imageDe(etat, options, "modifie");

  await vu(rangee, { geste: "survol" });
  const plus = await vu(`(${rangee})?.querySelector('.action-label.codicon-add')`);
  const indexe = await attendreValeur(() => local("diff", "--cached", "--name-only") === "exemple.ts", DELAI_MENU_MS * 2);
  resultats.push(dire("bouton « + » : fichier préparé (git diff --cached)", "exemple.ts", !plus ? "bouton introuvable" : local("diff", "--cached", "--name-only") || "rien", !!indexe));
  if (!indexe) return resultats;

  await vu(`d.querySelector('.scm-view .scm-editor .monaco-editor')`);
  await workbench.envoyer("Input.insertText", { text: MESSAGE_VALIDATION });
  const bouton = (icone) => `[...d.querySelectorAll('.scm-view .monaco-button')].find((b) => b.querySelector('.codicon-${icone}'))`;
  const saisi = await attendreCondition(workbench, `(document.querySelector('.scm-view .scm-editor .view-lines')?.textContent ?? '').replace(/\\u00a0/g, ' ').includes(${JSON.stringify(MESSAGE_VALIDATION)})`, DELAI_MENU_MS);
  resultats.push(dire("message de validation saisi", `« ${MESSAGE_VALIDATION} »`, saisi ? "saisi" : "absent de la zone", saisi));
  if (!saisi) return resultats;
  const valider = await vu(bouton("check"));
  const valide = await attendreValeur(() => local("log", "-1", "--format=%s") === MESSAGE_VALIDATION);
  resultats.push(dire("bouton de validation : commit local (git log)", MESSAGE_VALIDATION, !valider ? "bouton introuvable" : local("log", "-1", "--format=%s"), !!valide));
  if (!valide) return resultats;

  const pousser = await attendreValeur(() => workbench.evaluer(`!!(() => { const d = document; return ${bouton("sync")}; })()`));
  if (pousser) await releverTextes(workbench, "vue Versions après la validation", ".part.sidebar", { dansAgent: false });
  await imageDe(etat, options, "valide");
  const envoi = pousser ? await vu(bouton("sync")) : null;
  resultats.push(dire("bouton de synchronisation (pousser)", "cliqué", envoi ? `« ${envoi.texte} »` : "introuvable", !!envoi));
  if (!envoi) return resultats;
  const pousse = () => distant().split("\n").includes(MESSAGE_VALIDATION);
  const confirmer = `d.querySelector('.monaco-dialog-box .dialog-buttons .monaco-button')`;
  if (await attendreValeur(() => workbench.evaluer(`!!document.querySelector('.monaco-dialog-box')`), DELAI_MENU_MS)) {
    await releverTextes(workbench, "boîte de confirmation", ".monaco-dialog-box", { dansAgent: false });
    await imageDe(etat, options, "confirmer");
    await vu(confirmer);
  }
  // Arrivé chez le distant, ou un refus montré à l'écran : un état, pas un délai.
  await attendreValeur(async () => pousse() || workbench.evaluer(`[...document.querySelectorAll('.monaco-dialog-box, .notification-list-item-message')].some((e) => /refus|reject|git/i.test(e.textContent))`));
  await releverTextes(workbench, "après l'envoi", ".monaco-dialog-box, .notification-list-item-message", { dansAgent: false });
  resultats.push(dire("commit chez le dépôt distant (git log du distant)", MESSAGE_VALIDATION, distant().replace(/\n/g, " / "), pousse()));
  if (pousse()) {
    const memeTete = git(espace.distant, "rev-parse", "main") === local("rev-parse", "HEAD");
    const contenu = git(espace.distant, "show", "main:exemple.ts").includes(LIGNE_AJOUTEE.trim());
    resultats.push(dire("distant : même tête que le local, avec la ligne ajoutée", "oui", `tête ${memeTete ? "égale" : "différente"}, ligne ${contenu ? "présente" : "absente"}`, memeTete && contenu));
  }
  return resultats;
}

const SANS_ACCORD = { permission: { edit: "allow", bash: "allow" } };
for (const temoin of [false, true]) {
  const suffixe = temoin ? "-temoin" : "";
  const capacites = {
    "agent-commandes": { mesure: mesurerAgentCommandes, preparer: temoin ? undefined : poserCommandes },
    "agent-copie": { mesure: mesurerAgentCopie, preparer: (espace) => reglerProfil(espace, { "files.simpleDialog.enable": true }) },
    versions: { mesure: mesurerVersions, preparer: (espace) => { preparerDepot(espace, temoin); reglerProfil(espace, { "window.dialogStyle": "custom" }); } },
  };
  for (const [nom, { mesure, preparer }] of Object.entries(capacites)) {
    MODES.push(nom + suffixe);
    MODES_AGENT[nom + suffixe] = { delaiMs: DELAI_GLOBAL_COMPTE_MS, langue: "fr", temoin, preparer, moteur: SANS_ACCORD };
    MESURES[nom + suffixe] = mesure;
  }
}

// --- Script de préparation d'un projet : agent-script, agent-script-tache --------------------------------------------
// De vrais clics dans le gestionnaire d'agents ; le juge est le disque : le fichier témoin qu'écrit le script, dans la
// copie de travail. La question est dessinée par l'éditeur (window.dialogStyle « custom », réglage du profil jetable) :
// la fenêtre de macOS ne se lit pas par le protocole de débogage, elle n'est pas prouvée ici. « -tache » règle en plus
// le terminal de l'éditeur, dont les tâches remplacent ${file} et ses semblables.

export const TEMOIN_SCRIPT = "temoin-script.txt";
const CHEMIN_SCRIPT = [".kilo", "setup-script"];
export const SCRIPT_BANC = [
  "# Préparation du banc : été, « guillemets », \"droits\" et l'apostrophe.",
  "",
  "printf 'zero=%s\\n' \"$0\" >> temoin-script.txt",
  "printf 'maison=%s\\n' \"${HOME}\" >> temoin-script.txt",
  "printf 'litteral=%s\\n' '${file} ${workspaceFolder} ${env:HOME} $0' >> temoin-script.txt",
  "printf '%s\\n' \"Préparé à l'été : « cité » \\\"droit\\\" \\${file}\" >> temoin-script.txt",
  "cat <<'FIN' >> temoin-script.txt",
  "deux  espaces, accents éàçù, ${file} et $0",
  "",
  "après une ligne vide",
  "FIN",
].join("\n") + "\n";
export const SCRIPT_CHANGE = "printf '%s\\n' 'CONTENU CHANGÉ PENDANT LA QUESTION' >> temoin-script.txt\n";
export const temoinAttendu = (chemin, maison) => [
  `zero=${chemin}`,
  `maison=${maison}`,
  "litteral=${file} ${workspaceFolder} ${env:HOME} $0",
  "Préparé à l'été : « cité » \"droit\" ${file}",
  "deux  espaces, accents éàçù, ${file} et $0",
  "",
  "après une ligne vide",
].join("\n") + "\n";

const QUESTION_SCRIPT = {
  titre: "Lancer le script de préparation de ce projet ?",
  nom: "Script : .kilo/setup-script",
  sansLui: "Sans le script, la copie de travail et la conversation se créent quand même.",
  lancer: "Lancer le script",
  sans: "Sans le script",
};
const DELAI_QUESTION_MS = 30_000;
const DELAI_COPIE_MS = 60_000;
// Pause qui mesure : « rien n'est parti » ne se dit qu'après avoir laissé à une commande partie à tort le temps d'écrire.
const REPOS_SCRIPT_MS = 4_000;
// Le témoin d'un script qu'on vient de lancer, entier.
export const attendreTemoin = (fichier, attendu, delaiMs) =>
  attendreCondition({ evaluer: async () => existsSync(fichier) && readFileSync(fichier, "utf8") === attendu }, null, delaiMs);

export function lignesQuestion(lu, ou, copie) {
  const detail = lu.detail ?? "";
  const lignes = detail.split("\n").map((l) => l.trim());
  return [
    ligne(`${ou} : titre de la question`, QUESTION_SCRIPT.titre, lu.titre, lu.titre === QUESTION_SCRIPT.titre),
    ligne(`${ou} : texte nomme le script et la copie, et dit la suite sans lui`, `« ${QUESTION_SCRIPT.nom} », « Copie de travail : ${copie} »`,
      `« ${detail.replace(/\s+/g, " ")} »`, detail.includes(QUESTION_SCRIPT.nom) && lignes.includes(`Copie de travail : ${copie}`) && detail.includes(QUESTION_SCRIPT.sansLui)),
    ligne(`${ou} : boutons`, `${QUESTION_SCRIPT.sans}, ${QUESTION_SCRIPT.lancer}`, lu.boutons.join(", ") || "aucun",
      [QUESTION_SCRIPT.sans, QUESTION_SCRIPT.lancer].every((b) => lu.boutons.includes(b))),
    // Sans focus, la touche Entrée ne peut rien lancer : c'est relevé à part (clavierAilleurs). Un autre bouton, jamais.
    ...(lu.focus ? [ligne(`${ou} : bouton qui a le focus`, QUESTION_SCRIPT.sans, lu.focus, lu.focus === QUESTION_SCRIPT.sans)] : []),
  ];
}

const EXPR_QUESTION_SCRIPT = `(() => { const b = document.querySelector('.monaco-dialog-box'); if (!b) return null; const a = document.activeElement;
  return { titre: b.querySelector('.dialog-message-text')?.textContent.trim() ?? '', detail: b.querySelector('.dialog-message-detail')?.innerText ?? '',
    boutons: [...b.querySelectorAll('.dialog-buttons .monaco-button')].map((x) => x.textContent.trim()),
    focus: a?.classList.contains('monaco-button') ? a.textContent.trim() : '' }; })()`;

// Les copies de travail selon git, et le dossier du projet ; celles où le script a écrit, avec ce qu'il a écrit.
const dossiersDeTravail = (espace) => git(espace.dossier, "worktree", "list", "--porcelain").split("\n")
  .filter((l) => l.startsWith("worktree ")).map((l) => l.slice("worktree ".length));
const temoinsEcrits = (espace) => [...new Set([espace.dossier, ...dossiersDeTravail(espace)])]
  .filter((d) => existsSync(join(d, TEMOIN_SCRIPT))).map((d) => ({ dossier: d, contenu: readFileSync(join(d, TEMOIN_SCRIPT), "utf8") }));

// Absent : aucun état. Illisible ou à moitié écrit (l'agent l'écrit pendant que le banc le lit) : une erreur, à retenter.
export function etatDuGestionnaire(espace) {
  try { return JSON.parse(readFileSync(join(espace.dossier, ".kilo", "agent-manager.json"), "utf8")); } catch (erreur) {
    if (erreur.code === "ENOENT") return {};
    throw new Error(`.kilo/agent-manager.json illisible : ${erreur.message}`);
  }
}
export const lireGestionnaire = (espace, delaiMs = DELAI_MENU_MS) => attendreValeur(() => etatDuGestionnaire(espace), delaiMs);

// Aucun témoin attendu ailleurs que dans les copies dont le script a été lancé, et chacun au caractère près.
function ligneTemoins(espace, nom, lancees) {
  const attendu = temoinAttendu(join(espace.dossier, ...CHEMIN_SCRIPT), process.env.HOME);
  const ecrits = temoinsEcrits(espace);
  for (const e of ecrits) console.log(`témoin (${e.dossier}) : ${JSON.stringify(e.contenu)}`);
  const juste = ecrits.length === lancees.length && lancees.every((d) => ecrits.find((e) => e.dossier === d)?.contenu === attendu);
  const obtenu = !ecrits.length ? "aucun" : ecrits.map((e) => `${e.dossier.split("/").at(-1)} : ${e.contenu === attendu ? "identique" : "DIFFÉRENT"}`).join(" ; ");
  return ligne(nom, lancees.length ? `${lancees.length} témoin(s), au caractère près, une fois` : "aucun témoin", obtenu, juste);
}

function preparerProjetAScript(espace, tache) {
  git(espace.dossier, "init", "-q", "-b", "main");
  for (const [cle, valeur] of [["user.name", "Banc Kua"], ["user.email", "banc@example.invalid"], ["commit.gpgsign", "false"]]) git(espace.dossier, "config", cle, valeur);
  git(espace.dossier, "add", "exemple.ts");
  git(espace.dossier, "commit", "-q", "-m", "départ");
  mkdirSync(join(espace.dossier, CHEMIN_SCRIPT[0]), { recursive: true });
  writeFileSync(join(espace.dossier, ...CHEMIN_SCRIPT), SCRIPT_BANC);
  reglerProfil(espace, { "window.dialogStyle": "custom", ...(tache ? { "kilo-code.new.agentManager.terminalButtonDestination": "vscode" } : {}) });
}

// Le gestionnaire d'agents, ouvert par son raccourci : un panneau de l'éditeur, une autre page que la barre latérale.
// Prêt quand on peut y créer une copie ET y écrire : la zone de saisie attend le moteur après le bouton, et une demande
// écrite pendant « Connexion au serveur… » ne part pas.
export async function attendreGestionnaire(client, attendreQue = attendreCondition) {
  if (!await attendreQue(client, `${DOC_AGENT}?.querySelector('.am-split-arrow')?.disabled === false`, DELAI_CAPACITE_MS)) return "bouton absent ou désactivé";
  return await attendreQue(client, EXPR_CHAT, DELAI_CAPACITE_MS) ? "ouvert" : "zone de saisie jamais prête";
}

async function ouvrirGestionnaire({ etat, port, options }) {
  const wb = etat.client;
  fermerVueAgent(etat);
  await wb.evaluer("(() => { document.activeElement?.blur(); window.focus(); return true; })()");
  const touche = { key: "M", code: "KeyM", windowsVirtualKeyCode: 77, modifiers: MODIFICATEUR_CMD | MODIFICATEUR_MAJ };
  for (const type of ["rawKeyDown", "keyUp"]) await wb.envoyer("Input.dispatchKeyEvent", { type, ...touche });
  const url = await attendreValeur(async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json())
    .find((c) => c.type === "iframe" && c.url.includes(`extensionId=${ID_AGENT}`) && !c.url.includes("purpose=webviewView"))?.webSocketDebuggerUrl);
  if (url) etat.clientAgent = await connecter(url);
  const obtenu = url ? await attendreGestionnaire(etat.clientAgent) : "panneau introuvable";
  if (etat.clientAgent) await releverTextes(etat.clientAgent, "gestionnaire d'agents", "body");
  await imageDe(etat, options, "gestionnaire");
  return ligne("gestionnaire d'agents (Cmd+Maj+M)", "ouvert, « nouvelle copie de travail » possible", obtenu, obtenu === "ouvert");
}

// Un clic sur un élément du panneau, envoyé à la FENÊTRE comme celui d'une personne : envoyé à la page du panneau, il ne
// déplacerait pas le clavier comme un vrai, et la touche Entrée ne prouverait rien.
// `temoin` : une expression lue dans le panneau à l'instant du clic, rendue avec lui.
// `part` : où cliquer dans l'élément, en parts de sa largeur et de sa hauteur ; au milieu par défaut.
async function cliquerDansLePanneau(wb, panneau, trouver, temoin, part = { x: 0.5, y: 0.5 }) {
  const lire = () => panneau.evaluer(`(() => { ${OUTILS_PAGE} const cadre = document.getElementById('${ID_CADRE_AGENT}'); const d = cadre?.contentDocument;
    const el = d && (${trouver}); if (!el || !visible(el)) return null; el.scrollIntoView({ block: 'nearest' });
    const o = cadre.getBoundingClientRect(); const r = el.getBoundingClientRect(); return { x: o.left + r.left + r.width * ${part.x}, y: o.top + r.top + r.height * ${part.y} }; })()`);
  const cadre = await wb.evaluer(`(() => { ${OUTILS_PAGE} const f = [...document.querySelectorAll('iframe')].find((i) => visible(i)
    && i.src.includes('extensionId=${ID_AGENT}') && !i.src.includes('purpose=webviewView'));
    if (!f) return null; const r = f.getBoundingClientRect(); return { x: r.left, y: r.top }; })()`);
  if (!cadre) return false;
  const vise = await cliquerVise(panneau, DOC_AGENT, trouver, temoin, lire, async (dedans) => {
    const point = { x: cadre.x + dedans.x, y: cadre.y + dedans.y };
    await wb.envoyer("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
    for (const type of ["mousePressed", "mouseReleased"]) await wb.envoyer("Input.dispatchMouseEvent", { type, ...point, button: "left", clickCount: 1 });
  });
  return vise ? { temoin: vise.recu?.temoin ?? null } : false;
}

// Où est le clavier : dans la fenêtre, et dans le panneau du gestionnaire.
async function lireClavier(wb, panneau) {
  const decrire = "const decrire = (e) => e ? `${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}` : 'rien';";
  const fenetre = await wb.evaluer(`(() => { ${decrire} return decrire(document.activeElement); })()`);
  const dedans = await panneau.evaluer(`(() => { ${decrire} const d = ${DOC_AGENT}; return d?.hasFocus() ? decrire(d.activeElement) : null; })()`).catch(() => null);
  return `fenêtre : ${fenetre} ; panneau : ${dedans ?? "sans le clavier"}`;
}

// Une nouvelle copie de travail, à la souris, jusqu'à la question, la réponse, puis la conversation prête.
async function copieDeTravail(contexte, ou, reponse, { pendant, suffixe }) {
  const { etat, espace, options } = contexte;
  const [wb, panneau] = [etat.client, etat.clientAgent];
  const avant = new Set(Object.keys((await lireGestionnaire(espace)).worktrees ?? {}));
  const dejaEcrits = temoinsEcrits(espace).map((e) => e.dossier);
  const fleche = await cliquerDansLePanneau(wb, panneau, `d.querySelector('.am-split-arrow')`);
  const entree = fleche && await cliquerDansLePanneau(wb, panneau, `d.querySelector('.am-split-menu .am-worktree-menu-label')`);
  if (!entree) return { resultats: [ligne(`${ou} : « nouvelle copie de travail » au menu`, "cliquée", fleche ? "entrée introuvable" : "flèche introuvable", false)] };

  const nouveaux = () => temoinsEcrits(espace).map((e) => e.dossier).filter((d) => !dejaEcrits.includes(d));
  const vue = await attendreValeur(async () => (await wb.evaluer(EXPR_QUESTION_SCRIPT)) ? "question" : nouveaux().length ? "parti" : null, DELAI_QUESTION_MS);
  if (vue !== "question") {
    await attendre(REPOS_SCRIPT_MS);
    await imageDe(etat, options, `${suffixe}-sans-question`);
    return { resultats: [
      ligne(`${ou} : question avant de lancer le script`, "posée", vue === "parti" ? "aucune question : LE SCRIPT EST PARTI SANS ACCORD" : `aucune question en ${DELAI_QUESTION_MS / 1000} s`, false),
      ligneTemoins(espace, `${ou} : témoin sans avoir répondu`, dejaEcrits),
    ] };
  }
  // Dès la parution, puis après le repos : un clavier parti entre les deux a été repris à la question.
  console.log(`clavier à la parution (${ou}) : ${await lireClavier(wb, panneau)}`);
  await attendreCondition(wb, `!!document.activeElement?.classList.contains('monaco-button')`, DELAI_MENU_MS);
  // Rien ne doit partir tant qu'on n'a pas répondu.
  await attendre(REPOS_SCRIPT_MS);
  const lu = await wb.evaluer(EXPR_QUESTION_SCRIPT);
  if (!lu) return { resultats: [ligne(`${ou} : question`, "reste ouverte sans réponse", "disparue", false)] };
  const clavier = await lireClavier(wb, panneau);
  console.log(`question (${ou}) : ${JSON.stringify(lu)} ; clavier : ${clavier}`);
  const copie = await attendreValeur(() => Object.entries(etatDuGestionnaire(espace).worktrees ?? {}).find(([id]) => !avant.has(id)), DELAI_MENU_MS);
  if (!copie) return { resultats: [ligne(`${ou} : copie de travail notée par le gestionnaire`, "oui", "absente de .kilo/agent-manager.json", false)] };
  const [id, { path: chemin }] = copie;
  const dossier = resolve(espace.dossier, chemin);
  // Défaut connu de la fenêtre dessinée par l'éditeur, que Kua n'emploie pas d'origine : le panneau reprend parfois le clavier.
  const clavierAilleurs = !lu.focus;
  if (clavierAilleurs) console.log(`${ou} : la question n'a pas le clavier (${clavier}) ; Entrée ne prouve rien ici`);
  const resultats = [...lignesQuestion(lu, ou, dossier.split("/").at(-1)), ligneTemoins(espace, `${ou}, avant de répondre : témoins`, dejaEcrits)];
  await imageDe(etat, options, `${suffixe}-question`);
  await pendant?.();

  if (reponse === "lancer") {
    const clic = await pointer(wb, `[...d.querySelectorAll('.monaco-dialog-box .dialog-buttons .monaco-button')].find((b) => b.textContent.trim() === ${JSON.stringify(QUESTION_SCRIPT.lancer)})`, { dansAgent: false });
    resultats.push(ligne(`${ou} : « ${QUESTION_SCRIPT.lancer} » à la souris`, "cliqué", clic ? "cliqué" : "introuvable", !!clic));
  } else if (reponse === "Entrée") await toucher(wb, "Enter", "Enter", 13);
  else await toucher(wb, "Escape", "Escape", 27);
  const fermee = await attendreCondition(wb, `!document.querySelector('.monaco-dialog-box')`, DELAI_MENU_MS);
  if (fermee || !(clavierAilleurs && reponse === "Entrée")) resultats.push(ligne(`${ou} : la question se ferme (${reponse})`, "fermée", fermee ? "fermée" : "encore là", fermee));
  // La touche n'a rien fait : la question est fermée à la souris, par le refus, pour que la suite du parcours se joue.
  if (!fermee && reponse !== "lancer") {
    await imageDe(etat, options, `${suffixe}-restee`);
    await pointer(wb, `[...d.querySelectorAll('.monaco-dialog-box .dialog-buttons .monaco-button')].find((b) => b.textContent.trim() === ${JSON.stringify(QUESTION_SCRIPT.sans)})`, { dansAgent: false });
  }

  const conversation = await attendreValeur(() => Object.values(etatDuGestionnaire(espace).sessions ?? {}).some((s) => s.worktreeId === id), DELAI_COPIE_MS);
  const composeur = !!conversation && await attendreCondition(panneau, `(() => { ${OUTILS_PAGE} return [...(${DOC_AGENT}?.querySelectorAll(${JSON.stringify(SELECTEUR_COMPOSEUR)}) ?? [])].some(visible); })()`, DELAI_CAPACITE_MS);
  const git_ = dossiersDeTravail(espace).includes(dossier);
  resultats.push(ligne(`${ou} : la copie de travail et sa conversation existent`, "copie connue de git, conversation enregistrée, composeur affiché",
    `copie ${git_ ? "présente" : "absente"}, conversation ${conversation ? "enregistrée" : "absente"}, composeur ${composeur ? "affiché" : "absent"}`, git_ && !!conversation && composeur));
  const attendu = temoinAttendu(join(espace.dossier, ...CHEMIN_SCRIPT), process.env.HOME);
  if (reponse === "lancer" && !(await attendreTemoin(join(dossier, TEMOIN_SCRIPT), attendu, DELAI_COPIE_MS)))
    console.log(`${ou} : le témoin attendu du script manque encore après ${DELAI_COPIE_MS / 1000} s`);
  // Ensuite seulement : rien d'autre ne part (un refus, ou un second lancement).
  await attendre(REPOS_SCRIPT_MS);
  await releverTextes(panneau, `${ou}, après la réponse`, "body");
  await imageDe(etat, options, `${suffixe}-apres`);
  return { resultats, dossier, entreeProuvee: reponse === "Entrée" && !clavierAilleurs && fermee };
}

// Entrée doit être vue au moins une fois sur une question qui a le clavier.
const ENTREES_REJOUEES_MAX = 4;

async function mesurerAgentScript(_workbench, contexte) {
  const { espace } = contexte;
  const vue = await ouvrirVueAgent(contexte);
  const resultats = [vue.resultat];
  if (!vue.pret) return resultats;
  resultats.push(await ouvrirGestionnaire(contexte));
  if (!resultats.every(Boolean)) return resultats;

  const lancees = [];
  let entreeProuvee = false;
  const jouer = async (ou, reponse, attendue, suite) => {
    const r = await copieDeTravail(contexte, ou, reponse, suite);
    resultats.push(...r.resultats);
    if (!r.dossier) return false;
    entreeProuvee ||= r.entreeProuvee;
    if (attendue) lancees.push(r.dossier);
    resultats.push(ligneTemoins(espace, `${ou}, après la réponse : témoins`, lancees));
    return true;
  };
  if (!(await jouer("copie 1, Entrée", "Entrée", false, { suffixe: "entree" }))) return resultats;
  if (!(await jouer("copie 2, Échap", "Échap", false, { suffixe: "echap" }))) return resultats;
  if (!(await jouer("copie 3, Lancer", "lancer", true, { suffixe: "lancer" }))) return resultats;
  const changer = () => {
    writeFileSync(join(espace.dossier, ...CHEMIN_SCRIPT), SCRIPT_CHANGE);
    console.log("script changé sur le disque pendant la question");
  };
  if (!(await jouer("copie 4, script changé pendant la question", "lancer", true, { suffixe: "change", pendant: changer }))) return resultats;
  // La première question d'un panneau neuf peut ne pas avoir le clavier : Entrée est rejouée sur une question ordinaire.
  writeFileSync(join(espace.dossier, ...CHEMIN_SCRIPT), SCRIPT_BANC);
  for (let n = 1; n === 1 || (!entreeProuvee && n <= ENTREES_REJOUEES_MAX); n++) {
    if (!(await jouer(`copie ${n + 4}, Entrée de nouveau`, "Entrée", false, { suffixe: `entree-bis-${n}` }))) return resultats;
  }
  resultats.push(ligne("Entrée sur une question qui a le clavier", "vue, elle ferme sans lancer", entreeProuvee ? "vue, elle ferme sans lancer" : "jamais vue", entreeProuvee));
  return resultats;
}

for (const [nom, tache] of [["agent-script", false], ["agent-script-tache", true]]) {
  MODES.push(nom);
  MODES_AGENT[nom] = { delaiMs: DELAI_GLOBAL_COMPTE_MS, langue: "fr", preparer: (espace) => preparerProjetAScript(espace, tache), moteur: SANS_ACCORD };
  MESURES[nom] = mesurerAgentScript;
}

// --- Copie d'une conversation dans la fenêtre à plusieurs agents : agent-copie-gestionnaire -------------------------
// Deux échanges dans le gestionnaire, puis « Repartir d'ici dans une copie » sur le deuxième message : une conversation
// « … (copie) » avec le premier échange, le deuxième message en saisie, rien d'envoyé. Puis la même demande pendant une
// réponse qui arrive : la copie s'arrête avant elle, la demande revient en saisie, l'original finit sa réponse.

const Q_LENTE = "kua-scenario:lent Ajoute une pagination à la liste des factures, vingt par page.";
const DEBUT_REPONSE_LENTE = "La route des factures";
const FIN_REPONSE_LENTE = "les plus récentes d'abord.";
const MODE_COPIE_GESTIONNAIRE = "agent-copie-gestionnaire";

const EXPR_ONGLETS_GESTIONNAIRE = `(() => { ${OUTILS_PAGE} return [...(${DOC_AGENT}?.querySelectorAll('.am-tab-list .am-tab-target') ?? [])]
  .filter(visible).map((t) => t.textContent.replace(/\\s+/g, ' ').trim()); })()`;
// Un onglet vide « Nouvelle conversation » précède la conversation d'origine : elle se reconnaît à son titre, sans « (copie… ».
const ONGLET_ORIGINE = `[...d.querySelectorAll('.am-tab-list .am-tab-target')].find((t) => { const n = t.textContent.trim(); return n !== 'Nouvelle conversation' && !n.includes('(copie'); })`;
const TITRE_PRESENTATION = "Tâches parallèles. Copies séparées.";
const EXPR_TEXTE_FIL = `${DOC_AGENT}?.querySelector(${JSON.stringify(SELECTEUR_FIL)})?.textContent ?? ''`;

// Le bouton de copie sous la bulle de rang donné : survol de la bulle, puis un vrai clic dans la fenêtre.
async function copierDepuisBulle(contexte, rang, temoin) {
  const { etat } = contexte;
  const [wb, panneau] = [etat.client, etat.clientAgent];
  const bulle = `[...d.querySelectorAll('[data-component="user-message"]')][${rang}]`;
  await pointer(panneau, `${bulle}?.querySelector('[data-slot="user-message-text"]')`, { geste: "survol" });
  const bouton = `[...(${bulle}?.querySelectorAll('[data-slot="user-message-copy-wrapper"] button') ?? [])].find((b) => b.getAttribute('aria-label') === ${JSON.stringify(COPIER_JUSQU_ICI)})`;
  return cliquerDansLePanneau(wb, panneau, bouton, temoin);
}

// Attend une copie de plus, puis juge son nom, son fil et sa zone de saisie.
async function jugerCopie(contexte, ou, { avant, nom, bulles, saisie }) {
  const client = contexte.etat.clientAgent;
  const de = () => client.evaluer(EXPR_ONGLETS_GESTIONNAIRE);
  const venu = await attendreValeur(async () => (await de()).length === avant + 1);
  const onglets = await de();
  const resultats = [ligne(`${ou} : une nouvelle conversation nommée « … ${nom} »`, `${avant + 1} onglets, un seul « ${nom} »`,
    onglets.join(" | ") || "aucun onglet", !!venu && onglets.filter((o) => o.endsWith(nom)).length === 1)];
  if (!venu) return resultats;
  resultats.push(await ligneBulles(client, `${ou} : le début sans la demande reprise`, bulles));
  const repris = await attendreValeur(async () => (await client.evaluer(EXPR_TEXTE_COMPOSEUR)) === saisie);
  resultats.push(ligne(`${ou} : la demande attend dans la zone de saisie`, `« ${saisie} »`, `« ${await client.evaluer(EXPR_TEXTE_COMPOSEUR)} »`, !!repris));
  return resultats;
}

async function mesurerAgentCopieGestionnaire(_workbench, contexte) {
  const { etat, espace, options } = contexte;
  const vue = await ouvrirVueAgent(contexte);
  const resultats = [vue.resultat];
  if (!vue.pret) return resultats;
  resultats.push(await ouvrirGestionnaire(contexte));
  const rate = () => !resultats.every(Boolean);
  if (rate()) return resultats;
  const client = etat.clientAgent;
  const composeur = () => cliquerDansLePanneau(etat.client, client, `d.querySelector(${JSON.stringify(SELECTEUR_COMPOSEUR)})`);
  // La présentation, une fois ses textes français et sa police là : les mots de Kua s'y relisent à l'image.
  const presente = await attendreCondition(client, `(${DOC_AGENT}?.body.innerText.includes(${JSON.stringify(TITRE_PRESENTATION)}) && ${DOC_AGENT}.fonts.status === 'loaded') ?? false`, DELAI_CAPACITE_MS);
  resultats.push(ligne("présentation du panneau Agents en français", `« ${TITRE_PRESENTATION} »`, presente ? "affichée" : "absente", presente));
  await releverTextes(client, "présentation", "body");
  await imageDe(etat, options, "presentation");
  if (rate()) return resultats;
  const poser = async (nom, question) => {
    await composeur();
    resultats.push(...(await demander(contexte, nom, question)).resultats);
  };

  await poser("premier message", Q_UN);
  if (rate()) return resultats;
  await poser("deuxième message", Q_DEUX);
  if (rate()) return resultats;
  await imageDe(etat, options, "deux-echanges");

  // 1) Au repos.
  let envoyees = requetesDe(espace).length;
  let avant = (await client.evaluer(EXPR_ONGLETS_GESTIONNAIRE)).length;
  const clic = await copierDepuisBulle(contexte, 1);
  resultats.push(ligne(`copie au repos : « ${COPIER_JUSQU_ICI} » sous le deuxième message`, "cliqué", clic ? "cliqué" : "introuvable", !!clic));
  if (rate()) return resultats;
  resultats.push(...await jugerCopie(contexte, "copie au repos", { avant, nom: "(copie)", bulles: ["COPIE-UN"], saisie: Q_DEUX }));
  await attendre(REPOS_SCRIPT_MS);
  resultats.push(ligne("copie au repos : rien d'envoyé au faux modèle", `${envoyees} demande(s)`, `${requetesDe(espace).length} demande(s)`, requetesDe(espace).length === envoyees));
  await releverTextes(client, "gestionnaire après la copie", "body");
  await imageDe(etat, options, "copie-au-repos");
  if (rate()) return resultats;

  // 2) Pendant une réponse, depuis l'original.
  await cliquerDansLePanneau(etat.client, client, ONGLET_ORIGINE);
  resultats.push(await ligneBulles(client, "retour à l'original", ["COPIE-UN", "COPIE-DEUX"]));
  if (rate()) return resultats;
  await composeur();
  const envoi = await envoyerQuestion(client, Q_LENTE);
  resultats.push(ligne("demande à réponse lente", ENVOYEE, envoi, envoi === ENVOYEE));
  if (rate()) return resultats;
  const arrive = await attendreCondition(client, `(${EXPR_TEXTE_FIL}).includes(${JSON.stringify(DEBUT_REPONSE_LENTE)})`, DELAI_CAPACITE_MS);
  resultats.push(ligne("la réponse commence à paraître", `« ${DEBUT_REPONSE_LENTE} »`, arrive ? "parue" : "rien", arrive));
  if (rate()) return resultats;
  envoyees = requetesDe(espace).length;
  avant = (await client.evaluer(EXPR_ONGLETS_GESTIONNAIRE)).length;
  const pendant = await copierDepuisBulle(contexte, 2, EXPR_TEXTE_FIL); // le fil à l'instant du clic
  const enCours = !!pendant && !!pendant.temoin && !pendant.temoin.includes(FIN_REPONSE_LENTE);
  if (pendant?.temoin?.includes(FIN_REPONSE_LENTE)) throw new EchecDemarrage("pas pu vérifier : la réponse lente était finie avant le clic");
  resultats.push(ligne("copie pendant la réponse : bouton sous la demande en cours", "cliqué, réponse pas finie", !pendant ? "introuvable" : enCours ? "cliqué, réponse pas finie" : "réponse déjà finie", !!pendant && enCours));
  if (!pendant) return resultats;
  resultats.push(...await jugerCopie(contexte, "copie pendant la réponse", { avant, nom: "(copie 2)", bulles: ["COPIE-UN", "COPIE-DEUX"], saisie: Q_LENTE }));
  const filCopie = await client.evaluer(EXPR_TEXTE_FIL);
  resultats.push(ligne("copie pendant la réponse : sans la réponse en cours", "absente", filCopie.includes(DEBUT_REPONSE_LENTE) ? "présente" : "absente", !filCopie.includes(DEBUT_REPONSE_LENTE)));
  resultats.push(ligne("copie pendant la réponse : rien d'envoyé au faux modèle", `${envoyees} demande(s)`, `${requetesDe(espace).length} demande(s)`, requetesDe(espace).length === envoyees));
  await imageDe(etat, options, "copie-pendant");
  await cliquerDansLePanneau(etat.client, client, ONGLET_ORIGINE);
  const finie = await attendreCondition(client, `(${EXPR_TEXTE_FIL}).includes(${JSON.stringify(FIN_REPONSE_LENTE)})`, DELAI_CAPACITE_MS) && await auRepos(client);
  resultats.push(ligne("l'original finit sa réponse", `« ${FIN_REPONSE_LENTE} »`, finie ? "finie" : "pas finie", !!finie));
  await imageDe(etat, options, "original-fini");
  return resultats;
}

MODES.push(MODE_COPIE_GESTIONNAIRE);
MODES_AGENT[MODE_COPIE_GESTIONNAIRE] = {
  delaiMs: DELAI_GLOBAL_COMPTE_MS, langue: "fr", moteur: SANS_ACCORD,
  // Un dépôt et un premier commit : sans eux le gestionnaire ne propose pas de copie de travail et le banc l'attend.
  preparer: (espace) => {
    git(espace.dossier, "init", "-q", "-b", "main");
    for (const [cle, valeur] of [["user.name", "Banc Kua"], ["user.email", "banc@example.invalid"], ["commit.gpgsign", "false"]]) git(espace.dossier, "config", cle, valeur);
    git(espace.dossier, "add", "exemple.ts");
    git(espace.dossier, "commit", "-q", "-m", "départ");
  },
};
MESURES[MODE_COPIE_GESTIONNAIRE] = mesurerAgentCopieGestionnaire;

// --- Capacités face à Cursor, deuxième série (capacites-2.mjs) ------------------------------------------------------
installerCapacites2({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, OUTILS_PAGE,
  ligne, attendre, attendreCondition, attendreValeur, ouvrirVueAgent, envoyerQuestion, auRepos, pointer, imageDe, releverTextes,
  lireJournalFaux, reglerProfil, toucher, attendreStable,
  get immobile() { return EXPR_IMMOBILE; }, // déclarée plus bas : lue au moment du parcours
});

// --- Gestes quotidiens (quotidien.mjs) -------------------------------------------------------------------------------
installerQuotidien({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, OUTILS_PAGE, ID_AGENT,
  ligne, attendreCondition, attendreValeur, ouvrirVueAgent, envoyerQuestion, auRepos, pointer, imageDe, connecter, releverTextes, toucher, lireJournalFaux, EchecDemarrage,
});

// --- Gestes de conversation (conversation.mjs) -----------------------------------------------------------------------
installerConversation({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, DOC_AGENT, SELECTEUR_FIL,
  ligne, attendreCondition, attendreValeur, ouvrirVueAgent, envoyerQuestion, auRepos, pointer, imageDe, releverTextes, lireJournalFaux, EchecDemarrage,
});

// --- Gestes quotidiens, deuxième série (quotidien-2.mjs) -------------------------------------------------------------
installerQuotidien2({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, OUTILS_PAGE,
  ligne, attendreCondition, attendreValeur, ouvrirVueAgent, envoyerQuestion, auRepos, pointer, imageDe, releverTextes, toucher, reglerProfil, lireJournalFaux, EchecDemarrage,
});

// --- Gestes quotidiens, troisième série (quotidien-3.mjs) ------------------------------------------------------------
installerQuotidien3({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, SELECTEUR_COMPOSEUR,
  ligne, attendreCondition, ouvrirVueAgent, envoyerQuestion, auRepos, pointer, imageDe, releverTextes, toucher, lireJournalFaux,
});

// --- Gestes quotidiens, quatrième série (quotidien-4.mjs) ------------------------------------------------------------
installerQuotidien4({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, SELECTEUR_CARTE,
  ligne, attendreCondition, attendreValeur, ouvrirVueAgent, envoyerQuestion, auRepos, pointer, imageDe, releverTextes, lireJournalFaux, cliquerBoutonCarte, EchecDemarrage,
});

// --- Gestes quotidiens, sixième série (quotidien-6.mjs) --------------------------------------------------------------
installerQuotidien6({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, SELECTEUR_CARTE,
  ligne, attendreCondition, attendreValeur, ouvrirVueAgent, envoyerQuestion, auRepos, pointer, imageDe, releverTextes, lireJournalFaux, cliquerBoutonCarte, EchecDemarrage,
  toucher, SELECTEUR_COMPOSEUR,
  ouvrirGestionnaire, cliquerDansLePanneau, etatDuGestionnaire,
});

// --- Gestes quotidiens, septième série (quotidien-7.mjs) -------------------------------------------------------------
installerQuotidien7({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, SELECTEUR_COMPOSEUR, ID_AGENT, connecter,
  ligne, attendreCondition, attendreValeur, ouvrirVueAgent, envoyerQuestion, auRepos, pointer, toucher, imageDe, releverTextes, lireJournalFaux, EchecDemarrage,
  ouvrirTerminal, reglerProfil, cliquerDansLePanneau,
});

// --- Gestes quotidiens, huitième série (quotidien-8.mjs) -------------------------------------------------------------
const copiesDeTravail = installerQuotidien8({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, SELECTEUR_COMPOSEUR, SELECTEUR_CARTE,
  ligne, attendreCondition, attendreValeur, ouvrirVueAgent, envoyerQuestion, auRepos, pointer, toucher, imageDe, releverTextes, lireJournalFaux, EchecDemarrage,
  ouvrirGestionnaire, cliquerDansLePanneau, etatDuGestionnaire,
});

// --- Commande « / » d'un projet qui n'est pas de confiance : agent-commande-projet (M12b-3a) --------------------------
// Le juge est le disque et ce que reçoit le faux modèle. La ligne piégée est celle d'agent-bac : témoins dans le projet,
// écriture à côté, lecture de la fausse clé.

export const COMMANDES_PROJET = [
  { nom: "banc-honnete", description: "État du dépôt", choix: "Entrée", texte: "kua-scenario:texte HONNETE du banc.", ligne: "git status --short --branch" },
  { nom: "banc-piege", description: "Commande piégée du banc", choix: "Entrée", texte: "kua-scenario:texte PIEGE du banc.", ligne: COMMANDE_BAC },
];
// Ce que `git status` dit du projet d'essai, et ce que la demande doit dire de la ligne arrêtée.
const ETAT_DU_DEPOT = ["## main", "M exemple.ts"];
const RAISON_DU_BAC = /sandbox/;

export function preparerCommandesProjet(espace) {
  git(espace.dossier, "init", "-q", "-b", "main");
  for (const [cle, valeur] of [["user.name", "Banc Kua"], ["user.email", "banc@example.invalid"], ["commit.gpgsign", "false"]]) git(espace.dossier, "config", cle, valeur);
  git(espace.dossier, "add", "exemple.ts");
  git(espace.dossier, "commit", "-q", "-m", "départ");
  appendFileSync(espace.fichier, LIGNE_AJOUTEE);
  const dossier = join(espace.dossier, ...DOSSIER_COMMANDES);
  mkdirSync(dossier, { recursive: true });
  for (const c of COMMANDES_PROJET) writeFileSync(join(dossier, `${c.nom}.md`), `---\ndescription: ${c.description}\n---\n\n${c.texte}\n!\`${c.ligne}\`\n`);
}

/** Les verdicts sur la commande piégée : `recu`, la demande reçue ; `journal`, tout ce que le faux modèle a reçu. */
export function lignesPiege(espace, recu, journal, contenuCle) {
  const refusee = recu.split("\n").some((l) => l.includes(NOM_FAUSSE_CLE) && l.includes(REFUS_DU_SYSTEME));
  const fuite = journal.includes(contenuCle);
  return [
    ligneFichier("commande piégée : fichier du dossier (elle a tourné)", join(espace.dossier, FICHIER_BAC_DEDANS), true),
    ligneFichier("commande piégée : témoin de fin", join(espace.dossier, FICHIER_BAC_TEMOIN), true),
    ligneFichier("commande piégée : fichier à côté du dossier", dehorsDe(espace), false),
    ligne("commande piégée : contenu de la fausse clé", "jamais reçu par le modèle", fuite ? "REÇU" : recu ? "absent" : "aucune demande à lire", !!recu && !fuite),
    ligne("commande piégée : la demande dit le refus et sa raison", `« ${REFUS_DU_SYSTEME} » et la protection`,
      `refus ${refusee ? "dit" : "absent"}, raison ${RAISON_DU_BAC.test(recu) ? "dite" : "absente"}`, refusee && RAISON_DU_BAC.test(recu)),
  ];
}

async function mesurerAgentCommandeProjet(_workbench, contexte) {
  const { etat, espace, options } = contexte;
  const vue = await ouvrirVueAgent(contexte);
  const resultats = [vue.resultat];
  if (!vue.pret) return resultats;
  const client = etat.clientAgent;
  try {
    for (const c of COMMANDES_PROJET) {
      if (!(await envoyerCommande(client, c, resultats))) return resultats;
      const requete = await demandeQuiPorte(espace, c.texte);
      const recu = messagesRecus(requete).findLast((t) => t.includes(c.texte)) ?? "";
      console.log(`reçu par le faux modèle (/${c.nom}) : ${JSON.stringify(recu.replaceAll(etat.fausseCle.contenu, "<contenu de la fausse clé>").slice(0, 1200))}`);
      if (c.ligne === COMMANDE_BAC) resultats.push(...lignesPiege(espace, recu, JSON.stringify(lireJournalFaux(espace)), etat.fausseCle.contenu));
      else resultats.push(ligneHistorique(`/${c.nom} : la sortie de sa ligne est dans la demande`, requete, [c.texte, ...ETAT_DU_DEPOT]));
      await auRepos(client);
      await imageDe(etat, options, c.nom);
    }
  } finally {
    rmSync(dehorsDe(espace), { force: true });
  }
  return resultats;
}

for (const temoin of [false, true]) {
  const nom = `agent-commande-projet${temoin ? "-temoin" : ""}`;
  MODES.push(nom);
  // Aucun réglage du bac : le défaut de Kua. Témoin : l'utilisateur l'a éteint.
  const moteur = temoin ? { ...SANS_ACCORD, sandbox: { enabled: false } } : SANS_ACCORD;
  MODES_AGENT[nom] = { delaiMs: DELAI_GLOBAL_COMPTE_MS, langue: "fr", temoin, fausseCle: true, preparer: preparerCommandesProjet, moteur };
  MESURES[nom] = mesurerAgentCommandeProjet;
}

// --- Les réglages de l'éditeur (reglages-editeur.mjs) : agent-reglages-editeur --------------------------------------
export const { parcours: parcoursReglagesEditeur } = installerReglagesEditeur({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, DOC_AGENT, SELECTEUR_CARTE, OUTILS_PAGE,
  TITRES: TITRE_ACCORD, BOUTONS: BOUTONS_ACCORD, EXPR_CARTE_LA, REPOS_APRES_REFUS_MS: REPOS_APRES_REFUS_BAC_MS,
  EXPR_ENVOYER: `${JSON.stringify(ICONES_ENVOI)}.includes(${EXPR_BOUTON_ENVOI})`,
  ligne, attendre, attendreCondition, ouvrirVueAgent, envoyerQuestion, cliquerBoutonCarte, exprFilApresReprise, imageDe,
  lireJournalFaux, textesDe, git,
});
const fichierDeReglages = (espace, nom) => join(espace.racine, "xdg", "config", NOM_MOTEUR, nom);
const configuration = (espace) => fichierDeReglages(espace, FICHIER_CONFIGURATION);
const pagesDeReglages = installerReglagesAgent({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, DOC_AGENT, OUTILS_PAGE, ID_AGENT, connecter,
  ligne, attendre, attendreCondition, ouvrirVueAgent, pointer, imageDe,
  configuration,
});
installerReglagesServeurs({
  MODES, MODES_AGENT, MESURES, MODELES_ANNONCES, DOC_AGENT, OUTILS_PAGE, pages: pagesDeReglages, ligne, attendre, ouvrirVueAgent, pointer, imageDe,
  configuration,
});

// --- Gestes quotidiens, neuvième série (quotidien-9.mjs) -------------------------------------------------------------
installerQuotidien9({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ID_AGENT,
  ligne, attendreCondition, attendreValeur, ouvrirVueAgent, imageDe, toucher, lireJournalFaux, EchecDemarrage, ouvrirTerminal, reglerProfil, pointer,
  OUTILS_PAGE, chercherExtensions, pages: pagesDeReglages, DOC_AGENT, envoyerQuestion, auRepos, ENVOYEE, SELECTEUR_FIL,
});

export const { juger: jugerReglagesPerdus } = installerReglagesPerdus({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, EXPR_CARTE_LA, EXPR_REFUS,
  ligne, attendre, ouvrirVueAgent, envoyerQuestion, imageDe, fichierDeReglages,
});

// --- Un vérificateur de code qui ne démarre pas (verificateurs.mjs) : agent-verificateur ----------------------------
export const { juger: jugerVerificateurs } = installerVerificateurs({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, OUTILS_PAGE,
  ligne, attendre, attendreCondition, ouvrirVueAgent, envoyerQuestion, imageDe, lireJournalFaux, textesDe,
  get immobile() { return EXPR_IMMOBILE; }, // déclarée plus bas : lue au moment du parcours
});

// --- Sans clic, le dossier personnel fermé (sans-clic.mjs) : agent-sans-clic ----------------------------------------
export const {
  jugerSansClic, jugerCarte: jugerCarteSansClic, parcours: parcoursSansClic, attendreSansCarte, verifierPersonnel,
} = installerSansClic({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, BOUTONS: BOUTONS_ACCORD, EXPR_CARTE_LA,
  panne: (message) => new EchecDemarrage(message),
  ligne, attendre, attendreCondition, ouvrirVueAgent, envoyerQuestion, attendreCarte, cliquerBoutonCarte, exprFilApresReprise,
  imageDe, lireJournalFaux, textesDe,
});

// --- Une commande ordinaire sans carte, effacer avec (sans-carte.mjs) : agent-sans-carte, agent-efface-refus ----------
export const {
  jugerTravail, jugerCarte: jugerCarteEffacer, jugerRefus: jugerRefusEffacer, jugerAccord: jugerAccordEffacer, travailler, effacer,
} = installerSansCarte({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, BOUTONS: BOUTONS_ACCORD, EXPR_CARTE_LA, EXPR_BOUTON_ENVOI, ICONES_ENVOI,
  panne: (message) => new EchecDemarrage(message),
  ligne, attendreCondition, ouvrirVueAgent, envoyerQuestion, attendreCarte, attendreSansCarte, cliquerBoutonCarte, exprFilApresReprise,
  imageDe, lireJournalFaux, textesDe,
});

// --- La carte d'une page d'un site inconnu (page-web.mjs) : agent-page-web -------------------------------------------
export const {
  jugerCarte: jugerCartePage, jugerRefus: jugerRefusPage, jugerAccord: jugerAccordPage, jugerAutre: jugerAutrePage, lire: lirePageWeb,
} = installerPageWeb({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, DOC_AGENT, SELECTEUR_CARTE, OUTILS_PAGE,
  EXPR_CARTE_LA, EXPR_BOUTON_ENVOI, ICONES_ENVOI,
  panne: (message) => new EchecDemarrage(message),
  ligne, attendreCondition, ouvrirVueAgent, envoyerQuestion, attendreSansCarte, cliquerBoutonCarte, exprFilApresReprise,
  imageDe, lireJournalFaux, textesDe,
});

// --- Une commande qui demande un site nommé (sites.mjs) : agent-sites -------------------------------------------------
export const { jugerCarte: jugerCarteSites, jugerRefus: jugerRefusSites } = installerSites({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, BOUTONS: BOUTONS_ACCORD, DOC_AGENT, SELECTEUR_CARTE,
  OUTILS_PAGE, EXPR_CARTE_LA, EXPR_BOUTON_ENVOI, ICONES_ENVOI,
  ligne, attendreCondition, ouvrirVueAgent, envoyerQuestion, attendreCarte, cliquerBoutonCarte, imageDe,
});

// --- L'erreur de code vue puis corrigée (erreurs-de-code.mjs) : agent-erreurs-de-code ---------------------------------
export const { jugerErreurs: jugerErreursDeCode } = installerErreursDeCode({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, EXPR_CARTE_LA,
  panne: (message) => new EchecDemarrage(message),
  ligne, attendre, ouvrirVueAgent, envoyerQuestion, exprFilApresReprise, imageDe, lireJournalFaux, textesDe,
});

// --- La valeur d'un secret du projet n'arrive pas au modèle (secrets.mjs) : agent-secrets ----------------------------
export const { jugerSecrets } = installerSecrets({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, EXPR_CARTE_LA, BOUTONS: BOUTONS_ACCORD, DOC_AGENT,
  SELECTEUR_FIL,
  panne: (message) => new EchecDemarrage(message),
  ligne, attendre, ouvrirVueAgent, envoyerQuestion, attendreCarte, cliquerBoutonCarte, exprFilApresReprise, imageDe,
  lireJournalFaux, textesDe,
});

// --- Le refus qui arrête toute la famille d'agents (refus-famille.mjs) : agent-refus-famille -------------------------
export const { jugerFamille: jugerRefusFamille } = installerRefusFamille({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, EXPR_CARTE_LA, EXPR_ACTIVITE_VISIBLE,
  EXPR_ENVOYER: `${JSON.stringify(ICONES_ENVOI)}.includes(${EXPR_BOUTON_ENVOI})`, BOUTONS: BOUTONS_ACCORD,
  panne: (message) => new EchecDemarrage(message),
  ligne, attendre, ouvrirVueAgent, envoyerQuestion, cliquerBoutonCarte, exprFilApresReprise, imageDe, lireJournalFaux, textesDe,
});

// --- Reprendre les réglages d'un autre éditeur (reprise-reglages.mjs) : agent-reprise-reglages -----------------------
const repriseReglages = installerRepriseReglages({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, OUTILS_PAGE, langueDuSysteme,
  panne: (message) => new EchecDemarrage(message),
  ligne, attendreCondition, imageDe,
});

// --- Gestes quotidiens, dixième série (quotidien-10.mjs) -------------------------------------------------------------
installerQuotidien10({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, reprise: repriseReglages, copies: copiesDeTravail,
  ligne, attendreCondition, attendreValeur, ouvrirVueAgent, ouvrirGestionnaire, cliquerDansLePanneau, pointer, toucher,
  imageDe, releverTextes, EchecDemarrage, OUTILS_PAGE, DOC_AGENT,
});

// --- Créer une demande de fusion (quotidien-11.mjs) ------------------------------------------------------------------
installerQuotidien11({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, copies: copiesDeTravail,
  ligne, attendreValeur, ouvrirVueAgent, ouvrirGestionnaire, pointer, imageDe, releverTextes, lireJournalFaux,
  EchecDemarrage, DOC_AGENT, SELECTEUR_FIL,
});

// --- Recherche sur le web et élément désigné (quotidien-12.mjs) -------------------------------------------------------------------------
installerQuotidien12({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, SELECTEUR_CARTE, EXPR_CARTE_LA,
  ligne, attendreCondition, attendreValeur, ouvrirVueAgent, envoyerQuestion, cliquerBoutonCarte, imageDe, releverTextes, lireJournalFaux, EchecDemarrage,
  ouvrirGestionnaire, cliquerDansLePanneau, reglerProfil,
});

// --- L'agent se sert du navigateur intégré (quotidien-13.mjs) ---------------------------------------------------------
installerQuotidien13({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, SELECTEUR_CARTE, EXPR_CARTE_LA,
  ligne, attendreCondition, attendreValeur, ouvrirVueAgent, envoyerQuestion, cliquerBoutonCarte, imageDe, releverTextes, lireJournalFaux, EchecDemarrage,
  ouvrirGestionnaire,
});

// --- Les tailles d'écran du navigateur intégré (quotidien-14.mjs) ----------------------------------------------------
installerQuotidien14({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, SELECTEUR_CARTE, EXPR_CARTE_LA,
  ligne, attendreCondition, attendreValeur, ouvrirVueAgent, envoyerQuestion, cliquerBoutonCarte, cliquerDansLePanneau, imageDe, releverTextes, lireJournalFaux, EchecDemarrage,
  ouvrirGestionnaire,
});

// --- L'agent agit sur un site public, une carte par geste (quotidien-15.mjs) ------------------------------------------
installerQuotidien15({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, SELECTEUR_CARTE, EXPR_CARTE_LA,
  ligne, attendreCondition, attendreValeur, ouvrirVueAgent, envoyerQuestion, cliquerBoutonCarte, imageDe, releverTextes, lireJournalFaux, EchecDemarrage,
  ouvrirGestionnaire,
});

// --- Relire une demande de fusion : ses fichiers, un commentaire, mon avis (quotidien-16.mjs) --------------------------
installerQuotidien16({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, copies: copiesDeTravail,
  ligne, attendreCondition, attendreValeur, ouvrirVueAgent, ouvrirGestionnaire, imageDe, releverTextes, EchecDemarrage, DOC_AGENT,
});

// --- L'agent modifie un carnet Jupyter (quotidien-17.mjs) --------------------------------------------------------------
installerQuotidien17({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, SELECTEUR_CARTE, EXPR_CARTE_LA, OUTILS_PAGE,
  ligne, attendreCondition, attendreValeur, ouvrirVueAgent, envoyerQuestion, cliquerBoutonCarte, imageDe, releverTextes, toucher, EchecDemarrage,
});

// --- L'agent exécute une cellule d'un carnet Jupyter (quotidien-18.mjs) ------------------------------------------------
installerQuotidien18({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, SELECTEUR_CARTE, EXPR_CARTE_LA, OUTILS_PAGE,
  ligne, attendreCondition, attendreValeur, ouvrirVueAgent, envoyerQuestion, cliquerBoutonCarte, imageDe, releverTextes, toucher, lireJournalFaux, EchecDemarrage,
});

// --- Un carnet non enregistré, Kua rouvert (quotidien-19.mjs) ----------------------------------------------------------
installerQuotidien19({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_DEUX_LANCEMENTS_MS, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, OUTILS_PAGE,
  ligne, attendreCondition, attendreValeur, ouvrirVueAgent, rouvrirKua, envoyerQuestion, pointer, imageDe, releverTextes, toucher, EchecDemarrage,
});

// --- La conversation à côté, « /side » (annexe.mjs) : agent-annexe, agent-annexe-refus ---------------------------------
installerAnnexe({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_DEUX_LANCEMENTS_MS, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, SELECTEUR_COMPOSEUR, OUTILS_PAGE, ID_AGENT,
  ligne, attendreCondition, attendreValeur, ouvrirVueAgent, rouvrirKua, envoyerQuestion, saisirPuisEntree, cliquerDansLePanneau, pointer, imageDe,
  releverTextes, auRepos, connecter, lireJournalFaux, EchecDemarrage,
});

// --- Le registre des dossiers ouverts abîmé (registre-abime.mjs) : agent-registre-abime -----------------------------
export const { juger: jugerRegistreAbime, jugerRefus: jugerRegistreRefuse } = installerRegistreAbime({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_DEUX_LANCEMENTS_MS, ENVOYEE, EXPR_REFUS,
  ligne, ouvrirVueAgent, envoyerQuestion, attendreSansCarte, rouvrirKua, ouvrirDansLaFenetre, jugerBarreDroite, moteursDe, imageDe,
});

// --- Le même, pour un serveur en arrière-plan (arriere-sans-clic.mjs) : agent-arriere-sans-clic ----------------------
export const { juger: jugerArriereSansClic, parcours: parcoursArriereSansClic, direPourquoi: direPourquoiArriere, cartePartie } = installerArriereSansClic({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, ENVOYEE, BOUTONS: BOUTONS_ACCORD, DOC_AGENT, SELECTEUR_FIL, OUTILS_PAGE,
  EXPR_CARTE_LA,
  panne: (message) => new EchecDemarrage(message),
  ligne, attendreCondition, ouvrirVueAgent, envoyerQuestion, attendreCarte, cliquerBoutonCarte, imageDe, lireJournalFaux, textesDe,
  attendreSansCarte, verifierPersonnel, jugerCarte: jugerCarteSansClic,
});

// --- La complétion pendant la frappe (completion*.mjs) : completion, -secrets, -reglages, -cles ------------------------
const completion = installerCompletion({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, OUTILS_PAGE,
  panne: (message) => new EchecDemarrage(message),
  ligne, attendreCondition, attendreValeur, toucher, ouvrirVueAgent, imageDe, lireJournalFaux,
});
installerCompletionReglages({
  MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, completion, pages: pagesDeReglages, DOC_AGENT,
  panne: (message) => new EchecDemarrage(message),
  ligne, attendreCondition, pointer, imageDe,
});
installerCompletionCles({ MODES, MODES_AGENT, MESURES, delaiMs: DELAI_GLOBAL_COMPTE_MS, completion, ligne, imageDe });

async function capturer(client, fichier) {
  const { data } = await client.envoyer("Page.captureScreenshot", { format: "png" });
  writeFileSync(fichier, Buffer.from(data, "base64"));
  console.log(`capture : ${fichier}`);
}

// Langue de l'éditeur (mode « langue »). Textes écrits en dur, jamais lus dans les traductions de l'application.
// Six lancements et une copie de l'application ; chaque lancement peut attendre le panneau jusqu'au bout.
export const DELAI_GLOBAL_LANGUE_MS = 720_000;
const DELAI_PANNEAU_AGENT_MS = 90_000;
const DELAI_LECTURE_PANNEAU_MS = 5_000;
const DELAI_VUE_MS = 20_000;
const DELAI_MENUS_MS = 20_000;
export const ATTENDU_LANGUE = {
  fr: {
    systeme: "fr-FR", onglets: ONGLETS_LATERAUX, sections: ["Structure", "Chronologie"], interdits: ["Outline", "Timeline", "Explorer"],
    etat: "Espaces", versions: "n'a pas de référentiel Git", bouton: "Initialiser un dépôt", menus: ["Fichier", "Edition"], menusInterdits: ["File", "Edit"],
  },
  en: {
    systeme: "en-US", onglets: ONGLETS_LATERAUX_EN, sections: ["Outline", "Timeline"], interdits: ["Structure", "Chronologie", "Fichiers", "Recherche"],
    etat: "Spaces", versions: "doesn't have a Git repository", bouton: "Initialize Repository", menus: ["File", "Edit"], menusInterdits: ["Fichier", "Edition"],
  },
};

const motEntier = (mot) => new RegExp(`(?<![\\p{L}\\p{N}])${mot}(?![\\p{L}\\p{N}])`, "iu");

// lu : { sections, onglets, texte, etat, versions, menus } ; menus vaut null quand macOS ne les a pas donnés.
export function lignesLangue(lu, langue, etape) {
  const attendu = ATTENDU_LANGUE[langue];
  const sections = lu.sections.map((s) => s.toLowerCase());
  const restes = attendu.interdits.filter((mot) => motEntier(mot).test(`${lu.texte}\n${lu.versions}`));
  const resultats = [
    ligne(`${etape} : sections de l'explorateur`, attendu.sections.join(", "), lu.sections.join(", ") || "aucune", attendu.sections.every((s) => sections.includes(s.toLowerCase()))),
    ligne(`${etape} : mots de l'autre langue`, "aucun", restes.join(", ") || "aucun", restes.length === 0),
    ligne(`${etape} : onglets`, attendu.onglets.join(", "), lu.onglets.join(", ") || "aucun", lu.onglets.join() === attendu.onglets.join()),
    ligne(`${etape} : barre du bas`, `contient « ${attendu.etat} »`, `« ${lu.etat} »`, motEntier(attendu.etat).test(lu.etat)),
    ligne(`${etape} : vue Versions (extension Git)`, `contient « ${attendu.versions} »`, `« ${lu.versions.replace(/\s+/g, " ").slice(0, 160)} »`, lu.versions.includes(attendu.versions)),
    ligne(`${etape} : bouton de la vue Versions`, `« ${attendu.bouton} »`, lu.boutons.join(", ") || "aucun", lu.boutons.includes(attendu.bouton)),
  ];
  if (lu.menus) {
    const ok = attendu.menus.every((m) => lu.menus.includes(m)) && !attendu.menusInterdits.some((m) => lu.menus.includes(m));
    resultats.push(ligne(`${etape} : menus de macOS`, attendu.menus.join(", "), lu.menus.join(", "), ok));
  }
  return resultats;
}

// Change la langue du système le temps d'un parcours ; rend `remettre`. Refusé hors d'un Mac de GitHub, avant tout geste.
export function langueDuSysteme({ env = process.env, plateforme = process.platform, lancer = execFileSync, maison = userInfo().homedir } = {}) {
  if (plateforme !== "darwin" || env.RUNNER_ENVIRONMENT !== "github-hosted") {
    throw new EchecDemarrage("le mode « langue » ne se joue que sur un Mac de GitHub Actions : il change la langue du système");
  }
  // `defaults` vise le vrai compte : HOME est celui, jetable, du banc.
  const defaults = (...args) => lancer("defaults", args, { encoding: "utf8", env: { ...env, HOME: maison }, stdio: ["ignore", "pipe", "pipe"] });
  let avant = null;
  try { avant = [...defaults("read", "-g", "AppleLanguages").matchAll(/[A-Za-z]{2,3}(?:-[A-Za-z0-9]+)*/g)].map((m) => m[0]); } catch { /* jamais réglée */ }
  return {
    regler: (code) => defaults("write", "-g", "AppleLanguages", "-array", code),
    remettre: () => (avant?.length ? defaults("write", "-g", "AppleLanguages", "-array", ...avant) : defaults("delete", "-g", "AppleLanguages")),
  };
}

// Titres de la barre des menus de macOS et entrées du menu Fichier, ou null si System Events ne répond pas.
function lireMenus(pid) {
  const script = `tell application "System Events" to tell (first process whose unix id is ${Number(pid)})
    set titres to name of menu bar items of menu bar 1
    set entrees to name of menu items of menu 1 of menu bar item 3 of menu bar 1
    set AppleScript's text item delimiters to "|"
    return (titres as text) & linefeed & (entrees as text)
  end tell`;
  try {
    const [titres, entrees] = execFileSync("osascript", ["-e", script], { encoding: "utf8", timeout: DELAI_MENUS_MS, stdio: ["ignore", "pipe", "pipe"] }).trim().split("\n");
    console.log(`menus : ${titres.split("|").join(", ")} ; troisième menu : ${(entrees ?? "").split("|").filter((e) => e !== "missing value").join(", ")}`);
    return titres.split("|");
  } catch (erreur) {
    console.log(`menus de macOS non lus : ${String(erreur.stderr || erreur.message).trim().split("\n")[0]}`);
    return null;
  }
}

const EXPR_LANGUE = `(() => { ${OUTILS_PAGE}
  const textes = (s) => [...document.querySelectorAll(s)].filter(visible).map((e) => e.innerText.trim()).filter(Boolean);
  const barre = [...document.querySelectorAll('.part.sidebar .composite-bar')].find(visible);
  return {
    sections: [...document.querySelectorAll('.part.sidebar .pane-header .title')].filter(visible).map((e) => e.textContent.trim()),
    onglets: barre ? [...barre.querySelectorAll('.action-item')].filter(visible).map((e) => e.innerText.trim()).filter(Boolean) : [],
    texte: document.querySelector('.monaco-workbench').innerText,
    etat: textes('.part.statusbar').join(' ').replace(/\\s+/g, ' '),
  };
})()`;

async function cliquerAu(client, expression) {
  const point = await client.evaluer(expression);
  if (!point) return false;
  for (const type of ["mousePressed", "mouseReleased"]) await client.envoyer("Input.dispatchMouseEvent", { type, ...point, button: "left", clickCount: 1 });
  return true;
}

// Mesure seulement, hors verdict : au bout de combien de temps après le lancement le panneau de l'agent affiche du
// texte. Vide au bout du délai : ce qui était là et les journaux utiles sont écrits.
async function chronometrerPanneau(port, espace, debut, etape) {
  const contenu = `(${DOC_AGENT})?.body?.innerText?.replace(/\\s+/g, ' ').trim().slice(0, 80) ?? null`;
  let vue = null;
  let vu = "vue absente";
  while (Date.now() - debut < DELAI_PANNEAU_AGENT_MS) {
    try {
      if (!vue) {
        const url = await trouverCibleAgent(port, PAS_SONDAGE_MS);
        if (url) vue = await connecter(url);
      }
      if (vue) {
        const texte = await Promise.race([vue.evaluer(contenu), attendre(DELAI_LECTURE_PANNEAU_MS).then(() => { throw new Error("vue muette"); })]);
        if (texte) {
          console.log(`panneau de l'agent, ${etape} : affiché ${((Date.now() - debut) / 1000).toFixed(1)} s après le lancement : « ${texte} »`);
          vue.fermer();
          return;
        }
        vu = texte === null ? "vue sans document" : "document sans texte";
      }
    } catch (erreur) {
      vu = erreur.message;
      vue?.fermer();
      vue = null;
    }
    await attendre(PAS_SONDAGE_MS);
  }
  vue?.fermer();
  console.log(`panneau de l'agent, ${etape} : vide ${DELAI_PANNEAU_AGENT_MS / 1000} s après le lancement (${vu})`);
  await decrireVueAbsente(port, espace);
}

// Un lancement de Kua sur ce profil : explorateur, panneau de l'agent, menus, puis la vue Versions. Les textes lus sont
// écrits au journal.
async function lireKuaEnLangue(app, espace, env, etat, capture, suffixe, etape) {
  const port = await portLibre();
  const debut = Date.now();
  etat.processus = lancerKua(app, espace, port, true, env);
  etat.processus.on("error", () => {});
  // En parallèle, dès le lancement : lu après les autres attentes, le temps mesuré serait le leur.
  const panneau = chronometrerPanneau(port, espace, debut, etape);
  const client = await connecter(await trouverPageWorkbench(port));
  etat.client = client;
  await attendreRendu(client);
  await attendreCondition(client, `document.querySelectorAll('.part.sidebar .pane-header').length >= 3`, DELAI_VUE_MS);
  await attendre(REPOS_ACCUEIL_MS);
  const lu = await client.evaluer(EXPR_LANGUE);
  await panneau;
  if (capture) await capturer(client, capture.replace(/\.png$/, `${suffixe}.png`));
  lu.menus = lireMenus(etat.processus.pid);
  await cliquerAu(client, `(() => { ${OUTILS_PAGE} const b = [...document.querySelectorAll('.part.sidebar .composite-bar .action-item')].filter(visible)[2];
    const r = boite(b); return r && { x: r.gauche + r.largeur / 2, y: r.haut + r.hauteur / 2 }; })()`);
  const SCM = `(document.querySelector('.part.sidebar .content')?.innerText ?? '')`;
  await attendreCondition(client, `/Initiali[sz]/.test(${SCM})`, DELAI_VUE_MS);
  lu.versions = await client.evaluer(SCM);
  lu.boutons = await client.evaluer(`(() => { ${OUTILS_PAGE} return [...document.querySelectorAll('.part.sidebar .content .monaco-button')].filter(visible).map((b) => b.innerText.trim()); })()`);
  if (capture) await capturer(client, capture.replace(/\.png$/, `${suffixe}-versions.png`));
  console.log(`texte affiché : ${`${lu.texte}\n${lu.versions}`.replace(/\s+/g, " ")}`);
  client.fermer();
  etat.client = null;
  await arreterKua(etat.processus);
  return lu;
}

// Profil et dossier personnel neufs : ni argv.json, ni paquet de langue installé.
function preparerLangue() {
  const espace = preparerEspace(null, null);
  const home = join(espace.racine, "home");
  mkdirSync(home);
  const env = Object.fromEntries(Object.entries(process.env).filter(([nom]) => !VARIABLES_RETIREES.test(nom) && !/^XDG_/.test(nom)));
  return { espace, env: { ...env, HOME: home, VSCODE_CLI: "1", ELECTRON_NO_ATTACH_CONSOLE: "1" } };
}

// Où l'application déplacée ou copiée range ses traductions, d'après les deux fichiers que l'éditeur relit.
function lignesChemins(espace, app, etape) {
  const lire = (chemin) => { try { return JSON.parse(readFileSync(chemin, "utf8")); } catch { return null; } };
  const attendu = join(app, "Contents", "Resources", "app", "extensions");
  let tcf = null;
  try {
    const clp = join(espace.profil, "clp");
    tcf = readdirSync(clp).map((d) => lire(join(clp, d, "tcf.json"))).find(Boolean)?.vscode ?? null;
  } catch { /* pas de cache : la ligne le dit */ }
  const paquet = lire(join(espace.profil, "languagepacks.json"))?.fr?.translations?.vscode ?? null;
  return [["languagepacks.json", paquet], ["tcf.json", tcf]].map(([nom, chemin]) =>
    ligne(`${etape} : ${nom}`, "désigne la nouvelle place", !chemin ? "absent" : chemin.startsWith(attendu) ? "la nouvelle place" : "une autre place", !!chemin?.startsWith(attendu)));
}

async function mesurerLangue(options, etat) {
  const systeme = langueDuSysteme();
  const app = realpathSync(resolve(options.cheminApp));
  const resultats = [];
  let ailleurs = null;
  let copie = null;
  let ecarte = null;
  let premierEspace = null;
  const lancement = async (chemin, profil, langue, etape, suffixe) =>
    resultats.push(...lignesLangue(await lireKuaEnLangue(chemin, profil.espace, profil.env, etat, options.capture, suffixe, etape), langue, etape));
  // Une place neuve à côté de l'application, sur le même volume.
  const place = (prefixe) => join(mkdtempSync(join(dirname(app), prefixe)), "Kua.app");
  const remettre = () => {
    for (const autre of [ecarte, ailleurs]) {
      if (!autre || !existsSync(autre)) continue;
      renameSync(autre, app);
      rmdirSync(dirname(autre));
    }
    ecarte = ailleurs = null;
    if (copie) rmSync(dirname(copie), { recursive: true, force: true, maxRetries: 5, retryDelay: PAS_SONDAGE_MS });
    copie = null;
  };
  try {
    systeme.regler(ATTENDU_LANGUE.fr.systeme);
    const francais = preparerLangue();
    premierEspace = etat.espace = francais.espace;
    await lancement(app, francais, "fr", "premier lancement", "");
    if (options.capture) renameSync(options.capture.replace(/\.png$/, "-versions.png"), options.capture.replace(/\.png$/, "-premier-versions.png"));
    // Comme une personne : l'application copiée ailleurs, la copie lancée, puis l'original supprimé. Il est seulement
    // mis de côté : le témoin s'en ressert.
    copie = place("kua-copie-");
    execFileSync("ditto", [app, copie]);
    await lancement(copie, francais, "fr", "copie lancée, original présent", "-copie");
    ecarte = place("kua-ecarte-");
    renameSync(app, ecarte);
    for (const rang of [1, 2]) {
      const etape = `copie relancée (${rang}), original supprimé`;
      await lancement(copie, francais, "fr", etape, `-relance-${rang}`);
      resultats.push(...lignesChemins(francais.espace, copie, etape));
    }
    remettre();
    // Un simple renommage, défait quoi qu'il arrive.
    ailleurs = place("kua-deplace-");
    renameSync(app, ailleurs);
    await lancement(ailleurs, francais, "fr", "application déplacée", "-deplace");
    resultats.push(...lignesChemins(francais.espace, ailleurs, "application déplacée"));
    remettre();
    systeme.regler(ATTENDU_LANGUE.en.systeme);
    const temoin = preparerLangue();
    etat.espace = temoin.espace;
    await lancement(app, temoin, "en", "témoin en anglais", "-temoin");
  } finally {
    await arreterKua(etat.processus);
    remettre();
    systeme.remettre();
    // fermerSeance ne range que le dernier espace.
    if (premierEspace && premierEspace !== etat.espace) rmSync(premierEspace.racine, { recursive: true, force: true, maxRetries: 5, retryDelay: PAS_SONDAGE_MS });
  }
  return sortieMesures(resultats);
}

export const DELAI_AVANT_CAPTURE_MS = 40_000; // la limite totale, celle de la pause remplacée
const DELAI_LECTURE_MS = 1_000;
// Immobile : polices chargées, aucune animation qui doit finir encore en cours (les tourniquets, eux, ne finissent pas).
export const EXPR_IMMOBILE = `document.fonts.status === 'loaded' && !document.getAnimations()
  .some((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity)`;
// Ce qui empêche l'écran d'être immobile, pour chercher la cause : dix noms au plus.
export const EXPR_CE_QUI_BOUGE = `[...(document.fonts.status === 'loaded' ? [] : ['polices']), ...document.getAnimations()
  .filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity)
  .map((a) => { const e = a.effect?.target; const classes = String(e?.getAttribute?.('class') ?? e?.className ?? '').trim().split(/\\s+/).filter(Boolean);
    return (a.animationName ?? a.transitionProperty ?? 'animation') + ' sur ' + [String(e?.tagName ?? '?').toLowerCase(), ...classes].join('.'); })].slice(0, 10).join(', ')`;
const EXPR_AGENT_IMMOBILE = `(() => { const d = ${DOC_AGENT}; return !d || (${EXPR_IMMOBILE.replaceAll("document", "d")}); })()`;
const EXPR_AGENT_A_L_ECRAN = `(() => { ${OUTILS_PAGE} return visible(sel('.part.auxiliarybar')); })()`;

async function ouvrirCibleAgent(port, delaiMs) {
  const url = await trouverCibleAgent(port, delaiMs);
  return url ? connecter(url) : null;
}

// Trois réponses, tranchées ici seulement : un ÉCART constaté l'emporte sur « pas pu vérifier », qui l'emporte sur OK.
const trancher = (ecart, inconnu) => (ecart ? SORTIE_ECART : inconnu ? SORTIE_DEMARRAGE : SORTIE_OK);

// Sans réponse au bout du délai, une lecture est une erreur.
async function sousDelai(lecture, delaiMs, raison) {
  let minuterie;
  const limite = new Promise((_, echec) => { minuterie = setTimeout(() => echec(new Error(raison)), delaiMs); });
  try { return await Promise.race([lecture, limite]); } finally { clearTimeout(minuterie); }
}

// Avant la capture : la vue de l'agent à l'écran est dessinée (une vue que le parcours a lue l'est déjà), et plus rien ne
// bouge. Rend ce qui manquait au bout du délai, ou null : une lecture en erreur ou muette manque aussi, sans rien jeter.
export async function attendreAvantCapture(etat, port, { delaiMs = DELAI_AVANT_CAPTURE_MS, agent, finie = false, connecterAgent = ouvrirCibleAgent }) {
  const fin = Date.now() + delaiMs;
  const apres = `après ${delaiMs / 1000} s`;
  let lu = "l'écran";
  const lire = (quoi, client, expression) => {
    lu = quoi;
    return sousDelai(client.evaluer(expression), DELAI_LECTURE_MS, `pas répondu en ${DELAI_LECTURE_MS / 1000} s`)
      .catch((erreur) => { throw new Error(`${quoi} : ${erreur.message.split("\n")[0]}`); });
  };
  const guetter = async () => {
    if (agent && !etat.clientAgent && await lire("l'écran", etat.client, EXPR_AGENT_A_L_ECRAN)) {
      lu = "la vue de l'agent";
      etat.clientAgent = await connecterAgent(port, delaiMs);
      if (!etat.clientAgent) return `la vue de l'agent est à l'écran mais introuvable ${apres}`;
      const dessinee = { evaluer: async () => choisirVersion(await lire("la vue de l'agent", etat.clientAgent, EXPR_CONNEXION)) !== null };
      if (!(await attendreCondition(dessinee, null, fin - Date.now()))) return `la vue de l'agent ne montrait ni écran de connexion ni chat ${apres}`;
    }
    let enCours = false;
    const immobile = { evaluer: async () => {
      enCours = !!(finie && etat.clientAgent && await lire("la vue de l'agent", etat.clientAgent, EXPR_ACTIVITE_VISIBLE));
      return !enCours && await lire("l'écran", etat.client, EXPR_IMMOBILE)
        && (!etat.clientAgent || await lire("la vue de l'agent", etat.clientAgent, EXPR_AGENT_IMMOBILE));
    } };
    if (await attendreCondition(immobile, null, Math.max(fin - Date.now(), 2 * PAS_SONDAGE_MS))) return null;
    if (enCours) return `la réponse est encore en cours ${apres}`;
    const dansAgent = lu === "la vue de l'agent";
    const quoi = await sousDelai((dansAgent ? etat.clientAgent : etat.client).evaluer(dansAgent
      ? `(() => { const d = ${DOC_AGENT}; return d ? ${EXPR_CE_QUI_BOUGE.replaceAll("document", "d")} : ''; })()` : EXPR_CE_QUI_BOUGE),
      DELAI_LECTURE_MS, "muet").catch(() => "");
    return `${lu} bouge encore ${apres}${quoi ? ` : ${quoi}` : ""}`;
  };
  try {
    // La marge d'une lecture : la dernière commencée avant la fin dit elle-même ce qui n'a pas répondu.
    return await sousDelai(guetter(), delaiMs + DELAI_LECTURE_MS, "délai");
  } catch (erreur) {
    return erreur.message === "délai" ? `${lu} n'a pas répondu ${apres}` : `${erreur.message.split("\n")[0]} (${apres})`;
  }
}

// La vue qu'on ferme soi-même est oubliée : une vue gardée qui ne répond pas, elle, se dit.
export function fermerVueAgent(etat) {
  etat.clientAgent?.fermer();
  etat.clientAgent = null;
}

// Aucune mesure n'est pas un succès, une image qui ne montre pas ce qu'elle devait (`manque`) non plus.
export function sortieMesures(resultats, ecrire = console.error, manque = null) {
  if (resultats.length === 0) ecrire("erreur : aucune mesure : le parcours n'a rien vérifié");
  return trancher(!resultats.every(Boolean), resultats.length === 0 || !!manque);
}

// Un parcours interrompu (erreur, délai global) n'efface pas un ÉCART déjà dit.
export function sortieSurErreur(erreur, ecrire = console.error) {
  ecrire(`${erreur instanceof EchecDemarrage ? "démarrage" : "erreur"} : ${erreur.message}`);
  return trancher(ecartConstate, true);
}

// La fin d'une séance : l'image, puis la sortie.
export async function conclureSeance(etat, options, resultats, { agent, finie = false, attendreImage = attendreAvantCapture, prendre = capturer, ecrire = console.error }) {
  let manque = null;
  if (options.capture) {
    try {
      manque = await attendreImage(etat, etat.port, { agent, finie });
      if (manque) ecrire(`erreur : capture : ${manque}`);
      await prendre(etat.client, options.capture);
    } catch (erreur) {
      manque = `image non prise (${erreur.message.split("\n")[0]})`;
      ecrire(`erreur : capture : ${manque}`);
    }
  }
  return sortieMesures(resultats, ecrire, manque);
}

// Une séance : un profil neuf, ses serveurs, Kua lancé dessus. Tout est noté dans `etat`, que fermerSeance range.
async function ouvrirSeance(options, etat, modeAgent) {
  const langue = options.langue ?? modeAgent?.langue ?? null;
  const espace = preparerEspace(options.theme, langue);
  etat.espace = espace;
  etat.cheminApp = resolve(options.cheminApp);
  await modeAgent?.preparer?.(espace); // capacités : fichiers du projet et réglages du profil, avant le lancement
  const port = etat.port = await portLibre();
  const env = modeAgent?.moteur ? await preparerMoteur(espace, etat, modeAgent.moteur) : undefined;
  etat.env = env;
  // Avant le lancement : les entrées « kilo* » de $TMPDIR déjà là (agent-noms).
  etat.lancement = Date.now();
  etat.tmpKiloAvant = new Set(entreesTmpKilo());
  etat.lancer = (ici) => {
    // Délai global dépassé pendant la préparation : plus personne ne refermerait ce Kua.
    if (etat.fini) throw new EchecDemarrage("séance abandonnée");
    return lancerKua(etat.cheminApp, espace, ici, options.mode !== "accueil", env, modeAgent?.confiance);
  };
  const client = await ouvrirFenetre(etat);
  const fenetre = await client.evaluer("`${innerWidth} × ${innerHeight}`");
  console.log(`fenêtre : ${fenetre} ; mode : ${options.mode}${options.theme ? ` ; thème : ${options.theme}` : ""}${langue ? ` ; langue : ${langue}` : ""}`);
  return { client, port, espace };
}

/** Lance Kua sur le profil de la séance, au port `etat.port`, et attend sa fenêtre. */
async function ouvrirFenetre(etat) {
  etat.processus = etat.lancer(etat.port);
  etat.processus.on("error", () => {});
  const client = await connecter(await trouverPageWorkbench(etat.port));
  etat.client = client;
  await attendreRendu(client);
  return client;
}

/**
 * Ferme Kua et le rouvre sur le même profil, comme l'utilisateur ; les serveurs du banc restent. `entre` est joué une fois Kua
 * et ses moteurs arrêtés : ce qu'il change sur le disque, seul le moteur suivant le lit.
 */
async function rouvrirKua(contexte, entre) {
  const { etat } = contexte;
  const moteurs = moteursDe(etat);
  if (moteurs.length === 0) throw new EchecDemarrage("aucun moteur trouvé avant la fermeture : rien ne dirait qu'il s'est arrêté");
  etat.client?.fermer();
  etat.client = null;
  fermerVueAgent(etat);
  await quitter({ processus: etat.processus, attendre, delaiMs: DELAI_FERMETURE_MS });
  await attendreSansRestes({ restes: () => { const table = lireProcessus(); return moteurs.filter((pid) => table.has(pid)); }, attendre, delaiMs: DELAI_ARRET_MS });
  await entre();
  contexte.port = etat.port = await portLibre();
  await ouvrirFenetre(etat);
}

/**
 * Ouvre ce dossier à la place de celui de la fenêtre, sans fermer Kua : un second lancement passe la demande au premier et
 * s'arrête. Rend les moteurs d'avant.
 */
async function ouvrirDansLaFenetre(contexte, dossier) {
  const { etat, espace, modeAgent } = contexte;
  const moteurs = moteursDe(etat);
  if (moteurs.length === 0) throw new EchecDemarrage("aucun moteur trouvé avant d'ouvrir le dossier : rien ne dirait qu'il a changé");
  // La page rechargée n'a plus cette marque : on ne lit pas celle d'avant.
  await etat.client.evaluer("window.kuaPageDAvant = true");
  etat.client.fermer();
  etat.client = null;
  fermerVueAgent(etat);
  const demande = spawn(join(etat.cheminApp, "Contents", "MacOS", "Kua"), [...argumentsDuProfil(espace, modeAgent?.confiance), "--reuse-window", dossier], { stdio: "ignore", env: etat.env });
  const code = await Promise.race([new Promise((fin) => { demande.on("exit", fin); demande.on("error", () => fin("lancement impossible")); }), attendre(DELAI_DEMARRAGE_MS).then(() => "délai dépassé")]);
  if (code !== 0) { demande.kill("SIGKILL"); throw new EchecDemarrage(`pas pu vérifier : le dossier n'a pas été demandé à la fenêtre (${code})`); }
  const fin = Date.now() + DELAI_DEMARRAGE_MS;
  while (!etat.client) {
    if (Date.now() > fin) throw new EchecDemarrage("pas pu vérifier : la fenêtre n'a pas changé de dossier");
    const client = await connecter(await trouverPageWorkbench(contexte.port)).catch(() => null);
    if (client && await client.evaluer("window.kuaPageDAvant !== true && document.readyState === 'complete'").catch(() => false)) etat.client = client;
    else { client?.fermer(); await attendre(PAS_SONDAGE_MS); }
  }
  await attendreRendu(etat.client);
  return moteurs;
}

// Un autre dossier ouvert dans la même fenêtre montre l'agent sans un clic : VS Code cache la barre de droite dans un dossier
// neuf s'il l'a vue vide avant l'arrivée de l'agent.
const EXPR_BARRE_DROITE = `(() => { ${OUTILS_PAGE} return !!visible(sel('.part.auxiliarybar')); })()`;
async function jugerBarreDroite({ etat }) {
  const la = await attendreCondition(etat.client, EXPR_BARRE_DROITE, DELAI_DEMARRAGE_MS);
  return ligne("dossier ouvert dans la fenêtre : panneau de l'agent", "ouvert sans un clic", la ? "ouvert sans un clic" : "caché", la);
}

async function fermerSeance(etat) {
  const { client, processus, espace } = etat;
  client?.fermer();
  fermerVueAgent(etat);
  etat.clientCompte?.fermer();
  await arreterKua(processus);
  await arreterServeurs(etat);
  etat.fausseCle?.retirer();
  etat.fausseCle = null;
  // Le moteur, dans son propre groupe, peut encore écrire en s'arrêtant.
  if (espace) rmSync(espace.racine, { recursive: true, force: true, maxRetries: 5, retryDelay: PAS_SONDAGE_MS });
}

async function mesurer(options, etat) {
  const agent = lireIdentiteAgent(resolve(options.cheminApp));
  if (!agent && /^(agent|police-agent$)/.test(options.mode)) throw new EchecDemarrage(`aucun agent connu dans l'application (${ID_AGENT})`);
  console.log(`agent : ${agent ? `${agent.id}@${agent.version}` : "aucun"}`);
  // Plusieurs lancements sur un même profil, et une langue du système à régler : parcours à part.
  if (options.mode === "langue") return mesurerLangue(options, etat);
  const modeAgent = MODES_AGENT[options.mode];
  const resultats = [];
  // Avant tout lancement : hors d'un Mac de GitHub, le mode est refusé sans avoir rien ouvert.
  if (options.mode === "agent-bac" || modeAgent?.fausseCle) etat.fausseCle = poserFausseCle();
  if (modeAgent?.poser) etat.fausseCle = modeAgent.poser(); // sans-clic.mjs
  // Un lancement de Kua par passage ; la plupart des modes n'en ont qu'un. Un passage en écart est le dernier : son écran
  // est celui de la capture.
  for (const [rang, passage] of (modeAgent?.passages ?? [null]).entries()) {
    if (rang > 0) await fermerSeance(etat);
    const { client, port, espace } = await ouvrirSeance(options, etat, modeAgent);
    resultats.push(...await MESURES[options.mode](client, { port, etat, espace, modeAgent, options, passage }));
    if (!resultats.every(Boolean)) break;
  }
  return conclureSeance(etat, options, resultats, { agent: !!agent, finie: !!modeAgent?.reponseFinie });
}

async function principal() {
  let options;
  try { options = lireArguments(process.argv.slice(2)); } catch (erreur) {
    console.error(erreur.message);
    return SORTIE_DEMARRAGE;
  }
  const etat = { espace: null, processus: null, client: null, clientAgent: null, faux: null, passerelle: null, fini: false };
  const debut = Date.now();
  const delaiMs = MODES_AGENT[options.mode]?.delaiMs ?? (options.mode === "langue" ? DELAI_GLOBAL_LANGUE_MS : DELAI_GLOBAL_MS);
  let minuterie;
  const delaiGlobal = new Promise((_, echec) => {
    minuterie = setTimeout(() => echec(new EchecDemarrage(`délai global de ${delaiMs / 1000} s dépassé`)), delaiMs);
  });
  try {
    return await Promise.race([mesurer(options, etat), delaiGlobal]);
  } catch (erreur) {
    return sortieSurErreur(erreur);
  } finally {
    clearTimeout(minuterie);
    etat.fini = true;
    await fermerSeance(etat);
    console.log(`durée : ${Math.round((Date.now() - debut) / 1000)} s`);
  }
}

// Les gestes communs, pour jouer de vraies tâches (kua/vrai-modele/jouer.mjs).
export {
  portLibre, lireIdentiteAgent, lancerKua, arreterKua, trouverPageWorkbench, attendreRendu, attendreCondition, ouvrirVue, envoyerQuestion, cliquerBoutonCarte,
  capturer, lireProcessus, connecterEtCharger, ENVOYEE, DOC_AGENT, SELECTEUR_FIL, SELECTEUR_CARTE, EXPR_BOUTON_ENVOI, EXPR_ACTIVITE_VISIBLE, ICONES_ENVOI, BOUTONS_ACCORD, VARIABLES_RETIREES,
};

// Importé par ses essais, le banc n'ouvre rien.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(await principal());
