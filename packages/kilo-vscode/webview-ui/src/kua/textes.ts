// kua_change: fichier propre à Kua (N3, « le composeur »).
// Dictionnaire de Kua : les textes qui remplacent ceux de Kilo, lus avant eux par `t` (context/language.tsx).
// Kua parle français et anglais : le français pour la langue « fr », l'anglais pour toutes les autres.

import { nomAgents, nomsKua } from "../../../src/kua/marque"
import { GESTES } from "./noms-gestes"
import { TUTOIEMENT } from "./tutoiement"
import { motReglages, REGLAGES } from "./textes-reglages"
import { VOCABULAIRE } from "./vocabulaire"

type Langue = "fr" | "en"

// Invite du composeur (maquettes Page-Agent-Etats et Page-Composeur-Menus) : aucune touche de raccourci. Kilo
// glisse une touche suggérée dans `prompt.placeholder.hint` ({{key}}) ; le texte de Kua n'en a pas, et le
// composeur n'en dessine alors aucune (PromptInput.tsx, `keycaps`).
const INVITE: Record<Langue, string> = {
  fr: "Demande à Kua, @ pour un fichier, / pour une commande",
  en: "Ask Kua, @ for a file, / for a command",
}

// Carte d'accord (N4, maquette Page-Agent-Etats, 4e colonne) : titre et boutons.
const ACCORD: Record<Langue, Record<string, string>> = {
  fr: {
    "notification.permission.title": "Attend ton accord",
    "ui.permission.allowOnce": "Autoriser une fois",
    "ui.permission.deny": "Refuser",
  },
  en: {
    "notification.permission.title": "Waiting for your approval",
    "ui.permission.allowOnce": "Allow once",
    "ui.permission.deny": "Deny",
  },
}

// Carte d'erreur : le bouton qui relance le tour sur la même demande (N5a), puis le titre et la phrase de chaque cas
// (N5b, kua/erreur.ts ; M6b-2, kua/phrases-erreur.ts : « .phrase.seule » est la phrase d'une carte sans bouton), puis la carte de la panne A, connexion perdue (N6,
// kua/carte-connexion.tsx), et celle du serveur absent à l'ouverture (M4b-2, kua/sans-modeles.tsx). Les clés
// « kua.erreur. » sont propres à Kua : la carte les lit par texteKua, jamais par le `t` de Kilo.
const ERREUR: Record<Langue, Record<string, string>> = {
  fr: {
    "common.retry": "Réessayer",
    "kua.erreur.panne.titre": "Le modèle ne répond pas",
    "kua.erreur.panne.phrase": "Kua a réessayé plusieurs fois, sans succès. Ta demande est gardée : réessaie dans un moment.",
    "kua.erreur.panne.phrase.seule": "Kua n'a pas eu de réponse du modèle. Choisis un autre modèle ou renvoie ta demande.",
    "kua.erreur.sature.titre": "Le modèle est très demandé",
    "kua.erreur.sature.phrase": "Kua a réessayé plusieurs fois. Ta demande est gardée : réessaie dans un moment.",
    "kua.erreur.sature.phrase.seule": "Trop de demandes arrivent en même temps. Choisis un autre modèle ou renvoie ta demande plus tard.",
    "kua.erreur.plafond.titre": "La limite d'IA du jour est atteinte",
    "kua.erreur.plafond.titre.passe": "La limite d'IA du jour était atteinte",
    "kua.erreur.plafond.phrase": "L'IA reprend à {{heure}}. Tu peux continuer à coder.",
    "kua.erreur.plafond.phrase.passe": "L'IA a repris.",
    "kua.erreur.plafond.phrase.inconnue": "L'IA reprend à minuit, heure UTC.",
    "kua.erreur.cle.titre": "Kua n'a pas accès à ce modèle",
    "kua.erreur.cle.phrase": "Le service a refusé ta demande. Réessaie dans un instant.",
    "kua.erreur.cle.phrase.seule": "Le service a refusé ta demande. Choisis un autre modèle ou renvoie-la.",
    "kua.erreur.autre.titre": "Le modèle a renvoyé une erreur",
    "kua.erreur.autre.phrase": "Kua n'a pas pu finir cette réponse. Reformule ta demande ou choisis un autre modèle.",
    "kua.erreur.connexion.titre": "Kua ne joint pas ses modèles",
    "kua.erreur.connexion.phrase": "Vérifie ta connexion. Ta demande est gardée.",
    "kua.erreur.modeles.titre": "Kua ne joint pas ses modèles",
    "kua.erreur.modeles.titre.deconnecte": "Tu n'es pas connecté",
    "kua.erreur.modeles.reseau": "Vérifie ta connexion.",
    "kua.erreur.modeles.acces": "Le service ne répond pas comme prévu.",
    "kua.erreur.modeles.connexion": "Connecte-toi dans le panneau de l'agent.",
    "kua.erreur.modeles.gardee": "Ta demande est gardée.",
  },
  en: {
    "common.retry": "Retry",
    "kua.erreur.panne.titre": "The model isn't responding",
    "kua.erreur.panne.phrase": "Kua tried several times without success. Your request is kept: try again in a moment.",
    "kua.erreur.panne.phrase.seule": "Kua got no answer from the model. Pick another model or send your request again.",
    "kua.erreur.sature.titre": "The model is in high demand",
    "kua.erreur.sature.phrase": "Kua tried several times. Your request is kept: try again in a moment.",
    "kua.erreur.sature.phrase.seule": "Too many requests are coming in at once. Pick another model or send your request again later.",
    "kua.erreur.plafond.titre": "Today's AI limit is reached",
    "kua.erreur.plafond.titre.passe": "The daily AI limit was reached",
    "kua.erreur.plafond.phrase": "AI is back at {{heure}}. You can keep coding.",
    "kua.erreur.plafond.phrase.passe": "AI is back.",
    "kua.erreur.plafond.phrase.inconnue": "AI is back at midnight, UTC.",
    "kua.erreur.cle.titre": "Kua doesn't have access to this model",
    "kua.erreur.cle.phrase": "The service refused your request. Try again in a moment.",
    "kua.erreur.cle.phrase.seule": "The service refused your request. Pick another model or send it again.",
    "kua.erreur.autre.titre": "The model returned an error",
    "kua.erreur.autre.phrase": "Kua couldn't finish this answer. Rephrase your request or pick another model.",
    "kua.erreur.connexion.titre": "Kua can't reach its models",
    "kua.erreur.connexion.phrase": "Check your connection. Your request is kept.",
    "kua.erreur.modeles.titre": "Kua can't reach its models",
    "kua.erreur.modeles.titre.deconnecte": "You're signed out",
    "kua.erreur.modeles.reseau": "Check your connection.",
    "kua.erreur.modeles.acces": "The service isn't responding as expected.",
    "kua.erreur.modeles.connexion": "Sign in from the agent panel.",
    "kua.erreur.modeles.gardee": "Your request is kept.",
  },
}

// Écran de connexion (M6a, kua/connexion-etapes.tsx), lu par texteKua.
const CONNEXION: Record<Langue, Record<string, string>> = {
  fr: {
    "kua.connexion.adresse.titre": "Connecte-toi à Kua",
    "kua.connexion.adresse.champ": "Adresse e-mail",
    "kua.connexion.adresse.envoyer": "Recevoir un lien de connexion",
    "kua.connexion.adresse.invitation": "Kua s'ouvre sur invitation.",
    "kua.connexion.raison.fermee": "Ta session est fermée. Reconnecte-toi.",
    "kua.connexion.lien.titre": "Regarde ta boîte mail",
    "kua.connexion.lien.arrive": "Si cette adresse est invitée, un lien arrive à",
    "kua.connexion.lien.ouvre": "Ouvre le lien ",
    "kua.connexion.lien.ici": "sur cet ordinateur",
    "kua.connexion.lien.connecte": ". Kua s'ouvre ici, connecté.",
    "kua.connexion.lien.attente": "Attend ton clic sur le lien",
    "kua.connexion.lien.rien": "Rien reçu ? Regarde dans les indésirables. Le lien reste valable 15 minutes.",
    "kua.connexion.expire.titre": "Ce lien a expiré",
    "kua.connexion.expire.phrase": "Un lien de connexion reste valable 15 minutes et ne sert qu'une fois.",
    "kua.connexion.expire.nouveau": "Reçois-en un nouveau à",
    "kua.connexion.renvoyer": "Renvoyer le lien",
    "kua.connexion.renvoyer.bloque": "Renvoyer le lien dans {{minutes}} min",
    "kua.connexion.changer": "Changer d'adresse",
    "kua.connexion.reessayer": "Réessayer",
    "kua.connexion.erreur.adresse": "Cette adresse e-mail est mal écrite.",
    "kua.connexion.erreur.serveur": "Kua ne joint pas son serveur. Vérifie ta connexion, puis réessaie.",
  },
  en: {
    "kua.connexion.adresse.titre": "Sign in to Kua",
    "kua.connexion.adresse.champ": "Email address",
    "kua.connexion.adresse.envoyer": "Get a sign-in link",
    "kua.connexion.adresse.invitation": "Kua is invite-only.",
    "kua.connexion.raison.fermee": "Your session has ended. Sign in again.",
    "kua.connexion.lien.titre": "Check your inbox",
    "kua.connexion.lien.arrive": "If this address is invited, a link is on its way to",
    "kua.connexion.lien.ouvre": "Open the link ",
    "kua.connexion.lien.ici": "on this computer",
    "kua.connexion.lien.connecte": ". Kua opens here, signed in.",
    "kua.connexion.lien.attente": "Waiting for you to click the link",
    "kua.connexion.lien.rien": "Nothing yet? Check your spam folder. The link stays valid for 15 minutes.",
    "kua.connexion.expire.titre": "This link has expired",
    "kua.connexion.expire.phrase": "A sign-in link stays valid for 15 minutes and works only once.",
    "kua.connexion.expire.nouveau": "Get a new one at",
    "kua.connexion.renvoyer": "Resend the link",
    "kua.connexion.renvoyer.bloque": "Resend the link in {{minutes}} min",
    "kua.connexion.changer": "Use another address",
    "kua.connexion.reessayer": "Retry",
    "kua.connexion.erreur.adresse": "This email address isn't valid.",
    "kua.connexion.erreur.serveur": "Kua can't reach its server. Check your connection, then try again.",
  },
}

// Page « Compte » (M6b, kua/page-compte.tsx), lue par texteKua.
const COMPTE: Record<Langue, Record<string, string>> = {
  fr: {
    "kua.compte.titre": "Compte",
    "kua.compte.deconnecter": "Se déconnecter",
    "kua.compte.absent": "Connecte-toi dans le panneau de l'agent.",
  },
  en: {
    "kua.compte.titre": "Account",
    "kua.compte.deconnecter": "Sign out",
    "kua.compte.absent": "Sign in from the agent panel.",
  },
}

