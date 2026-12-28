// kua_change: fichier propre à Kua (« reprendre mes réglages »). Ce qui est repris, ce qui est laissé, et pourquoi.
import { ressembleASecret } from "./secrets"
import { estObjet, type Laisse, type Objet, type Partie, type Raccourci, type Raison } from "./types"

/** Des débuts de clés ou de commandes jamais repris : mesure, mises à jour, sécurité, réseau, autres assistants. */
const INTERDITS = [
  "telemetry.",
  "update.",
  "security.",
  "extensions.",
  "http.proxy",
  "remote.",
  "github.copilot",
  "cursor.",
  "kua.",
  "kilo-code.",
  "workbench.enterprise",
]

const estInterdit = (nom: string) => INTERDITS.some((debut) => nom.startsWith(debut))

function refus(nom: string, valeur: unknown): Raison | undefined {
  if (estInterdit(nom)) return "interdit"
  return ressembleASecret(nom, valeur) ? "secret" : undefined
}

function garder(partie: Partie, entrees: Array<[string, unknown]>, laisses: Laisse[]) {
  return entrees.filter(([nom, valeur]) => {
    const raison = refus(nom, valeur)
    if (raison) laisses.push({ partie, nom, raison })
    return !raison
  })
}

/** Un bloc propre à un langage (`[markdown]`) est trié clé par clé. */
export function trierReglages(reglages: Objet, laisses: Laisse[]): Objet {
  const tries = Object.entries(reglages).flatMap(([cle, valeur]): Array<[string, unknown]> => {
    if (!cle.startsWith("[") || !estObjet(valeur)) return garder("reglages", [[cle, valeur]], laisses)
    const dedans = garder("reglages", Object.entries(valeur), laisses)
    return dedans.length ? [[cle, Object.fromEntries(dedans)]] : []
  })
  return Object.fromEntries(tries)
}

const estRaccourci = (valeur: unknown): valeur is Raccourci => estObjet(valeur) && typeof valeur.command === "string"

export function trierRaccourcis(liste: unknown[], laisses: Laisse[]): Raccourci[] {
  return liste.filter(estRaccourci).filter((raccourci) => {
    const commande = raccourci.command.replace(/^-/, "")
    const raison = estInterdit(commande) ? "interdit" : ressembleASecret("", raccourci.args) ? "secret" : undefined
    if (raison) laisses.push({ partie: "raccourcis", nom: raccourci.command, raison })
    return !raison
  })
}

export function trierExtraits(extraits: Objet, laisses: Laisse[]): Objet {
  return Object.fromEntries(
    Object.entries(extraits).filter(([nom, contenu]) => {
      const secret = ressembleASecret("", contenu)
      if (secret) laisses.push({ partie: "extraits", nom, raison: "secret" })
      return !secret
    }),
  )
}
