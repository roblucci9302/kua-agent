// Branche jetable, jamais réunie : retire chaque protection de la déconnexion (M6b), une à une, et exige qu'un essai tombe.
// Joué depuis la racine du dépôt : bun kua/retraits.ts <part> <parts>
import { readFileSync, writeFileSync } from "node:fs"

type Suite = { dossier: string; essais: string[] }
type Retrait = { nom: string; fichier: string; de: string; a: string; suite: Suite }
const EXT = "packages/kilo-vscode/"
const MOT = "packages/opencode/"
const kua = (...noms: string[]): Suite => ({ dossier: EXT, essais: noms.map((nom) => `./tests/unit/kua/${nom}.test.ts`) })
const RETRAIT = kua("compte-retrait")
const TOUT = kua("compte-retrait", "compte-connexion", "compte-refus", "serveur-absent", "acces")
const ECRAN = kua("ecran-connexion")
const MOTEUR: Suite = { dossier: MOT, essais: ["--timeout", "60000", "./test/kua/jeton.test.ts"] }
const REVEILS: Suite = { dossier: MOT, essais: ["--timeout", "60000", "./test/kilocode/wakeup/wakeup-resume.test.ts"] }
const COMPTE = EXT + "src/kua/compte.ts"
const COFFRE = EXT + "src/kua/compte-coffre.ts"
const ACCES = EXT + "src/kua/acces.ts"
const PANNEAU = EXT + "src/kua/compte-panneau.ts"
const FIL = EXT + "src/kua/connexion.ts"
const SERVICE = EXT + "src/services/cli-backend/connection-service.ts"
const ROUTE = MOT + "src/kua/jeton-route.ts"
const ARRET = MOT + "src/kua/arret.ts"
const r = (nom: string, fichier: string, de: string, a: string, suite = RETRAIT): Retrait => ({ nom, fichier, de, a, suite })