// Menus des modèles : à quelle vitesse un modèle consomme la limite (M4b-2, kua/vitesse.tsx). Et le débit d'une réponse.
const VITESSE: Record<Langue, Record<string, string>> = {
  fr: {
    "kua.vitesse.fois": "Consomme ta limite {{fois}} fois plus vite que le modèle le plus léger.",
    "kua.vitesse.leger": "Le modèle qui consomme le moins ta limite.",
    // L'info-bulle du débit sous une réponse : {{speed}} porte déjà son unité (AssistantMessage.tsx).
    "chat.throughput.tooltip": "Vitesse moyenne sur ce tour : {{speed}}.",
    "chat.throughput.tooltip.missing": "Vitesse inconnue pour ce tour.",
  },
  en: {
    "kua.vitesse.fois": "Uses your limit {{fois}} times faster than the lightest model.",
    "kua.vitesse.leger": "The model that uses your limit the least.",
    "chat.throughput.tooltip": "Average speed for this turn: {{speed}}.",
    "chat.throughput.tooltip.missing": "Speed unknown for this turn.",
  },
}

// Mémoire du projet : phrases restées en anglais dans fr.ts, dont une nomme Kilo dans les deux langues.
const MEMOIRE: Record<Langue, Record<string, string>> = {
  fr: {
    "chat.memory.project.empty": "Kua n'a encore rien retenu sur ce projet. Ce qu'il retient paraîtra ici.",
    "chat.memory.updated": "Mémoire mise à jour",
    "chat.memory.rebuild": "Index de la mémoire reconstruit",
  },
  en: {
    "chat.memory.project.empty": "Kua hasn't remembered anything about this project yet. What it remembers will show here.",
    "chat.memory.updated": "Memory updated",
    "chat.memory.rebuild": "Memory index rebuilt",
  },
}

// La carte d'accord des outils que Kilo n'y nommait pas (accord-libelles.ts).
const ACCORDS: Record<Langue, Record<string, string>> = {
  fr: {
    "kua.accord.tacheRepetee": "Programmer une tâche répétée pendant 7 jours (chaque départ consomme ta limite) :",
    "kua.accord.horaire": "selon l'horaire « {{horaire}} »",
    "kua.accord.chaqueMinute": "chaque minute",
    "kua.accord.chaquesMinutes": "toutes les {{minutes}} minutes",
    "kua.accord.chaqueHeure": "chaque heure, à la minute {{minute}}",
    "kua.accord.chaqueJour": "chaque jour à {{heure}} h {{minute}}",
    "kua.accord.enSemaine": "du lundi au vendredi à {{heure}} h {{minute}}",
    "kua.accord.chaqueSemaine": "chaque {{jour}} à {{heure}} h {{minute}}",
    "kua.accord.lundi": "lundi",
    "kua.accord.mardi": "mardi",
    "kua.accord.mercredi": "mercredi",
    "kua.accord.jeudi": "jeudi",
    "kua.accord.vendredi": "vendredi",
    "kua.accord.samedi": "samedi",
    "kua.accord.dimanche": "dimanche",
    "kua.accord.retenir": "Retenir dans la mémoire du projet",
    "kua.accord.corriger": "Corriger la mémoire du projet",
    "kua.accord.oublier": "Effacer de la mémoire du projet",
    "kua.accord.conversation": "Lire une conversation d'un autre dossier",
    "kua.accord.lirePage": "Lire la page de ce site :",
    "kua.accord.agirLocal": "Lire ton application locale et s'en servir",
    "kua.accord.agirSite": "Agir sur la page de ce site :",
    "kua.accord.cliquer": "Cliquer sur « {{element}} »",
    "kua.accord.ecrire": "Écrire « {{texte}} » dans « {{element}} »",
    "kua.accord.ecrireLong": "Écrire « {{texte}} » ({{nombre}} signes) dans « {{element}} »",
    "kua.accord.vider": "Vider « {{element}} »",
    "kua.accord.choisir": "Choisir « {{texte}} » dans « {{element}} »",
    "kua.accord.appuyer": "Appuyer sur {{touche}} dans « {{element}} »",
    "kua.accord.vers": "vers {{adresse}}",
    "kua.accord.texteEntier": "Texte entier : {{texte}}",
    "kua.accord.touche.Enter": "Entrée",
    "kua.accord.touche.Tab": "Tabulation",
    "kua.accord.touche.Escape": "Échap",
    "kua.accord.touche.ArrowUp": "Flèche haut",
    "kua.accord.touche.ArrowDown": "Flèche bas",
    "kua.accord.touche.ArrowLeft": "Flèche gauche",
    "kua.accord.touche.ArrowRight": "Flèche droite",
    "kua.accord.touche.Backspace": "Retour arrière",
    "kua.accord.touche.Delete": "Supprimer",
    "kua.accord.touche.Home": "Début",
    "kua.accord.touche.End": "Fin",
    "kua.accord.touche.PageUp": "Page précédente",
    "kua.accord.touche.PageDown": "Page suivante",
    "kua.accord.touche.Space": "Espace",
  },
  en: {
    "kua.accord.tacheRepetee": "Schedule a repeating task for 7 days (each run uses your limit):",
    "kua.accord.horaire": "on the schedule “{{horaire}}”",
    "kua.accord.chaqueMinute": "every minute",
    "kua.accord.chaquesMinutes": "every {{minutes}} minutes",
    "kua.accord.chaqueHeure": "every hour, at minute {{minute}}",
    "kua.accord.chaqueJour": "every day at {{heure}}:{{minute}}",
    "kua.accord.enSemaine": "Monday to Friday at {{heure}}:{{minute}}",
    "kua.accord.chaqueSemaine": "every {{jour}} at {{heure}}:{{minute}}",
    "kua.accord.lundi": "Monday",
    "kua.accord.mardi": "Tuesday",
    "kua.accord.mercredi": "Wednesday",
    "kua.accord.jeudi": "Thursday",
    "kua.accord.vendredi": "Friday",
    "kua.accord.samedi": "Saturday",
    "kua.accord.dimanche": "Sunday",
    "kua.accord.retenir": "Save to the project memory",
    "kua.accord.corriger": "Correct the project memory",
    "kua.accord.oublier": "Remove from the project memory",
    "kua.accord.conversation": "Read a conversation from another folder",
    "kua.accord.lirePage": "Read the page of this site:",
    "kua.accord.agirLocal": "Read and use your local application",
    "kua.accord.agirSite": "Act on the page of this site:",
    "kua.accord.cliquer": "Click “{{element}}”",
    "kua.accord.ecrire": "Write “{{texte}}” in “{{element}}”",
    "kua.accord.ecrireLong": "Write “{{texte}}” ({{nombre}} characters) in “{{element}}”",
    "kua.accord.vider": "Clear “{{element}}”",
    "kua.accord.choisir": "Choose “{{texte}}” in “{{element}}”",
    "kua.accord.appuyer": "Press {{touche}} in “{{element}}”",
    "kua.accord.vers": "to {{adresse}}",
    "kua.accord.texteEntier": "Full text: {{texte}}",
    "kua.accord.touche.Enter": "Enter",
    "kua.accord.touche.Tab": "Tab",
    "kua.accord.touche.Escape": "Escape",
    "kua.accord.touche.ArrowUp": "Up arrow",
    "kua.accord.touche.ArrowDown": "Down arrow",
    "kua.accord.touche.ArrowLeft": "Left arrow",
    "kua.accord.touche.ArrowRight": "Right arrow",
    "kua.accord.touche.Backspace": "Backspace",
    "kua.accord.touche.Delete": "Delete",
    "kua.accord.touche.Home": "Home",
    "kua.accord.touche.End": "End",
    "kua.accord.touche.PageUp": "Page Up",
    "kua.accord.touche.PageDown": "Page Down",
    "kua.accord.touche.Space": "Space",
  },
}

// La carte du plan sous son lien (plan.tsx).
const PLAN: Record<Langue, Record<string, string>> = {
  fr: {
    "kua.plan.tout": "Tout afficher",
    "kua.plan.replier": "Replier",
    "kua.plan.modifier": "Modifier",
    "kua.plan.absent": "Le plan ne peut pas s'afficher ici : ouvre-le avec le lien.",
  },
  en: {
    "kua.plan.tout": "Show all",
    "kua.plan.replier": "Collapse",
    "kua.plan.modifier": "Edit",
    "kua.plan.absent": "The plan can't be shown here: open it with the link.",
  },
}

// Textes que Kilo écrivait en dur en anglais (chantier 1.6), lus par texteKua.
const DURS: Record<Langue, Record<string, string>> = {
  fr: {
    "kua.veille.commande": "Garder l'ordinateur éveillé pendant que les agents de Kua travaillent",
    "kua.message.autreSession": "Envoyé par Kua depuis une autre conversation",
    "kua.message.envoyerMaintenant": "Envoyer maintenant",
    "kua.message.fermee": "Conversation fermée",
    "kua.message.origine": "Ouvrir la conversation d'origine",
    "kua.message.deplier": "Voir la consigne",
    "kua.message.replier": "Masquer la consigne",
    "kua.indexation.fournie": "Fournie par la passerelle",
    "kua.mentions.gitIndisponible": "Impossible de joindre les changements git",
  },
  en: {
    "kua.veille.commande": "Keep the computer awake while Kua agents work",
    "kua.message.autreSession": "Sent by Kua from another session",
    "kua.message.envoyerMaintenant": "Send now",
    "kua.message.fermee": "Session not open",
    "kua.message.origine": "Go to originating session",
    "kua.message.deplier": "Show prompt",
    "kua.message.replier": "Hide prompt",
    "kua.indexation.fournie": "Provided by the gateway",
    "kua.mentions.gitIndisponible": "Git changes unavailable",
  },
}

