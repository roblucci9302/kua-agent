// kua_change: outil de Kua, la mesure de l'attente ressentie (notes de la complétion). Il conduit la vraie classe
// `Completion`, ouverte par `enregistrerCompletion`, sur une horloge simulée et un faux moteur en mémoire. Rien ne part sur le
// réseau. Seuls les contrôles de fichiers (secrets, ignorés, Réglages) sont court-circuités : ils lisent le disque, et leur
// temps n'est pas celui qu'on mesure.
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import * as vscode from "vscode"
import { enregistrerCompletion } from "../../../../src/kua/completion"
import { shouldSkipAutocomplete } from "../../../../src/services/autocomplete/classic-auto-complete/contextualSkip"
import { lireTrous } from "../../../../../../kua/completion/trous.mjs"

/** Temps de réponse de Haiku, en millisecondes : cinquante mesures réelles. */
const LATENCES = [
  587, 402, 1063, 542, 481, 541, 518, 468, 365, 421, 1086, 319, 431, 397, 442, 430, 378, 534, 393, 463, 594, 703, 724, 511,
  297, 435, 434, 316, 433, 523, 465, 380, 621, 438, 826, 637, 1127, 647, 554, 634, 603, 542, 477, 984, 446, 483, 634, 452,
  446, 404,
]
const GRAINE = 20261231
/** À partir de cet écart sans frappe, l'utilisateur attend une proposition. */
const ARRET_MS = 1_000
const RAPIDE_MS = 600
const EXTENSIONS: Record<string, string> = { go: "go", python: "py", typescript: "ts" }

