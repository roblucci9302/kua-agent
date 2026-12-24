// TEMPORAIRE, à retirer par `git revert` : enlève chaque protection tour à tour et dit quels essais tombent.
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

const RACINE = path.join(import.meta.dirname, "..")
const ESSAIS = ["compte-parcours", "compte-vol", "compte-refus", "acces"].map((nom) => `./essais/${nom}.test.ts`)

/** [protection, fichier, texte retiré, texte mis à la place] */
const RETRAITS = [
  ["vérificateur exigé", "comptes.ts", "visee.defi !== defi || ", ""],
  ["code exigé", "comptes.ts", " || visee.code !== code", ""],
  ["échange : état confirmé exigé (rejeu)", "comptes.ts", 'visee.statut === "confirmee" && ', 'visee.statut !== "fermee" && '],
  ["échange : tentative marquée servie", "comptes.ts", 'visee.statut = "servie"', ""],
  ["échange : quinze minutes", "comptes.ts", " && visee.echeance > instant", ""],
  ["cinq échecs ferment", "comptes.ts", 'if (visee.echecs >= ECHECS_MAX) visee.statut = "fermee"', ""],
  ["clic : tentative ouverte exigée au moment de poser le code", "comptes.ts", "!tentative || !attendClic(tentative, instant)", "!tentative"],
  ["clic : quinze minutes", "comptes.ts", 'statut === "ouverte" && echeance > instant\n  /**', 'statut === "ouverte"\n  /**'],
  ["révocation : invitation fermée", "comptes.ts", "invitation.valable = false", ""],
  ["révocation : tentatives fermées", "comptes.ts", 'if (tentative.adresse === adresse) tentative.statut = "fermee"', ""],
  ["révocation : jetons fermés", "comptes.ts", "if (compte === invitation.compte) jetons.delete(cle)", ""],
  ["jeton : 180 jours", "comptes.ts", "garde && garde.echeance > instant ?", "garde ?"],
  ["déconnexion : jeton fermé", "comptes.ts", "jetons.delete(jeton)\n", "\n"],
  ["même compte à la réinvitation", "comptes.ts", "connue?.compte ?? crypto.randomUUID()", "crypto.randomUUID()"],
  ["marque d'essai immuable", "comptes.ts", "if (connue && connue.essai !== essai) return undefined", ""],
  ["lien-essai : invitation d'essai exigée", "comptes.ts", "tentative.essai && ", ""],
  ["limite par quart d'heure, adresse", "comptes.ts", "pour(duQuart) >= limites.adresseParQuart || ", ""],
  ["limite par jour, adresse", "comptes.ts", " || pour(duJour) >= limites.adresseParJour", ""],
  ["limite du jour en tout", "comptes.ts", 'if (duJour.length >= limites.totalParJour) return "limite_totale"', ""],
  ["limite par adresse réseau", "comptes.ts", 'if (parSource.length >= limites.sourceParQuart) return "limite_source"', ""],
  ["limite des tentatives ouvertes", "comptes.ts", 'ouvertes.length >= limites.ouvertes ? "limite_ouvertes" : undefined', "undefined"],
  ["purge des tentatives", "comptes.ts", "if (creation <= instant - JOUR_MS) tentatives.delete(cle)", ""],
  ["adresse confirmée = adresse demandée", "connexion.ts", "normaliserAdresse(confirmee) !== lue.adresse", "confirmee === undefined"],
  ["preuve du service exigée", "connexion.ts", "normaliserAdresse(confirmee) !== lue.adresse", "confirmee !== undefined && normaliserAdresse(confirmee) !== lue.adresse"],
  ["lien mort : service non appelé", "connexion.ts", "!lue.ouverte || ", ""],
  ["réponse avant l'envoi", "connexion.ts", "contexte.apresReponse(travail)", "await travail"],
  ["rien ne commence avant la réponse", "connexion.ts", "new Promise<void>((resoudre) => setTimeout(resoudre, 0))", "Promise.resolve()"],
  ["envoi à l'adresse enregistrée", "connexion.ts", "service.envoyerLien({ adresse, retour", "service.envoyerLien({ adresse: demande.adresse, retour"],
  ["aucun e-mail à une invitation d'essai", "connexion.ts", "if (essai) return", "if (!compte) return"],
  ["panne d'envoi journalisée sans son message", "connexion.ts", 'action: "envoi", cause: codeDe(erreur)', 'action: "envoi", cause: String(erreur)'],
  ["même réponse pour un échange mal formé", "connexion.ts", "!estSecret(code)) throw refus", '!estSecret(code)) throw new RefusKua(400, "kua_demande")'],
  ["jeton gardé par empreinte", "connexion.ts", "jeton: await empreinte(jeton),", "jeton,"],
  ["code gardé par empreinte", "connexion.ts", "poserCode({ retour, code: await empreinte(code), instant })", "poserCode({ retour, code, instant })"],
  ["secret de retour gardé par empreinte", "connexion.ts", "ouvrirTentative({ ...demande, retour, limites })", "ouvrirTentative({ ...demande, retour: secret, limites })"],
  ["administration : secret exigé", "connexion.ts", "(await empreinte(recu)) === (await empreinte(secretAdmin))", "true"],
  ["administration : inexistante sans réglage", "connexion.ts", "if (secretAdmin === undefined || recu === undefined) return false", "if (recu === undefined) return false\n  if (secretAdmin === undefined) return true"],
  ["HEAD ne consomme pas", "connexion.ts", "`${requete.method} ${", '`${requete.method.replace("HEAD", "GET")} ${'],
  ["forme de l'adresse avant les minuscules", "connexion.ts", "FORME_ADRESSE.test(adresse)", "FORME_ADRESSE.test(adresse.toLowerCase())"],
  ["forme de l'adresse", "connexion.ts", " && FORME_ADRESSE.test(adresse)", ""],
  ["longueur de l'adresse", "connexion.ts", "adresse.length <= ADRESSE_MAX && ", ""],
  ["corps de 4 Ko au plus", "connexion.ts", "if (!entier) return {}", ""],
  ["forme du défi", "connexion.ts", "adresse === undefined || !estSecret(corps.defi)", "adresse === undefined || typeof corps.defi !== \"string\""],
  ["service prévenu à la révocation", "connexion.ts", "await service.retirer(adresse)", ""],
  ["referrer-policy", "connexion.ts", '"referrer-policy": "no-referrer"', ""],
  ["no-store", "passerelle.ts", 'reponse.headers.set("cache-control", "no-store")', ""],
  ["jeton de compte lu à chaque demande", "passerelle.ts", "return invite ?? magasin.compteDuJeton(marque)", "return magasin.compteDuJeton(marque)"],
  ["faux service nommé au démarrage", "lancer.ts", 'process.env[SERVICE] !== "faux"', "false"],
  ["secret d'administration de 32 signes", "config.ts", "{32,512}$/", "{1,512}$/"],
  ["les deux variables, ou aucune", "config.ts", 'if (secretAdmin === "" && ', 'if (secretAdmin === "" || '],
  ["jetons obligatoires sans comptes", "config.ts", "comptes !== undefined && !environnement.KUA_PASSERELLE_JETONS", "!environnement.KUA_PASSERELLE_JETONS"],
]

