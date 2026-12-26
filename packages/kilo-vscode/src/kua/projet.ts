// kua_change: fichier propre à Kua (M12b-1). Ce que le moteur dit des programmes fournis par un projet, dans la langue de
// l'utilisateur. Le moteur écrit une phrase en anglais et, dans `detail`, ce qu'elle raconte
// (`opencode/src/kua/projet-textes.ts`) : seul ce détail est lu ici. Ces avertissements passent avant les autres.
import * as vscode from "vscode"
import { cheminCourt } from "./chemin"
import { sansLien } from "./messages"
import type { ConfigWarningsResponse, KiloClient } from "@kilocode/sdk/v2/client"

type Avertissement = ConfigWarningsResponse[number]
type Traduire = (cle: string, valeurs?: Record<string, string | number>) => string

const MARQUE = "kua:projet "
/** Un projet peut fournir des centaines de fichiers : la phrase en nomme quelques-uns. */
const NOMS_MAX = 5

function lire(detail: string | undefined): Record<string, unknown> | undefined {
  if (!detail?.startsWith(MARQUE)) return undefined
  try {
    const lu: unknown = JSON.parse(detail.slice(MARQUE.length))
    return typeof lu === "object" && lu !== null ? { ...lu } : undefined
  } catch {
    return undefined
  }
}

/** Les mêmes que dans le moteur : un nom du projet ne s'affiche que court et sans rien qui fasse un lien ou une phrase. */
const SUR = /^[\p{L}\p{M}\p{N}@._~^/+-]{1,100}$/u
const SUR_AVEC_ESPACE = /^[\p{L}\p{M}\p{N}@._~^/+ -]{1,100}$/u

/** Aussi pour la question sur le script de préparation (script-preparation.ts). */
export function nommer(valeur: unknown, inhabituel: string, forme = SUR) {
  const noms = Array.isArray(valeur) ? valeur.filter((nom) => typeof nom === "string") : []
  const surs = noms.filter((nom) => forme.test(nom))
  const reste = surs.length - NOMS_MAX
  const dits = [...surs.slice(0, NOMS_MAX), ...(surs.length < noms.length ? [inhabituel] : [])]
  return dits.join(", ") + (reste > 0 ? ` (+${reste})` : "")
}

function phrase(avis: Record<string, unknown>, t: Traduire): string | undefined {
  const [programme, serveur] = [t("kua.projet.nomDeProgramme"), t("kua.projet.nomDeServeur")]
  // L'utilisateur a lui-même écrit ces noms-là.
  if (avis.sorte === "memeNom" || avis.sorte === "dossier")
    return t(`kua.projet.${avis.sorte}`, { serveurs: nommer(avis.serveurs, serveur, SUR_AVEC_ESPACE) })
  if (avis.sorte === "confusion") return t("kua.projet.confusion", { serveurs: nommer(avis.serveurs, serveur) })
  if (avis.sorte === "reference") {
    const nom = nommer([avis.nom], t("kua.projet.nomDeValeur"))
    return t("kua.projet.reference", { nom, reglages: String(avis.reglages) })
  }
  if (avis.sorte === "verificateur")
    return t("kua.projet.verificateur", { nom: nommer([avis.nom], t("kua.projet.nomDeVerificateur")) })
  if (avis.sorte !== "programmes") return undefined
  const liste = [
    ["greffons", nommer(avis.greffons, programme)],
    ["outils", nommer(avis.outils, programme)],
    ["shell", nommer([avis.shell], programme)],
  ].flatMap(([sorte, noms]) => (noms ? [t(`kua.projet.${sorte}`, { noms })] : []))
  return t("kua.projet.programmes", { reglages: String(avis.reglages), liste: liste.join(" ; ") })
}

const deVerificateur = ({ detail }: Avertissement) => lire(detail)?.sorte === "verificateur"

/** Déjà dits dans cette fenêtre : plusieurs panneaux écoutent le même moteur, qui redit sa liste à chaque changement. */
const dits = new Set<string>()

/** Montre les vérificateurs de code qui n'ont pas démarré : ils se réveillent en plein travail, bien après l'ouverture. */
export async function direLesVerificateurs(client: KiloClient, directory: string, t: Traduire) {
  const { data } = await client.config.warnings({ directory })
  for (const avis of (data ?? []).filter(deVerificateur)) {
    const cle = `${avis.path}\0${avis.detail}`
    if (dits.has(cle)) continue
    dits.add(cle)
    // Sans bouton, l'éditeur réduit l'avis à une ligne, où le nom est coupé, puis le retire.
    void vscode.window.showWarningMessage(phrase(lire(avis.detail) ?? {}, t) ?? avis.message, t("kua.projet.compris"))
  }
}

/** La phrase du moteur pour un fichier qu'il ne sait pas lire (`kilocode/config/config.ts`, `toWarning`). */
const MAL_ECRIT = /^Config file at .+ is not valid JSON\(C\)$/

/** Un avertissement prêt à montrer ; `ouvrir` : le fichier que l'utilisateur doit corriger. */
type Montre = Avertissement & { ouvrir?: string }

export type Lieux = { projet?: string; maison?: string }

/** Le détail du moteur recopie tout le fichier, clés comprises : il n'est pas gardé. */
function malEcrit({ path, detail }: Avertissement, t: Traduire, lieux: Lieux): Montre {
  const fichier = cheminCourt(path, lieux.projet, lieux.maison)
  return { path, detail, message: t("kua.reglages.illisible", { fichier }), ouvrir: path }
}

/** Les avertissements de l'ouverture, ceux de Kua d'abord ; un détail illisible laisse la phrase du moteur. */
export function traduireAvertissements(recus: readonly Avertissement[], t: Traduire, lieux: Lieux): Montre[] {
  const liste = recus.filter((un) => !deVerificateur(un))
  const deKua = liste.filter(({ detail }) => detail?.startsWith(MARQUE))
  const autres = liste.filter((un) => !deKua.includes(un))
  return [
    ...deKua.map(({ path, message, detail }) => {
      const avis = lire(detail)
      return { path, message: (avis && phrase(avis, t)) ?? message }
    }),
    ...autres.map((un) => (MAL_ECRIT.test(un.message) ? malEcrit(un, t, lieux) : un)),
  ]
}

/** Un seul avis pour toute la liste : le premier en clair, le fichier à ouvrir s'il y en a un, le reste sur demande. */
export async function montrerAvertissements(liste: readonly Montre[], t: Traduire) {
  const [premier, ...reste] = liste
  if (!premier) return
  const suite = reste.length === 0 ? "" : ` ${t("kua.projet.autres", { nombre: reste.length })}`
  const ouvrir = premier.ouvrir ? t("kua.reglages.ouvrir") : undefined
  const details = ouvrir && reste.length === 0 ? undefined : t("kua.projet.details")
  const boutons = [ouvrir, details].filter((bouton) => bouton !== undefined)
  const texte = t("kua.reglages.avis", { texte: premier.message + suite })
  const choix = await vscode.window.showWarningMessage(sansLien(texte), ...boutons) // ces textes citent le projet
  if (ouvrir && choix === ouvrir && premier.ouvrir) {
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(premier.ouvrir))
    await vscode.window.showTextDocument(document, { preview: false })
  }
  if (details && choix === details) {
    const lignes = liste.map(({ path, message, detail }) => [path, message, detail].filter(Boolean).join("\n  "))
    const sortie = vscode.window.createOutputChannel("Kua Config Warnings") // nom que Kilo donnait, renommé
    sortie.clear()
    sortie.appendLine(lignes.join("\n\n"))
    sortie.show()
  }
}