// Carte d'un outil refusé (kilo-ui/src/kua/refus.ts) : le moteur écrit son refus en anglais, pour le modèle aussi.
const REFUS: Record<Langue, Record<string, string>> = {
  fr: {
    // Une commande ordinaire, partie sans carte dans le bac fermé (M12c-c) : aucune règle ne l'a permise.
    "ui.approval.source.protection": "parce que la protection de Kua l'entoure",
    "kua.refus.seul": "Tu as refusé cette action.",
    "kua.refus.arrete.agent": "Cet agent a été arrêté.",
    "kua.refus.arrete.outil": "Arrêté avant la fin.",
    "kua.refus.outil": "L'agent n'a pas l'outil « {{outil}} » dans ce mode. Rien n'a été fait.",
    "kua.refus.regle": "Une règle interdit cette action ici. Rien n'a été fait.",
    "question.summary": "Question {{n}} sur {{total}}",
    "kua.question.deplier": "Déplier la question",
    "kua.question.replier": "Replier la question",
    // Sous le refus qui a arrêté l'agent (kua/autre-solution.tsx). « demande » part comme un message de l'utilisateur.
    "kua.apresRefus.commande": "Cette commande n'a pas été lancée. Dis-moi quoi faire à la place, ou demande une autre solution.",
    "kua.apresRefus.outil": "L'agent s'est arrêté là. Dis-moi quoi faire à la place, ou demande une autre solution.",
    "kua.apresRefus.bouton": "Une autre solution",
    "kua.apresRefus.demande":
      "J'ai refusé cette action. Ne la fais pas, ni rien qui ait le même effet. Explique en deux phrases à quoi elle servait, puis propose une autre solution, sans rien lancer ni modifier.",
    "kua.refus.message": "Tu as refusé cette action, avec ce message : {{message}}",
    "kua.refus.ferme":
      "Cette commande n'a pas été lancée : Kua n'a pas pu préparer sa protection. L'agent peut continuer.",
    "kua.refus.site":
      "Cette commande n'a pas été lancée : l'agent a demandé un site que Kua ne peut pas te proposer. Il peut recommencer autrement.",
    "kua.refus.reseau":
      "Cette commande n'a pas été lancée : elle demande un site, et tu as coupé ou limité le réseau dans les réglages.",
    "kua.refus.disparu": "Cette commande n'a pas été lancée : son dossier, {{dossier}}, n'existe plus.",
    "kua.refus.deplace.projet":
      "Rien n'a été lancé : le dossier {{dossier}} ne mène plus au même endroit. Dans Kua, ouvre le vrai dossier au lieu d'un lien vers lui, ou remets le dossier d'origine à sa place.",
    "kua.refus.deplace.moteur":
      "Rien n'a été lancé : le dossier {{dossier}} ne mène plus au même endroit. Redémarre Kua, ou remets le dossier d'origine à sa place.",
    "kua.refus.deplace.reglage":
      "Rien n'a été lancé : le dossier {{dossier}} ne mène plus au même endroit. Remets le dossier d'origine à sa place ou, si tu l'as ajouté dans les réglages, ajoutes-y le vrai dossier au lieu d'un lien vers lui.",
    "kua.refus.deplace.perdu":
      "Rien n'a été lancé : Kua ne sait plus où menait le dossier {{dossier}}, qui passe par un raccourci. Ouvre le vrai dossier dans une fenêtre de Kua : l'ajouter aux projets de la fenêtre « Agents » ne suffit pas. Si le raccourci vient de tes réglages, remplaces-y le raccourci par le vrai dossier.",
    "kua.refus.deplace.disque":
      "Rien n'a été lancé : Kua n'a pas pu noter où mène le dossier {{dossier}}, car il n'arrive pas à écrire dans ses propres données. Libère de la place sur le disque, puis réessaie.",
    "kua.refus.reglages":
      "Rien n'a été fait : le fichier de réglages {{fichier}} est abîmé et Kua n'en a aucune version correcte. Il ne sait donc plus ce que tu avais interdit, et l'agent ne peut que lire. Corrige ce fichier, puis clique sur « Recharger » en haut des Réglages.",
    "kua.refus.carnet.jupyter":
      "Rien n'a été exécuté : Jupyter n'est pas installé. Ajoute les extensions Jupyter et Python dans Kua, et Python sur ton ordinateur, puis ouvre le carnet et choisis un noyau.",
    "kua.refus.carnet.noyau": "Rien n'a été exécuté : aucun noyau n'est choisi. Ouvre le carnet et choisis-en un.",
    "kua.refus.carnet.noyauChange":
      "Rien n'a été exécuté : le noyau du carnet a changé ou n'est plus là. Ouvre le carnet et choisis-en un.",
    "kua.refus.carnet.verifier": "Rien n'a été exécuté : Kua n'a pas pu vérifier le noyau de ce carnet.",
    "kua.refus.carnet.change": "Rien n'a été exécuté : le carnet a changé entre-temps.",
    "kua.refus.carnet.confiance": "Rien n'a été exécuté : tu n'as pas accordé ta confiance à ce dossier.",
    "kua.refus.carnet.texte": "Rien n'a été exécuté : cette cellule n'est pas du code.",
    "kua.refus.carnet.vide": "Rien n'a été exécuté : cette cellule est vide.",
    "kua.refus.carnet.longue": "Rien n'a été exécuté : cette cellule est trop longue pour être relue avant de partir.",
    "kua.refus.carnet.invisible": "Rien n'a été exécuté : cette cellule contient des caractères invisibles.",
    "kua.refus.carnet.ferme": "Rien n'a été exécuté : le carnet a été fermé.",
    "kua.refus.carnet.absente": "Rien n'a été fait : cette cellule n'existe pas.",
    "kua.refus.carnet.afficher": "Rien n'a été exécuté : Kua n'a pas pu afficher ce carnet. Ouvre-le, puis redemande.",
    "kua.refus.carnet.clic": "Rien n'a été exécuté : il fallait ton clic.",
    "kua.refus.carnet.avant": "Rien n'a été exécuté : tu as arrêté avant le départ.",
    "kua.refus.carnet.arretee":
      "Arrêt demandé. La cellule peut encore tourner, ou attendre derrière une autre : vérifie dans le carnet, et arrête-la là s'il le faut.",
    "kua.refus.carnet.dehors": "Rien n'a été fait : ce carnet est hors du projet.",
    "kua.refus.carnet.ignore": "Rien n'a été fait : ce carnet est ignoré par le projet.",
    "kua.refus.carnet.inexistant": "Rien n'a été fait : ce carnet n'existe pas.",
    "kua.refus.carnet.autre": "Rien n'a été fait : ce fichier n'est pas un carnet.",
  },
  en: {
    "ui.approval.source.protection": "because Kua's protection surrounds it",
    "kua.refus.seul": "You denied this action.",
    "kua.refus.arrete.agent": "This agent was stopped.",
    "kua.refus.arrete.outil": "Stopped before the end.",
    "kua.refus.outil": "The agent does not have the “{{outil}}” tool in this mode. Nothing was done.",
    "kua.refus.regle": "A rule forbids this action here. Nothing was done.",
    "question.summary": "Question {{n}} of {{total}}",
    "kua.question.deplier": "Expand the question",
    "kua.question.replier": "Collapse the question",
    "kua.apresRefus.commande": "This command was not run. Tell me what to do instead, or ask for another solution.",
    "kua.apresRefus.outil": "The agent stopped there. Tell me what to do instead, or ask for another solution.",
    "kua.apresRefus.bouton": "Another solution",
    "kua.apresRefus.demande":
      "I denied this action. Do not do it, or anything with the same effect. Explain in two sentences what it was for, then suggest another solution, without running or changing anything.",
    "kua.refus.message": "You denied this action with this message: {{message}}",
    "kua.refus.ferme": "This command was not run: Kua could not prepare its protection. The agent can go on.",
    "kua.refus.site":
      "This command was not run: the agent asked for a site that Kua cannot offer you. It can try another way.",
    "kua.refus.reseau":
      "This command was not run: it asks for a site, and you turned off or limited the network in the settings.",
    "kua.refus.disparu": "This command was not run: its folder, {{dossier}}, no longer exists.",
    "kua.refus.deplace.projet":
      "Nothing was run: the folder {{dossier}} no longer leads to the same place. In Kua, open the real folder instead of a link to it, or put the original folder back.",
    "kua.refus.deplace.moteur":
      "Nothing was run: the folder {{dossier}} no longer leads to the same place. Restart Kua, or put the original folder back.",
    "kua.refus.deplace.reglage":
      "Nothing was run: the folder {{dossier}} no longer leads to the same place. Put the original folder back or, if you added it in the settings, add the real folder there instead of a link to it.",
    "kua.refus.deplace.perdu":
      "Nothing was run: Kua no longer knows where the folder {{dossier}} led, because it goes through a shortcut. Open the real folder in a Kua window: adding it to the projects of the Agents window is not enough. If the shortcut is in your settings, replace the shortcut there with the real folder.",
    "kua.refus.deplace.disque":
      "Nothing was run: Kua could not note where the folder {{dossier}} leads, because it cannot write in its own data. Free some disk space, then try again.",
    "kua.refus.reglages":
      "Nothing was done: the settings file {{fichier}} is damaged and Kua has no correct version of it. It no longer knows what you had denied, so the agent can only read. Fix this file, then click “Reload” at the top of Settings.",
    "kua.refus.carnet.jupyter":
      "Nothing was run: Jupyter is not installed. Add the Jupyter and Python extensions in Kua, and Python on your computer, then open the notebook and choose a kernel.",
    "kua.refus.carnet.noyau": "Nothing was run: no kernel is chosen. Open the notebook and choose one.",
    "kua.refus.carnet.noyauChange":
      "Nothing was run: the kernel of the notebook changed or is gone. Open the notebook and choose one.",
    "kua.refus.carnet.verifier": "Nothing was run: Kua could not check the kernel of this notebook.",
    "kua.refus.carnet.change": "Nothing was run: the notebook changed in the meantime.",
    "kua.refus.carnet.confiance": "Nothing was run: you have not trusted this folder.",
    "kua.refus.carnet.texte": "Nothing was run: this cell is not code.",
    "kua.refus.carnet.vide": "Nothing was run: this cell is empty.",
    "kua.refus.carnet.longue": "Nothing was run: this cell is too long to be checked before it runs.",
    "kua.refus.carnet.invisible": "Nothing was run: this cell holds invisible characters.",
    "kua.refus.carnet.ferme": "Nothing was run: the notebook was closed.",
    "kua.refus.carnet.absente": "Nothing was done: this cell does not exist.",
    "kua.refus.carnet.afficher": "Nothing was run: Kua could not show this notebook. Open it, then ask again.",
    "kua.refus.carnet.clic": "Nothing was run: it needed your click.",
    "kua.refus.carnet.avant": "Nothing was run: you stopped before it started.",
    "kua.refus.carnet.arretee":
      "Stop requested. The cell may still be running, or waiting behind another one: check the notebook, and stop it there if needed.",
    "kua.refus.carnet.dehors": "Nothing was done: this notebook is outside the project.",
    "kua.refus.carnet.ignore": "Nothing was done: this notebook is ignored by the project.",
    "kua.refus.carnet.inexistant": "Nothing was done: this notebook does not exist.",
    "kua.refus.carnet.autre": "Nothing was done: this file is not a notebook.",
  },
}

