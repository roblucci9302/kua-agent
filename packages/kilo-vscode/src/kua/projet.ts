// kua_change: fichier propre à Kua (M12b-1). Ce que le moteur dit des programmes fournis par un projet, dans la langue de
// l'utilisateur. Le moteur écrit une phrase en anglais et, dans `detail`, ce qu'elle raconte
// (`opencode/src/kua/projet-textes.ts`) : seul ce détail est lu ici. Ces avertissements passent avant les autres.
import { isAbsolute } from "node:path"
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
  // Celui que Kua lance de lui-même (erreurs-de-code.ts) avait démarré : il s'est arrêté, ou le projet est trop gros.
  if (avis.sorte === "verificateur" && avis.arrete === true) return t("kua.projet.verificateurArrete")
  if (avis.sorte === "verificateur")
    return t("kua.projet.verificateur", { nom: nommer([avis.nom], t("kua.projet.nomDeVerificateur")) })
  // Un fichier de secrets illisible ou trop gros (secrets-projet.ts) : ses valeurs ne sont pas masquées au modèle.
  if (avis.sorte === "secrets") {
    const noms = [nommer(avis.fichiers, t("kua.projet.nomDeFichier")), avis.bornes === true ? t("kua.projet.secretsBornes") : ""]
    return t("kua.projet.secrets", { noms: noms.filter(Boolean).join(" ; ") })
  }
  if (avis.sorte !== "programmes") return undefined
  const liste = [
    ["greffons", nommer(avis.greffons, programme)],
    ["outils", nommer(avis.outils, programme)],
    ["shell", nommer([avis.shell], programme)],
  ].flatMap(([sorte, noms]) => (noms ? [t(`kua.projet.${sorte}`, { noms })] : []))
  return t("kua.projet.programmes", { reglages: String(avis.reglages), liste: liste.join(" ; ") })
}

/** Ceux qui naissent en plein travail, dits à part et une seule fois. */
const TARDIFS: readonly unknown[] = ["verificateur", "secrets"]
const estTardif = ({ detail }: Avertissement) => TARDIFS.includes(lire(detail)?.sorte)

/** Déjà dits dans cette fenêtre : plusieurs panneaux écoutent le même moteur, qui redit sa liste à chaque changement. */
const dits = new Set<string>()

/** Montre les vérificateurs de code qui n'ont pas démarré, et les fichiers de secrets non lus : bien après l'ouverture. */
export async function direLesVerificateurs(client: KiloClient, directory: string, t: Traduire) {
  const { data } = await client.config.warnings({ directory })
  for (const avis of (data ?? []).filter(estTardif)) {
    const cle = `${avis.path}\0${avis.detail}`
    if (dits.has(cle)) continue
    dits.add(cle)
    // Sans bouton, l'éditeur réduit l'avis à une ligne, où le nom est coupé, puis le retire.
    void vscode.window.showWarningMessage(phrase(lire(avis.detail) ?? {}, t) ?? avis.message, t("kua.projet.compris"))
  }
}

/** Les phrases du moteur pour un fichier qu'il écarte (`kilocode/config/config.ts`, `toWarning`). */
const MAL_ECRIT = /^Config file at .+ is not valid JSON\(C\)$/
/** Sans détail, la valeur refusée écarte le fichier ; avec, ce n'est qu'une clé inconnue, et le fichier s'applique. */
const REFUSE = /^Configuration is invalid at /
/** Un fichier de l'utilisateur abîmé (`opencode/src/kua/reglages-illisibles.ts`) : sa dernière version correcte sert, ou non. */
const A_LUI: Readonly<Record<string, string>> = {
  "kua:reglages:copie": "kua.reglages.copie",
  "kua:reglages:perdu": "kua.reglages.perdu",
  "kua:reglages:vide": "kua.reglages.vide",
}
/** Suivi du fichier visé par une référence `{file:…}` introuvable, s'il peut être nommé. */
const REFERENCE = "kua:reglages:reference:"

/** Un avertissement prêt à montrer ; `ouvrir` : le fichier que l'utilisateur doit corriger. */
type Montre = Avertissement & { ouvrir?: string }

export type Lieux = { projet?: string; maison?: string }

function raison({ message, detail }: Avertissement) {
  const sien = detail === undefined ? undefined : A_LUI[detail]
  if (sien) return sien
  if (detail === REFERENCE) return "kua.reglages.sansReference"
  if (detail?.startsWith(REFERENCE)) return "kua.reglages.reference"
  if (MAL_ECRIT.test(message)) return "kua.reglages.illisible"
  return !detail && REFUSE.test(message) ? "kua.reglages.refuse" : undefined
}

