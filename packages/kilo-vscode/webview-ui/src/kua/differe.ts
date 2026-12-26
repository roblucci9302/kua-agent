// Kua : charge le second fichier de la page, `kua-suite.js` (les gros modules détournés par script/kua-differe.js), par
// une balise qui porte le jeton de la page : la règle des scripts reste la même. Sans lui le texte reste lisible, sans
// couleur ni dessin, et le prochain besoin le redemande.

const NOM = "kua-suite.js"
const PAS_MS = 200
const ATTENTE_SAISIE_MS = 10_000
const REPOS_MS = 2_000

type Suite = Record<string, () => Promise<unknown>>
type Fenetre = typeof window & { __kuaSuite?: Suite }

// Lue pendant l'exécution du premier fichier : après, `currentScript` ne dit plus rien.
const depart = document.currentScript as HTMLScriptElement | null // une balise `script` dans une page HTML
let demande: Promise<Suite> | undefined

function ajouter(): Promise<Suite> {
  return new Promise((fini, rate) => {
    if (!depart) return rate(new Error(`${NOM} : page sans balise de départ`))
    const balise = document.createElement("script")
    const echec = () => {
      balise.remove()
      rate(new Error(`${NOM} n'a pas pu être chargé`))
    }
    balise.nonce = depart.nonce
    balise.src = new URL(NOM, depart.src).href
    balise.onerror = echec
    balise.onload = () => {
      const suite = (window as Fenetre).__kuaSuite
      if (!suite) return echec()
      fini(suite)
    }
    document.head.appendChild(balise)
  })
}

function charger(): Promise<Suite> {
  return (demande ??= ajouter().catch((err: unknown) => {
    demande = undefined
    console.error("[Kua] suite de la page absente", err)
    throw err
  }))
}

/** Ce que rend un `import()` détourné : une promesse qui attend le second fichier, à chaque demande. */
export function attendre(cle: string) {
  return {
    then: (fini: (module: unknown) => void, rate: (err: unknown) => void) =>
      charger()
        .then((suite) => {
          const module = suite[cle]
          if (!module) throw new Error(`${NOM} ne contient pas ${cle}`)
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
    window.requestIdleCallback(() => void charger().catch(() => undefined), { timeout: REPOS_MS })
  }
  setTimeout(guetter, PAS_MS)
}
