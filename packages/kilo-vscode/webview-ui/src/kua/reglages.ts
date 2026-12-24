// kua_change: module propre à Kua (M4b-3, « les restes de Kilo »).
// Les onglets des Réglages que Kua n'a pas : « Fournisseurs » (un seul fournisseur, notre serveur : ni clé ni
// fournisseur à ajouter) et l'autocomplétion tant qu'elle est coupée (src/kua/autocompletion.ts). Ils restent dans le
// code de Kilo ; la page ne les montre pas, et toute demande de l'un d'eux (onglet mémorisé, `navigate`, commande,
// repli) passe par `ongletReglages`.
import { AUTOCOMPLETION } from "../../../src/kua/autocompletion"

const ONGLET_DE_REPLI = "models"
const RETIRES: ReadonlySet<string> = new Set(["providers", ...(AUTOCOMPLETION ? [] : ["autocomplete"])])

export const ongletRetire = (onglet: string) => RETIRES.has(onglet)

/** L'onglet à montrer pour l'onglet demandé. */
export const ongletReglages = (onglet: string) => (ongletRetire(onglet) ? ONGLET_DE_REPLI : onglet)