/** Ni le détail ni la phrase du moteur ne sont gardés : ils peuvent recopier le fichier, clés comprises. */
function enClair(un: Avertissement, t: Traduire, lieux: Lieux): Montre {
  const cle = raison(un)
  const fichier = cheminCourt(un.path, lieux.projet, lieux.maison)
  if (!cle) return { ...un, message: un.message.replaceAll(un.path, fichier) }
  const cible = cheminCourt(un.detail?.startsWith(REFERENCE) ? un.detail.slice(REFERENCE.length) : "", lieux.projet, lieux.maison)
  const ouvrir = isAbsolute(un.path) ? un.path : undefined
  return { path: un.path, message: t(cle, { fichier, cible }), ouvrir }
}

/** Les avertissements de l'ouverture, ceux de Kua d'abord ; un détail illisible laisse la phrase du moteur. */
export function traduireAvertissements(recus: readonly Avertissement[], t: Traduire, lieux: Lieux): Montre[] {
  const liste = recus.filter((un) => !estTardif(un))
  const deKua = liste.filter(({ detail }) => detail?.startsWith(MARQUE))
  const autres = liste.filter((un) => !deKua.includes(un))
  return [
    ...deKua.map(({ path, message, detail }) => {
      const avis = lire(detail)
      return { path, message: (avis && phrase(avis, t)) ?? message }
    }),
    ...autres.map((un) => enClair(un, t, lieux)),
  ]
}

/** Par moteur, puis par dossier : la dernière liste lue. Plusieurs panneaux écoutent le même moteur. */
const lues = new WeakMap<object, Map<string, string>>()

function listesDe(moteur: object) {
  const siennes = lues.get(moteur) ?? new Map<string, string>()
  lues.set(moteur, siennes)
  return siennes
}

/** Cette liste est-elle à montrer ? Pas si c'est la dernière lue ; vide, elle ne montre rien, mais la suivante reparaîtra. */
export function aMontrer(moteur: object, dossier: string, liste: readonly Montre[]) {
  const cle = JSON.stringify(liste.map(({ path, message }) => `${path}\0${message}`).toSorted())
  const listes = listesDe(moteur)
  const change = listes.get(dossier) !== cle
  listes.set(dossier, cle)
  return change && liste.length > 0
}

/** À prendre avant « Recharger », à appeler après : la même liste se redit, sauf si elle a changé, donc paru, entre-temps. */
export function aRedire(moteur: object, dossier: string) {
  const listes = listesDe(moteur)
  const avant = listes.get(dossier)
  return () => {
    if (listes.get(dossier) === avant) listes.delete(dossier)
  }
}

const FICHIER_DE_REGLAGES = /[\\/](kilo|opencode|config)\.jsonc?$/

/** Un fichier de réglages enregistré dans l'éditeur ; le moteur dira si c'est l'un des siens. */
export const auxReglagesEnregistres = (relire: () => void) =>
  vscode.workspace.onDidSaveTextDocument(({ uri }) => {
    if (FICHIER_DE_REGLAGES.test(uri.fsPath)) relire()
  })

/** Un seul avis pour toute la liste : le premier en clair, le premier fichier à ouvrir, le reste sur demande. */
export async function montrerAvertissements(liste: readonly Montre[], t: Traduire) {
  const [premier, ...reste] = liste
  if (!premier) return
  const suite = reste.length === 0 ? "" : ` ${t("kua.projet.autres", { nombre: reste.length })}`
  const cible = liste.find((un) => un.ouvrir)?.ouvrir
  const ouvrir = cible ? t("kua.reglages.ouvrir") : undefined
  const details = ouvrir && reste.length === 0 ? undefined : t("kua.projet.details")
  const boutons = [ouvrir, details].filter((bouton) => bouton !== undefined)
  const texte = t("kua.reglages.avis", { texte: premier.message + suite })
  const choix = await vscode.window.showWarningMessage(sansLien(texte), ...boutons) // ces textes citent le projet
  if (cible && choix === ouvrir) {
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(cible))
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

/** Le moteur a refusé d'écrire dans un fichier de réglages abîmé : sa réponse est dans `cause.body` de l'erreur du client. */
export function reglagesAbimes(erreur: unknown) {
  // as : l'erreur vient du client, chaque étage est facultatif
  const nom = (erreur as { cause?: { body?: { name?: unknown } } } | undefined)?.cause?.body?.name
  return nom === "ConfigJsonError" || nom === "ConfigInvalidError"
}