// La jauge du contexte et les cartes des commandes en arrière-plan, que Kilo écrivait en dur en anglais.
// Repère du fil pendant et après un résumé de la conversation (kua/compactage-repere.tsx).
const COMPACTAGE: Record<Langue, Record<string, string>> = {
  fr: {
    "kua.compactage.encours": "Résumé de la conversation en cours",
    "kua.jetons.titre": "Jetons",
    "kua.tableau.lire": "Lire les messages des agents",
    "kua.tableau.ecrire": "Écrire aux agents",
    "kua.tableau.tous": "à tous",
    "kua.tableau.principal": "à l'agent principal",
    "kua.tableau.a": "à",
    "kua.tableau.genre.INFO": "information",
    "kua.tableau.genre.ASK": "question",
    "kua.tableau.genre.RESULT": "résultat",
    "kua.tableau.genre.HOLD": "attente",
    "kua.tableau.genre.VETO": "objection",
    "ui.tool.shell": "Commande",
    "ui.mermaid.renderError": "Ce diagramme n'a pas pu être dessiné. Son texte est ci-dessous.",
    "kua.arriere.etat.starting": "démarrage",
    "kua.arriere.etat.running": "en cours",
    "kua.arriere.etat.ready": "prête",
    "kua.arriere.etat.exited": "terminée",
    "kua.arriere.etat.failed": "en échec",
    "kua.arriere.etat.stopping": "arrêt en cours",
    "kua.arriere.etat.stopped": "arrêtée",
    "kua.arriere.etat.absente": "plus suivie par Kua",
    "kua.agent.general": "Agent général",
    "kua.agent.code": "Agent",
    "kua.arriere.arret.bouton": "Arrêter",
    "kua.arriere.arret.encours": "Arrêt en cours",
    "kua.arriere.arret.nom": "Arrêter la commande",
    "kua.arriere.arret.note": "Commande :",
    "kua.arriere.arret.echec": "La commande n'a pas pu être arrêtée. Réessaie.",
    "kua.contexte.attente": "Taille connue à ta prochaine demande",
    "kua.compactage.faite": "Conversation compactée",
    "kua.compactage.echec": "La conversation n'a pas pu être résumée",
  },
  en: {
    "kua.compactage.encours": "Summarizing the conversation",
    "kua.jetons.titre": "Tokens",
    "kua.tableau.lire": "Read agent messages",
    "kua.tableau.ecrire": "Message the agents",
    "kua.tableau.tous": "to everyone",
    "kua.tableau.principal": "to the main agent",
    "kua.tableau.a": "to",
    "kua.tableau.genre.INFO": "information",
    "kua.tableau.genre.ASK": "question",
    "kua.tableau.genre.RESULT": "result",
    "kua.tableau.genre.HOLD": "hold",
    "kua.tableau.genre.VETO": "objection",
    "ui.tool.shell": "Shell",
    "ui.mermaid.renderError": "This diagram could not be drawn. Its source is below.",
    "kua.arriere.etat.starting": "starting",
    "kua.arriere.etat.running": "running",
    "kua.arriere.etat.ready": "ready",
    "kua.arriere.etat.exited": "exited",
    "kua.arriere.etat.failed": "failed",
    "kua.arriere.etat.stopping": "stopping",
    "kua.arriere.etat.stopped": "stopped",
    "kua.arriere.etat.absente": "no longer tracked by Kua",
    "kua.agent.general": "General agent",
    "kua.agent.code": "Agent",
    "kua.arriere.arret.bouton": "Stop",
    "kua.arriere.arret.encours": "Stopping",
    "kua.arriere.arret.nom": "Stop the command",
    "kua.arriere.arret.note": "Command:",
    "kua.arriere.arret.echec": "The command could not be stopped. Try again.",
    "kua.contexte.attente": "Size known after your next request",
    "kua.compactage.faite": "Conversation compacted",
    "kua.compactage.echec": "The conversation could not be summarized",
  },
}

const CONTEXTE: Record<Langue, Record<string, string>> = {
  fr: {
    "kua.contexte.utilises": "{{used}} jetons utilisés sur {{limit}}",
    "kua.contexte.reserves": "{{count}} réservés à la réponse",
    "kua.contexte.libres": "{{count}} libres",
    "kua.contexte.part": "{{tokens}} jetons ({{pct}} du contexte)",
    "kua.contexte.jetons": "{{tokens}} jetons",
    "kua.contexte.frise": "Afficher ou masquer la frise",
    "kua.arriere.start": "Lancer une commande en arrière-plan",
    "kua.arriere.list": "Commandes en arrière-plan",
    "kua.arriere.status": "État de la commande en arrière-plan",
    "kua.arriere.logs": "Sortie de la commande en arrière-plan",
    "kua.arriere.stop": "Arrêter la commande en arrière-plan",
    "kua.arriere.restart": "Relancer la commande en arrière-plan",
    "kua.arriere.autre": "Commande en arrière-plan",
    "kua.arriere.aide":
      "Sans ton accord, ce programme ne lit ni ton dossier personnel, hors du projet, ni les variables de ton terminal. L'agent peut te le demander.",
    "kua.arriere.reseau":
      "Sans ton accord, ce programme ne joint que ton Mac et une courte liste de sites, comme les registres de paquets et GitHub. L'agent peut te le demander.",
    "kua.arriere.survivant":
      "Kua a redémarré depuis le lancement de ce programme. Si tu ne l'avais pas accepté d'un clic, il ne joint plus que ton Mac : relance-le par l'agent pour lui rendre sa courte liste de sites.",
    "kua.arriere.champ.Command": "Commande",
    "kua.arriere.champ.Description": "Description",
    "kua.arriere.champ.Process id": "Identifiant",
    "kua.arriere.champ.Status": "État",
    "kua.arriere.champ.Cwd": "Dossier",
    "kua.arriere.champ.Workdir": "Dossier",
    "kua.arriere.champ.Ports": "Port",
    "kua.arriere.champ.Last output": "Dernière ligne",
    "kua.arriere.champ.PID": "PID",
  },
  en: {
    "kua.contexte.utilises": "{{used}} / {{limit}} tokens used",
    "kua.contexte.reserves": "{{count}} reserved for output",
    "kua.contexte.libres": "{{count}} available",
    "kua.contexte.part": "{{tokens}} tokens ({{pct}} of context)",
    "kua.contexte.jetons": "{{tokens}} tokens",
    "kua.contexte.frise": "Toggle timeline",
    "kua.arriere.start": "Start background process",
    "kua.arriere.list": "List background processes",
    "kua.arriere.status": "Check background process",
    "kua.arriere.logs": "View background logs",
    "kua.arriere.stop": "Stop background process",
    "kua.arriere.restart": "Restart background process",
    "kua.arriere.autre": "Background process",
    "kua.arriere.aide":
      "Without your approval, this program can read neither your home folder, outside the project, nor your terminal's variables. The agent can ask you.",
    "kua.arriere.reseau":
      "Without your approval, this program can only reach your Mac and a short list of sites, such as package registries and GitHub. The agent can ask you.",
    "kua.arriere.survivant":
      "Kua was restarted since this program started. If you had not accepted it with a click, it can now only reach your Mac: ask the agent to restart it to give it its short list of sites back.",
    "kua.arriere.champ.Command": "Command",
    "kua.arriere.champ.Description": "Description",
    "kua.arriere.champ.Process id": "Process id",
    "kua.arriere.champ.Status": "Status",
    "kua.arriere.champ.Cwd": "Cwd",
    "kua.arriere.champ.Workdir": "Workdir",
    "kua.arriere.champ.Ports": "Ports",
    "kua.arriere.champ.Last output": "Last output",
    "kua.arriere.champ.PID": "PID",
  },
}

// Aucun modèle à montrer à la place du nom du modèle (M4b-3) : Kilo dit « aucun fournisseur », que l'utilisateur ne
// peut pas ajouter.
const SANS_MODELE: Record<Langue, Record<string, string>> = {
  fr: { "dialog.model.noProviders": "Aucun modèle" },
  en: { "dialog.model.noProviders": "No model" },
}

// La protection, ou bac à sable (M12a) : dans Kua, l'accord git n'en sort plus, et il est allumé par défaut sur Mac.
const BAC: Record<Langue, Record<string, string>> = {
  fr: {
    "notification.permission.titleSandboxEscalation": "Laisser git écrire dans le dépôt ?",
    "notification.permission.descriptionSandboxEscalation":
      "La commande reste sous protection. Pour cette fois, elle peut écrire dans le dossier .git. Elle n'a pas accès à tes clés, et tes autres fichiers restent protégés. Kua te le demande à chaque fois.",
    "prompt.action.sandbox.enabled":
      "La protection est activée. Les commandes de l'agent n'écrivent que dans le projet et ne lisent pas tes clés.",
    "prompt.action.sandbox.disabled":
      "La protection est désactivée. Clique pour que les commandes de l'agent n'écrivent que dans le projet et ne lisent pas tes clés.",
    "prompt.action.sandbox.description.enabled":
      "Les commandes n'écrivent que dans le projet et les dossiers temporaires. Tes clés SSH, ton trousseau et les mots de passe de Safari, Chrome et Firefox restent fermés.",
    "prompt.action.sandbox.description.escalation":
      "Tes règles d'autorisation valent aussi sous protection. Quand git doit écrire dans le dépôt, ou qu'une commande doit sortir de la protection, Kua te demande toujours.",
    "settings.sandboxing.enabled.description":
      "Les commandes de l'agent n'écrivent que dans le projet et les dossiers temporaires. Tes clés SSH, ton trousseau et les mots de passe de Safari, Chrome et Firefox restent fermés. Activé par défaut sur Mac.",
  },
  en: {
    "notification.permission.titleSandboxEscalation": "Let git write to the repository?",
    "notification.permission.descriptionSandboxEscalation":
      "The command stays protected. This once, it can write to the .git folder. It can't read your keys, and your other files stay protected. Kua asks every time.",
    "prompt.action.sandbox.enabled":
      "Protection is on. Agent commands only write to the project and can't read your keys.",
    "prompt.action.sandbox.disabled":
      "Protection is off. Click so that agent commands only write to the project and can't read your keys.",
    "prompt.action.sandbox.description.enabled":
      "Commands only write to the project and temporary folders. Your SSH keys, your keychain and your Safari, Chrome and Firefox passwords stay closed.",
    "prompt.action.sandbox.description.escalation":
      "Your permission rules also apply under protection. When git must write to the repository, or a command must leave the protection, Kua always asks.",
    "settings.sandboxing.enabled.description":
      "Agent commands only write to the project and temporary folders. Your SSH keys, your keychain and your Safari, Chrome and Firefox passwords stay closed. On by default on Mac.",
  },
}

// La carte d'une page d'un site inconnu (M12c-2 ; kua/page-web.tsx).
const PAGE: Record<Langue, Record<string, string>> = {
  fr: {
    "kua.page.titre": "Laisser Kua lire une page de {{site}} ?",
    "kua.page.suite":
      "Cette adresse part telle quelle sur internet. Si tu acceptes, Kua lira d'autres pages de ce site sans redemander, jusqu'à la fin de cette conversation.",
    "kua.page.entiere": "Voir l'adresse entière",
    "kua.page.accepter": "Autoriser ce site",
  },
  en: {
    "kua.page.titre": "Let Kua read a page from {{site}}?",
    "kua.page.suite":
      "This address is sent to the internet as it is. If you accept, Kua will read other pages of this site without asking again, until the end of this conversation.",
    "kua.page.entiere": "See the whole address",
    "kua.page.accepter": "Allow this site",
  },
}

