// Pilote de la séance observée (kua-observer-reseau.yml). Ne fait rien hors de cette séance :
// il n'agit que si KUA_OBSERVER_JOURNAL, KUA_OBSERVER_FICHIER et KUA_OBSERVER_ETAT_URL sont posés.
//
// Voie : le chemin d'un utilisateur. Il ouvre un fichier du dossier, sélectionne son contenu et
// lance la commande « Explain » de l'agent (kilo-code.new.explainCode) : l'extension de l'agent
// ouvre son panneau, attend qu'il soit prêt et y envoie la question (triggerTask). Le panneau
// ignore la question tant qu'il n'est pas relié au moteur (PromptInput.tsx : isDisabled quand
// !server.isConnected()).
// On repose donc la question tant que le faux modèle n'a reçu aucune requête avec outils (GET /etat),
// dans une limite fixe ; une question perdue ne coûte rien.
"use strict"

const fs = require("fs")
const http = require("http")
const vscode = require("vscode")

const EXTENSION_AGENT = "kua.agent"
const COMMANDE = "kilo-code.new.explainCode"
const ESSAIS_MAX = 8
const ATTENTE_APRES_ESSAI_MS = 25000
const DELAI_COMMANDE_MS = 60000
const ATTENTE_FIN_MS = 180000
const SONDAGE_MS = 2000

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
  const agent = vscode.extensions.getExtension(EXTENSION_AGENT)
  if (!agent) {
    noter(journal, `ECHEC extension ${EXTENSION_AGENT} absente`)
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

function activate() {
  const journal = process.env.KUA_OBSERVER_JOURNAL
  const fichier = process.env.KUA_OBSERVER_FICHIER
  if (!journal || !fichier) return
  const echec = (e) => noter(journal, `ECHEC ${e && e.stack ? e.stack : e}`)
  const url = process.env.KUA_OBSERVER_ETAT_URL
  if (!url) return
  piloter(journal, url, fichier).catch(echec)
}

function deactivate() {}

module.exports = { activate, deactivate }
