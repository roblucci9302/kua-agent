// kua_change: fichier propre à Kua (mesure de la complétion). Règles de sécurité de kua-completion.yml, lu comme un texte : la clé dans
// une seule étape, rien de payé avant la partie gratuite ni avant la preuve, rien de déposé sans recherche de la clé, et le code d'une IA
// jugé sur une machine sans secret. Chaque règle est aussi essayée sur un texte fautif.
// Usage : node --test ./essais/workflow.test.mjs, depuis kua/completion.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { DONNEES } from "../../vrai-modele/lancement.mjs"
import { FORMES } from "../fausse-ia.mjs"
import { TAILLES } from "../fenetre/jeu.mjs"
import { IMITEES } from "../verifier-faux.mjs"

const lire = (chemin) => readFileSync(new URL(`../../../${chemin}`, import.meta.url), "utf8")
const TEXTE = lire(".github/workflows/kua-completion.yml")
const DUEL = lire(".github/workflows/kua-banc-public.yml")

const deFournisseur = (fournisseur) => IMITEES.filter((nom) => DONNEES.choix[nom]?.fournisseur === fournisseur)
/** Chaque clé seulement pour les modèles de son fournisseur. */
const LIGNE_CLE = `          CLE: \${{ inputs.modele == '${deFournisseur("anthropic").join()}' && secrets.ANTHROPIC_API_KEY || contains(fromJSON('${JSON.stringify(deFournisseur("openrouter"))}'), inputs.modele) && secrets.OPENROUTER_API_KEY || '' }}\n`
const GESTES = ["preparer", "temoin", "passerelle", "controler", "demander", "publier"]
const VERIFIE = "Compte rendu verifie"
const FENETRES = "Fenetres : la taille demandee est celle qui arrive"
/** Les tailles de texte autour du curseur ; « cinquante » : les cinquante trous. */
const LES_TAILLES = Object.keys(TAILLES)
const TAILLES_ECRITES = `[cinquante, ${LES_TAILLES.map((taille) => `"${taille}"`).join(", ")}]`
const FORMES_ECRITES = `[${FORMES.join(", ")}]`
const AUTRES_IA = IMITEES.slice(1).map((nom) => `          - { imite: ${nom}, taille: cinquante, forme: actuelle }\n`).join("")

