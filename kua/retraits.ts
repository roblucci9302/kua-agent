// Branche jetable, jamais réunie : retire chaque protection de la connexion (M6a), une à une, et exige qu'un essai tombe.
// Joué depuis packages/kilo-vscode : bun ../../kua/retraits.ts <part> <parts>
import { readFileSync, writeFileSync } from "node:fs"

type Retrait = { nom: string; fichier: string; de: string; a: string; essais?: string }
const COMPTE = "compte-connexion compte-refus"
const ECRAN = "ecran-connexion"
const K = "src/kua/"
const V = "webview-ui/src/kua/"
const r = (nom: string, fichier: string, de: string, a: string, essais?: string): Retrait => ({ nom, fichier, de, a, essais })

const RETRAITS: Retrait[] = [
  r("certificat", K + "reseau.ts", "rejectUnauthorized: true,", "", "acces"),
  r("taille bornée", K + "reseau.ts", "taille > appel.maxOctets", "taille > Infinity"),
  r("statut autre que 200", K + "reseau.ts", "if (statut !== 200)", "if (statut === 204)"),
  r("délai", K + "reseau.ts", "setTimeout(() => finir(), appel.delaiMs)", "setTimeout(() => finir(), 60_000)", "acces"),
  r("attentes échues", K + "compte.ts", "attentes.filter(({ echeance }) => court(echeance))", "attentes"),
  r("envois échus", K + "compte.ts", "envois.filter(({ fin }) => court(fin))", "envois"),
  r("horloge reculée", K + "compte.ts", "fin > Date.now() && fin <= Date.now() + DUREE_LIEN_MS", "fin > Date.now()"),
  r("forme de l'adresse", K + "compte.ts", "&& FORME_ADRESSE.test(adresse)", ""),
  r("longueur de l'adresse", K + "compte.ts", "adresse.length <= ADRESSE_MAX && ", ""),
  r("majuscules", K + "compte.ts", "envoi.adresse === adresse.toLowerCase()", "envoi.adresse === adresse"),
  r("trois envois", K + "compte.ts", "adresse) !== undefined) {", "adresse) === -1) {"),
  r("attente d'un autre serveur", K + "compte.ts", "attente.serveur === serveur", "true"),
  r("jeton d'un autre serveur", K + "compte.ts", "acces.adresse === serveur && ", ""),
  r("coffre abîmé, jeton gardé", K + "compte.ts", "if (acces && acces.adresse === serveur && acces.jeton !== jeton) prendre(acces.jeton)", "if (!acces || acces.adresse === serveur) prendre(acces?.jeton as string)"),
  r("tentative inconnue", K + "compte.ts", "garde.tentative === tentative", "true"),
  r("un geste à la fois", K + "compte.ts", "if (occupe || etat", "if (etat"),
  r("trois attentes", K + "compte.ts", ".slice(-ATTENTES_MAX)", ""),
  r("refus efface l'attente", K + "compte.ts", "attente.tentative !== tentative)\n    await", "true)\n    await"),
  r("réussite efface les attentes", K + "compte.ts", "await coffre.rangerDemandes({ attentes: [], envois })", ""),
  r("code oublié avec l'étape", K + "compte.ts", 'if (etat.etape !== "lien") suivie = aRejouer = undefined', 'if (etat.etape !== "lien") suivie = undefined'),
  r("échéance vue au lien", K + "compte.ts", "if (!attente) return verifierSuivie()", "if (!attente) return"),
  r("échéance seule", K + "compte.ts", "suivie.echeance - Date.now())", "60_000)"),
  r("autres fenêtres, jeton", K + "compte.ts", "acces: () => void enFile(relireAcces)", "acces: () => {}"),
  r("autres fenêtres, refus", K + "compte.ts", "demandes: () => void enFile(verifierSuivie)", "demandes: () => {}"),
  r("échec inattendu, nom seul", K + "compte.ts", "erreur instanceof Error ? erreur.name : typeof erreur", "String(erreur)"),
  r("échec inattendu, file intacte", K + "compte.ts", "file = file.then(() => sansEchec(operation))", "file = file.then(operation)"),
  r("lien seulement à la réponse", K + "compte.ts", "montrer({ ...avant, occupe: true })", 'montrer({ ...avant, etape: "lien", occupe: true })'),
  r("vérificateur gardé", K + "compte-serveur.ts", "{ adresse, defi })", "{ adresse, defi, verificateur })"),
  r("401 est un refus", K + "compte-serveur.ts", 'if (reponse?.statut === REFUSE) return "refus"', ""),
  r("panne n'est pas un refus", K + "compte-serveur.ts", "reponse?.statut === REFUSE", "reponse?.statut !== 200"),
  r("forme de la tentative rendue", K + "compte-serveur.ts", "tentative: Secret", "tentative: z.any()"),
  r("forme du jeton rendu", K + "compte-serveur.ts", "jeton: Jeton", "jeton: z.any()"),
  r("trousseau en panne, sans contenu", K + "compte-coffre.ts", "gardé jusqu'à la fermeture de la fenêtre.`", "gardé.`, texte"),
  r("trousseau en panne, secours", K + "compte-coffre.ts", "secours.set(cle, texte)", ""),
  r("coffre contrôlé", K + "compte-coffre.ts", "forme.safeParse(JSON.parse(texte)).data", "JSON.parse(texte)"),
  r("jeton lié à son serveur", K + "compte.ts", "rangerAcces({ adresse: attente.serveur", 'rangerAcces({ adresse: ""'),
  r("route seule", K + "compte-lien.ts", "if (uri.path !== CHEMIN) return", ""),
  r("forme du code", K + "compte-lien.ts", 'Secret.safeParse(parametres.get("code"))', '{ success: parametres.has("code"), data: parametres.get("code") ?? undefined }'),
  r("erreur reconnue", K + "compte-lien.ts", 'if (!code.success && parametres.get("erreur") !== LIEN_EXPIRE) return', ""),
  r("premier plan mérité", K + "compte-lien.ts", "  await compte.recevoir(", "  montrer()\n  await compte.recevoir("),
  r("panneaux à part", K + "compte-panneau.ts", "if (!panneau.ecran)", "if (false)"),
  r("panne annoncée", K + "compte-panneau.ts", "void annoncerPanne(acces, panneau)", "undefined"),
  r("message du panneau contrôlé", K + "compte-panneau.ts", ' && typeof adresse === "string")', ")"),
  r("sans adresse, coffre intact", K + "compte.ts", "const pret = serveur === undefined ? Promise.resolve() : sansEchec(ouvrir)", "const pret = sansEchec(ouvrir)"),
  r("jeton du moment à la remise", K + "acces.ts", "const jeton = compte.jeton()\n", "const jeton = pris\n"),
  r("suite après la remise", K + "acces.ts", "if (compte.jeton() !== pris) void suivreJeton()", ""),
  r("moteur pourvu", K + "acces.ts", "if (demarrage.pleine) return remettreAuMoteur(demarrage, compte.jeton())", "if (demarrage.pleine) return"),
  r("relecture en cours attendue", K + "acces.ts", "await relecture //", "//"),
  r("connexion devient panne", K + "acces.ts", 'etat = { ...etat, kuaPanne: "acces" }', ""),
  r("raison « connexion »", K + "acces.ts", '{ panne: "connexion" }', '{ panne: "acces" }', `${COMPTE} serveur-absent`),
  r("jeton déjà remis", K + "acces.ts", " || demarrage.jetonRemis === jeton", ""),
  r("vues inertes", V + "connexion.tsx", 'toggleAttribute("inert", !libre())', 'toggleAttribute("inert", false)', ECRAN),
  r("inertes dès l'inconnu", V + "connexion.tsx", 'toggleAttribute("inert", !libre())', 'toggleAttribute("inert", !!enEtape(etat()))', ECRAN),
  r("fond neutre", V + "connexion.tsx", 'etat().etape === "inconnue"}>', "false}>", ECRAN),
  r("pas d'écran à l'inconnu", V + "connexion.tsx", 'etat.etape === "inconnue" || etat.etape === "connecte" ? undefined : etat', 'etat.etape === "connecte" ? undefined : (etat as EtapeConnexion)', ECRAN),
  r("clavier rendu au composeur", V + "connexion.tsx", "if (oui && document.hasFocus()) focusPrompt()", "void oui", ECRAN),
  r("clavier au titre", V + "connexion-etapes.tsx", "titre.focus()", "undefined", ECRAN),
  r("saisie jamais réécrite", V + "connexion-etapes.tsx", "value={saisie()}", "value={props.etat.adresse}", ECRAN),
  r("bouton occupé", V + "connexion-etapes.tsx", 'type="submit" disabled={props.etat.occupe}', 'type="submit"', ECRAN),
  r("renvoi bloqué", V + "connexion-etapes.tsx", "disabled={props.etat.occupe || minutes() > 0}", "disabled={props.etat.occupe}", ECRAN),
  r("renvoi rouvert seul", V + "connexion-etapes.tsx", "setInterval(() => setMaintenant(Date.now()), BATTEMENT_MS)", "setInterval(() => {}, BATTEMENT_MS)", ECRAN),
  r("carte cachée", V + "sans-modeles.tsx", "props.panne && !connexion() &&", "props.panne &&", ECRAN),
  r("carte du Gestionnaire", V + "sans-modeles.tsx", ' && !ecranAilleurs', "", ECRAN),
  r("écran posé", "webview-ui/src/App.tsx", "<ConnexionKua>", "<>", ECRAN),
  r("route de Kilo revenue", "src/extension.ts", "recevoirAdresse(uri,", 'uri.path === "/kilocode/switch" ? undefined : recevoirAdresse(uri,'),
]

