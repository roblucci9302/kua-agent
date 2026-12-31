// kua_change: fichier propre à Kua. Ce que l'utilisateur lit pendant la mise à jour d'une copie de travail.
import { getErrorMessage } from "../kilo-provider-utils"

export const titreMiseAJour = (base: string | undefined) => `Update from ${base}`

export const messageMiseAJour = (err: unknown) => getErrorMessage(err)