const RETRAITS: Retrait[] = [
  // Le compte
  r("jeton du moment seulement", COMPTE, "if (serveur === undefined || vise !== jeton) return", "if (serveur === undefined) return"),
  r("jeton retiré jamais repris", COMPTE, "retires.add(vise)", ""),
  r("session fermée chez nous", COMPTE, 'if (motif !== "fermee") void fermerSession(serveur, vise)', ""),
  r("déjà fermée, pas redemandée", COMPTE, 'if (motif !== "fermee") void fermerSession', "void fermerSession"),
  r("serveur jamais attendu", COMPTE, "void fermerSession(serveur, vise)", "await fermerSession(serveur, vise)"),
  r("jeton oublié de la fenêtre", COMPTE, "    jeton = undefined\n", ""),
  r("moteur prévenu", COMPTE, "    jeton = undefined\n    for (const prevenir of abonnes.jeton) prevenir()", "    jeton = undefined"),
  r("raison dite", COMPTE, 'raison: motif === "fermee" ? "fermee" : undefined', "raison: undefined"),
  r("raison seulement si fermée", COMPTE, 'raison: motif === "fermee" ? "fermee" : undefined', 'raison: "fermee"'),
  r("coffre vidé", COMPTE, 'await coffre.oublierAcces(vise, motif === "geste")', ""),
  r("vieux jeton du trousseau", COMPTE, 'motif === "geste")', "false)"),
  r("vieux jeton, sur un geste seulement", COMPTE, 'motif === "geste")', "true)"),
  r("liens en attente effacés", COMPTE, 'motif === "geste")\n    await oublierAttentes()', 'motif === "geste")'),
  r("autre fenêtre suivie", COMPTE, 'return jeton === undefined ? undefined : retirer(jeton, "ailleurs")', "return"),
  r("illisible n'est pas absent", COMPTE, 'if (lu === "illisible") return', 'if (lu === "illisible") return jeton === undefined ? undefined : retirer(jeton, "ailleurs")'),
  r("adresse e-mail gardée", COMPTE, "courriel: attente.adresse", "courriel: undefined"),
  r("session dite", COMPTE, "session: true, ", ""),
  // Le coffre
  r("secours, trousseau vide suivi", COFFRE, 'if (lu === "absent") return lu', ""),
  r("secours effacé", COFFRE, "if (surSecours) secours.delete(CLE_ACCES)", ""),
  r("jeton d'une autre fenêtre gardé", COFFRE, "if (!autre || (surSecours && partout))", "if (true)"),
  r("illisible effacé", COFFRE, 'if (lu === "absent") return\n', 'if (typeof lu === "string") return\n'),
  r("accès vide en repli", COFFRE, ".store(cle, VIDE)", ".get(cle)"),
  r("accès vide lu absent", COFFRE, 'if (valeur === null) return "absent"', ""),
  r("lecture refusée, sans contenu", COFFRE, "} catch {\n      console.warn(`[Kua] connexion : le trousseau ne rend pas « ${cle} ».`)", "} catch (erreur) {\n      console.warn(erreur)"),
  r("effacement refusé, sans contenu", COFFRE, "await secrets().delete(cle)\n    } catch {", "await secrets().delete(cle)\n    } catch (erreur) {\n      console.warn(erreur)"),
  // Notre serveur
  r("en-tête lu", EXT + "src/kua/reseau.ts", 'typeof erreur === "string" ? erreur : undefined', "undefined"),
  r("jeton joint à la fermeture", EXT + "src/kua/compte-serveur.ts", "{}, jeton)", "{})"),
  // L'accès du moteur
  r("401 seulement", ACCES, "reponse.statut === REFUSE && ", ""),
  r("notre en-tête seulement", ACCES, " && reponse.erreur === SESSION_FERMEE", ""),
  r("session fermée retirée", ACCES, "if (lecture.fermee) await compte.fermee(pris)", ""),
  r("une vérification à la fois", ACCES, "verification ??= lireAvec", "verification = lireAvec"),
  r("une demande au moteur à la fois", ACCES, "file = operation.catch(() => {})", ""),
  r("sort inconnu", ACCES, "demarrage.jetonRemis = INCERTAIN", ""),
  r("jeton déjà remis", ACCES, "while (demarrage.jetonRemis !== compte.jeton()) {", "for (let tour = 0; tour === 0 || demarrage.jetonRemis !== compte.jeton(); tour++) {", TOUT),
  r("jeton changé pendant l'envoi", ACCES, "if (compte.jeton() !== voulu) continue", ""),
  r("jeton oublié du moteur", ACCES, "if (voulu === undefined) await faireOublier(moteur)\n        else await", "if (voulu !== undefined) await"),
  r("remise bornée", ACCES, "demarrage.moteur && AbortSignal.timeout(DON_DELAI_MS)", "undefined"),
  r("retrait borné", ACCES, "AbortSignal.timeout(OUBLI_DELAI_MS)", "undefined"),
  r("second essai", ACCES, "const OUBLI_ESSAIS = 2", "const OUBLI_ESSAIS = 1"),
  r("oubli confirmé", ACCES, 'signal }).catch(() => undefined)\n    if (statut === 200) return', "signal }).catch(() => undefined)\n    if (statut !== undefined) return"),
  r("moteur abandonné", ACCES, "if (voulu === undefined) abandonner(demarrage)", ""),
  r("autre moteur épargné", ACCES, "if (courant !== demarrage) return // un autre", "// un autre"),
  r("plus de moteur courant", ACCES, "    courant = undefined\n", ""),
  r("arrêt retenu", ACCES, "    arrete = true\n", ""),
  r("arrêt demandé", ACCES, "if (demarrage.moteur) prise?.arreter()", ""),
  r("arrêt seulement en marche", ACCES, "if (demarrage.moteur) prise?.arreter()", "prise?.arreter()"),
  r("arrêt oublié au départ", ACCES, "    arrete = false\n", ""),
  r("liste d'un jeton parti", ACCES, "if (compte.jeton() !== pris) return // cette", "// cette"),
  r("retrait sans attendre la relecture", ACCES, "if (compte.jeton() === undefined && courant) await accorder(courant)", ""),
  r("relance au jeton suivant", ACCES, "if (compte.jeton() !== undefined && arrete) await prise?.relancer()", ""),
  r("relance seulement si arrêté", ACCES, "if (compte.jeton() !== undefined && arrete)", "if (compte.jeton() !== undefined)"),
  r("raison « connexion » gardée", ACCES, "if (compte.jeton() !== undefined && courant?.moteur", "if (courant?.moteur"),
  // Le fil et le service
  r("fil jamais cru", FIL, "void acces?.verifierSession()", 'void acces?.compte.fermee(acces.compte.jeton() ?? "")'),
  r("sorte d'erreur", FIL, 'error?.name === "APIError" && error.data.statusCode', "error && (error as any).data.statusCode"),
  r("401 du fil seulement", FIL, " && error.data.statusCode === REFUSE", ""),
  r("fil écouté", SERVICE, "this.onEvent((event) => suivreRefus(this.kuaAcces, event))", ""),
  r("processus arrêté", SERVICE, "    this.serverManager.dispose()\n    this.resetConnection()\n    this.setState", "    this.resetConnection()\n    this.setState"),
  r("flux fermé", SERVICE, "    this.resetConnection()\n    this.setState(\"disconnected\")", '    this.setState("disconnected")'),
  r("service dit arrêté", SERVICE, "    this.resetConnection()\n    this.setState(\"disconnected\")", "    this.resetConnection()"),
  r("second départ", SERVICE, "if (!this.kuaAcces?.moteurArrete()) throw error", "throw error"),
  r("prise donnée", EXT + "src/services/cli-backend/server-manager.ts", "process.env, prise)", "process.env)"),
  // Le panneau et l'écran
  r("geste du panneau", PANNEAU, 'if (geste === "deconnecter") void compte.deconnecter()', ""),
  r("page Compte abonnée", PANNEAU, 'if (geste === "compte") suivre()', 'if (geste === "compte") envoyerEtat()'),
  r("panneaux à part", PANNEAU, "if (panneau.ecran) suivre()", "if (true) suivre()", TOUT),
  r("raison à l'écran", EXT + "webview-ui/src/kua/connexion-etapes.tsx", "<Show when={props.etat.raison}>", "<Show when={undefined as typeof props.etat.raison}>", ECRAN),
  // Le moteur
  r("moteur : mot de passe absent", ROUTE, '.handle("oubli", () =>\n        Effect.gen(function* () {\n          if (!ServerAuth.required(acces)) return', '.handle("oubli", () =>\n        Effect.gen(function* () {\n          if (false) return', MOTEUR),
  r("moteur : mot de passe exigé", ROUTE, "    .middleware(Authorization),", "    ,", MOTEUR),
  r("moteur : jeton oublié", ROUTE, "          KuaJeton.oublier()\n", "", MOTEUR),
  r("moteur : sessions arrêtées", ROUTE, "          yield* arreterSessions\n", "", MOTEUR),
  r("moteur : sous-agents", ARRET, 'sessions.cancel(session, "tree")', 'sessions.cancel(session, "session")', MOTEUR),
  r("moteur : session en échec", ARRET, 'yield* sansEchec("le travail d\'une session", sessions.cancel(session, "tree"))', 'yield* sessions.cancel(session, "tree")', MOTEUR),
  r("moteur : projet en échec", ARRET, 'yield* sansEchec("le travail d\'un projet", arreterProjet.pipe(Effect.provideService(InstanceRef, projet)))', "yield* arreterProjet.pipe(Effect.provideService(InstanceRef, projet))", MOTEUR),
  r("moteur : chacun dans son projet", ARRET, "arreterProjet.pipe(Effect.provideService(InstanceRef, projet))", "arreterProjet", MOTEUR),
  r("moteur : réveil sans accès", MOT + "src/kilocode/wakeup/resume.ts", "if (KuaJeton.manque()) {", "if (false) {", MOTEUR),
  r("moteur : réveil de Kilo sans notre serveur", MOT + "src/kua/jeton.ts", "racine !== undefined && jeton === undefined", "jeton === undefined", REVEILS),
]

