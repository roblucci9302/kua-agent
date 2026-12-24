// kua_change: module de Kua (M12a). Rouge d'abord : sans effet.
interface Ici {
  readonly plateforme: NodeJS.Platform
  readonly client: string
}

export const consignesDuShell = (description: string, _ici?: Ici) => description
export const consignesDeLArrierePlan = (description: string, _ici?: Ici) => description
