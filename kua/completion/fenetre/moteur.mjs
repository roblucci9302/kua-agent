// kua_change: fichier propre à Kua (mesure de la complétion). Les vraies fonctions du moteur qui touchent au texte d'une complétion, sans
// construire le moteur ni installer un paquet : Node lit le TypeScript, il ne lui manque que la fin des noms. `yaml` ne sert qu'aux
// fichiers de secrets, que la frappe ne lit pas : appelé, il lève, et rien ne passe pour vérifié. Sert au tirage et aux essais.
import { registerHooks } from "node:module"

const MOTEUR = new URL("../../../packages/opencode/src/kua/", import.meta.url).href
const SANS_YAML = `const lever = () => { throw new Error("yaml n'est pas là") }
export { lever as isPair, lever as isScalar, lever as parseAllDocuments, lever as visit }`

const crochets = registerHooks({
  resolve(nom, contexte, suite) {
    if (!contexte.parentURL?.startsWith(MOTEUR)) return suite(nom, contexte)
    if (nom === "yaml") return { url: `data:text/javascript,${encodeURIComponent(SANS_YAML)}`, shortCircuit: true }
    return suite(nom.startsWith("./") ? `${nom}.ts` : nom, contexte)
  },
})
const [completion, cles, secrets] = await Promise.all(["completion", "completion-cles", "secrets"].map((nom) => import(`${MOTEUR}${nom}.ts`)))
crochets.deregister()

export const { DEBUT_MAX, FIN_MAX, nettoyer, preparer } = completion
export const { sansLesCles, zonesParLaForme } = cles
export const { estCheminDeSecrets } = secrets