/** Un tirage reproductible (mulberry32). */
function tirage(graine: number) {
  let etat = graine >>> 0
  return () => {
    etat = (etat + 0x6d2b79f5) >>> 0
    let t = Math.imul(etat ^ (etat >>> 15), etat | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Le tirage d'une position : le même pour chaque réglage, quel que soit le nombre de demandes faites avant. */
function tirageDe(cle: string) {
  let h = GRAINE
  for (const c of cle) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return tirage(h)
}

/** Les écarts entre deux frappes : la plupart autour de la médiane, des hésitations, des arrêts. Log-normaux. */
function ecarts(mediane: number, nombre: number) {
  const hasard = tirage(GRAINE + mediane)
  const normale = () => Math.sqrt(-2 * Math.log(1 - hasard())) * Math.cos(2 * Math.PI * hasard())
  return Array.from({ length: nombre }, () => {
    const sorte = hasard()
    const [centre, etendue] = sorte < 0.84 ? [mediane, 0.45] : sorte < 0.96 ? [500, 0.5] : [3_000, 0.6]
    return centre * Math.exp(etendue * normale())
  })
}

class Horloge {
  maintenant = 0
  private numero = 0
  private readonly minuteries = new Map<number, { a: number; geste: () => void }>()

  poser(geste: () => void, delai = 0) {
    this.minuteries.set(++this.numero, { a: this.maintenant + delai, geste })
    return this.numero
  }

  oter(numero: number) {
    this.minuteries.delete(numero)
  }

  /** Joue dans l'ordre tout ce qui échoit d'ici là. Chaque geste finit ses suites avant le suivant. */
  async avancer(jusqua: number) {
    for (;;) {
      await new Promise((suite) => setImmediate(suite))
      let prochaine: [number, { a: number; geste: () => void }] | undefined
      for (const une of this.minuteries) if (une[1].a <= jusqua && (!prochaine || une[1].a < prochaine[1].a)) prochaine = une
      if (!prochaine) break
      this.minuteries.delete(prochaine[0])
      this.maintenant = prochaine[1].a
      prochaine[1].geste()
    }
    this.maintenant = jusqua
  }
}

/** Ce que le faux moteur répond à une demande ; `undefined` : il ne répond jamais. */
export type Repondre = (chemin: string, debut: string) => { apres: number; texte: string } | undefined

type Fournisseur = { provideInlineCompletionItems: (...args: unknown[]) => Promise<{ insertText: string }[]> }
/** Les membres privés de `Completion` que la mesure remplace. */
type Interne = {
  permettre: (fichier: string) => Promise<string>
  choisie: () => boolean
  ignoreController: Promise<{ validateAccess: () => boolean }>
}

/** Une fenêtre avec cette pause de frappe (`undefined` : celle de l'extension). `demonter` rend tout ce qui a été remplacé ; à appeler quoi qu'il arrive. */
export async function monter(pause: number | undefined, repondre: Repondre) {
  const horloge = new Horloge()
  const defaire: (() => void)[] = []
  const poser = (objet: object, cle: string, valeur: unknown) => {
    const avant = Object.getOwnPropertyDescriptor(objet, cle)
    Object.defineProperty(objet, cle, { configurable: true, writable: true, value: valeur })
    defaire.push(() => {
      if (avant) Object.defineProperty(objet, cle, avant)
      else Reflect.deleteProperty(objet, cle)
    })
  }
  const demonter = () => {
    for (const geste of defaire.splice(0).reverse()) geste()
  }
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "kua-attente-"))
  defaire.push(() => fs.rmSync(dossier, { recursive: true, force: true }))
  const variable = process.env.KUA_COMPLETION
  process.env.KUA_COMPLETION = "banc"
  defaire.push(() => {
    if (variable === undefined) delete process.env.KUA_COMPLETION
    else process.env.KUA_COMPLETION = variable
  })

  const enregistres: Fournisseur[] = []
  const rien = () => ({ dispose: () => {} })
  poser(vscode.workspace, "workspaceFolders", [{ uri: { fsPath: dossier } }])
  poser(vscode.workspace, "isTrusted", true)
  poser(vscode.languages, "registerInlineCompletionItemProvider", (_: unknown, fournisseur: Fournisseur) => {
    enregistres.push(fournisseur)
    return rien()
  })
  poser(vscode.commands, "registerCommand", rien)
  poser(vscode.commands, "executeCommand", async () => {})
  poser(vscode.window, "onDidChangeActiveTextEditor", rien)
  poser(vscode.window, "onDidChangeTextEditorSelection", rien)
  poser(vscode.workspace, "onDidChangeTextDocument", rien)

  const connexion = {
    kuaAcces: { etat: () => ({ vitesses: {} }), surPanne: () => () => {}, pourCompletion: () => ["kua/essai/eco"] },
    getConnectionState: () => "connected",
    getServerConfig: () => ({ baseUrl: "http://faux-moteur", password: "essai" }),
    getClientAsync: async () => ({ config: { get: async () => ({ data: {} }) } }),
    onStateChange: () => () => {},
    onEventFiltered: () => () => {},
  }
  const contexte = {
    subscriptions: [] as { dispose: () => void }[],
    globalState: { get: () => undefined, update: async () => {} },
    globalStorageUri: { fsPath: dossier },
  }
  // `as never` : des doubles partiels, comme dans completion-editeur.test.ts.
  await enregistrerCompletion(contexte as never, connexion as never, pause)
  const [fournisseur] = enregistres
  if (!fournisseur) {
    demonter()
    throw new Error("aucun fournisseur de texte grisé n'est enregistré")
  }
  // `as unknown` : membres privés, remplacés ici seulement.
  const interne = fournisseur as unknown as Interne
  interne.permettre = async (fichier) => fichier
  interne.choisie = () => true
  const controle = await interne.ignoreController
  controle.validateAccess = () => true

  // Posés après l'ouverture, qui lit le disque avec les vraies minuteries.
  const vraiOter = globalThis.clearTimeout
  poser(globalThis, "setTimeout", (geste: () => void, delai?: number) => horloge.poser(geste, delai))
  poser(globalThis, "clearTimeout", (minuterie: unknown) => {
    if (typeof minuterie === "number") horloge.oter(minuterie)
    else vraiOter(minuterie as ReturnType<typeof setTimeout>) // `as` : une minuterie posée avant le remplacement
  })
  poser(performance, "now", () => horloge.maintenant)
  poser(AbortSignal, "timeout", () => new AbortController().signal)
  const vues = { demandes: 0, arrivee: (_chemin: string, _debut: string) => {} }
  poser(globalThis, "fetch", (_: string, demande: { body: string }) => {
    vues.demandes++
    const { chemin, debut } = JSON.parse(demande.body) as { chemin: string; debut: string } // `as` : écrit par Completion
    const reponse = repondre(chemin, debut)
    return new Promise((servir) => {
      if (!reponse) return
      horloge.poser(() => {
        vues.arrivee(chemin, debut)
        servir({ ok: true, status: 200, json: async () => ({ texte: reponse.texte }) })
      }, reponse.apres)
    })
  })
  // Le silence et les abonnements de la fenêtre partent avant que les minuteries vraies reviennent.
  defaire.push(() => contexte.subscriptions.forEach((inscrit) => inscrit.dispose()))

  /** Ce que l'éditeur montrerait en gris, le curseur entre `debut` et `fin`. */
  const frapper = async (fichier: string, langue: string, debut: string, fin: string) => {
    const document = {
      uri: { scheme: "file", fsPath: fichier, path: fichier, toString: () => `file://${fichier}` },
      fileName: fichier,
      languageId: langue,
      isUntitled: false,
      version: 1,
      getText: () => debut + fin,
      offsetAt: () => debut.length,
    }
    const jeton = { isCancellationRequested: false, onCancellationRequested: rien }
    const position = new vscode.Position(0, debut.length)
    const rendu = await fournisseur.provideInlineCompletionItems(document, position, {}, jeton)
    return rendu[0]?.insertText ?? ""
  }
  return { horloge, vues, frapper, demonter }
}

export type Mesure = {
  /** Demandes pour 1 000 frappes. */
  demandes: number
  /** En millisecondes ; `Infinity` : jamais. */
  mediane: number
  neuvieme: number
  /** Part des arrêts servis en moins de 600 ms. */
  rapides: number
  arrets: number
  /** Arrêts là où Kua se tait exprès (milieu de mot, fin d'instruction) : aucun réglage n'y peut rien, ils ne comptent pas. */
  muets: number
  frappes: number
}

const quantile = (tries: number[], q: number) => tries[Math.ceil(q * tries.length) - 1] ?? Number.POSITIVE_INFINITY

/**
 * Tape la bonne réponse des trous, touche par touche, jusqu'à `frappes` frappes au moins. L'attente d'un arrêt court de la
 * dernière touche jusqu'à la proposition affichable ; si la touche suivante vient avant, elle est « jamais ».
 * `justes` : part des réponses qui sont la vraie suite. `muet` : le moteur ne répond pas.
 */
export async function mesurer(
  pause: number | undefined,
  frappeur: number,
  frappes: number,
  { muet = false, justes = 0.5 }: { muet?: boolean; justes?: number } = {},
): Promise<Mesure> {
  const trous = lireTrous()
  const passe = trous.reduce((somme, trou) => somme + trou.bonne.length, 0)
  const passes = Math.ceil(frappes / passe)
  const pauses = ecarts(frappeur, passes * passe)
  const fichiers = new Map<string, (typeof trous)[number]>()
  const repondre: Repondre = (chemin, debut) => {
    const trou = fichiers.get(chemin)
    if (!trou) throw new Error(`demande pour un fichier inconnu : ${chemin}`)
    if (muet) return undefined
    const rang = debut.length - trou.debut.length
    const hasard = tirageDe(`${chemin}:${rang}`)
    const apres = LATENCES[Math.floor(hasard() * LATENCES.length)]! // l'indice est dans la liste
    const suite = /^\s*[^\n]*/.exec(trou.bonne.slice(rang))?.[0] ?? ""
    return { apres, texte: hasard() < justes ? suite : "§ sans rapport" }
  }
  const fenetre = await monter(pause, repondre)
  const { horloge, vues } = fenetre
  const attentes: number[] = []
  let tapees = 0
  let muets = 0
  try {
    for (let tour = 0; tour < passes; tour++) {
      for (const trou of trous) {
        const fichier = `/projet/${tour}-${trou.id}.${EXTENSIONS[trou.langue]}`
        fichiers.set(fichier, trou)
        for (let rang = 1; rang <= trou.bonne.length; rang++) {
          const debut = trou.debut + trou.bonne.slice(0, rang)
          const depart = horloge.maintenant
          let prete = Number.POSITIVE_INFINITY
          let courante = true
          const noter = () => {
            if (courante) prete = Math.min(prete, horloge.maintenant - depart)
          }
          vues.arrivee = (chemin, demande) => {
            if (chemin === fichier && demande === debut) noter()
          }
          void fenetre.frapper(fichier, trou.langue, debut, trou.fin).then((texte) => {
            if (texte !== "") noter()
          })
          const ecart = pauses[tapees++]!
          await horloge.avancer(depart + ecart)
          courante = false
          if (ecart < ARRET_MS) continue
          if (shouldSkipAutocomplete(debut, trou.fin, trou.langue)) muets++
          else attentes.push(prete)
        }
      }
    }
  } finally {
    fenetre.demonter()
  }
  const tries = attentes.sort((a, b) => (a === b ? 0 : a < b ? -1 : 1))
  return {
    demandes: Math.round((vues.demandes * 1_000) / tapees),
    mediane: Math.round(quantile(tries, 0.5)),
    neuvieme: Math.round(quantile(tries, 0.9)),
    rapides: tries.filter((attente) => attente < RAPIDE_MS).length / tries.length,
    arrets: tries.length,
    muets,
    frappes: tapees,
  }
}
