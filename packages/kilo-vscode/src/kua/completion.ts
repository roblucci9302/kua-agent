// kua_change: module de Kua (« la complétion pendant la frappe »), côté éditeur : la suite du code, en gris au curseur, demandée
// à notre route du moteur (`POST /kua/completion`, contrat dans packages/opencode/src/kua/completion-route.ts).
//
// Du fournisseur de texte grisé de Kilo, on garde le délai de frappe, les dernières réponses, l'attente d'une demande déjà en
// route, le saut en milieu de mot et le recul après une panne. On remplace ce qui part, quand (deux demandes en route au plus,
// completion-cadence.ts, qui dit aussi quand on se tait), et vers où : le seul fichier en cours,
// jamais un extrait d'un autre ni le presse-papiers, et rien vers le service de Kilo. Son gestionnaire (barre d'état, commande
// manuelle, mesure d'audience, crédits) n'est pas créé.
//
// Les Réglages (completion-reglages.ts) la coupent : éteinte, en pause ou sur un fichier écarté, rien n'est demandé au
// moteur et rien n'est montré.
//
// Éteinte : seul le banc d'écran l'allume, par `KUA_COMPLETION=banc` dans l'environnement de l'éditeur, qu'un projet ne peut
// pas poser. La constante `AUTOCOMPLETION` (autocompletion.ts), que la vue lit aussi, reste à `false`.
import { realpathSync } from "node:fs"
import { realpath } from "node:fs/promises"
import * as path from "node:path"
import * as vscode from "vscode"
import { z } from "zod"
import {
  AutocompleteInlineCompletionProvider,
  findMatchingSuggestion,
} from "../services/autocomplete/classic-auto-complete/AutocompleteInlineCompletionProvider"
import { extractStatus } from "../services/autocomplete/classic-auto-complete/ErrorBackoff"
import { autocompleteScope } from "../services/autocomplete/continuedev/core/autocomplete/notebook"
import {
  contextToAutocompleteInput,
  extractPrefixSuffix,
  type AutocompletePrompt,
  type PendingRequest,
} from "../services/autocomplete/types"
import type { KiloConnectionService } from "../services/cli-backend"
import { Places, Silences } from "./completion-cadence"
import type { Place, Silence } from "./completion-cadence"
import { estIgnore } from "./completion-ignores"
import { annoncerCompletion } from "./completion-messages"
import { ReglagesCompletion } from "./completion-reglages"
import { estCheminDeSecrets } from "./completion-secrets"
import { FOURNISSEUR_KUA } from "./modeles"

const ALLUMEE = "banc"
/** Un moteur figé ne retient pas une place au-delà ; lui abandonne déjà sa demande à 10 s. */
const BORNE_MS = 15_000

/**
 * Quand demander : `pause` fixe en millisecondes (absente : celle de Kilo), et combien de réponses en route peuvent paraître
 * (absent : une). Par le code seulement, et l'extension ne passe rien : c'est la mesure (tests/unit/kua/completion-attente/)
 * qui décidera.
 */
export type Cadence = { pause?: number; vivantes?: number }

// --- Ce qui peut partir ---------------------------------------------------------------------------------------------

const relatif = (racine: string, fichier: string) => path.relative(racine, fichier).split(path.sep).join("/")

/**
 * Le chemin de ce fichier dans le projet, tel que le moteur l'attend ; `undefined` : rien ne doit en partir. Jugé deux fois,
 * sur le nom écrit et sur le fichier que le disque ouvre vraiment. Un fichier introuvable est refusé, comme un fichier que le
 * projet demande d'ignorer.
 */
async function cheminPermis(racine: string, fichier: string): Promise<string | undefined> {
  const reels = await Promise.all([realpath(racine), realpath(fichier)]).catch(() => undefined)
  if (!reels) return undefined
  const ecrit = relatif(racine, fichier)
  const reel = relatif(...reels)
  if (estCheminDeSecrets(ecrit) || estCheminDeSecrets(reel)) return undefined
  const ignores = await Promise.all([estIgnore(racine, ecrit), estIgnore(reels[0], reel)])
  return ignores.includes(true) ? undefined : ecrit
}

