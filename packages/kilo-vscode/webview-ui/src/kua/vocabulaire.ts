// kua_change: fichier propre à Kua (« les mots de la fenêtre »).
// En français, Kua dit « copie de travail » (le « worktree » de git), « conversation » (la « session » de Kilo), « panneau
// Agents » et écrit « pull request » en entier. Les phrases sont réécrites une par une, en tutoyant, et lues avant celles
// de Kilo et de tutoiement.ts (textes.ts). Aucun dictionnaire de Kilo n'est modifié. Après une reprise de Kilo,
// tests/unit/kua/vocabulaire.test.ts nomme chaque texte à ajouter ici.
export const VOCABULAIRE: Record<string, string> = {
  // Commandes et composeur
  "command.session.new": "Nouvelle conversation",
  "command.session.compact": "Compacter la conversation",
  "command.session.export": "Exporter la transcription de la conversation",
  "prompt.worktrees.title": "Copies de travail",
  "prompt.worktrees.search": "Rechercher des copies de travail",
  "prompt.shortcutHint.waiting": "pour répondre à une conversation en attente",
  "prompt.shortcutHint.sessions": "pour changer de conversation",
  "prompt.shortcutHint.pr": "pour ouvrir la pull request",
  "prompt.issues.title": "Problèmes de la conversation",
  "toast.session.rename.invalid.title": "Titre de conversation non valide",
  "notification.permission.descriptionSandboxEscalation":
    "Cette action exécute toute la commande hors de la protection, sans ses limites sur les fichiers et le réseau, pour cette commande uniquement. Git doit écrire dans .git, que la protection laisse en lecture seule et qui se trouve hors du dossier d’une copie de travail liée. Les règles d’autorisation Bash et l’approbation automatique n’approuvent jamais cette demande à ta place.",
  "ui.approval.source.session": "par une règle d'approbation automatique de la conversation",
  "ui.sessionReview.title": "Modifications de la conversation",
  "ui.messagePart.compaction": "Conversation compactée",

  // Barre latérale
  "sidebar.topBar.agentManager": "Agents",
  "sidebar.session.newSession": "Nouvelle conversation",
  "sidebar.session.newSession.tooltip": "Démarrer une nouvelle conversation en gardant celle-ci intacte.",
  "sidebar.session.newWorktree": "Nouvelle copie de travail",
  "sidebar.session.newWorktree.tooltip":
    "Créer une copie de travail à part (git worktree) : tu essaies sans risque, tes modifications restent séparées, et plusieurs conversations avancent en parallèle sans toucher à ta branche actuelle.",
  "sidebar.session.configureWorktree.tooltip":
    "Choisir les réglages d'une nouvelle copie de travail avant de la créer, dans le panneau Agents.",
  "sidebar.session.newWorktree.from": "Nouvelle copie de travail depuis",
  "sidebar.session.moveToWorktree": "Déplacer vers une copie de travail",
  "sidebar.session.moveToWorktree.tooltip.empty":
    "Déplacer cette conversation et tes modifications locales actuelles dans une copie de travail, pour poursuivre à part.",
  "sidebar.session.moveToWorktree.tooltip.one":
    "Déplacer cette conversation et 1 fichier modifié dans une copie de travail, pour poursuivre à part.",
  "sidebar.session.moveToWorktree.tooltip.other":
    "Déplacer cette conversation et {{files}} fichiers modifiés dans une copie de travail, pour poursuivre à part.",
  "sidebar.session.progress.creating": "Création de la copie de travail...",
  "sidebar.session.progress.forking": "Démarrage de la conversation...",
  "sidebar.session.progress.failed": "La suite dans une copie de travail a échoué",

  // Conversations
  "session.delete.title": "Supprimer la conversation",
  "session.delete.confirm": "Supprimer la conversation « {{name}} » ?",
  "session.delete.button": "Supprimer la conversation",
  "session.current": "Conversation actuelle",
  "session.search.placeholder": "Rechercher des conversations...",
  "session.empty": "Aucune conversation pour l'instant. Clique sur + pour en démarrer une.",
  "session.cloud.import.placeholder": "Identifiant de conversation, URL ou commande kilo import",
  "session.cloud.import.invalid": "Format d'identifiant de conversation non valide",
  "session.cloud.import.legacy": "Cette conversation semble ancienne : elle n'est plus prise en charge.",
  "session.cloud.import.failed": "La conversation du nuage n'a pas été importée",
  "session.workspaceScope.alternatives":
    "Pour travailler avec un autre dossier, ouvre-le dans sa propre fenêtre ou ajoute-le comme projet dans le panneau Agents.",
  "session.costAlert.header": "Alerte sur le coût de la conversation",
  "session.costAlert.question":
    "Cette conversation vient de dépasser ton seuil d’alerte de {{limit}} par conversation et coûte {{cost}}. Continuer ?",
  "context.usage.sessionCost": "Coût de la conversation",
  "context.usage.olderSessions": "{{count}} conversations précédentes",
  "context.stats.thisSession": "Cette conversation",

  // Réglages
  "settings.browser.description":
    "Configure l'automatisation de navigateur intégrée, propulsée par Playwright. Kua peut naviguer, interagir et prendre des captures d'écran de pages web dans tes conversations.",
  "settings.browser.enable.description":
    "Activer, dans le panneau Agents, un navigateur propre à chaque conversation pour les applications locales et les pages HTTPS publiques.",
  "settings.notifications.enable.description":
    "Lire des sons lorsque les conversations se terminent, rencontrent une erreur ou ont besoin de toi",
  "settings.notifications.sound.description":
    "L’option par défaut utilise des sons différents pour la fin des conversations, les demandes d’intervention et les erreurs. Les autres options utilisent un même son pour tous les événements.",
  "settings.experimental.share.description": "Comportement du partage des conversations",
  "settings.experimental.agentManagerSplash.title": "Écran d'accueil du panneau Agents",
  "settings.experimental.agentManagerSplash.description":
    "Essaie la nouvelle présentation du panneau Agents, avec des exemples d'usage. S'applique immédiatement.",
  "settings.experimental.browserAutomation.description":
    "Affiche des aperçus d'applications locales dans le panneau Agents et donne l'outil browser_open à ses conversations.",
  "settings.agentBehaviour.sharedAgentBoard.description":
    "Partage un tableau entre une conversation principale et ses sous-agents chargés de tâches, y compris les sous-agents imbriqués. Utilise-le pour des tentatives de résolution en parallèle ou des travaux complémentaires, pas pour toutes les tâches.",
  "settings.agentBehaviour.pushFixes.description":
    "Quand tu envoies à l'agent des échecs de CI ou des commentaires de revue d'une pull request, ou que tu mets à jour une copie de travail depuis sa base, lui demander de commiter et de pousser pour que la pull request soit mise à jour. Les demandes d'autorisation restent actives. Désactive pour commiter toi-même.",
  "settings.agentBehaviour.claudeCompat.description":
    "Charge dans les conversations les instructions et les compétences de CLAUDE.md depuis ton dossier de configuration Claude Code. Active cette option si tu veux que Kua les utilise. Nécessite un redémarrage.",
  "settings.autoApprove.maxCost.title": "Alerte sur le coût d'une conversation",
  "settings.autoApprove.maxCost.description":
    "Alerter avant de continuer une conversation lorsque sa dépense dépasse ce montant en USD. Utilise des dollars entiers ; laisse vide pour désactiver.",
  "settings.autoCleanup.enable.title": "Activer le nettoyage automatique des conversations",
  "settings.autoCleanup.enable.description":
    "Supprime automatiquement l'ancien historique des conversations après un nombre de jours fixe, dans tous les projets et tous les clients Kua de cette machine, pas seulement dans cette fenêtre. Les conversations en cours et celles copiées récemment ne sont jamais supprimées. La suppression est définitive.",
  "settings.autoCleanup.defaultRetention.title": "Conserver les conversations (jours)",
  "settings.autoCleanup.defaultRetention.description":
    "Durée de conservation de l'historique des conversations avant sa suppression par le nettoyage automatique.",
  "settings.autoCleanup.result":
    "{{date}} : {{deleted}} conversations supprimées sur {{scanned}} ({{active}} actives ignorées, {{failed}} échouées) en {{seconds}}s",
  "settings.autoCleanup.starting": "Démarrage du nettoyage des conversations...",
  "settings.autoCleanup.error.status":
    "L'état du nettoyage des conversations est temporairement indisponible. Nouvelle tentative...",
  "settings.autoCleanup.error.run":
    "Impossible de confirmer que le nettoyage des conversations est terminé. Vérifie le résultat du dernier nettoyage avant de réessayer.",
  "settings.autoCleanup.progress.scanning": "Analyse des conversations : {{processed}}/{{total}} traitées",
  "settings.autoCleanup.progress.deleting":
    "Suppression des conversations : {{processed}}/{{total}} traitées ({{deleted}} supprimées, {{failed}} échouées)",
  "settings.autoCleanup.runNow.confirm":
    "Supprimer définitivement les conversations expirées dans tous les projets et tous les clients Kua de cette machine ?",
  "settings.autoCleanup.progress.cancelling": "Arrêt du nettoyage des conversations...",
  "settings.aboutKiloCode.rooImport.button": "Importer les conversations depuis Roo Code",
  "settings.saveBar.warning.one": "Une conversation est en cours et sera interrompue",
  "settings.saveBar.warning.many": "Plusieurs conversations sont en cours et seront interrompues",
  "marketplace.warning.busyOne": "Une conversation est en cours et sera interrompue",
  "marketplace.warning.busyMany": "Plusieurs conversations sont en cours et seront interrompues",
  "plan.followup.answer.newSession": "Démarrer une nouvelle conversation",
  "plan.followup.answer.newSession.description": "Implémenter dans une nouvelle conversation, avec un contexte vierge",
  "plan.followup.answer.continue.description": "Implémenter le plan dans cette conversation",

  // Reprise des conversations d'un autre outil
  "migration.roo.button": "Importer les conversations",
  "migration.roo.empty": "Aucune conversation Roo Code trouvée.",
  "migration.migrate.chatHistory": "Conversations et historique",
  "migration.migrate.sessionsDetected": "{{count}} conversations détectées",
  "migration.forceReimport.description":
    "Réimporter {{target}} les écrasera et supprimera tous les nouveaux messages déjà créés dans ces conversations.",
  "migration.forceReimport.target.one": "cette conversation",
  "migration.forceReimport.target.many": "ces {{count}} conversations",
  "migration.running.description.line1":
    "Tu es sur le point de terminer alors que certaines conversations sont encore en cours de reprise.",
  "migration.running.description.line2": "Si tu quittes maintenant, certaines conversations risquent de rester incomplètes.",
  "migration.sessionProgress.preparing": "Préparation de la conversation",
  "migration.sessionProgress.storing": "Enregistrement de la conversation",
  "migration.sessionProgress.skipped": "Conversation ignorée",

  // Vue des modifications et navigateur
  "diffViewer.source.session.label": "Conversation",
  "diffViewer.source.session.tooltip":
    "Fichiers modifiés par Kua pendant la conversation actuelle, d'après un instantané pris à chaque tour. Remis à zéro quand une nouvelle conversation démarre.",
  "diffViewer.group.session": "Conversation",
  "diffViewer.notice.snapshotsDisabled":
    "Les instantanés sont désactivés pour ce dépôt. Modifie tes fichiers de configuration pour afficher les changements de la conversation.",
  "diffViewer.comment.prChanges": "Modifications de la pull request",
  "browserTab.noSession":
    "Ouvre le navigateur depuis une conversation pour prévisualiser une application locale ou une page HTTPS publique.",

  // Panneau Agents : pull requests
  "agentManager.pr.review.apply": "Appliquer à la copie de travail",
  "agentManager.pr.review.noPush": "Appliquer uniquement à cette copie de travail. Aucun commit ni push.",
  "agentManager.pr.review.applied": "Suggestion appliquée à la copie de travail. La discussion reste inchangée.",
  "agentManager.pr.review.load": "Charger les fichiers de la pull request",
  "agentManager.pr.review.reload": "Charger les derniers fichiers de la pull request",
  "agentManager.pr.copyLink": "Copier le lien de la pull request",
  "agentManager.pr.summary.title": "Résumé de la pull request",
  "agentManager.pr.summary.conversation.one": "{{count}} commentaire sur la pull request",
  "agentManager.pr.summary.conversation.other": "{{count}} commentaires sur la pull request",
  "agentManager.review.prCount": "Commentaires de la pull request ({{count}})",
  "agentManager.pr.error.gh_auth.description":
    "Exécute 'gh auth login' dans ton terminal pour retrouver l'état de la pull request.",
  "agentManager.pr.error.gh_missing.description": "Installe GitHub CLI pour suivre l'état de la pull request.",
  "agentManager.import.pastePrUrl": "Coller l'adresse d'une pull request...",
  "agentManager.import.noBranchesHint":
    "Colle ci-dessus l'adresse d'une pull request, ou crée une nouvelle copie de travail.",

  // Panneau Agents : copies de travail et conversations
  "agentManager.section.sessions": "CONVERSATIONS",
  "agentManager.settings.title": "Agents",
  "agentManager.settings.worktreePool.title": "Préparer une copie de travail à l'avance",
  "agentManager.settings.worktreePool.description":
    "Prépare en arrière-plan une copie de travail prête à l'emploi, pour que les nouvelles conversations démarrent plus vite. Utilise sur le disque la place d'un exemplaire du dépôt par projet ouvert.",
  "agentManager.hints.switchSession": "Changer de conversation",
  "agentManager.settings.project.description": "Choisis le dépôt dont tu veux modifier les réglages de copie de travail.",
  "agentManager.settings.project.empty": "Aucun projet n'est disponible dans le panneau Agents.",
  "agentManager.settings.defaultBaseBranch.description":
    "La branche utilisée comme point de départ des nouvelles copies de travail.",
  "agentManager.settings.setupScript.description":
    "Exécuté avant qu'un agent ne démarre dans une nouvelle copie de travail.",
  "agentManager.project.remove": "Retirer du panneau Agents",
  "agentManager.project.restricted":
    "Ton espace de travail actuel est ton dossier personnel ou la racine du système de fichiers. Ouvre un dossier de projet précis dans Kua pour utiliser le panneau Agents.",
  "agentManager.updateBase.selectWorktree": "Sélectionne d'abord une copie de travail gérée ici.",
  "agentManager.worktree.new": "Nouvelle copie de travail",
  "agentManager.worktree.setupScript": "Script de préparation des copies de travail",
  "agentManager.worktree.delete": "Supprimer la copie de travail",
  "agentManager.worktree.staleTooltip": "Absente du disque, ou git ne la suit plus",
  "agentManager.worktree.removeStale": "Supprimer la copie de travail obsolète",
  "agentManager.worktree.advancedOptions": "Options avancées de la copie de travail",
  "agentManager.hoverCard.worktree": "Copie de travail",
  "agentManager.hoverCard.sessions": "Conversations",
  "agentManager.session.new": "Nouvelle conversation",
  "agentManager.session.newSession": "Nouvelle conversation",
  "agentManager.session.openInWorktree": "Ouvrir dans la copie de travail",
  "agentManager.session.readonly": "Conversation en lecture seule",
  "agentManager.session.noSessions": "Aucune conversation ouverte",
  "agentManager.sidebarSearch.label": "Rechercher des copies de travail et des conversations",
  "agentManager.sidebarSearch.scope":
    "Recherche dans l'espace de travail local, ses conversations, les copies de travail et leurs conversations",
  "agentManager.sidebarSearch.contexts": "LOCAL ET COPIES",
  "agentManager.terminal.openInPanel": "Panneau Agents",
  "agentManager.setup.error.not_git_repo": "Ouvre un dossier contenant un dépôt git pour utiliser les copies de travail.",
  "agentManager.setup.error.no_commits":
    "Ce dépôt n'a pas encore de commit. Crée un premier commit avant d'utiliser les copies de travail.",
  "agentManager.setup.error.worktree_missing":
    "Le dossier de cette copie de travail n'existe plus. Restaure-la depuis sa branche, ou supprime-la.",
  "agentManager.setup.error.worktree_unregistered":
    "Git ne suit plus ce dossier comme copie de travail. Supprime-le et crée une nouvelle copie.",
  "agentManager.shortcuts.newWorktree": "Nouvelle copie de travail",
  "agentManager.shortcuts.advancedWorktree": "Configurer une nouvelle copie de travail",
  "agentManager.shortcuts.openWorktree": "Ouvrir la copie de travail",
  "agentManager.shortcuts.deleteWorktree": "Supprimer la copie de travail",
  "agentManager.shortcuts.openAgentManager": "Ouvrir le panneau Agents",
  "agentManager.dialog.openWorktree": "Nouvelle copie de travail",
  "agentManager.dialog.configureWorktree": "Configurer une nouvelle copie de travail...",
  "agentManager.dialog.namePlaceholder": "Nom de la copie de travail (facultatif)",
  "agentManager.dialog.branchNameHint":
    "Nom de branche (facultatif). Par défaut, le nom de la copie de travail. Si les deux sont vides, un nom est généré.",
  "agentManager.dialog.versionHint": "{{count}} copies de travail avanceront en parallèle",
  "agentManager.dialog.createWorktree": "Créer une copie de travail",
  "agentManager.open.tooltip": "Ouvrir cette copie de travail dans Kua",
  "agentManager.apply.tooltip": "Appliquer à la branche locale les modifications de la copie de travail sélectionnée",
  "agentManager.review.imageUnavailable": "L’aperçu de l’image n’est pas disponible pour cet instantané de la conversation.",
  "agentManager.browser.noSession": "Démarre ou sélectionne une conversation dans le panneau Agents.",
  "agentManager.error.title": "Erreur du panneau Agents",

  // Panneau Agents : présentation
  "agentManager.intro.title": "Tâches parallèles. Copies séparées.",
  "agentManager.intro.subtitle":
    "Une copie de travail, c'est un dossier et une branche à part pour une tâche. Tes agents peuvent travailler côte à côte sans modifier les mêmes fichiers.",
  "agentManager.intro.stage2.text":
    "Les deux copies de travail appartiennent à ce dépôt. Pour un autre dépôt, choisis un autre projet.",
  "agentManager.intro.stage3.title": "Copie de travail",
  "agentManager.intro.stage4.text":
    "Demande à l'agent de chaque copie de travail d'ouvrir une pull request. Ou utilise Apply dans le panneau de diff pour copier les modifications vers Local.",
  "agentManager.intro.updateText":
    "Avant d'appliquer des modifications à Local ou de fusionner une pull request, exécute /update-from-base dans la conversation de cette copie de travail. Kua y fusionne les dernières modifications de la branche de base et résout d'abord les conflits.",
  "agentManager.intro.prDetection":
    "L'état de la pull request de chaque copie de travail se met à jour tout seul (connexion à GitHub CLI requise).",
  "agentManager.intro.create": "Créer une copie de travail",
  "agentManager.intro.reopen": "Comment fonctionne le panneau Agents",
  "agentManager.splash.preview.label": "Aperçu de la barre latérale du panneau Agents",
  "agentManager.splash.eyebrow": "AGENTS",
  "agentManager.splash.hideLabel": "Masquer la présentation du panneau Agents",
  "agentManager.splash.compact.subtitle":
    "Exécute des tâches en parallèle dans des copies de travail, délègue le travail et suis chaque agent depuis un seul endroit.",
  "agentManager.splash.subtitle":
    "Traite plusieurs tâches en parallèle dans des copies de travail, délègue le travail, suis la progression de chaque agent et fais avancer plusieurs travaux depuis un seul endroit.",
  "agentManager.splash.examples.crossStack.feature2.name": "État des conversations en direct",
  "agentManager.splash.examples.crossStack.feature3.name": "État des pull requests et compteurs de diff",
  "agentManager.splash.examples.delegate.title": "Confie une grande tâche à une conversation",
  "agentManager.splash.examples.delegate.pitch":
    "Demande à une conversation de répartir une grande tâche en conversations parallèles, puis rejoins celle de ton choix.",
  "agentManager.splash.examples.delegate.feature1.name": "Des conversations qui en lancent d'autres",
  "agentManager.splash.examples.delegate.feature1.text":
    "Une conversation peut en lancer de nouvelles, chacune dans sa propre copie de travail.",
  "agentManager.splash.examples.delegate.feature2.name": "Copies de travail isolées",
  "agentManager.splash.examples.delegate.feature3.text":
    "Rejoins une conversation lancée ou suis tout le travail depuis le sommet.",

  // Panneau Agents : santé des copies et dossiers restés sur le disque
  "agentManager.worktree.health.absent-goneNote":
    "Ni le dossier ni la branche n'existent plus. Supprime l'entrée pour faire le ménage ; les conversations sont conservées dans Local.",
  "agentManager.worktree.health.unregistered": "Pas une copie git",
  "agentManager.worktree.health.unregisteredNote":
    "Le dossier existe, mais git ne le suit plus comme copie de travail. Son état est illisible.",
  "agentManager.worktree.health.unavailableNote":
    "Git ou GitHub CLI n'a pas répondu à temps. L'interrogation de cette copie de travail est suspendue et sera réessayée.",
  "agentManager.worktree.restore": "Restaurer la copie de travail",
  "agentManager.worktree.removeKeepSessions": "Supprimer en gardant les conversations",
  "agentManager.orphans.summaryCount": "{{count}} dossier(s) de copie resté(s) sur le disque",
  "agentManager.orphans.summarySize": "{{count}} dossier(s) de copie resté(s) sur le disque · {{size}}",
  "agentManager.orphans.dialogTitle": "Dossiers de copies restés sur le disque",
  "agentManager.orphans.helpIntro":
    "Kua place chaque copie de travail qu'il crée dans le dossier .kilo/worktrees de ce dépôt. Les dossiers ci-dessous s'y trouvent, mais git n'en connaît aucun comme copie de travail : plus rien ne les utilise.",
  "agentManager.orphans.helpCauses":
    "Ces dossiers viennent le plus souvent d'une suppression interrompue, d'une copie de travail supprimée en dehors de Kua ou d'un outil qui a écrit dans le dossier après sa suppression. Les suppressions encore en cours ne sont pas listées ici.",
  "agentManager.orphans.helpDelete":
    "La suppression retire définitivement du disque les dossiers sélectionnés, sans passer par la Corbeille. Aucune branche ni aucune copie de travail active n'est touchée. Les tailles correspondent à la place que chaque dossier occupe en ce moment.",
}
