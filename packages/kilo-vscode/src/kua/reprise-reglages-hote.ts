// kua_change: fichier propre à Kua (« reprendre mes réglages »). Ce que ce travail demande à l'éditeur : les listes, les
// extensions une par une après le clic, le compte rendu et « Annuler la reprise ». Textes : `kua.reprise.*` de
// textes-hote.ts. La logique : ./reprise-reglages/.
import * as os from "node:os"
import * as path from "node:path"
import * as vscode from "vscode"
import { reel } from "@opencode-ai/core/kua/racine"
import { t } from "../services/i18n"
import { annuler, ecrire, type Ecrit } from "./reprise-reglages/ecriture"
import { reunirThemes, themesDe } from "./reprise-reglages/extensions"
import { lireSource, preparer } from "./reprise-reglages/reprise"
import { dossierKua, sourcesPresentes, type Source } from "./reprise-reglages/sources"
import type { Changement, Extension, Inventaire, Laisse, Partie, Themes } from "./reprise-reglages/types"

export interface Cadre {
  maison: string
  systeme: NodeJS.Platform
  kua: string
}

const PARTIES: Partie[] = ["reglages", "raccourcis", "extraits", "extensions"]
type Comptes = Record<Partie, number>

const themesEditeur = () => reunirThemes(vscode.extensions.all.map((e) => themesDe(e.packageJSON?.contributes)))

const dejaLa = ({ id }: Extension) => vscode.extensions.getExtension(id) !== undefined

async function choisirSource(sources: Source[]) {
  const choix = await vscode.window.showQuickPick(
    sources.map((source) => ({ label: source.nom, source })),
    { title: t("kua.reprise.titre"), placeHolder: t("kua.reprise.source"), ignoreFocusOut: true },
  )
  return choix?.source
}

/** Les parties choisies, tout coché au départ ; `undefined` : la liste a été fermée. */
async function choisirParties(comptes: Comptes) {
  const items = PARTIES.filter((partie) => comptes[partie] > 0).map((partie) => ({
    label: t(`kua.reprise.partie.${partie}`, { nombre: comptes[partie] }),
    partie,
    picked: true,
  }))
  const choix = await vscode.window.showQuickPick(items, {
    title: t("kua.reprise.titre"),
    placeHolder: t("kua.reprise.quoi"),
    canPickMany: true,
    ignoreFocusOut: true,
  })
  return choix && new Set(choix.map((item) => item.partie))
}

function compter(fichiers: Array<Pick<Changement, "partie" | "ajoutes">>, extensions: number): Comptes {
  const somme = (partie: Partie) => fichiers.filter((f) => f.partie === partie).reduce((n, f) => n + f.ajoutes, 0)
  return { reglages: somme("reglages"), raccourcis: somme("raccourcis"), extraits: somme("extraits"), extensions }
}

/** Une par une. Une extension refusée est notée et le reste continue ; « Annuler » arrête les suivantes. */
function installer(extensions: Extension[], laisses: Laisse[]) {
  return vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: t("kua.reprise.installation"), cancellable: true },
    async (progres, jeton) => {
      const installees: Extension[] = []
      for (const extension of extensions) {
        const noter = (raison: Laisse["raison"]) => laisses.push({ partie: "extensions", nom: extension.id, raison })
        if (jeton.isCancellationRequested) {
          noter("arret")
          continue
        }
        progres.report({ message: extension.id })
        try {
          await vscode.commands.executeCommand("workbench.extensions.installExtension", extension.id)
          installees.push(extension)
        } catch {
          noter("magasin")
        }
      }
      return installees
    },
  )
}

const nomReel = (chemin: string) => reel(chemin).normalize("NFC")

/** L'éditeur ouvre ses propres réglages sous le schéma `vscode-userdata`. */
const nonEnregistre = (chemin: string) =>
  vscode.workspace.textDocuments.some(
    (d) => d.isDirty && ["file", "vscode-userdata"].includes(d.uri.scheme) && nomReel(d.uri.fsPath) === nomReel(chemin),
  )

function ecrireTout(changements: Changement[], laisses: Laisse[]): Ecrit[] {
  const quand = new Date()
  return changements.flatMap((changement) => {
    const { partie, chemin } = changement
    const noter = (raison: Laisse["raison"]): Ecrit[] => {
      laisses.push({ partie, nom: path.basename(chemin), raison })
      return []
    }
    if (nonEnregistre(chemin)) return noter("ouvert")
    try {
      const ecrit = ecrire(changement, quand)
      return ecrit ? [ecrit] : noter("change")
    } catch {
      return noter("echec")
    }
  })
}