/** Le contrôle de Kilo (.gitignore, .kilocodeignore) suit les liens du fichier, pas ceux du projet : on les suit pour lui. */
function cheminReel(chemin: string) {
  try {
    return realpathSync(chemin)
  } catch {
    return chemin
  }
}

/** Le petit modèle de l'utilisateur s'il convient, sinon le premier qui convient ; aucun : rien à demander. */
function choisir(petit: string | undefined, possibles: readonly string[]) {
  return petit !== undefined && possibles.includes(petit) ? petit : possibles[0]
}

// --- La réponse du moteur -------------------------------------------------------------------------------------------

/** `pasLu` : le moteur n'a pas encore pu lire les fichiers de secrets du projet, et n'a rien envoyé. */
const reponseSuite = z.object({ texte: z.string(), pasLu: z.boolean().optional() })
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

/** Où l'on est dans le texte. */
type Position = { scope: string; prefix: string; suffix: string }
/** Ce qu'il faut pour demander la suite à cette position. */
type Frappe = Position & { prompt: AutocompletePrompt; langue: string }

const memePosition = (a: Position, b: Position) => a.scope === b.scope && a.prefix === b.prefix && a.suffix === b.suffix

const silences = new Silences()

/** Pourquoi le texte grisé se tait, et jusqu'à quand ; `undefined` : il ne se tait pas. */
export function silenceDeLaCompletion(): Silence | undefined {
  return silences.lire()
}

class Completion extends AutocompleteInlineCompletionProvider {
  private readonly places: Places
  /** La dernière position pour laquelle une suite a été voulue. */
  private derniere: Frappe | undefined
  /** Celle du curseur à la dernière frappe, même servie sans rien demander. */
  private curseur: Position | undefined
  /** L'envoi le plus récent : la même position n'est pas demandée deux fois. */
  private envoi: { frappe: Frappe; place: Place; fini: Promise<void> } | undefined

  constructor(
    contexte: vscode.ExtensionContext,
    private readonly connexion: KiloConnectionService,
    private readonly racine: string,
    private readonly reglages: ReglagesCompletion,
    private readonly cadence: Cadence,
  ) {
    const toujours = () => ({ enableAutoTrigger: true })
    super(contexte, FOURNISSEUR_KUA, connexion, () => {}, toujours, cheminReel(racine))
    this.places = new Places(cadence.vivantes)
    // Ces trois-là relisent les fichiers visités et modifiés, pour des extraits que nous ne joignons pas.
    this.contextService?.dispose()
    this.recentlyVisitedRangesService.dispose()
    this.recentlyEditedTracker.dispose()
  }

  private async permettre(fichier: string) {
    if (!vscode.workspace.isTrusted) return undefined
    const chemin = await cheminPermis(this.racine, fichier)
    return this.choisie(fichier) ? chemin : undefined
  }

  /** Les Réglages de l'utilisateur, relus à chaque fois. */
  private choisie(fichier: string) {
    return this.reglages.permet(fichier, cheminReel(fichier))
  }