const [part, parts] = process.argv.slice(2).map(Number)
let sansEffet = 0
for (const [rang, { nom, fichier, de, a, essais = COMPTE }] of RETRAITS.entries()) {
  if (rang % parts! !== part) continue
  if (!["certificat", "un geste à la fois", "coffre abîmé, jeton gardé"].includes(nom)) continue
  const source = readFileSync(fichier, "utf8")
  const fois = source.split(de).length - 1
  if (fois !== 1) {
    console.log(`RETRAIT ${nom} : INTROUVABLE (${fois} fois)`)
    sansEffet++
    continue
  }
  writeFileSync(fichier, source.replace(de, () => a))
  const { stdout, stderr } = Bun.spawnSync(["bun", "test", ...essais.split(" ").map((e) => `./tests/unit/kua/${e}.test.ts`)])
  writeFileSync(fichier, source)
  const sortie = stdout.toString() + stderr.toString()
  const tombes = [...new Set([...sortie.matchAll(/^.*\(fail\) (.*?)(?: \[[\d.]+ms\])?$/gm)].map(([, essai]) => essai))]
  const joues = sortie.match(/Ran (\d+) tests/)?.[1]
  if (tombes.length === 0 || !joues) sansEffet++
  console.log(`RETRAIT ${nom} : ${tombes.length === 0 ? "RIEN NE TOMBE" : `${tombes.length} sur ${joues}`} | ${tombes[0]?.slice(0, 110) ?? sortie.slice(-300)}`)
}
process.exit(sansEffet > 0 ? 1 : 0)