function detail(comptes: Comptes, laisses: Laisse[], ecrits: Ecrit[]) {
  const lignes = [
    ...PARTIES.map((partie) => t(`kua.reprise.partie.${partie}`, { nombre: comptes[partie] })),
    "",
    t("kua.reprise.laisses", { nombre: laisses.length }),
    ...laisses.map(
      (l) => `- ${t(`kua.reprise.nom.${l.partie}`)} ${l.nom} : ${t(`kua.reprise.raison.${l.raison}`)}`,
    ),
    "",
    ...ecrits.flatMap((e) => (e.copie ? [t("kua.reprise.copie", { copie: path.basename(e.copie) })] : [])),
  ]
  return lignes.join("\n")
}

/** Le compte rendu reste à portée tant qu'on lit le détail, pour pouvoir encore annuler. */
async function rendreCompte(comptes: Comptes, laisses: Laisse[], ecrits: Ecrit[]): Promise<void> {
  const voir = t("kua.reprise.detail")
  const defaire = t("kua.reprise.annuler")
  const boutons = ecrits.length ? [voir, defaire] : [voir]
  const message = t("kua.reprise.fait", { ...comptes, laisses: laisses.length })
  const clic = await vscode.window.showInformationMessage(message, ...boutons)
  if (clic === voir) {
    const document = await vscode.workspace.openTextDocument({ content: detail(comptes, laisses, ecrits) })
    await vscode.window.showTextDocument(document)
    return rendreCompte(comptes, laisses, ecrits)
  }
  if (clic !== defaire) return
  const { changes } = annuler(ecrits)
  if (!changes.length) return void vscode.window.showInformationMessage(t("kua.reprise.annulee"))
  const fichiers = changes.map((chemin) => path.basename(chemin)).join(", ")
  void vscode.window.showWarningMessage(t("kua.reprise.annuleeEnPartie", { fichiers }))
}

async function appliquer(source: Source, lu: Inventaire, choisies: Set<Partie>, comptes: Comptes, kua: string) {
  // Seul ce que l'utilisateur a décoché sort du compte rendu : une partie abîmée, jamais proposée, y reste.
  const decochees = new Set(PARTIES.filter((partie) => comptes[partie] > 0 && !choisies.has(partie)))
  const laisses: Laisse[] = []
  const voulues = choisies.has("extensions") ? lu.extensions : []
  const installees = await installer(
    voulues.filter((e) => !dejaLa(e)),
    laisses,
  )
  // Un thème n'est repris que si l'éditeur le fournit, ou une extension qui est bien là.
  const presentes = [...installees, ...voulues.filter(dejaLa)]
  const themes: Themes = reunirThemes([themesEditeur(), ...presentes.map((e) => e.themes)])
  // Relu après les installations, qui ont pu durer et toucher aux réglages.
  const frais = lireSource(source)
  const prepare = preparer(frais, kua, themes)
  const ecrits = ecrireTout(
    prepare.fichiers.filter((f) => choisies.has(f.partie)),
    laisses,
  )
  const tous = [...frais.laisses, ...prepare.laisses].filter((l) => !decochees.has(l.partie))
  await rendreCompte(compter(ecrits, installees.length), [...tous, ...laisses], ecrits)
}

export async function reprendre({ maison, systeme, kua }: Cadre): Promise<void> {
  const sources = sourcesPresentes(systeme, maison, kua)
  if (!sources.length) return void vscode.window.showInformationMessage(t("kua.reprise.aucune"))
  const source = await choisirSource(sources)
  if (!source) return
  const lu = lireSource(source)
  const themes = reunirThemes([themesEditeur(), ...lu.extensions.map((e) => e.themes)])
  const prepare = preparer(lu, kua, themes)
  const comptes = compter(prepare.fichiers, lu.extensions.filter((e) => !dejaLa(e)).length)
  if (PARTIES.every((partie) => !comptes[partie])) {
    return rendreCompte(comptes, [...lu.laisses, ...prepare.laisses], [])
  }
  const choisies = await choisirParties(comptes)
  if (!choisies?.size) return
  await appliquer(source, lu, choisies, comptes, kua)
}

export function enregistrerRepriseReglages(context: vscode.ExtensionContext): vscode.Disposable {
  let enCours = false
  return vscode.commands.registerCommand("kilo-code.new.reprendreReglages", async () => {
    // Un second lancement pendant le premier écrirait deux fois.
    if (enCours) return
    enCours = true
    try {
      const kua = dossierKua(context.globalStorageUri.fsPath)
      await reprendre({ maison: os.homedir(), systeme: process.platform, kua })
    } catch {
      // Le détail de l'erreur porte des chemins personnels : il n'est pas montré.
      void vscode.window.showErrorMessage(t("kua.reprise.echec"))
    } finally {
      enCours = false
    }
  })
}