const sansCommentaires = (texte) => texte.split("\n").filter((ligne) => !/^\s*(#|$)/.test(ligne)).join("\n")
const travauxDe = (net) => Object.fromEntries(net.split(/^jobs:\n/m)[1].split(/^ {2}(?=[a-z-]+:$)/m).filter(Boolean).map((texte) => [/^[a-z-]+/.exec(texte)[0], texte]))
const etapesDe = (travail = "") => travail.split(/^ {6}- /m).slice(1)
const nomDe = (etape) => /^(?: {8})?name: "?(.*?)"?$/m.exec(etape)?.[1] ?? ""
const runDe = (etape) => /^( *)run:.*(?:\n\1 +.*)*/m.exec(etape)?.[0] ?? ""

function manquements(texte) {
  const refus = []
  const exiger = (condition, regle) => {
    if (!condition) refus.push(regle)
  }
  const net = `${sansCommentaires(texte)}\n`
  const travaux = travauxDe(net)
  const { faux = "", demander = "", juger = "" } = travaux
  const jugerFaux = travaux["juger-faux"] ?? ""
  const jugerFenetre = travaux["juger-fenetre"] ?? ""
  const etapes = Object.values(travaux).flatMap(etapesDe)

  // Ce que tient tout workflow de Kua qui reçoit une clé (kua/vrai-modele/essais/workflow.test.mjs).
  const declencheurs = /^on:\n((?: {2}.*\n)+)/m.exec(net)?.[1].split("\n").filter((ligne) => /^ {2}\S/.test(ligne)) ?? []
  exiger(declencheurs.join() === "  workflow_dispatch:", "lancement à la main seulement")
  exiger(/^permissions:\n {2}contents: read\n {2}actions: read\n(?! )/m.test(net) && (net.match(/permissions:/g) ?? []).length === 1, "droits en lecture")
  exiger(/^defaults:\n {2}run:\n {4}shell: bash$/m.test(net), "un code de sortie ne se perd pas dans un tuyau")
  exiger([...net.matchAll(/uses: (.*)/g)].every(([, action]) => action === "./.github/actions/setup-bun" || /^[\w./-]+@[0-9a-f]{40} # v\d/.test(action)), "actions épinglées")
  const copies = etapes.filter((etape) => /actions\/checkout@/.test(etape))
  exiger(copies.length === Object.keys(travaux).filter((nom) => nom !== "sans-duel").length && copies.every((etape) => /persist-credentials: false/.test(etape)), "checkout sans jeton")
  exiger(etapes.every((etape) => !runDe(etape).includes("${{")), "aucune expression dans un run")
  exiger(!/continue-on-error|(always|failure|cancelled|success)\(/.test(net), "aucun échec avalé")
  exiger(/^ {8}default: faux$/m.test(net), "le faux par défaut")
  exiger(net.includes(`        options: [faux, ${IMITEES.join(", ")}]\n`) && net.includes("        imite: [haiku]\n") && net.includes(`        include:\n${AUTRES_IA}    runs-on:`), "une liste fermée, et chaque IA d'abord imitée")
  exiger(net.includes(`        default: cinquante\n        type: choice\n        options: ${TAILLES_ECRITES}\n`), "une taille par lancement, dans une liste fermée")
  exiger(net.includes(`        taille: ${TAILLES_ECRITES}\n        forme: `), "les trois tailles d'abord imitées")
  exiger(net.includes(`        default: actuelle\n        type: choice\n        options: ${FORMES_ECRITES}\n`), "une forme par lancement, dans une liste fermée")
  exiger(net.includes(`        forme: ${FORMES_ECRITES}\n        include:\n`), "les trois formes d'abord imitées, à chaque taille")
  const refusIa = etapesDe(travaux.traduire).find((etape) => nomDe(etape) === "Fenetres : haiku seulement") ?? ""
  exiger(/\[\[ "\$\{TAILLE\}" == cinquante \|\| "\$\{MODELE\}" == faux \|\| "\$\{MODELE\}" == haiku \]\] \|\| \{ echo "::error::.*"; exit 1; \}/.test(runDe(refusIa)) && !/^ {8}if:/m.test(refusIa), "haiku seul pour les fenêtres")
  exiger(/\[\[ "\$\{FORME\}" == actuelle \|\| "\$\{MODELE\}" == faux \|\| "\$\{MODELE\}" == haiku \]\] \|\| \{ echo "::error::.*"; exit 1; \}/.test(runDe(refusIa)), "haiku seul pour les formes")
  exiger(/^concurrency:\n {2}group: kua-completion\n {2}cancel-in-progress: false$/m.test(net), "un seul lancement à la fois")

  const avecSecret = etapes.filter((etape) => /secrets/.test(etape))
  const payante = etapesDe(demander).find((etape) => nomDe(etape) === "Lancer la passerelle") ?? ""
  exiger((net.match(/secrets/g) ?? []).length === 2 && avecSecret.length === 1 && payante.includes(LIGNE_CLE), "la clé dans la seule étape de la passerelle")
  exiger(/^ {10}set \+x\n {10}printf '%s' "\$\{CLE\}" \| env -u CLE sudo bash "\$\{MACHINE\}" passerelle vrai "\$\{MODELE\}"$/m.test(runDe(payante)) && runDe(payante).trim().split("\n").length === 3, "la clé par l'entrée standard seulement")

  exiger(/^ {4}needs: \[traduire, juger-faux, sans-duel\]\n {4}if: \$\{\{ inputs\.modele != 'faux' && github\.run_attempt == 1 \}\}$/m.test(demander), "rien de payé avant la partie gratuite, ni par une relance")
  exiger(/^ {4}concurrency:\n {6}group: kua-banc-public-duel\n {6}cancel-in-progress: false$/m.test(demander), "jamais en même temps que le duel")

  // Les deux chemins font les mêmes gestes, dans l'ordre, et aucun ne se saute : le payé ne diffère que par la clé.
  for (const travail of [faux, demander]) {
    const siennes = etapesDe(travail)
    const gestes = siennes.flatMap((etape) => [...runDe(etape).matchAll(/(?:machine\.sh|\$\{MACHINE\}") ([a-z]+)/g)].map(([, geste]) => geste))
    exiger(gestes.join() === GESTES.join() && !/^ {8}if:/m.test(siennes.join("\n")), "séparer, prouver, demander, chercher la clé, dans cet ordre")
    exiger(/^ {10}path: \/var\/lib\/kua-completion\/depot\/reponses\.json$/m.test(siennes.at(-1)) && siennes.filter((etape) => /upload-artifact/.test(etape)).length === 1, "seul ce qui a été fouillé est déposé")
    exiger(/^ {10}sparse-checkout: kua$/m.test(travail) && !/\b(npm|npx|bun|bunx)\b/.test(travail), "aucun paquet installé là où passe la clé")
    const poser = siennes.find((etape) => nomDe(etape) === "Demander les trous") ?? ""
    const source = travail === faux ? "matrix" : "inputs"
    exiger(poser.includes(`          TAILLE: \${{ ${source}.taille }}\n          FORME: \${{ ${source}.forme }}\n`) && runDe(poser).endsWith(' "${TAILLE}" "${FORME}"'), "la forme demandée est celle que le moteur reçoit")
  }

  exiger(/^ {4}needs: faux$/m.test(jugerFaux) && [juger, jugerFenetre].every((travail) => /^ {4}needs: demander$/m.test(travail)), "le jugement sur une autre machine, après")
  exiger([jugerFaux, juger].every((travail) => /run: sudo bash kua\/completion\/juger\.sh /.test(travail)) && !/juger\.(sh|mjs)/.test(faux + demander), "le code d'une IA jugé là seulement, et à part")
  // Avant le contrôle des cinquante trous, dans le travail dont le payé attend le succès.
  const fenetres = etapesDe(jugerFaux).findIndex((etape) => nomDe(etape) === FENETRES)
  exiger(fenetres > 0 && LES_TAILLES.every((taille) => runDe(etapesDe(jugerFaux)[fenetres]).includes(taille)) && /fenetre\/verifier-faux\.mjs/.test(runDe(etapesDe(jugerFaux)[fenetres])) && !/^ {8}if:/m.test(etapesDe(jugerFaux)[fenetres]), "les trois tailles prouvées avant toute dépense")
  const prises = runDe(etapesDe(jugerFaux).find((etape) => nomDe(etape) === "Prendre les reponses de la fausse IA"))
  const [toutes, saufActuelle] = [FORMES, FORMES.slice(1)].map((formes) => `for FORME in ${formes.join(" ")}; do\n`)
  exiger(runDe(etapesDe(jugerFaux)[fenetres]).includes(toutes) && prises.includes(toutes) && prises.includes(saufActuelle), "les trois formes prouvées avant toute dépense")
  exiger(/^ {4}needs: demander\n {4}if: \$\{\{ inputs\.taille == 'cinquante' \}\}$/m.test(juger) && /^ {4}needs: demander\n {4}if: \$\{\{ inputs\.taille != 'cinquante' \}\}$/m.test(jugerFenetre), "chaque jeu à son juge")
  exiger(/fenetre\/juger\.mjs/.test(jugerFenetre) && !/juger\.sh|setup-bun|completion\/juger\.mjs|sudo/.test(jugerFenetre), "les fenêtres jugées sans rien exécuter")
  exiger(etapes.filter((etape) => nomDe(etape) === VERIFIE).length === 1 && nomDe(etapesDe(jugerFaux).at(-1)) === VERIFIE && /verifier-faux\.mjs/.test(etapesDe(jugerFaux).at(-1)), "l'étape lue par la fiche, une fois, sous son nom exact")
  exiger(!/\(pass\)/.test(net), "la ligne lue par la fiche ne vient que du contrôle")
  return refus
}

test("kua-completion.yml tient toutes les règles", () => assert.deepEqual(manquements(TEXTE), []))

for (const [regle, de, vers] of [
  ["lancement à la main seulement", "\non:\n", "\non:\n  push:\n"],
  ["droits en lecture", "contents: read", "contents: write"],
  ["droits en lecture", "    needs: demander\n", "    needs: demander\n    permissions:\n      contents: write\n"],
  ["un code de sortie ne se perd pas dans un tuyau", "    shell: bash\n", "    shell: sh\n"],
  ["actions épinglées", /actions\/checkout@[0-9a-f]{40}/, "actions/checkout@v6"],
  ["checkout sans jeton", "persist-credentials: false", "persist-credentials: true"],
  ["aucune expression dans un run", 'passerelle faux "${IMITE}"', "passerelle faux ${{ matrix.imite }}"],
  ["aucun échec avalé", `      - name: ${VERIFIE}\n`, `      - name: ${VERIFIE}\n        continue-on-error: true\n`],
  ["aucun échec avalé", "    if: ${{ inputs.modele != 'faux'", "    if: ${{ always() && inputs.modele != 'faux'"],
  ["le faux par défaut", "default: faux", "default: haiku"],
  ["une liste fermée, et chaque IA d'abord imitée", "          - { imite: codestral, taille: cinquante, forme: actuelle }\n", ""],
  ["une taille par lancement, dans une liste fermée", '        options: [cinquante, "6000+2000", "3000+1000", "1500+500"]', '        options: [cinquante, "6000+2000", "3000+1000"]'],
  ["les trois tailles d'abord imitées", '        taille: [cinquante, "6000+2000", "3000+1000", "1500+500"]', '        taille: [cinquante, "6000+2000", "3000+1000"]'],
  ["une forme par lancement, dans une liste fermée", "        default: actuelle\n        type: choice\n", "        default: actuelle\n        type: string\n"],
  ["les trois formes d'abord imitées, à chaque taille", "        forme: [actuelle, rappel, retournee]", "        forme: [actuelle, rappel]"],
  ["haiku seul pour les formes", '"${FORME}" == actuelle ||', '"${FORME}" != retournee ||'],
  ["la forme demandée est celle que le moteur reçoit", '"${TAILLE}" "${FORME}"', '"${TAILLE}" actuelle'],
  ["la forme demandée est celle que le moteur reçoit", "FORME: ${{ matrix.forme }}\n        run: sudo bash \"${MACHINE}\" demander", "FORME: actuelle\n        run: sudo bash \"${MACHINE}\" demander"],
  ["les trois formes prouvées avant toute dépense", "for FORME in actuelle rappel retournee; do", "for FORME in actuelle rappel; do"],
  ["les trois formes prouvées avant toute dépense", "for FORME in rappel retournee; do", "for FORME in rappel; do"],
  ["haiku seul pour les fenêtres", '"${TAILLE}" == cinquante || "${MODELE}" == faux || "${MODELE}" == haiku ]]', '"${TAILLE}" == cinquante || "${MODELE}" == faux || "${MODELE}" != codestral ]]'],
  ["les trois tailles prouvées avant toute dépense", "fenetre/verifier-faux.mjs", "fenetre/comparer.mjs"],
  ["les trois tailles prouvées avant toute dépense", `      - name: "${FENETRES}"\n`, `      - name: "${FENETRES}"\n        if: \${{ inputs.taille != 'cinquante' }}\n`],
  ["chaque jeu à son juge", "    if: ${{ inputs.taille != 'cinquante' }}\n", ""],
  ["les fenêtres jugées sans rien exécuter", "node kua/completion/fenetre/juger.mjs", "sudo bash kua/completion/juger.sh"],
  ["un seul lancement à la fois", "  group: kua-completion\n", "  group: kua-completion-${{ github.run_id }}\n"],
  ["la clé dans la seule étape de la passerelle", "secrets.OPENROUTER_API_KEY", "secrets.ANTHROPIC_API_KEY"],
  ["la clé dans la seule étape de la passerelle", "          IMITE: ${{ matrix.imite }}\n", "          IMITE: ${{ matrix.imite }}\n          CLE: ${{ secrets.OPENROUTER_API_KEY }}\n"],
  ["la clé par l'entrée standard seulement", "| env -u CLE sudo", "| sudo"],
  ["la clé par l'entrée standard seulement", "          set +x\n", ""],
  ["la clé par l'entrée standard seulement", "          set +x\n", '          set +x\n          echo "${CLE}"\n'],
  ["rien de payé avant la partie gratuite, ni par une relance", "needs: [traduire, juger-faux, sans-duel]", "needs: [traduire, faux, sans-duel]"],
  ["rien de payé avant la partie gratuite, ni par une relance", " && github.run_attempt == 1", ""],
  ["jamais en même temps que le duel", "group: kua-banc-public-duel", "group: kua-completion-paye"],
  ["séparer, prouver, demander, chercher la clé, dans cet ordre", '"${MACHINE}" controler', '"${MACHINE}" temoin'],
  ["séparer, prouver, demander, chercher la clé, dans cet ordre", '      - name: "Cle : hors de portee du moteur et du coureur"\n', '      - name: "Cle : hors de portee du moteur et du coureur"\n        if: ${{ inputs.modele == \'luna\' }}\n'],
  ["seul ce qui a été fouillé est déposé", "/depot/reponses.json", "/passerelle.jsonl"],
  ["aucun paquet installé là où passe la clé", "          sparse-checkout: kua\n", ""],
  ["le jugement sur une autre machine, après", "    needs: demander\n", "    needs: juger-faux\n"],
  ["le code d'une IA jugé là seulement, et à part", "sudo bash kua/completion/juger.sh", "bash kua/completion/juger.sh"],
  ["l'étape lue par la fiche, une fois, sous son nom exact", `name: ${VERIFIE}`, "name: Compte rendu"],
  ["la ligne lue par la fiche ne vient que du contrôle", "          set +x\n", '          set +x\n          echo "(pass)"\n'],
])
  test(`règle « ${regle} » : un workflow fautif est refusé`, () => {
    // La dernière occurrence d'un texte commun est celle du travail payé, ou de son jugement.
    const place = typeof de === "string" ? TEXTE.lastIndexOf(de) : TEXTE.search(de)
    assert.ok(place >= 0, "altération sans effet")
    const fautif = typeof de === "string" ? TEXTE.slice(0, place) + vers + TEXTE.slice(place + de.length) : TEXTE.replace(de, vers)
    assert.ok(manquements(fautif).includes(regle), manquements(fautif).join(", "))
  })

test("un duel en cours ou en attente : rien de payé ne part, car GitHub annulerait celui qui attend", () => {
  assert.match(TEXTE, /^ {2}sans-duel:\n {4}needs: juger-faux\n {4}if: \$\{\{ inputs\.modele != 'faux' && github\.run_attempt == 1 \}\}$/m)
  assert.match(TEXTE, /gh run list .*--workflow kua-banc-public\.yml .*select\(\.status != "completed"\)/)
  assert.match(TEXTE, /^ {2}demander:\n {4}needs: \[traduire, juger-faux, sans-duel\]$/m)
})

test("le duel attend dans le même groupe que le travail payé", () => {
  assert.match(DUEL, /^ {2}group: kua-banc-public-\$\{\{ inputs\.mode == 'duel' && 'duel' \|\| github\.run_id \}\}$/m)
})

test("0,10 $ au plus, la réserve gardée sur la clé, et aucune demande sans la preuve", () => {
  const machine = lire("kua/completion/machine.sh")
  assert.match(machine, /^PLAFOND=0\.10$/m)
  assert.match(machine, /^PLANCHER=2\.82$/m)
  for (const reglage of ["KUA_PLAFOND_JOUR_DOLLARS=${PLAFOND}", "KUA_PLAFOND_COMPTE_DOLLARS=${PLAFOND}", "KUA_BANC_PLANCHER_DOLLARS=${PLANCHER}"]) assert.ok(machine.includes(`"${reglage}"`), reglage)
  const demander = /^demander\(\) \{\n[^]*?^\}/m.exec(machine)[0]
  assert.ok(demander.indexOf('[[ -e "${PRIVE}/controle-bon" ]] || echec') > 0 && demander.indexOf("controle-bon") < demander.indexOf("demander.mjs"))
})

test("fenêtres : la machine n'accepte que les tailles du jeu, et haiku seul", () => {
  const machine = lire("kua/completion/machine.sh")
  const controle = /^verifier_taille\(\) \{[^]*?^\}/m.exec(machine)?.[0] ?? ""
  assert.ok(controle.includes(`    ${LES_TAILLES.join(" | ")}) [[ "$2" == haiku ]] || echec `), "liste des tailles")
  assert.match(controle, /^ {4}cinquante\) ;;$/m)
  assert.match(controle, /^ {4}\*\) echec /m)
  for (const geste of ["passerelle", "demander"]) assert.match(new RegExp(`^${geste}\\(\\) \\{\\n[^]*?^\\}`, "m").exec(machine)[0], /verifier_taille /, geste)
  // Le genre vient de la passerelle lancée, pas de l'étape : un compte rendu du faux ne passe pas pour une mesure.
  assert.match(machine, /printf '%s' "\$\{genre\}" > "\$\{PRIVE\}\/genre"/)
})

test("formes : la machine n'accepte que celles de la mesure, haiku seul hors de l'actuelle, et ne les donne pas à la passerelle", () => {
  const machine = lire("kua/completion/machine.sh")
  const corps = (geste) => new RegExp(`^${geste}\\(\\) \\{[^]*?^\\}`, "m").exec(machine)?.[0] ?? ""
  const controle = corps("verifier_forme")
  assert.match(controle, /^ {4}actuelle\) ;;$/m)
  assert.ok(controle.includes(`    ${FORMES.slice(1).join(" | ")}) [[ "$2" == haiku ]] || echec `), "liste des formes")
  assert.match(controle, /^ {4}\*\) echec /m)
  for (const geste of ["passerelle", "demander"]) assert.match(corps(geste), /verifier_forme "\$\{forme_demandee\}" "\$\{modele\}"/, geste)
  assert.match(corps("demander"), /demander\.mjs" .* "\$\{genre\}" "\$\{forme_demandee\}" \)/)
  // La forme va au moteur par le coureur : ni les réglages de la passerelle, ni l'environnement du coureur ne la portent.
  assert.doesNotMatch(machine, /KUA_COMPLETION_FORME/)
  assert.equal(lire("kua/completion/demander.mjs").match(/KUA_COMPLETION_FORME/g)?.length, 1)
})
