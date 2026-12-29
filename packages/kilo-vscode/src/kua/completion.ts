// kua_change: module de Kua (« la complétion pendant la frappe »), côté éditeur : la suite du code, en gris au curseur, demandée
// à notre route du moteur (`POST /kua/completion`, contrat dans packages/opencode/src/kua/completion-route.ts).
//
// Du fournisseur de texte grisé de Kilo, on garde le délai de frappe, les dernières réponses, l'attente d'une demande déjà en
// route, le saut en milieu de mot et le recul après une panne. On remplace ce qui part, et vers où : le seul fichier en cours,
// jamais un extrait d'un autre ni le presse-papiers, et rien vers le service de Kilo. Son gestionnaire (barre d'état, commande
// manuelle, mesure d'audience, crédits) n'est pas créé.
//
// Éteinte : seul le banc d'écran l'allume, par `KUA_COMPLETION=banc` dans l'environnement de l'éditeur, qu'un projet ne peut
// pas poser. La constante `AUTOCOMPLETION` (autocompletion.ts), que la vue lit aussi, reste à `false`.
import { realpathSync } from "node:fs"
import { realpath } from "node:fs/promises"
import * as path from "node:path"
import * as vscode from "vscode"
import { z } from "zod"
import { AutocompleteInlineCompletionProvider } from "../services/autocomplete/classic-auto-complete/AutocompleteInlineCompletionProvider"
import {
  contextToAutocompleteInput,
  extractPrefixSuffix,
  type AutocompletePrompt,
} from "../services/autocomplete/types"
import type { KiloConnectionService } from "../services/cli-backend"
import { estCheminDeSecrets } from "./completion-secrets"
import { FOURNISSEUR_KUA } from "./modeles"

const ALLUMEE = "banc"

// --- Ce qui peut partir ---------------------------------------------------------------------------------------------

const relatif = (racine: string, fichier: string) => path.relative(racine, fichier).split(path.sep).join("/")

/**
 * Le chemin de ce fichier dans le projet, tel que le moteur l'attend ; `undefined` : rien ne doit en partir. Jugé deux fois,
 * sur le nom écrit et sur le fichier que le disque ouvre vraiment. Un fichier introuvable est refusé.
 */
async function cheminPermis(racine: string, fichier: string): Promise<string | undefined> {
  const reels = await Promise.all([realpath(racine), realpath(fichier)]).catch(() => undefined)
  const ecrit = relatif(racine, fichier)
  if (!reels || estCheminDeSecrets(ecrit) || estCheminDeSecrets(relatif(...reels))) return undefined
  return ecrit
}

/** Le contrôle de Kilo (.gitignore, .kilocodeignore) suit les liens du fichier, pas ceux du projet : on les suit pour lui. */
function dossierReel(dossier: string) {
  try {
    return realpathSync(dossier)
  } catch {
    return dossier
  }
}

/** Le petit modèle de l'utilisateur s'il convient, sinon le premier qui convient ; aucun : rien à demander. */
function choisir(petit: string | undefined, possibles: readonly string[]) {
  return petit !== undefined && possibles.includes(petit) ? petit : possibles[0]
}

// --- La réponse du moteur -------------------------------------------------------------------------------------------

const reponseSuite = z.object({ texte: z.string() })
const reponseRefus = z.object({ erreur: z.string(), statut: z.number().nullish() })
/** Le moteur refuse cette demande-ci : les suivantes peuvent partir. */
const REFUS_DE_LA_DEMANDE = [400, 403, 422]

/** L'erreur, telle qu'ErrorBackoff la lit : le statut après « : ». Il recule sur 429 et 5xx, et se tait sur 401, 402 et 403. */
function lireEchec(statut: number, corps: unknown) {
  const refus = reponseRefus.safeParse(corps)
  if (REFUS_DE_LA_DEMANDE.includes(statut))
    return new Error(`demande refusée par le moteur (${refus.success ? refus.data.erreur : statut})`)
  return new Error(`pas de réponse : ${(refus.success ? refus.data.statut : undefined) ?? statut}`)
}

// --- Le texte grisé -------------------------------------------------------------------------------------------------

/** De chaque côté du curseur. Le moteur coupe bien plus court : ceci épargne seulement l'envoi d'un fichier énorme. */
const AUTOUR_MAX = 50_000

class Completion extends AutocompleteInlineCompletionProvider {
  constructor(
    contexte: vscode.ExtensionContext,
    private readonly connexion: KiloConnectionService,
    private readonly racine: string,
  ) {
    const toujours = () => ({ enableAutoTrigger: true })
    super(contexte, FOURNISSEUR_KUA, connexion, () => {}, toujours, dossierReel(racine))
    // Ces trois-là relisent les fichiers visités et modifiés, pour des extraits que nous ne joignons pas.
    this.contextService?.dispose()
    this.recentlyVisitedRangesService.dispose()
    this.recentlyEditedTracker.dispose()
  }