  override async provideInlineCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position,
    contexte: vscode.InlineCompletionContext,
    jeton: vscode.CancellationToken,
  ) {
    // Un document jamais enregistré, une cellule ou une version de git ne désignent pas un fichier du projet.
    if (document.isUntitled || document.uri.scheme !== "file") return []
    // Noté avant toute attente : les frappes se suivent dans l'ordre.
    this.curseur = { scope: autocompleteScope(document), ...extractPrefixSuffix(document, position) }
    if ((await this.permettre(document.uri.fsPath)) === undefined) return []
    const rendu = await super.provideInlineCompletionItems(document, position, contexte, jeton)
    // Une réponse partie avant une coupure n'est pas montrée.
    return this.choisie(document.uri.fsPath) ? rendu : []
  }

  protected override pauseAvantDemande(): number {
    return this.cadence.pause ?? super.pauseAvantDemande()
  }

  /** Le fichier en cours, et rien d'autre. */
  override async getPrompt(document: vscode.TextDocument, position: vscode.Position) {
    const { prefix, suffix } = extractPrefixSuffix(document, position)
    const prompt: AutocompletePrompt = {
      autocompleteInput: contextToAutocompleteInput({ document, range: new vscode.Range(position, position) }),
      formattedPrefix: prefix.slice(-AUTOUR_MAX),
      prunedSuffix: suffix.slice(0, AUTOUR_MAX),
    }
    this.derniere = { scope: autocompleteScope(document), prompt, prefix, suffix, langue: document.languageId }
    return { prompt, prefix, suffix }
  }

  /** Rend la main quand la réponse est là, ou quand elle ne doit plus paraître. */
  override async fetchAndCacheSuggestion(
    scope: string,
    prompt: AutocompletePrompt,
    prefix: string,
    suffix: string,
    langue: string,
  ): Promise<void> {
    if (silences.lire()) return
    const voulue = { scope, prompt, prefix, suffix, langue }
    const deja = this.envoi
    if (deja && !deja.place.estPerimee() && memePosition(deja.frappe, voulue)) return deja.fini
    const place = await this.places.prendre()
    if (!place) return
    // Après une attente, c'est la dernière position tapée qui part, si rien ne l'en empêche et si sa suite n'est pas déjà là.
    const frappe = (place.attendue && this.derniere) || voulue
    if (place.attendue && this.inutile(frappe)) return place.rendre()
    const fini = Promise.race([this.envoyer(frappe, place), place.perimee])
    this.envoi = { frappe, place, fini }
    await fini
  }

  /** Une frappe qui prolonge une demande en route l'attend ; si elle est la dernière et reste sans suite, elle demande. */
  protected override async attendreDemandeEnRoute(
    enRoute: PendingRequest,
    scope: string,
    prompt: AutocompletePrompt,
    prefix: string,
    suffix: string,
    langue: string,
  ): Promise<void> {
    const ici = { scope, prefix, suffix }
    if (!(await this.repartSansAttendre(enRoute.promise, ici))) {
      await enRoute.promise
      if (this.laissee(ici) || this.inutile(ici)) return
    }
    await this.fetchAndCacheSuggestion(scope, prompt, prefix, suffix, langue)
  }

  /** Plusieurs réponses vivantes : la frappe s'arrête ici avant la réponse attendue, et une place est libre. */
  private async repartSansAttendre(attendue: Promise<void>, ici: Position) {
    if ((this.cadence.vivantes ?? 1) < 2) return false
    const pause = Promise.withResolvers<boolean>()
    const minuterie = setTimeout(() => pause.resolve(true), this.pauseAvantDemande())
    const arretee = await Promise.race([pause.promise, attendue.then(() => false)])
    clearTimeout(minuterie)
    return arretee && this.places.libre() && !this.laissee(ici) && !this.inutile(ici)
  }

  /** Une frappe est venue depuis cette position. */
  private laissee(ici: Position) {
    return [this.derniere, this.curseur].some((autre) => !autre || !memePosition(autre, ici))
  }

  /** Après une attente : on se tait, on recule, ou la suite est déjà là. */
  private inutile(position: Position) {
    return silences.lire() !== undefined || this.backoff.blocked() || this.dejaLa(position)
  }

  oublierLEnvoi() {
    this.envoi = undefined
  }

  private dejaLa({ scope, prefix, suffix }: Position) {
    return findMatchingSuggestion(scope, prefix, suffix, this.suggestionsHistory) !== null
  }

  /** Une demande partie n'est pas coupée : le moteur la mène au bout de toute façon. Ne lève pas. */
  private async envoyer({ scope, prompt, prefix, suffix, langue }: Frappe, place: Place): Promise<void> {
    const depart = performance.now()
    const tour = silences.tour
    // Sans suite gardée, la position pourra être redemandée.
    const oublier = () => {
      if (this.envoi?.place === place) this.envoi = undefined
    }
    try {
      const text = await this.demander(prompt, langue)
      if (text === undefined) return oublier()
      this.recordLatency(performance.now() - depart)
      if (tour === silences.tour) this.backoff.success()
      if (!this.choisie(prompt.autocompleteInput.filepath)) return oublier()
      // Ni trop tard, ni par-dessus la réponse d'une demande plus récente.
      if (place.paraitre()) this.updateSuggestions({ text, scope, prefix, suffix })
    } catch (erreur) {
      oublier()
      // Rien à l'écran : l'utilisateur tape, et la suite reviendra d'elle-même.
      console.warn("[Kua] complétion :", String(erreur))
      // D'avant une reconnexion : ne dit rien du compte d'aujourd'hui.
      if (tour === silences.tour && !silences.noter(extractStatus(erreur))) this.backoff.failure(erreur)
    } finally {
      place.rendre()
    }
  }

  /** `undefined` : rien n'est parti ; à ne pas garder comme « rien à proposer », la position pourra être redemandée. */
  private async demander(prompt: AutocompletePrompt, langue: string): Promise<string | undefined> {
    // Lu d'abord : sans moteur, demander un client le relancerait.
    const serveur = this.connexion.getServerConfig()
    if (!serveur) return undefined
    // Coupée pendant le délai de frappe : pas même le choix du modèle.
    if (!this.choisie(prompt.autocompleteInput.filepath)) return undefined
    const signal = AbortSignal.timeout(BORNE_MS)
    const modele = await this.modele(signal)
    if (!modele) return undefined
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
      signal,
    })
    const corps: unknown = await reponse.json().catch(() => undefined)
    if (!reponse.ok) throw lireEchec(reponse.status, corps)
    const { texte, pasLu } = reponseSuite.parse(corps)
    return pasLu ? undefined : texte
  }

  private async modele(signal: AbortSignal): Promise<string | undefined> {
    const possibles = this.connexion.kuaAcces.pourCompletion()
    if (possibles.length === 0) return undefined
    const client = await this.connexion.getClientAsync()
    const { data } = await client.config.get({ directory: this.racine }, { throwOnError: true, signal })
    return choisir(data?.small_model, possibles)
  }

  override dispose(): void {
    this.places.fermer()
    super.dispose()
  }
}

