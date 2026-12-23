// Pilote de la séance observée (kua-observer-reseau.yml). Ne fait rien hors de cette séance :
// il n'agit que si KUA_OBSERVER_JOURNAL et KUA_OBSERVER_FICHIER sont posés, plus
// KUA_OBSERVER_ETAT_URL (mode « faux », par défaut) ou KUA_OBSERVER_MOTEUR_LOG (mode
// « anthropic », KUA_OBSERVER_MODE=anthropic).
//
// Voie : le chemin d'un utilisateur. Il ouvre un fichier du dossier, sélectionne son contenu et
// lance la commande « Explain » de l'agent (kilo-code.new.explainCode) : l'extension de l'agent
// ouvre son panneau, attend qu'il soit prêt et y envoie la question (triggerTask). Le panneau
// ignore la question tant qu'il n'est pas relié au moteur (PromptInput.tsx : isDisabled quand
// !server.isConnected()).
// - faux : on repose la question tant que le faux modèle n'a reçu aucune requête avec outils
//   (GET /etat), dans une limite fixe ; une question perdue ne coûte rien.
// - anthropic (vrai modèle, payant) : UNE seule question. Le pilote ouvre d'abord le panneau
//   (kilo-code.SidebarProvider.focus, ce qui démarre le moteur), attend dans le journal du moteur
//   la connexion de l'extension (« global event connected », routes/instance/httpapi/handlers/
//   global.ts), laisse MARGE_CONNEXION_MS au panneau pour l'apprendre, puis pose la question.
"use strict"

const fs = require("fs")
const http = require("http")
const path = require("path")
const vscode = require("vscode")

// kilocode.kilo-code : l'agent d'avant M2.
const EXTENSIONS_AGENT = ["kua.agent", "kilocode.kilo-code"]
const COMMANDE = "kilo-code.new.explainCode"
const FOCUS_PANNEAU = "kilo-code.SidebarProvider.focus"
const ESSAIS_MAX = 8
const ATTENTE_APRES_ESSAI_MS = 25000
const DELAI_COMMANDE_MS = 60000
const ATTENTE_FIN_MS = 180000
const SONDAGE_MS = 2000
const ATTENTE_MOTEUR_MS = 180000
const MARGE_CONNEXION_MS = 10000
const CONNEXION_MOTEUR = "global event connected"

function trouverAgent() {
  return EXTENSIONS_AGENT.map((id) => vscode.extensions.getExtension(id)).find(Boolean)
}

function noter(journal, texte) {
  fs.appendFileSync(journal, `${new Date().toISOString()} ${texte}\n`)
}

function pause(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

function lireEtat(url) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: 5000 }, (res) => {
      let corps = ""
      res.on("data", (d) => (corps += d))
      res.on("end", () => {
        try {
          resolve(JSON.parse(corps))
        } catch {
          resolve(undefined)
        }
      })
    })
    req.on("timeout", () => req.destroy())
    req.on("error", () => resolve(undefined))
  })
}

function avecDelai(promesse, ms) {
  return Promise.race([promesse.then(() => "fini"), pause(ms).then(() => "delai depasse")])
}

async function attendre(url, condition, ms) {
  const fin = Date.now() + ms
  while (Date.now() < fin) {
    const etat = await lireEtat(url)
    if (etat && condition(etat)) return etat
    await pause(SONDAGE_MS)
  }
  return undefined
}

async function selectionner(fichier) {
  const doc = await vscode.workspace.openTextDocument(fichier)
  const editeur = await vscode.window.showTextDocument(doc, { preview: false })
  const derniere = doc.lineAt(doc.lineCount - 1).range.end
  editeur.selection = new vscode.Selection(new vscode.Position(0, 0), derniere)
}