  private async permettre(fichier: string) {
    return vscode.workspace.isTrusted ? cheminPermis(this.racine, fichier) : undefined
  }

  override async provideInlineCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position,
    contexte: vscode.InlineCompletionContext,
    jeton: vscode.CancellationToken,
  ) {
    // Un document jamais enregistré, une cellule ou une version de git ne désignent pas un fichier du projet.
    if (document.isUntitled || document.uri.scheme !== "file") return []
    if ((await this.permettre(document.uri.fsPath)) === undefined) return []
    return super.provideInlineCompletionItems(document, position, contexte, jeton)
  }

  /** Le fichier en cours, et rien d'autre. */
  override async getPrompt(document: vscode.TextDocument, position: vscode.Position) {
    const { prefix, suffix } = extractPrefixSuffix(document, position)
    const prompt: AutocompletePrompt = {
      autocompleteInput: contextToAutocompleteInput({ document, range: new vscode.Range(position, position) }),
      formattedPrefix: prefix.slice(-AUTOUR_MAX),
      prunedSuffix: suffix.slice(0, AUTOUR_MAX),
    }
    return { prompt, prefix, suffix }
  }

  /** Une demande partie n'est pas coupée : le moteur la mène au bout de toute façon, et sa réponse peut encore servir. */
  override async fetchAndCacheSuggestion(
    scope: string,
    prompt: AutocompletePrompt,
    prefix: string,
    suffix: string,
    langue: string,
  ): Promise<void> {
    const depart = performance.now()
    try {
      const text = await this.demander(prompt, langue)
      if (text === undefined) return
      this.recordLatency(performance.now() - depart)
      this.backoff.success()
      this.updateSuggestions({ text, scope, prefix, suffix })
    } catch (erreur) {
      // Rien à l'écran : l'utilisateur tape, et la suite reviendra d'elle-même.
      this.backoff.failure(erreur)
      console.warn("[Kua] complétion :", String(erreur))
    }
  }

  /** `undefined` : rien n'est parti. */
  private async demander(prompt: AutocompletePrompt, langue: string): Promise<string | undefined> {
    const modele = await this.modele()
    const serveur = this.connexion.getServerConfig()
    if (!modele || !serveur) return undefined
    // Jugé de nouveau, au dernier moment : le fichier a pu changer pendant le délai de frappe.
    const chemin = await this.permettre(prompt.autocompleteInput.filepath)
    if (chemin === undefined) return undefined
    const reponse = await fetch(`${serveur.baseUrl}/kua/completion`, {
      method: "POST",
      headers: {
        authorization: `Basic ${Buffer.from(`kilo:${serveur.password}`).toString("base64")}`,
        "content-type": "application/json",
        "x-kilo-directory": encodeURIComponent(this.racine),
      },
      body: JSON.stringify({
        modele,
        chemin,
        langue,
        debut: prompt.formattedPrefix,
        fin: prompt.prunedSuffix,
      }),
      redirect: "error",
    })
    const corps: unknown = await reponse.json().catch(() => undefined)
    if (!reponse.ok) throw lireEchec(reponse.status, corps)
    return reponseSuite.parse(corps).texte
  }

  private async modele(): Promise<string | undefined> {
    const possibles = this.connexion.kuaAcces.pourCompletion()
    if (possibles.length === 0) return undefined
    const client = await this.connexion.getClientAsync()
    const { data } = await client.config.get({ directory: this.racine }, { throwOnError: true })
    return choisir(data?.small_model, possibles)
  }

  /** Limite atteinte (402) : pas de solde à demander, un nouvel essai part toutes les cinq minutes, que notre serveur juge. */
  protected override async hasBalance() {
    return true
  }
}

/** Le texte grisé de Kua, si le banc d'écran l'allume et qu'un dossier est ouvert ; sinon rien n'est créé. */
export function enregistrerCompletion(contexte: vscode.ExtensionContext, connexion: KiloConnectionService): void {
  if (process.env.KUA_COMPLETION !== ALLUMEE) return
  const racine = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
  if (!racine) return
  const fournisseur = new Completion(contexte, connexion, racine)
  const reprendre = () => fournisseur.resetBackoff()
  contexte.subscriptions.push(
    fournisseur,
    vscode.languages.registerInlineCompletionItemProvider({ scheme: "file" }, fournisseur),
    // Le moteur repart, ou relit ses modèles après une connexion : une panne d'avant ne compte plus.
    { dispose: connexion.onStateChange(reprendre) },
    { dispose: connexion.onEventFiltered((evenement) => evenement.type === "global.disposed", reprendre) },
  )
}
