// Kua : charge la suite de la page (les gros modules détournés par script/kua-differe.js : `kua-suite.js`, et un fichier
// par langue autre que l'anglais et le français) par des balises qui portent le jeton de la page : la règle des scripts
// reste la même. Un fichier qui manque est redemandé deux fois, et ce qui l'attendait se met à jour. Au-delà, l'échec est
// au journal : le texte reste lisible, sans couleur ni dessin (la langue reste l'anglais), et le prochain besoin redemande.

const SUITE = "kua-suite.js"
const REESSAIS_MS = [1_000, 4_000]
const PAS_MS = 200
const ATTENTE_SAISIE_MS = 10_000
const REPOS_MS = 2_000

type Suite = Record<string, () => Promise<unknown>>
type Fenetre = typeof window & { __kuaSuite?: Suite }

// Lue pendant l'exécution du premier fichier : après, `currentScript` ne dit plus rien.
const depart = document.currentScript as HTMLScriptElement | null // une balise `script` dans une page HTML
const demandes = new Map<string, Promise<void>>()

function ajouter(nom: string): Promise<void> {
  return new Promise((fini, rate) => {
    if (!depart) return rate(new Error(`${nom} : page sans balise de départ`))
    const balise = document.createElement("script")
    const echec = () => {
      balise.remove()
      rate(new Error(`${nom} n'a pas pu être chargé`))
    }
    balise.nonce = depart.nonce
    balise.src = new URL(nom, depart.src).href
    balise.onerror = echec
    balise.onload = () => fini()
    document.head.appendChild(balise)
  })
}

async function essayer(nom: string) {
  for (const pause of REESSAIS_MS) {
    try {
      return await ajouter(nom)
    } catch {
      await new Promise<void>((suite) => setTimeout(suite, pause))
    }
  }
  return ajouter(nom)
}

function charger(nom: string): Promise<void> {
  const deja = demandes.get(nom)
  if (deja) return deja
  const demande = essayer(nom).catch((err: unknown) => {
    demandes.delete(nom)
    console.error("[Kua] suite de la page absente", err)
    throw err
  })
  demandes.set(nom, demande)
  return demande
}

/** Ce que rend un `import()` détourné : une promesse qui attend le fichier où est le module, à chaque demande. */
export function attendre(cle: string, nom: string) {
  return {
    then: (fini: (module: unknown) => void, rate: (err: unknown) => void) =>
      charger(nom)
        .then(() => {
          const module = (window as Fenetre).__kuaSuite?.[cle]
          if (!module) throw new Error(`${nom} ne contient pas ${cle}`)
          return module()
        })
        .then(fini, rate),
  }
}

/** Demande le second fichier au repos, une fois la saisie là ; une fenêtre sans saisie ne l'attend que dix secondes. */
export function prechauffer() {
  const debut = Date.now()
  const guetter = () => {
    const saisie = document.querySelector("textarea:not([disabled])")
    if (!saisie && Date.now() - debut < ATTENTE_SAISIE_MS) return void setTimeout(guetter, PAS_MS)
    // L'échec est déjà au journal, et le prochain besoin redemandera.
    window.requestIdleCallback(() => void charger(SUITE).catch(() => undefined), { timeout: REPOS_MS })
  }
  setTimeout(guetter, PAS_MS)
}