/**
 * Le texte grisé de Kua, si le banc d'écran l'allume et qu'un dossier est ouvert ; sinon rien n'est créé. Asynchrone pour
 * qu'une erreur ici n'arrête pas le démarrage de l'extension.
 */
export async function enregistrerCompletion(
  contexte: vscode.ExtensionContext,
  connexion: KiloConnectionService,
  cadence: Cadence = {},
): Promise<void> {
  if (process.env.KUA_COMPLETION !== ALLUMEE) return
  const racine = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
  if (!racine) return
  const reglages = new ReglagesCompletion(contexte.globalStorageUri.fsPath)
  const fournisseur = new Completion(contexte, connexion, racine, reglages, cadence)
  const sansModele = () =>
    connexion.getConnectionState() === "connected" &&
    connexion.kuaAcces.pourCompletion().length === 0 &&
    connexion.kuaAcces.etat().kuaPanne === undefined
  const reprendre = () => {
    silences.lever()
    fournisseur.oublierLEnvoi()
    fournisseur.resetBackoff()
  }
  // Le silence d'une fenêtre d'avant.
  silences.lever()
  contexte.subscriptions.push(
    fournisseur,
    annoncerCompletion({ reglages, silence: silenceDeLaCompletion, sansModele }),
    vscode.languages.registerInlineCompletionItemProvider({ scheme: "file" }, fournisseur),
    // Le moteur repart, ou relit ses modèles après une connexion : une panne d'avant ne compte plus.
    { dispose: connexion.onStateChange(reprendre) },
    { dispose: connexion.onEventFiltered((evenement) => evenement.type === "global.disposed", reprendre) },
    // Un autre compte, ou le même reconnecté.
    { dispose: connexion.kuaAcces.surPanne(reprendre) },
  )
}