// La carte d'une demande sur les réglages de l'éditeur (M12b-3b ; kua/editeur.tsx).
const EDITEUR: Record<Langue, Record<string, string>> = {
  fr: {
    "kua.editeur.pourquoi":
      "Ces fichiers règlent l'éditeur, qui peut s'en servir pour lancer des programmes hors de la protection. Relis ce changement : Kua te demande à chaque fois.",
  },
  en: {
    "kua.editeur.pourquoi":
      "These files configure the editor, which can use them to start programs outside the protection. Check this change: Kua asks you every time.",
  },
}

// La carte d'une commande qui demande à sortir du bac (M12a, partie F ; kua/sortie.tsx).
const SORTIE: Record<Langue, Record<string, string>> = {
  fr: {
    "kua.sortie.titre": "Laisser cette commande sortir de la protection ?",
    "kua.sortie.avertissement":
      "Cette commande sort de la protection : elle pourra modifier tout ton ordinateur et lire tes clés.",
    "kua.sortie.titreFichiers": "Laisser cette commande lire tes fichiers personnels ?",
    "kua.sortie.avertissementFichiers":
      "Cette commande reste dans la protection, mais elle pourra lire ton dossier personnel et les variables de ton terminal, qui peuvent contenir des accès, et joindre tout internet, sauf si tu as limité le réseau. Tes clés SSH, ton trousseau et les mots de passe de Safari, Chrome et Firefox restent fermés.",
    "kua.sortie.titreSites": "L'agent veut joindre un site",
    "kua.sortie.avertissementSites":
      "Cette commande reste dans la protection et tes fichiers personnels restent fermés. Ton accord vaut pour elle en entier, cette fois seulement : elle pourra envoyer à tout site nommé ici ce qu'elle lit dans ton projet.",
    "kua.sortie.site": "Site demandé :",
    "kua.sortie.motif":
      "Pourquoi Kua demande : cette commande joint un serveur git, qui a besoin de tes clés. Elles ne s'ouvrent jamais dans la protection. Les scripts git du projet (crochets), s'il en a, tourneront aussi hors de la protection.",
    "kua.sortie.raison": "Raison donnée par l'agent :",
    "kua.sortie.sansRaison": "L'agent n'a pas donné de raison.",
    "kua.sortie.description": "Description donnée par l'agent :",
    "kua.sortie.dossier": "Elle tourne dans un autre dossier que ton projet :",
    "kua.sortie.persistant":
      "Ce programme continuera après la fermeture de Kua, et gardera cet accès jusqu'à ce qu'il s'arrête.",
    "kua.sortie.fin": "Commande longue ({{lignes}} lignes). Elle finit par :",
  },
  en: {
    "kua.sortie.titre": "Let this command out of the protection?",
    "kua.sortie.avertissement":
      "This command leaves the protection: it can change anything on your computer and read your keys.",
    "kua.sortie.titreFichiers": "Let this command read your personal files?",
    "kua.sortie.avertissementFichiers":
      "This command stays inside the protection, but it can read your home folder and your terminal's variables, which may contain access tokens, and it can reach the whole internet unless you restricted the network. Your SSH keys, your keychain and your Safari, Chrome and Firefox passwords stay closed.",
    "kua.sortie.titreSites": "The agent wants to reach a site",
    "kua.sortie.avertissementSites":
      "This command stays inside the protection and your personal files stay closed. Your answer covers all of it, this time only: it can send any site named here what it reads in your project.",
    "kua.sortie.site": "Requested site:",
    "kua.sortie.motif":
      "Why Kua asks: this command contacts a Git server, which needs your keys. They never open inside the protection. The project's Git scripts (hooks), if it has any, will also run outside the protection.",
    "kua.sortie.raison": "Reason given by the agent:",
    "kua.sortie.sansRaison": "The agent gave no reason.",
    "kua.sortie.description": "Description given by the agent:",
    "kua.sortie.dossier": "It runs in a folder other than your project:",
    "kua.sortie.persistant": "This program will go on after Kua closes, and will keep this access until it stops.",
    "kua.sortie.fin": "Long command ({{lignes}} lines). It ends with:",
  },
}

// Un serveur MCP du projet qui ne tourne pas (M12b-1, kua/serveur.ts).
const SERVEUR: Record<Langue, Record<string, string>> = {
  fr: {
    "kua.serveur.nom":
      "Ce serveur MCP vient du projet. Il n'a pas démarré, car son nom peut se confondre avec un de tes serveurs.",
    "kua.serveur.reseau":
      "Ce serveur MCP vient du projet : il ne tourne que sous protection. Il n'a pas démarré, car la protection ne sait pas limiter son réseau aux adresses que tu as choisies.",
    "kua.serveur.bac":
      "Ce serveur MCP vient du projet : il ne tourne que sous protection. Il n'a pas démarré, car la protection n'a pas pu être posée : {{cause}}",
    "kua.serveur.echec":
      "Ce serveur MCP vient du projet : il ne tourne que sous protection. Il s'est arrêté : {{cause}}",
    "kua.serveur.administrateur": "Ce serveur MCP est réglé par ton organisation ou l'administrateur de ton Mac.",
    "kua.serveur.ailleurs": "Ce réglage est défini dans {{fichier}} : c'est là qu'il se modifie.",
    "kua.serveur.relu":
      "{{fichier}} ne se lirait plus : son JSON est mal écrit, ou une de ses références {env:…} ou {file:…} ne peut pas servir. Rien n'est enregistré.",
    "kua.serveur.ouvrir": "Ouvrir le fichier",
    "kua.serveur.absent":
      "Le programme « {{programme}} » est introuvable sur ton ordinateur. Installe-le, ou corrige la commande de ce serveur.",
    "kua.serveur.technique": "Ce serveur n'a pas pu se connecter. Détail technique : {{cause}}",
    "kua.serveur.cle": "NOM",
    "kua.serveur.valeur": "valeur",
    "kua.serveur.retirer": "Retirer {{nom}}",
    "kua.serveur.fermer": "Fermer",
    "kua.serveur.retour": "Retour à la liste",
    "kua.serveur.deplier": "Voir {{nom}}",
    "kua.serveur.modifier": "Modifier {{nom}}",
  },
  en: {
    "kua.serveur.nom":
      "This MCP server comes from the project. It did not start: its name can be mistaken for one of your servers.",
    "kua.serveur.reseau":
      "This MCP server comes from the project, so it only runs under protection. It did not start: the protection cannot limit its network access to the addresses that you chose.",
    "kua.serveur.bac":
      "This MCP server comes from the project, so it only runs under protection. It did not start, because the protection could not be set up: {{cause}}",
    "kua.serveur.echec":
      "This MCP server comes from the project, so it only runs under protection. It stopped: {{cause}}",
    "kua.serveur.administrateur": "This MCP server is set by your organization or the administrator of your Mac.",
    "kua.serveur.ailleurs": "This setting is defined in {{fichier}}: edit it there.",
    "kua.serveur.relu":
      "{{fichier}} could no longer be read: its JSON is invalid, or one of its {env:…} or {file:…} references cannot be used. Nothing was saved.",
    "kua.serveur.ouvrir": "Open the file",
    "kua.serveur.absent":
      "The program “{{programme}}” was not found on your computer. Install it, or fix this server's command.",
    "kua.serveur.technique": "This server could not connect. Technical detail: {{cause}}",
    "kua.serveur.cle": "NAME",
    "kua.serveur.valeur": "value",
    "kua.serveur.retirer": "Remove {{nom}}",
    "kua.serveur.fermer": "Close",
    "kua.serveur.retour": "Back to the list",
    "kua.serveur.deplier": "Show {{nom}}",
    "kua.serveur.modifier": "Edit {{nom}}",
  },
}

// Le « (no output) » de la carte de commande (kilo-ui/src/kua/sortie-vide.ts) : le moteur l'écrit en anglais.
const COMMANDE: Record<Langue, Record<string, string>> = {
  fr: { "kua.commande.vide": "(aucune sortie)" },
  en: { "kua.commande.vide": "(no output)" },
}

// La frise de l'activité (frise.ts) : le nom de chaque barre et ce qu'un lecteur d'écran en annonce.
const FRISE: Record<Langue, Record<string, string>> = {
  fr: {
    "kua.frise.texte": "Texte",
    "kua.frise.reflexion": "Réflexion",
    "kua.frise.debutEtape": "Début d'une étape",
    "kua.frise.finEtape": "Fin d'une étape",
    "kua.frise.image": "Image",
    "kua.frise.autre": "Autre étape",
    "kua.frise.graphique": "Graphique",
    "kua.frise.barre": "Barre {{rang}} sur {{total}} : {{nom}}",
    "kua.frise.vide": "Aucune activité",
  },
  en: {
    "kua.frise.texte": "Text",
    "kua.frise.reflexion": "Reasoning",
    "kua.frise.debutEtape": "Step start",
    "kua.frise.finEtape": "Step finish",
    "kua.frise.image": "Image",
    "kua.frise.autre": "Other step",
    "kua.frise.graphique": "Chart",
    "kua.frise.barre": "Bar {{rang}} of {{total}}: {{nom}}",
    "kua.frise.vide": "No activity",
  },
}

// La raison d'un objectif (objectif.ts) : le moteur la fait précéder d'une phrase en anglais.
const OBJECTIF: Record<Langue, Record<string, string>> = {
  fr: {
    "kua.objectif.lance":
      "Objectif lancé. L'IA continue seule jusqu'à annoncer qu'il est atteint ou bloqué ; cette annonce n'est pas vérifiée. Si elle n'avance plus ou si une panne survient, l'objectif se met en pause. Tu peux aussi l'arrêter avec Stop.",
    "kua.objectif.annonce": "Annoncé par l'IA, pas encore vérifié : {{raison}}",
    "kua.objectif.echec": "Le travail a échoué. Relis la conversation avant de reprendre.",
    "kua.objectif.panne": "Une panne a interrompu le travail. Relis la conversation avant de reprendre.",
    "kua.objectif.sansAction": "L'IA n'a rien réussi et n'a pas dit que c'était fini. Relis la conversation avant de reprendre.",
    "kua.objectif.bloque": "Une demande a été refusée ou le travail est bloqué. Règle ce blocage avant de reprendre.",
  },
  en: {
    "kua.objectif.lance":
      "Goal started. The AI keeps working on its own until it reports the goal as reached or blocked; that report is not verified. If it stops making progress or a failure occurs, the goal pauses. You can also press Stop.",
    "kua.objectif.annonce": "Reported by the AI, not yet verified: {{raison}}",
    "kua.objectif.echec": "The work failed. Review the conversation before resuming.",
    "kua.objectif.panne": "A failure interrupted the work. Review the conversation before resuming.",
    "kua.objectif.sansAction": "The AI completed no action and did not say it was done. Review the conversation before resuming.",
    "kua.objectif.bloque": "A request was rejected or the work is blocked. Resolve this before resuming.",
  },
}