const [part, parts] = process.argv.slice(2).map(Number)
let sansEffet = 0
for (const [rang, { nom, fichier, de, a, suite }] of RETRAITS.entries()) {
  if (rang % parts! !== part) continue
  const source = readFileSync(fichier, "utf8")
  const fois = source.split(de).length - 1
  if (fois !== 1) {
    console.log(`RETRAIT ${nom} : INTROUVABLE (${fois} fois)`)
    sansEffet++
    continue
  }
  writeFileSync(fichier, source.replace(de, () => a))
  const { stdout, stderr } = Bun.spawnSync(["bun", "test", ...suite.essais], { cwd: suite.dossier, timeout: 300_000 })
  writeFileSync(fichier, source)
  const sortie = stdout.toString() + stderr.toString()
  const tombes = [...new Set([...sortie.matchAll(/^.*\(fail\) (.*?)(?: \[[\d.]+ms\])?$/gm)].map(([, essai]) => essai))]
  const joues = sortie.match(/Ran (\d+) tests/)?.[1]
  // Tout tombe : le fichier ne se charge plus, cela ne prouve rien.
  const prouve = tombes.length > 0 && joues !== undefined && tombes.length < Number(joues)
  if (!prouve) sansEffet++
  const resultat = prouve ? `${tombes.length} sur ${joues}` : `SANS PREUVE (${tombes.length} sur ${joues})`
  console.log(`RETRAIT ${nom} : ${resultat} | ${tombes[0]?.slice(0, 130) ?? sortie.slice(-400)}`)
}
process.exit(sansEffet > 0 ? 1 : 0)