async function piloter(journal, url, fichier) {
  noter(journal, "pilote actif")
  const agent = trouverAgent()
  if (!agent) {
    noter(journal, `ECHEC extension ${EXTENSIONS_AGENT.join(" ou ")} absente`)
    return
  }
  if (!agent.isActive) await agent.activate()
  noter(journal, `extension ${agent.id} ${agent.packageJSON.version} active`)

  let recue = false
  for (let essai = 1; essai <= ESSAIS_MAX && !recue; essai++) {
    await selectionner(fichier)
    noter(journal, `essai ${essai} : ${COMMANDE}`)
    const issue = await avecDelai(Promise.resolve(vscode.commands.executeCommand(COMMANDE)), DELAI_COMMANDE_MS)
    noter(journal, `essai ${essai} : commande ${issue}`)
    recue = Boolean(await attendre(url, (e) => e.requetes_outils > 0, ATTENTE_APRES_ESSAI_MS))
    noter(journal, `essai ${essai} : faux modele ${recue ? "appele avec outils" : "pas appele"}`)
  }
  if (!recue) {
    noter(journal, "ECHEC aucune question n'a atteint le faux modele")
    return
  }
  const etat = await attendre(url, (e) => e.fin, ATTENTE_FIN_MS)
  noter(journal, etat ? `termine : ${JSON.stringify(etat)}` : "ECHEC le faux modele n'a pas servi sa reponse finale")
}

// Le journal du moteur (dossier ${XDG_DATA_HOME}/kua/log) porte-t-il la connexion de l'extension ?
function moteurConnecte(dossier) {
  let noms
  try {
    noms = fs.readdirSync(dossier)
  } catch {
    return false
  }
  return noms.some((nom) => {
    try {
      return fs.readFileSync(path.join(dossier, nom), "utf8").includes(CONNEXION_MOTEUR)
    } catch {
      return false
    }
  })
}

async function piloterVraiModele(journal, dossierLog, fichier) {
  noter(journal, "pilote actif (vrai modele : une seule question)")
  const agent = trouverAgent()
  if (!agent) {
    noter(journal, `ECHEC extension ${EXTENSIONS_AGENT.join(" ou ")} absente`)
    return
  }
  if (!agent.isActive) await agent.activate()
  noter(journal, `extension ${agent.id} ${agent.packageJSON.version} active`)

  const ouverture = await avecDelai(Promise.resolve(vscode.commands.executeCommand(FOCUS_PANNEAU)), DELAI_COMMANDE_MS)
  noter(journal, `panneau : ${FOCUS_PANNEAU} ${ouverture}`)
  const fin = Date.now() + ATTENTE_MOTEUR_MS
  while (!moteurConnecte(dossierLog) && Date.now() < fin) await pause(SONDAGE_MS)
  if (!moteurConnecte(dossierLog)) {
    noter(journal, `ECHEC le moteur n'a pas annonce « ${CONNEXION_MOTEUR} » en ${ATTENTE_MOTEUR_MS} ms : aucune question posee`)
    return
  }
  noter(journal, `moteur connecte ; question dans ${MARGE_CONNEXION_MS} ms`)
  await pause(MARGE_CONNEXION_MS)
  await selectionner(fichier)
  const issue = await avecDelai(Promise.resolve(vscode.commands.executeCommand(COMMANDE)), DELAI_COMMANDE_MS)
  noter(journal, `question unique : ${COMMANDE} ${issue}`)
}

function activate() {
  const journal = process.env.KUA_OBSERVER_JOURNAL
  const fichier = process.env.KUA_OBSERVER_FICHIER
  if (!journal || !fichier) return
  const echec = (e) => noter(journal, `ECHEC ${e && e.stack ? e.stack : e}`)
  if (process.env.KUA_OBSERVER_MODE === "anthropic") {
    const dossierLog = process.env.KUA_OBSERVER_MOTEUR_LOG
    if (!dossierLog) return noter(journal, "ECHEC KUA_OBSERVER_MOTEUR_LOG absent en mode anthropic")
    piloterVraiModele(journal, dossierLog, fichier).catch(echec)
    return
  }
  const url = process.env.KUA_OBSERVER_ETAT_URL
  if (!url) return
  piloter(journal, url, fichier).catch(echec)
}

function deactivate() {}

module.exports = { activate, deactivate }