// Menu « / » (PromptInput.tsx), lu par texteKua.
const MENU: Record<Langue, Record<string, string>> = {
  fr: {
    "kua.commandes.actions": "Actions",
    "kua.commandes.liste": "Commandes",
    "kua.commandes.competences": "Compétences",
    "kua.commandes.aucune": "Aucune commande trouvée",
  },
  en: {
    "kua.commandes.actions": "Actions",
    "kua.commandes.liste": "Commands",
    "kua.commandes.competences": "Skills",
    "kua.commandes.aucune": "No commands found",
  },
}

// Citer un passage du fil (kua/citer-bouton.tsx).
const CITER: Record<Langue, Record<string, string>> = {
  fr: { "kua.citer.bouton": "Citer", "kua.citer.nom": "Citer ce passage dans ta demande" },
  en: { "kua.citer.bouton": "Quote", "kua.citer.nom": "Quote this passage in your request" },
}

// Historique : la rubrique des conversations trouvées par ce qui s'y est dit (history/SessionList.tsx).
const RECHERCHE: Record<Langue, Record<string, string>> = {
  fr: {
    "kua.recherche.contenu": "Dans les conversations",
    "kua.recherche.encours": "Recherche dans les conversations…",
    "kua.recherche.contenu.partiel": "Dans les conversations (une partie des mots)",
  },
  en: {
    "kua.recherche.contenu": "In conversations",
    "kua.recherche.encours": "Searching conversations…",
    "kua.recherche.contenu.partiel": "In conversations (some of the words)",
  },
}

// Copies d'une conversation : le même geste, sous un message ou pour le tout.
const COPIE: Record<Langue, Record<string, string>> = {
  fr: { "ui.message.forkMessage": "Repartir d'ici dans une copie", "agentManager.tab.forkSession": "Dupliquer la conversation" },
  en: { "ui.message.forkMessage": "Continue from here in a copy", "agentManager.tab.forkSession": "Duplicate conversation" },
}

// Ce que Kilo nomme « sandbox » : Kua dit « la protection », comme sur ses cartes.
const PROTECTION: Record<Langue, Record<string, string>> = {
  fr: {
    "prompt.action.autoApprove.sandboxExcluded": "Une demande pour sortir de la protection n'est jamais approuvée seule.",
    "prompt.action.sandbox.enable": "Activer la protection",
    "prompt.action.sandbox.disable": "Désactiver la protection",
    "prompt.action.sandbox.status.enabled": "Protection activée",
    "prompt.action.sandbox.status.disabled": "Protection désactivée",
    "prompt.action.sandbox.description.disabled":
      "Clique pour limiter où les commandes écrivent et couper leur accès au réseau.",
    "prompt.action.sandbox.description.disabledNetworkAllowed":
      "Clique pour limiter où les commandes écrivent. Tes réglages de protection leur laissent l'accès au réseau.",
    "settings.sandboxing.title": "Protection",
    "settings.sandboxing.enabled.title": "Protection",
    "settings.sandboxing.writablePaths.description":
      "Autres dossiers que la protection laisse modifier (par ex. /tmp, /var/log). Ils s'ajoutent à ceux permis par défaut.",
  },
  en: {
    "prompt.action.autoApprove.sandboxExcluded": "Requests to leave the protection are never auto-approved.",
    "prompt.action.sandbox.enable": "Turn protection on",
    "prompt.action.sandbox.disable": "Turn protection off",
    "prompt.action.sandbox.status.enabled": "Protection on",
    "prompt.action.sandbox.status.disabled": "Protection off",
    "prompt.action.sandbox.description.disabled": "Click to restrict filesystem writes and network access.",
    "prompt.action.sandbox.description.disabledNetworkAllowed":
      "Click to restrict filesystem writes. Your protection settings still allow network access.",
    "settings.sandboxing.title": "Protection",
    "settings.sandboxing.enabled.title": "Protection",
    "settings.sandboxing.allowedHosts.description":
      "DNS host and port destinations for protected HTTP and HTTPS proxy traffic. GitHub CLI and HTTPS Git commonly need github.com:443 and api.github.com:443.",
    "settings.sandboxing.writablePaths.description":
      "Extra filesystem paths the protection allows writes to (e.g. /tmp, /var/log). These are merged with the default writable paths.",
  },
}

// Typographie française : « ? », « ! », « : » et « ; » ne passent jamais seuls à la ligne (espace insécable avant).
// Refuser un morceau, dans la page des différences (kua/refuser-morceau.ts), et la phrase du bandeau de retour, que le
// dictionnaire français de Kilo laisse en anglais.
const REFUSER: Record<Langue, Record<string, string>> = {
  fr: {
    "kua.refuser.morceau": "Refuser ce morceau",
    "kua.refuser.morceau.nom": "Refuser ce morceau, lignes {{debut}} à {{fin}} de {{nom}}",
    "revert.banner.hint": "Tu peux rétablir ces modifications jusqu'à ton prochain message",
  },
  en: {
    "kua.refuser.morceau": "Reject this change",
    "kua.refuser.morceau.nom": "Reject this change, lines {{debut}} to {{fin}} of {{nom}}",
    "revert.banner.hint": "You can redo these changes until you send a new message",
  },
}

export const insecables = (textes: Record<string, string>) =>
  Object.fromEntries(Object.entries(textes).map(([cle, texte]) => [cle, texte.replace(/ (?=[?!:;])/g, "\u00a0")]))

// La règle qui a permis une action, en une phrase simple (kua/regle.ts).
const REGLES: Record<Langue, Record<string, string>> = {
  fr: {
    "kua.regle.edit.tout": "(règle : toute modification de fichier)",
    "kua.regle.edit.motif": "(règle : modification de fichiers « {{pattern}} »)",
    "kua.regle.bash.tout": "(règle : toute commande)",
    "kua.regle.bash.motif": "(règle : commandes « {{pattern}} »)",
    "kua.regle.read.tout": "(règle : toute lecture de fichier)",
    "kua.regle.read.motif": "(règle : lecture de fichiers « {{pattern}} »)",
    "kua.regle.glob.tout": "(règle : toute recherche de fichiers par nom)",
    "kua.regle.glob.motif": "(règle : recherche de fichiers « {{pattern}} »)",
    "kua.regle.grep.tout": "(règle : toute recherche dans les fichiers)",
    "kua.regle.grep.motif": "(règle : recherche du texte « {{pattern}} »)",
    "kua.regle.list.tout": "(règle : tout affichage de dossier)",
    "kua.regle.list.motif": "(règle : affichage des dossiers « {{pattern}} »)",
    "kua.regle.webfetch.tout": "(règle : toute lecture de page web)",
    "kua.regle.webfetch.motif": "(règle : lecture des pages « {{pattern}} »)",
    "kua.regle.websearch.tout": "(règle : toute recherche sur le web)",
    "kua.regle.websearch.motif": "(règle : recherches web « {{pattern}} »)",
    "kua.regle.task.tout": "(règle : tout lancement de sous-agent)",
    "kua.regle.task.motif": "(règle : lancement des sous-agents « {{pattern}} »)",
    "kua.regle.external_directory.tout": "(règle : tout accès hors du projet)",
    "kua.regle.external_directory.motif": "(règle : accès hors du projet à « {{pattern}} »)",
    "kua.regle.autre.tout": "(règle « {{permission}} », sans restriction)",
    "kua.regle.autre.motif": "(règle « {{permission}} » limitée à « {{pattern}} »)",
    "kua.regle.toutes.motif": "(règle : toute action sur « {{pattern}} »)",
  },
  en: {
    "kua.regle.edit.tout": "(rule: any file edit)",
    "kua.regle.edit.motif": "(rule: file edits matching “{{pattern}}”)",
    "kua.regle.bash.tout": "(rule: any command)",
    "kua.regle.bash.motif": "(rule: commands matching “{{pattern}}”)",
    "kua.regle.read.tout": "(rule: any file read)",
    "kua.regle.read.motif": "(rule: file reads matching “{{pattern}}”)",
    "kua.regle.glob.tout": "(rule: any search for files by name)",
    "kua.regle.glob.motif": "(rule: file searches matching “{{pattern}}”)",
    "kua.regle.grep.tout": "(rule: any search inside files)",
    "kua.regle.grep.motif": "(rule: text searches matching “{{pattern}}”)",
    "kua.regle.list.tout": "(rule: any folder listing)",
    "kua.regle.list.motif": "(rule: folder listings matching “{{pattern}}”)",
    "kua.regle.webfetch.tout": "(rule: any web page read)",
    "kua.regle.webfetch.motif": "(rule: web pages matching “{{pattern}}”)",
    "kua.regle.websearch.tout": "(rule: any web search)",
    "kua.regle.websearch.motif": "(rule: web searches matching “{{pattern}}”)",
    "kua.regle.task.tout": "(rule: any subagent launch)",
    "kua.regle.task.motif": "(rule: subagents matching “{{pattern}}”)",
    "kua.regle.external_directory.tout": "(rule: any access outside the project)",
    "kua.regle.external_directory.motif": "(rule: access outside the project to “{{pattern}}”)",
    "kua.regle.autre.tout": "(rule “{{permission}}”, unrestricted)",
    "kua.regle.autre.motif": "(rule “{{permission}}” limited to “{{pattern}}”)",
    "kua.regle.toutes.motif": "(rule: any action on “{{pattern}}”)",
  },
}

// Textes restés en anglais ou mal accordés. « kua.un.<clé> » : la forme de <clé> quand elle compte un seul.
const COMPTES: Record<Langue, Record<string, string>> = {
  fr: {
    "kua.un.session.review.filesChanged": "1 fichier modifié",
    "kua.un.agentManager.review.fileCount": "1 fichier",
    "kua.un.session.outcome.incomplete": "Tour terminé avec 1 tâche restante",
    "kua.un.context.usage.olderSessions": "1 conversation précédente",
    "kua.un.task.todos.allDone": "1 tâche terminée",
    "kua.un.agentManager.documents.comments": "1 commentaire",
    "kua.modifs.ouvrir": "Ouvre la vue des modifications.",
    "kua.diff.lignes": "{{count}} lignes inchangées",
    "kua.un.kua.diff.lignes": "1 ligne inchangée",
    "kua.diff.toutVoir": "Tout afficher",
    "kua.coupee.reponse": "Le modèle a atteint sa longueur maximale : cette réponse est peut-être incomplète.",
    "kua.coupee.reflexion":
      "Le modèle a atteint sa longueur maximale pendant sa réflexion, sans rien produire d'utilisable. Désactive la réflexion ou augmente la longueur maximale de réponse.",
  },
  en: {
    "kua.un.session.review.filesChanged": "1 File Changed",
    "kua.un.agentManager.review.fileCount": "1 file",
    "kua.un.session.outcome.incomplete": "Turn ended with 1 to-do remaining.",
    "kua.un.context.usage.olderSessions": "1 older session",
    "kua.un.task.todos.allDone": "1 to-do done",
    "kua.un.agentManager.documents.comments": "1 comment",
    "kua.modifs.ouvrir": "Open the changes view.",
    "kua.diff.lignes": "{{count}} unmodified lines",
    "kua.un.kua.diff.lignes": "1 unmodified line",
    "kua.diff.toutVoir": "Expand all",
    "kua.coupee.reponse": "The model hit its output limit, so this response may be incomplete.",
    "kua.coupee.reflexion":
      "The model hit its output limit while reasoning and produced no actionable output. Try disabling reasoning or increasing the output limit.",
  },
}

