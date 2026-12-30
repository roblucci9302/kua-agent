// kua_change: fichier propre à Kua : les textes de l'onglet « Complétion » des Réglages. À part de textes.ts, que la fenêtre
// « Agents » charge aussi : elle n'a pas de Réglages et n'a pas à porter leurs mots.
import { resolveTemplate } from "../context/language-utils"
import { insecables } from "./textes"

const FR = {
  "kua.completion.titre": "Complétion",
  "kua.completion.proposer.titre": "Proposer la suite pendant la frappe",
  "kua.completion.proposer.aide":
    "Tab accepte la proposition, Échap la refuse. Pour n'en prendre qu'un mot : ⌘ + flèche droite sur Mac, Ctrl + flèche droite sur Windows et Linux.",
  "kua.completion.pause.titre": "Pause",
  "kua.completion.pause.aide": "Kua ne propose rien pendant ce temps. « Jusqu'à la fermeture » vaut pour cette fenêtre.",
  "kua.completion.pause.10min": "10 minutes",
  "kua.completion.pause.1h": "1 heure",
  "kua.completion.pause.fenetre": "Jusqu'à la fermeture",
  "kua.completion.pause.jusqua": "En pause. Reprise à {{heure}}.",
  "kua.completion.pause.fermeture": "En pause jusqu'à la fermeture de cette fenêtre.",
  "kua.completion.reprendre": "Reprendre maintenant",
  "kua.completion.ecartes.titre": "Pas dans ces fichiers",
  "kua.completion.ecartes.aide":
    "Une extension (.md ou md) ou un nom de fichier (Dockerfile).",
  "kua.completion.ecartes.ajouter": "Ajouter",
  "kua.completion.ecartes.retirer": "Retirer",
  "kua.completion.ecartes.retirerNom": "Retirer {{nom}}",
  "kua.completion.etat.limite":
    "La limite d'IA du jour est atteinte : Kua ne propose rien pour l'instant. Il réessaie à ta première frappe après {{heure}}.",
  "kua.completion.etat.ferme":
    "Chez Kua, le service qui écrit la suite est fermé ou ne répond pas. Kua réessaie à ta première frappe après {{heure}}.",
  "kua.completion.etat.modele":
    "Aucun modèle ne convient pour proposer la suite. La liste des modèles est lue au démarrage : ferme puis rouvre la fenêtre pour la relire.",
  "kua.completion.avis.refus":
    "Écris une extension comme .md ou un nom de fichier, sans dossier ni étoile.",
  "kua.completion.avis.pleine": "La liste est pleine (100 noms) : retire-en un pour en ajouter.",
  "kua.completion.avis.echec": "Ton choix n'a pas pu être enregistré : rien n'a changé. Réessaie.",
}

type Cle = keyof typeof FR

const EN: Record<Cle, string> = {
  "kua.completion.titre": "Completion",
  "kua.completion.proposer.titre": "Suggest what comes next as you type",
  "kua.completion.proposer.aide":
    "Tab accepts the suggestion, Escape dismisses it. To take a single word: ⌘ + Right arrow on Mac, Ctrl + Right arrow on Windows and Linux.",
  "kua.completion.pause.titre": "Pause",
  "kua.completion.pause.aide": "Kua suggests nothing during that time. “Until closed” applies to this window.",
  "kua.completion.pause.10min": "10 minutes",
  "kua.completion.pause.1h": "1 hour",
  "kua.completion.pause.fenetre": "Until closed",
  "kua.completion.pause.jusqua": "Paused. Resumes at {{heure}}.",
  "kua.completion.pause.fermeture": "Paused until this window closes.",
  "kua.completion.reprendre": "Resume now",
  "kua.completion.ecartes.titre": "Not in these files",
  "kua.completion.ecartes.aide":
    "An extension (.md or md) or a file name (Dockerfile).",
  "kua.completion.ecartes.ajouter": "Add",
  "kua.completion.ecartes.retirer": "Remove",
  "kua.completion.ecartes.retirerNom": "Remove {{nom}}",
  "kua.completion.etat.limite":
    "Today's AI limit is reached, so Kua suggests nothing for now. It tries again on your first keystroke after {{heure}}.",
  "kua.completion.etat.ferme":
    "At Kua, the service that writes suggestions is closed or not answering. Kua tries again on your first keystroke after {{heure}}.",
  "kua.completion.etat.modele":
    "No model is suited to suggestions. The model list is read at startup: close and reopen the window to read it again.",
  "kua.completion.avis.refus":
    "Type an extension such as .md or a file name, without folder or asterisk.",
  "kua.completion.avis.pleine": "The list is full (100 names): remove one to add another.",
  "kua.completion.avis.echec": "Your choice could not be saved, so nothing changed. Try again.",
}

const FRANCAIS = insecables(FR)

export type Dire = (cle: Cle, valeurs?: Record<string, string>) => string

/** Les textes dans cette langue ; en anglais pour toute autre que le français, comme le reste de Kua. */
export const textesCompletion =
  (langue: string): Dire =>
  (cle, valeurs) =>
    resolveTemplate((langue === "fr" ? FRANCAIS[cle] : EN[cle]) ?? cle, valeurs)

/** Pour les essais : chaque clé. */
export const CLES_COMPLETION = Object.keys(FR) as Cle[] // les clés d'un objet écrit ici, sans autre
