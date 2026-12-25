// kua_change: fichier propre à Kua (« les finitions du panneau »).
// Le nom d'une copie de conversation. Le moteur écrit « (fork #1) », calculé sur le seul titre de l'original : deux
// copies d'une même conversation portaient le même nom, et en anglais. Kua renomme la copie, d'après les titres déjà
// pris : « (copie) », puis « (copie 2) ».
import type { KiloClient, Session } from "@kilocode/sdk/v2/client"
import { estTitreParDefaut } from "../../webview-ui/src/kua/titre"
import { translate } from "../services/i18n"

const SUFFIXES = /(?: \((?:fork #\d+|copie(?: \d+)?|copy(?: \d+)?)\))+$/

/** Le premier nom de copie de `titre` qui n'est pas pris. */
export function titreCopie(titre: string, pris: ReadonlySet<string>, mot: string): string {
  for (let rang = 1; ; rang++) {
    const essai = `${titre} (${mot}${rang === 1 ? "" : ` ${rang}`})`
    if (!pris.has(essai)) return essai
  }
}

// Un renommage à la fois : deux copies presque simultanées liraient les mêmes titres pris. `nommer` n'échoue jamais.
let enCours: Promise<unknown> = Promise.resolve()

/** Renomme la copie que le moteur vient de faire. En cas d'échec, elle garde le nom du moteur. */
export function nommerCopie(client: KiloClient, copie: Session, directory: string, langue: string): Promise<Session> {
  const suite = enCours.then(() => nommer(client, copie, directory, langue))
  enCours = suite
  return suite
}

async function nommer(client: KiloClient, copie: Session, directory: string, langue: string): Promise<Session> {
  try {
    const origine = copie.title.replace(SUFFIXES, "")
    const titre = estTitreParDefaut(origine) ? translate(langue, "kua.session.nouvelle") : origine
    const { data: voisines } = await client.session.list(
      { directory, search: titre, limit: 1000 },
      { throwOnError: true },
    )
    const nom = titreCopie(titre, new Set(voisines.map((s) => s.title)), langue === "fr" ? "copie" : "copy")
    const { data } = await client.session.update({ sessionID: copie.id, directory, title: nom }, { throwOnError: true })
    return data
  } catch (erreur) {
    console.warn("[Kua] nom de la copie :", erreur)
    return copie
  }
}