// La demande de fusion du panneau Agents : ce que Kilo laissait en anglais ou écrivait en dur.
const FUSION: Record<Langue, Record<string, string>> = {
  fr: {
    "kua.fusion.creer": "Créer une demande de fusion",
    "kua.fusion.numero": "Demande de fusion #{{numero}}",
    "kua.fusion.etat.open": "Ouverte",
    "kua.fusion.etat.draft": "Brouillon",
    "kua.fusion.etat.merged": "Fusionnée",
    "kua.fusion.etat.closed": "Fermée",
    "kua.fusion.revue": "Revue",
    "kua.fusion.revue.approved": "Approuvée",
    "kua.fusion.revue.changes_requested": "Modifications demandées",
    "kua.fusion.revue.commented": "Commentée",
    "kua.fusion.revue.pending": "En attente",
    "kua.fusion.revue.attendue": "Attendue",
    "kua.fusion.verifications": "Vérifications",
    "kua.fusion.verifications.reussies": "{{passed}}/{{total}} réussies",
    "kua.fusion.branche": "Branche",
    "kua.fusion.situation": "État",
    "kua.fusion.relecteurs": "Relecteurs",
    "kua.fusion.navigateur": "Ouvrir dans le navigateur",
    "kua.fusion.fermer": "Fermer le volet de la demande de fusion",
    "kua.fusion.copier": "Copier",
    "agentManager.pr.timeline.opened": "a ouvert cette demande de fusion",
    "agentManager.pr.timeline.commits": "{{author}} a ajouté {{count}} commits",
    "kua.un.agentManager.pr.timeline.commits": "{{author}} a ajouté 1 commit",
    "agentManager.pr.timeline.merged": "{{actor}} a fusionné dans {{branch}}",
    "agentManager.pr.timeline.closed": "{{actor}} a fermé cette demande de fusion",
    "agentManager.pr.timeline.reopened": "{{actor}} a rouvert cette demande de fusion",
    "agentManager.pr.timeline.forcePushed": "{{actor}} a forcé l'envoi de {{detail}}",
    "agentManager.pr.timeline.approved": "{{author}} a approuvé ces changements",
    "agentManager.pr.timeline.changesRequested": "{{author}} a demandé des modifications",
    "agentManager.pr.timeline.commented": "{{author}} a relu",
    "agentManager.pr.timeline.earlier": "Voir l'activité plus ancienne",
    "agentManager.pr.summary.checksPassing": "Toutes les vérifications sont réussies",
    "agentManager.pr.summary.checksPassed": "{{passed}}/{{total}} vérifications réussies",
    "agentManager.pr.summary.approved": "Approuvée",
    "agentManager.pr.summary.changesRequested": "Modifications demandées",
    "agentManager.pr.summary.reviewPending": "Revue en attente",
    "agentManager.pr.summary.unresolved.one": "{{count}} commentaire non résolu",
    "agentManager.pr.summary.unresolved.other": "{{count}} commentaires non résolus",
    "agentManager.pr.summary.comments.one": "{{count}} commentaire",
    "agentManager.pr.summary.comments.other": "{{count}} commentaires",
    "agentManager.pr.summary.jump.checks": "Aller aux vérifications",
    "agentManager.pr.summary.jump.comments": "Aller aux commentaires",
    "agentManager.pr.summary.jump.conversation": "Aller à la conversation",
    "agentManager.pr.merge.draft": "Demande de fusion en brouillon",
    "agentManager.pr.merge.autoButton": "Activer la fusion automatique",
    "agentManager.pr.merge.disableAuto": "Désactiver la fusion automatique",
    "agentManager.pr.merge.unavailableNote": "La fusion n’est pas encore disponible pour cette demande de fusion.",
    "agentManager.pr.merge.confirmTitle": "Fusionner la demande de fusion",
    "agentManager.pr.merge.confirmDescription":
      "Fusionner cette demande de fusion avec {{method}} ? GitHub effectuera la fusion à distance.",
    "agentManager.pr.merge.confirm": "Fusionner la demande de fusion",
    "agentManager.pr.review.closed": "La revue n'est possible que sur une demande de fusion ouverte.",
    "agentManager.shortcuts.openPR": "Ouvrir la demande de fusion",
    "agentManager.import.pullRequest": "Demande de fusion",
    "agentManager.intro.graph.pr": "Demande de fusion",
  },
  en: {
    "kua.fusion.creer": "Create pull request",
    "kua.fusion.numero": "PR #{{numero}}",
    "kua.fusion.etat.open": "Open",
    "kua.fusion.etat.draft": "Draft",
    "kua.fusion.etat.merged": "Merged",
    "kua.fusion.etat.closed": "Closed",
    "kua.fusion.revue": "Review",
    "kua.fusion.revue.approved": "Approved",
    "kua.fusion.revue.changes_requested": "Changes requested",
    "kua.fusion.revue.commented": "Commented",
    "kua.fusion.revue.pending": "Pending",
    "kua.fusion.revue.attendue": "Awaiting",
    "kua.fusion.verifications": "Checks",
    "kua.fusion.verifications.reussies": "{{passed}}/{{total}} passed",
    "kua.fusion.branche": "Branch",
    "kua.fusion.situation": "Status",
    "kua.fusion.relecteurs": "Reviewers",
    "kua.fusion.navigateur": "Open in browser",
    "kua.fusion.fermer": "Close PR panel",
    "kua.fusion.copier": "Copy",
    "kua.un.agentManager.pr.timeline.commits": "{{author}} added 1 commit",
  },
}

// Le menu des tailles d'écran du navigateur intégré (kua/ecran-taille.tsx).
const TAILLES_ECRAN: Record<Langue, Record<string, string>> = {
  fr: {
    "kua.tailles.bouton": "Taille de la page",
    "kua.tailles.volet": "Taille du volet",
    "kua.tailles.telephone": "Téléphone · 390 × 844",
    "kua.tailles.tablette": "Tablette · 820 × 1180",
    "kua.tailles.ordinateur": "Ordinateur · 1440 × 900",
  },
  en: {
    "kua.tailles.bouton": "Page size",
    "kua.tailles.volet": "Panel size",
    "kua.tailles.telephone": "Phone · 390 × 844",
    "kua.tailles.tablette": "Tablet · 820 × 1180",
    "kua.tailles.ordinateur": "Desktop · 1440 × 900",
  },
}

// La conversation à côté (`/side`) : ce qui n'a pas pu se faire. Le texte tapé reste ou revient à chaque fois.
const ANNEXE: Record<Langue, Record<string, string>> = {
  fr: {
    "kua.annexe.sansConversation": "Demande d'abord quelque chose à l'agent : une question à côté part d'une conversation.",
    "kua.annexe.copie": "Une question à côté part d'une conversation, pas d'ici. Ton texte reste là.",
    "kua.annexe.ressource": "À côté, une ressource d'un serveur MCP ne peut pas être jointe. Ton texte est revenu dans la saisie.",
    "kua.annexe.creation": "La conversation à côté n'a pas pu s'ouvrir. Ton texte est revenu dans la saisie.",
    "kua.annexe.envoi": "Ta question n'est pas partie. Elle est revenue dans la saisie.",
    "kua.annexe.envoyer": "Envoyer à l'agent",
    "kua.annexe.ajoute": "Ajouté à la saisie de « {{titre}} »",
    "kua.annexe.ajoutRate": "La conversation principale n'est plus là : rien ne lui a été ajouté.",
    "kua.annexe.ajoutPanne": "L'ajout à la conversation principale n'a pas pu se faire : il reste ici.",
    "kua.annexe.signe": "à côté de : {{titre}}",
    "kua.annexe.signe.autre": "à côté d'une autre conversation",
    "kua.annexe.principale": "Ouvrir la conversation principale",
    "kua.annexe.absente": "La conversation principale n'a pas pu s'ouvrir.",
    "kua.erreur.annexe.titre": "Impossible à côté",
    "kua.erreur.annexe.commande": "À côté, on lit et on cherche seulement. Lance cette commande dans la conversation principale.",
    "kua.erreur.annexe.ressource": "À côté, une ressource d'un serveur MCP ne se joint pas. Joins-la dans la conversation principale.",
    "kua.erreur.annexe.sousTache": "À côté, aucun autre agent ne démarre. Demande-le dans la conversation principale.",
  },
  en: {
    "kua.annexe.sansConversation": "Ask the agent something first: a side question starts from a conversation.",
    "kua.annexe.copie": "A side question starts from a conversation, not from here. Your text stays.",
    "kua.annexe.ressource": "A resource of an MCP server cannot be attached on the side. Your text is back in the box.",
    "kua.annexe.creation": "The side conversation could not open. Your text is back in the box.",
    "kua.annexe.envoi": "Your question was not sent. It is back in the box.",
    "kua.annexe.envoyer": "Send to the agent",
    "kua.annexe.ajoute": "Added to the box of “{{titre}}”",
    "kua.annexe.ajoutRate": "The main conversation is gone: nothing was added to it.",
    "kua.annexe.ajoutPanne": "Adding to the main conversation did not work: it stays here.",
    "kua.annexe.signe": "beside: {{titre}}",
    "kua.annexe.signe.autre": "beside another conversation",
    "kua.annexe.principale": "Open the main conversation",
    "kua.annexe.absente": "The main conversation could not open.",
    "kua.erreur.annexe.titre": "Not possible on the side",
    "kua.erreur.annexe.commande": "On the side, we only read and search. Run this command in the main conversation.",
    "kua.erreur.annexe.ressource": "On the side, a resource of an MCP server cannot be attached. Attach it in the main conversation.",
    "kua.erreur.annexe.sousTache": "On the side, no other agent starts. Ask in the main conversation.",
  },
}