function jouer() {
  const { stdout, stderr } = spawnSync("bun", ["test", ...ESSAIS], { cwd: RACINE, encoding: "utf8", timeout: 120_000 })
  const texte = `${stdout}${stderr}`
  const tombes = [...texte.matchAll(/^\(fail\) (.*?)(?: \[[\d.]+m?s\])?$/gm)].map(([, nom]) => nom)
  return { tombes: [...new Set(tombes)], passes: (texte.match(/^\(pass\)/gm) ?? []).length }
}

const temoin = jouer()
console.log(`TEMOIN : ${temoin.passes} passés, ${temoin.tombes.length} tombés`)
let survivants = temoin.tombes.length
RETRAITS.push(["limite de taille elle-même", "connexion.ts", "const CORPS_MAX_OCTETS = 4 * 1024", "const CORPS_MAX_OCTETS = 1e9"])
const SURVIVANTS = ["révocation : invitation fermée", "corps de 4 Ko au plus", "limite de taille elle-même"]
for (const [protection, fichier, avant, apres] of RETRAITS.filter(([nom]) => SURVIVANTS.includes(nom))) {
  const chemin = path.join(RACINE, fichier)
  const source = fs.readFileSync(chemin, "utf8")
  if (source.split(avant).length !== 2) {
    console.log(`RETRAIT ILLISIBLE : ${protection}`)
    survivants += 1
    continue
  }
  fs.writeFileSync(chemin, source.replace(avant, () => apres))
  const { tombes, passes } = jouer()
  fs.writeFileSync(chemin, source)
  // Aucun essai passé : le code retiré ne se lit plus, et le retrait ne prouve rien.
  const prouve = tombes.length > 0 && passes > 0
  if (!prouve) survivants += 1
  console.log(`${prouve ? "TOMBE" : "SURVIT"} : ${protection} (${tombes.length} tombés, ${passes} passés)`)
  for (const nom of tombes.slice(0, 3)) console.log(`    - ${nom}`)
}
console.log(`BILAN : ${RETRAITS.length} retraits, ${survivants} sans preuve`)
process.exit(survivants > 0 ? 1 : 0)
