// kua_change: fichier propre à Kua (chantier 1.6).
// Phrases de l'extension que le filtre des noms (marque.ts) rendrait fausses : elles parlent d'un compte ou de
// crédits Kilo, que Kua n'a pas. Les textes du panneau sont dans webview-ui/src/kua/textes.ts.
// Les phrases réécrites valent en français et en anglais seulement : les autres langues gardent leur texte, filtré.
// Les clés « kua. » traduisent des textes que Kilo écrivait en dur : français, sinon anglais.

import { TUTOIEMENT_HOTE } from "./tutoiement-hote"

const TEXTES: Record<"fr" | "en", Record<string, string>> = {
  fr: {
    // En premier : une phrase de Kua pour la même clé l'emporte.
    ...TUTOIEMENT_HOTE,
    "kua.code.ajouter": "Ajouter à Kua",
    "kua.code.corriger": "Corriger avec Kua",
    "kua.code.expliquer": "Expliquer avec Kua",
    "kua.code.ameliorer": "Améliorer avec Kua",
    "kua.panneau.reglages": "Réglages de Kua",
    "kua.panneau.profil": "Compte",
    "kua.session.nouvelle": "Nouvelle conversation",
    "kilocode:attention.session": "Conversation",
    "kua.reinit.question": "Remettre tous les réglages de l'extension Kua à leurs valeurs par défaut ?",
    "kua.reinit.bouton": "Réinitialiser",
    "kua.reinit.fait": "Les réglages de Kua sont revenus à leurs valeurs par défaut.",
    "kua.modeles.refus": "Kua n'a pas pu préparer l'accès à ses modèles. Relance Kua.",
    "kua.projet.programmes":
      "Ce projet fournit des programmes que Kua n'a pas chargés, car ils tourneraient hors de la protection : {{liste}}. Si tu leur fais confiance, mets-les dans tes propres réglages ({{reglages}}).",
    "kua.projet.greffons": "plugins {{noms}}",
    "kua.projet.outils": "outils {{noms}}",
    "kua.projet.shell": "shell {{noms}}",
    "kua.projet.memeNom":
      "Ce projet définit aussi des serveurs MCP que tu as déjà : {{serveurs}}. Kua a gardé les tiens et ignoré ceux du projet.",
    "kua.projet.dossier":
      "Certains de tes serveurs MCP utilisent un chemin relatif : {{serveurs}}. Ils partent maintenant d'un dossier vide, et non du projet. Pour en lancer un dans le projet, ajoute-lui \"cwd\": \".\" dans tes propres réglages.",
    "kua.projet.confusion":
      "Ce projet définit des serveurs MCP dont le nom peut se confondre avec un des tiens : {{serveurs}}. Kua les a ignorés. Pour en utiliser un, renomme-le.",
    "kua.projet.reference":
      "Un fichier de ce projet demande {{nom}}, une variable ou un fichier de ton ordinateur. Kua ne donne ni l'une ni l'autre à un projet, et a ignoré ce qui le demandait. Si c'est un serveur MCP en qui tu as confiance, mets-le dans tes propres réglages ({{reglages}}).",
    "kua.projet.verificateur":
      "Un vérificateur de code n'a pas démarré dans la protection : {{nom}}. Kua ne le lance jamais en dehors, car il exécute ce que contient le projet. L'agent continue sans ses remarques. Il lui faut peut-être le réseau, ou un dossier hors du projet.",
    "kua.projet.verificateurArrete":
      "Kua ne vérifie plus le TypeScript et le JavaScript que l'agent écrit dans ce projet : le vérificateur s'est arrêté, ou le projet est trop gros pour lui. L'agent continue sans ses remarques.",
    "kua.projet.secrets":
      "Kua n'a pas pu tout vérifier pour masquer les secrets de ce projet : {{noms}}. Un dossier qu'il ne peut pas lister, un fichier qu'il ne peut pas lire en entier ou hors du projet ne sont pas vérifiés : ce qu'ils contiennent n'est pas masqué au modèle.",
    "kua.projet.secretsBornes": "le reste du projet, qui a trop de dossiers ou de fichiers de secrets",
    "kua.projet.nomDeFichier": "un fichier au nom inhabituel",
    "kua.projet.nomDeProgramme": "un programme au nom inhabituel",
    "kua.projet.nomDeVerificateur": "un vérificateur au nom inhabituel",
    "kua.projet.nomDeServeur": "un serveur au nom inhabituel",
    "kua.projet.nomDeValeur": "une valeur au nom inhabituel",
    "kua.projet.autres": "(et {{nombre}} de plus)",
    "kua.projet.details": "Voir les détails",
    "kua.projet.compris": "Compris",
    "kua.reglages.avis": "Réglages : {{texte}}",
    "kua.reglages.illisible":
      "le fichier {{fichier}} est mal écrit : Kua l'ignore pour l'instant. Ouvre-le, corrige-le (souvent une virgule, un guillemet ou une accolade manque), puis clique sur « Recharger » en haut des Réglages.",
    "kua.reglages.ouvrir": "Ouvrir le fichier",
    "kua.reglages.copie":
      "le fichier {{fichier}} est abîmé (mal écrit, valeur non reconnue ou accès refusé) : Kua utilise sa dernière version correcte, et tes derniers changements ne s'appliquent pas. Ouvre-le, corrige-le, puis clique sur « Recharger » en haut des Réglages.",
    "kua.reglages.perdu":
      "le fichier {{fichier}} est abîmé (mal écrit, valeur non reconnue ou accès refusé), et Kua n'en a aucune version correcte : il ne sait pas ce que tu y interdisais, donc l'agent ne peut que lire. Ouvre-le, corrige-le, puis clique sur « Recharger » en haut des Réglages.",
    "kua.reglages.vide":
      "le fichier {{fichier}} est vide, comme après une écriture interrompue : Kua utilise sa dernière version correcte. Pour repartir de zéro, supprime-le ou écris {} dedans, puis clique sur « Recharger » en haut des Réglages.",
    "kua.reglages.reference":
      "dans le fichier {{fichier}}, la référence à {{cible}} est introuvable : la valeur qui en dépend reste vide, et tout le reste s'applique. Remets {{cible}} en place ou corrige la référence, puis clique sur « Recharger » en haut des Réglages.",
    "kua.reglages.sansReference":
      "dans le fichier {{fichier}}, une référence {file:…} est introuvable : la valeur qui en dépend reste vide, et tout le reste s'applique. Corrige-la, puis clique sur « Recharger » en haut des Réglages.",
    "kua.reglages.occupe":
      "Impossible de recharger les réglages de Kua pendant qu'une conversation est en cours. Attends la fin de la réponse ou arrête-la, puis clique de nouveau sur « Recharger ».",
    "kua.reglages.regle":
      "Cette règle n'a pas pu être enregistrée : ton fichier de réglages est abîmé. Retire la règle et choisis « Autoriser une fois », ou corrige le fichier.",
    "kua.reglages.refuse":
      "le fichier {{fichier}} contient une valeur que Kua ne comprend pas : Kua l'ignore pour l'instant. Ouvre-le, corrige-le, puis clique sur « Recharger » en haut des Réglages.",
    "kua.script.question": "Lancer le script de préparation de ce projet ?",
    "kua.script.risque":
      "Ce projet fournit un script qui prépare chaque nouvelle copie de travail. Il part avec tes droits, hors de la protection : il peut lire et modifier tes fichiers, et utiliser le réseau. Lance-le seulement si tu fais confiance à ce projet.",
    "kua.script.nom": "Script : {{nom}}",
    "kua.script.emplacement": "Vrai emplacement : {{chemin}}",
    "kua.script.copie": "Copie de travail : {{copie}}",
    "kua.script.copies": "Copies de travail : {{nombre}}, dont {{copie}}",
    "kua.script.sansLui": "Sans le script, la copie de travail et la conversation se créent quand même.",
    "kua.script.lancer": "Lancer le script",
    "kua.script.sans": "Sans le script",
    "kua.script.inhabituel": "un nom inhabituel",
    "kua.script.preparation": "Préparation de la copie de travail…",
    "kua.script.attente": "En attente de ton accord…",
    "kua.script.suite": "Suite sans le script de préparation…",
    "kua.script.change": "Le script de préparation a changé depuis ton accord : il n'est pas parti.",
    "kua.script.inutilisable":
      "Kua n'a pas lancé le script de préparation de ce projet : {{raison}}. La copie de travail se crée sans lui.",
    "kua.script.fichier": "ce n'est pas un fichier ordinaire",
    "kua.script.taille": "il dépasse {{taille}} Ko",
    "kua.script.encodage": "ce n'est pas du texte en UTF-8",
    "kua.script.lecture": "il n'a pas pu être lu",
    "kua.veille.active": "Anti-veille activée : Kua empêche la mise en veille pendant que les agents travaillent.",
    "kua.veille.inactive": "Anti-veille désactivée.",
    "kua.veille.confiance": "Fais confiance à cet espace de travail avant d'activer l'anti-veille.",
    "kua.veille.detail":
      "L'anti-veille empêche la mise en veille tant que des conversations de Kua sont en cours, y compris certaines attentes d'accord. Elle ne garde pas l'écran allumé et n'empêche pas son verrouillage. Elle s'arrête quand la fenêtre est rechargée.",
    "kua.veille.risque":
      "Les agents peuvent continuer d'accéder aux fichiers, au réseau et aux identifiants disponibles pendant que l'ordinateur est verrouillé. Active-la seulement si les règles de ton organisation le permettent.",
    "kua.veille.question": "Garder cet ordinateur éveillé pendant que les agents de Kua travaillent ?",
    "kua.veille.bouton": "Activer l'anti-veille",
    "kilocode:autocomplete.creditsExhausted.message":
      "La saisie automatique de Kua est en pause : ta clé d'API a peut-être atteint sa limite. Vérifie-la pour reprendre.",
    "kilocode:autocomplete.authError.message":
      "La saisie automatique de Kua est en pause : ta clé d'API est invalide ou absente. Vérifie la clé de ton fournisseur dans les réglages.",
    "kua.export.fait": "Conversation exportée.",
    "kua.export.echec": "L'export de la conversation n'a pas abouti.",
    "kua.export.bouton": "Exporter",
    "kua.export.identifiant": "Identifiant de la conversation :",
    "kua.export.creee": "Créée le :",
    "kua.export.modifiee": "Modifiée le :",
    "kua.export.utilisateur": "Utilisateur",
    "kua.export.assistant": "Assistant",
    "kua.export.outil": "Outil :",
    "kua.script.tache": "Préparation ({{dossier}})",
    "kua.copie.mot": "copie",
    "kua.copie.attends": "Attends la fin de la réponse avant de dupliquer la conversation.",
    "kua.copie.echec": "La conversation n'a pas été copiée. Réessaie dans un instant.",
    "kua.refuser.fait.fichier": "« {{nom}} » : ce que l'agent y a fait est refusé, le reste n'a pas bougé.",
    "kua.refuser.fait.morceau": "« {{nom}} » : ce morceau est refusé, le reste n'a pas bougé.",
    "kua.refuser.fait.base": "« {{nom}} » est revenu à sa version de départ.",
    "kua.refuser.annuler": "Annuler",
    "kua.refuser.annule": "« {{nom}} » est de nouveau comme avant.",
    "kua.refuser.deja": "« {{nom}} » : c'est déjà refusé, il n'y a plus rien à retirer.",
    "kua.refuser.change": "« {{nom}} » a changé depuis à cet endroit : Kua n'a rien touché. Tu peux le modifier à la main.",
    "kua.refuser.ambigu": "« {{nom}} » contient plusieurs passages identiques : Kua ne sait pas lequel retirer, et n'a rien touché.",
    "kua.refuser.present": "« {{nom}} » existe de nouveau, avec un autre contenu : Kua ne l'a pas remplacé.",
    "kua.refuser.ouvert": "« {{nom}} » a des modifications non enregistrées. Enregistre-le, puis recommence.",
    "kua.refuser.occupe": "« {{nom}} » : un changement est déjà en cours.",
    "kua.refuser.illisible": "Kua n'a pas pu vérifier les changements de « {{nom}} » (image, fichier trop gros ou lecture impossible) : il n'a rien touché.",
    "kua.refuser.interdit": "« {{nom}} » est un lien, ou se trouve hors du projet : Kua n'y touche pas.",
    "kua.refuser.echec": "Kua n'a pas pu aller au bout pour « {{nom}} » : le fichier est resté comme avant.",
    "kua.refuser.abime": "Kua n'a pas pu aller au bout pour « {{nom}} ». Vérifie ce fichier avant de continuer.",
    "kua.refuser.copie": "Une copie d'avant est ici : {{copie}}",
  },
  en: {
    "kua.code.ajouter": "Add to Kua",
    "kua.code.corriger": "Fix with Kua",
    "kua.code.expliquer": "Explain with Kua",
    "kua.code.ameliorer": "Improve with Kua",
    "kua.panneau.reglages": "Kua Settings",
    "kua.panneau.profil": "Account",
    "kua.session.nouvelle": "New session",
    "kua.reinit.question": "Reset all Kua extension settings to defaults?",
    "kua.reinit.bouton": "Reset",
    "kua.reinit.fait": "Kua settings have been reset to defaults.",
    "kua.modeles.refus": "Kua couldn't set up access to its models. Restart Kua.",
    "kua.projet.programmes":
      "This project comes with programs that Kua did not load, because they would run outside the protection: {{liste}}. If you trust them, put them in your own settings ({{reglages}}).",
    "kua.projet.greffons": "plugins {{noms}}",
    "kua.projet.outils": "tools {{noms}}",
    "kua.projet.shell": "shell {{noms}}",
    "kua.projet.memeNom":
      "This project also defines MCP servers that you already have: {{serveurs}}. Kua kept yours and ignored the project's.",
    "kua.projet.dossier":
      "Some of your MCP servers use a relative path: {{serveurs}}. They now start in an empty folder, not in the project. To start one in the project, add \"cwd\": \".\" to it in your own settings.",
    "kua.projet.confusion":
      "This project defines MCP servers whose names can be mistaken for one of yours: {{serveurs}}. Kua ignored them. To use one, rename it.",
    "kua.projet.reference":
      "A file of this project asks for {{nom}}, a variable or a file of your computer. Kua gives neither to a project, and ignored what asked for it. If it is an MCP server that you trust, put it in your own settings ({{reglages}}).",
    "kua.projet.verificateur":
      "A code checker did not start inside the protection: {{nom}}. Kua never starts it outside, because it runs what the project contains. The agent keeps working without its remarks. It may need the network, or a folder outside the project.",
    "kua.projet.verificateurArrete":
      "Kua no longer checks the TypeScript and JavaScript that the agent writes in this project: the checker stopped, or the project is too large for it. The agent keeps working without its remarks.",
    "kua.projet.secrets":
      "Kua could not check everything to hide this project's secrets: {{noms}}. A folder it cannot list, or a file it cannot read whole or outside the project, is not checked: what it holds is not hidden from the model.",
    "kua.projet.secretsBornes": "the rest of the project, which has too many folders or files of secrets",
    "kua.projet.nomDeFichier": "a file with an unusual name",
    "kua.projet.nomDeProgramme": "a program with an unusual name",
    "kua.projet.nomDeVerificateur": "a checker with an unusual name",
    "kua.projet.nomDeServeur": "a server with an unusual name",
    "kua.projet.nomDeValeur": "a value with an unusual name",
    "kua.projet.autres": "(and {{nombre}} more)",
    "kua.projet.details": "Show Details",
    "kua.projet.compris": "Got it",
    "kua.reglages.avis": "Settings: {{texte}}",
    "kua.reglages.illisible":
      "the file {{fichier}} is badly written: Kua ignores it for now. Open it, fix it (often a comma, a quote or a brace is missing), then click “Reload” at the top of Settings.",
    "kua.reglages.ouvrir": "Open the file",
    "kua.reglages.copie":
      "the file {{fichier}} is damaged (badly written, unknown value or access denied): Kua uses its last correct version, and your latest changes do not apply. Open it, fix it, then click “Reload” at the top of Settings.",
    "kua.reglages.perdu":
      "the file {{fichier}} is damaged (badly written, unknown value or access denied), and Kua has no correct version of it: it does not know what you denied there, so the agent can only read. Open it, fix it, then click “Reload” at the top of Settings.",
    "kua.reglages.vide":
      "the file {{fichier}} is empty, as after an interrupted save: Kua uses its last correct version. To start over, delete it or write {} in it, then click “Reload” at the top of Settings.",
    "kua.reglages.reference":
      "in the file {{fichier}}, the reference to {{cible}} cannot be found: the value that depends on it stays empty, and everything else applies. Put {{cible}} back or fix the reference, then click “Reload” at the top of Settings.",
    "kua.reglages.sansReference":
      "in the file {{fichier}}, a {file:…} reference cannot be found: the value that depends on it stays empty, and everything else applies. Fix it, then click “Reload” at the top of Settings.",
    "kua.reglages.occupe":
      "Cannot reload Kua's settings while a conversation is in progress. Wait for the answer to finish or stop it, then click “Reload” again.",
    "kua.reglages.regle":
      "This rule could not be saved: your settings file is damaged. Remove the rule and choose “Allow once”, or fix the file.",
    "kua.reglages.refuse":
      "the file {{fichier}} holds a value Kua does not understand: Kua ignores it for now. Open it, fix it, then click “Reload” at the top of Settings.",
    "kua.script.question": "Run this project's setup script?",
    "kua.script.risque":
      "This project comes with a script that prepares every new working copy. It runs with your rights, outside the protection: it can read and change your files, and use the network. Run it only if you trust this project.",
    "kua.script.nom": "Script: {{nom}}",
    "kua.script.emplacement": "Actual location: {{chemin}}",
    "kua.script.copie": "Working copy: {{copie}}",
    "kua.script.copies": "Working copies: {{nombre}}, including {{copie}}",
    "kua.script.sansLui": "Without the script, the working copy and the conversation are still created.",
    "kua.script.lancer": "Run the script",
    "kua.script.sans": "Without the script",
    "kua.script.inhabituel": "an unusual name",
    "kua.script.preparation": "Preparing the working copy…",
    "kua.script.attente": "Waiting for your approval…",
    "kua.script.suite": "Continuing without the setup script…",
    "kua.script.change": "The setup script changed after you approved it: it did not run.",
    "kua.script.inutilisable":
      "Kua did not run this project's setup script: {{raison}}. The working copy is created without it.",
    "kua.script.fichier": "it is not a regular file",
    "kua.script.taille": "it is larger than {{taille}} KB",
    "kua.script.encodage": "it is not UTF-8 text",
    "kua.script.lecture": "it could not be read",
    "kua.veille.active": "Keep Awake enabled. Kua will prevent system sleep while agents work.",
    "kua.veille.inactive": "Keep Awake disabled.",
    "kua.veille.confiance": "Trust this workspace before enabling Keep Awake.",
    "kua.veille.detail":
      "Keep Awake prevents system sleep while Kua sessions are in progress, including some waits for approval. It does not keep the display on or disable screen locking. It turns off when this window reloads.",
    "kua.veille.risque":
      "Agents may continue to access files, network services, and available credentials while the computer is locked. Enable only if your organization's device policy permits it.",
    "kua.veille.question": "Keep this computer awake while Kua agents work?",
    "kua.veille.bouton": "Enable Keep Awake",
    "kilocode:autocomplete.creditsExhausted.message":
      "Kua Autocomplete is paused: your API key may have reached its limit. Check it to resume.",
    "kilocode:autocomplete.authError.message":
      "Kua Autocomplete is paused: your API key is invalid or missing. Check your provider's API key in Settings.",
    "kua.export.fait": "Conversation exported.",
    "kua.export.echec": "Failed to export the conversation",
    "kua.export.bouton": "Export",
    "kua.export.identifiant": "Session ID:",
    "kua.export.creee": "Created:",
    "kua.export.modifiee": "Updated:",
    "kua.export.utilisateur": "User",
    "kua.export.assistant": "Assistant",
    "kua.export.outil": "Tool:",
    "kua.script.tache": "Setup ({{dossier}})",
    "kua.copie.mot": "copy",
    "kua.copie.attends": "Wait for the session to finish before forking it.",
    "kua.copie.echec": "The conversation was not copied. Try again in a moment.",
    "kua.refuser.fait.fichier": "“{{nom}}”: what the agent did there is rejected, the rest has not moved.",
    "kua.refuser.fait.morceau": "“{{nom}}”: this change is rejected, the rest has not moved.",
    "kua.refuser.fait.base": "“{{nom}}” is back to its starting version.",
    "kua.refuser.annuler": "Undo",
    "kua.refuser.annule": "“{{nom}}” is as it was before.",
    "kua.refuser.deja": "“{{nom}}”: already rejected, there is nothing left to remove.",
    "kua.refuser.change": "“{{nom}}” has changed at this place since then: Kua left it alone. You can edit it by hand.",
    "kua.refuser.ambigu": "“{{nom}}” has several identical passages: Kua cannot tell which one to remove, and left it alone.",
    "kua.refuser.present": "“{{nom}}” exists again, with other content: Kua did not replace it.",
    "kua.refuser.ouvert": "“{{nom}}” has unsaved changes. Save it, then try again.",
    "kua.refuser.occupe": "“{{nom}}”: a change is already in progress.",
    "kua.refuser.illisible": "Kua could not check the changes of “{{nom}}” (image, file too large, or unreadable): it left it alone.",
    "kua.refuser.interdit": "“{{nom}}” is a link, or is outside the project: Kua does not touch it.",
    "kua.refuser.echec": "Kua could not finish with “{{nom}}”: the file is as it was before.",
    "kua.refuser.abime": "Kua could not finish with “{{nom}}”. Check this file before you go on.",
    "kua.refuser.copie": "A copy from before is here: {{copie}}",
  },
}

/** La phrase de Kua pour cette clé, ou undefined pour garder celle de Kilo. */
export function texteHoteKua(langue: string, cle: string): string | undefined {
  if (langue !== "fr" && langue !== "en" && !cle.startsWith("kua.")) return undefined
  const textes = TEXTES[langue === "fr" ? "fr" : "en"]
  return Object.hasOwn(textes, cle) ? textes[cle] : undefined
}