const TEXTES: Record<Langue, Record<string, string>> = {
  fr: {
    ...ANNEXE.fr,
    // En premier : un texte de Kua pour la même clé l'emporte sur un texte de Kilo réécrit (tutoiement, mots de Kua).
    ...TUTOIEMENT,
    ...VOCABULAIRE,
    ...COMMANDE.fr,
    ...FRISE.fr,
    ...OBJECTIF.fr,
    ...CITER.fr,
    ...RECHERCHE.fr,
    ...SANS_MODELE.fr,
    "prompt.placeholder.default": INVITE.fr,
    "prompt.placeholder.hint": INVITE.fr,
    ...ACCORD.fr,
    ...ERREUR.fr,
    ...CONNEXION.fr,
    ...COMPTE.fr,
    ...VITESSE.fr,
    ...MEMOIRE.fr,
    ...ACCORDS.fr,
    ...PLAN.fr,
    ...DURS.fr,
    ...CONTEXTE.fr, ...COMPACTAGE.fr,
    ...REFUS.fr,
    ...BAC.fr,
    ...insecables(SORTIE.fr),
    ...insecables(EDITEUR.fr),
    ...insecables(PAGE.fr),
    ...SERVEUR.fr,
    ...MENU.fr,
    ...COPIE.fr,
    ...PROTECTION.fr,
    ...REGLES.fr,
    ...REFUSER.fr,
    ...insecables(COMPTES.fr),
    ...insecables(REGLAGES.fr),
    ...GESTES.fr,
    ...FUSION.fr,
    ...TAILLES_ECRAN.fr,
  },
  en: {
    ...COMMANDE.en,
    ...FRISE.en,
    ...OBJECTIF.en,
    ...CITER.en,
    ...RECHERCHE.en,
    ...SANS_MODELE.en,
    "prompt.placeholder.default": INVITE.en,
    "prompt.placeholder.hint": INVITE.en,
    ...ACCORD.en,
    ...ERREUR.en,
    ...CONNEXION.en,
    ...COMPTE.en,
    ...VITESSE.en,
    ...MEMOIRE.en,
    ...ANNEXE.en,
    ...ACCORDS.en,
    ...PLAN.en,
    ...DURS.en,
    ...CONTEXTE.en, ...COMPACTAGE.en,
    ...REFUS.en,
    ...BAC.en,
    ...SORTIE.en,
    ...EDITEUR.en,
    ...PAGE.en,
    ...SERVEUR.en,
    ...MENU.en,
    ...COPIE.en,
    ...PROTECTION.en,
    ...REGLES.en,
    ...REFUSER.en,
    ...COMPTES.en,
    ...REGLAGES.en,
    ...GESTES.en,
    ...FUSION.en,
    ...TAILLES_ECRAN.en,
  },
}

// Phrases de Kilo que le filtre des noms (src/kua/marque.ts) rendrait fausses : services que Kua n'a pas
// (compte, passerelle, abonnement, nuage, modèles hébergés) ou phrases qui nomment à la fois Kilo et l'éditeur.
// Contrairement aux textes ci-dessus, elles ne valent qu'en français et en anglais : les autres langues gardent
// leur texte, filtré.
const REECRITS: Record<Langue, Record<string, string>> = {
  fr: {
    "speechToText.error.loginRequired":
      "La saisie vocale a besoin d'un serveur de transcription : indique son adresse dans les réglages.",
    "deviceAuth.title": "La connexion à un compte n'est pas disponible dans Kua",
    "profile.pass.subscribe": "Les abonnements ne sont pas disponibles dans Kua.",
    "profile.pass.meter": "Consommation mensuelle",
    "settings.indexing.kiloModel.title": "Préréglage de modèle hébergé",
    "settings.indexing.kiloModel.description":
      "Les modèles d'embedding hébergés ne sont pas disponibles dans Kua. Choisis un autre fournisseur.",
    "settings.indexing.kiloSignIn.title": "Embeddings hébergés indisponibles",
    "settings.indexing.kiloSignIn.description":
      "Les modèles d'embedding hébergés ne sont pas disponibles dans Kua. Choisis un autre fournisseur.",
    "dialog.model.unavailable": "Modèles indisponibles",
    "dialog.usageExceeded.freeTier.description":
      "Tu as atteint la limite gratuite de ce modèle. Choisis un autre modèle.",
    "settings.models.speechToText.disabledDescription":
      "Pour choisir un modèle de transcription, indique ci-dessus l'adresse d'un serveur de transcription.",
    "settings.models.speechToTextModel.description":
      "Aucun serveur de transcription n'est réglé : indique son adresse pour utiliser la saisie vocale.",
    "settings.models.speechToTextBaseUrl.description":
      "Adresse d'une API de transcription compatible OpenAI. Les modèles sont lus depuis /models et l'audio est envoyé à /audio/transcriptions. Sans elle, la saisie vocale n'est pas disponible.",
    "settings.experimental.remote.description": "Le contrôle à distance des conversations n'est pas disponible dans Kua.",
    "settings.models.hidePromptTraining.description":
      "Ce réglage ne concerne que les modèles d'une passerelle, que Kua ne propose pas.",
    "settings.notifications.workbench.description":
      "Affiche une notification dans la fenêtre quand Kua termine une tâche ou a besoin de toi",
    "settings.notifications.os.description":
      "Affiche une notification du système quand Kua termine une tâche ou a besoin de toi et que sa fenêtre n'est pas active.",
    "settings.aboutKiloCode.telemetry.description":
      "Ce bouton change ton réglage de télémétrie. La télémétrie reste désactivée si l'éditeur ou l'environnement la désactive.",
    "settings.language.description":
      "Choisis la langue du panneau de l'agent. « Auto » reprend la langue d'affichage de l'éditeur.",
    "settings.display.fontSize.description":
      "Règle la taille du texte du panneau de l'agent, sans changer celle du reste de l'éditeur.",
    "agentManager.splash.examples.compare.feature2.text":
      "Compare Claude, GPT et d'autres modèles sur un travail identique.",
  },
  en: {
    "speechToText.error.loginRequired": "Speech input needs a transcription server: set its address in Settings.",
    "deviceAuth.title": "Account sign-in isn't available in Kua",
    "profile.pass.subscribe": "Subscriptions aren't available in Kua.",
    "profile.pass.meter": "Monthly usage",
    "settings.indexing.kiloModel.title": "Hosted model preset",
    "settings.indexing.kiloModel.description":
      "Hosted embedding models aren't available in Kua. Choose another provider.",
    "settings.indexing.kiloSignIn.title": "Hosted embeddings unavailable",
    "settings.indexing.kiloSignIn.description":
      "Hosted embedding models aren't available in Kua. Choose another provider.",
    "dialog.model.unavailable": "Models unavailable",
    "dialog.usageExceeded.freeTier.description":
      "You've reached this model's free limit. Pick another model.",
    "settings.models.speechToText.disabledDescription":
      "To choose a transcription model, enter a transcription server address above.",
    "settings.models.speechToTextModel.description":
      "No transcription server is set: enter its address to use voice input.",
    "settings.models.speechToTextBaseUrl.description":
      "Address of an OpenAI-compatible transcription API. Models are read from /models and audio is sent to /audio/transcriptions. Without it, voice input is unavailable.",
    "settings.experimental.remote.description": "Remote control of sessions isn't available in Kua.",
    "settings.models.hidePromptTraining.description":
      "This setting only applies to gateway models, which Kua doesn't offer.",
    "settings.notifications.workbench.description":
      "Show a notification in the window when Kua completes a task or needs your input",
    "settings.notifications.os.description":
      "Show a system notification when Kua completes a task or needs your input while its window isn't active.",
    "settings.aboutKiloCode.telemetry.description":
      "Use this switch to change your telemetry preference. Telemetry stays off if the editor or the environment disables it.",
    "settings.language.description":
      'Choose the language of the agent panel. "Auto" uses the editor\'s display language.',
    "settings.display.fontSize.description":
      "Adjust the text size of the agent panel without changing the rest of the editor.",
    "agentManager.splash.examples.compare.feature2.text": "Compare Claude, GPT and other models on identical work.",
  },
}

/** Le texte de Kua pour cette clé dans cette langue, ou undefined pour garder celui de Kilo. */
export function texteKua(langue: string, cle: string): string | undefined {
  if ((langue === "fr" || langue === "en") && Object.hasOwn(REECRITS[langue], cle)) return REECRITS[langue][cle]
  const textes = TEXTES[langue === "fr" ? "fr" : "en"]
  return Object.hasOwn(textes, cle) ? textes[cle] : undefined
}

function lire(dictionnaire: Record<string, string>, cle: string): string | undefined {
  return Object.hasOwn(dictionnaire, cle) ? dictionnaire[cle] : undefined
}

/**
 * Le modèle de texte que le panneau affiche : Kua d'abord, puis la langue, puis l'anglais, noms filtrés.
 * Les paramètres {{…}} sont insérés ensuite, pour que leur valeur ne soit jamais réécrite.
 */
export function modeleKua(
  langue: string,
  cle: string,
  dictionnaire: Record<string, string>,
  anglais: Record<string, string>,
  compte?: number | string | boolean,
): string | undefined {
  const seul = String(compte) === "1" ? texteKua(langue, `kua.un.${cle}`) : undefined
  const brut = seul ?? texteKua(langue, cle) ?? lire(dictionnaire, cle) ?? lire(anglais, cle)
  if (brut === undefined) return undefined
  const texte = nomAgents(nomsKua(brut))
  return langue === "fr" ? motReglages(texte) : texte
}

// Clés de Kilo que Kua n'emploie plus : la carte d'accord depuis le refus en un clic (N4) (le bouton Reject de
// confirmation, l'invite et l'aide du champ de raison) ; la carte d'erreur et la ligne d'activité de Kua (N5b) (le
// repli « Détails » du texte brut, le bouton rouge d'annulation d'une nouvelle tentative) ; la ligne d'activité hors ligne,
// dite par la carte de la panne A (N6) ; la page de profil, remplacée par la page « Compte » (M6b). Elles restent dans les dictionnaires de Kilo (suivre
// l'amont : aucun des vingt fichiers de langue n'est réécrit) ; les nommer ici dit à l'essai des clés sans usage de
// Kilo (tests/unit/i18n-unused-keys.test.ts) qu'elles sont gardées exprès.
export const CLES_KILO_GARDEES = [
  "ui.permission.reject",
  "ui.permission.feedbackPlaceholder",
  "ui.permission.feedbackHint",
  "error.details.show",
  "ui.sessionTurn.cancel",
  "session.status.offline",
  "profile.title",
  "profile.notLoggedIn",
  "profile.expired",
  "profile.unavailable",
  "profile.stale",
  "profile.action.login",
  "profile.balance.title",
  "profile.balance.refresh",
  "profile.action.dashboard",
  "profile.action.topUp",
  "profile.action.logout",
  "profile.switchFailed",
] as const
