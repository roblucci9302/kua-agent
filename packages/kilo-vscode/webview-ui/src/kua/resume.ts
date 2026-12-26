// kua_change: fichier propre à Kua : les titres du résumé d'une conversation, traduits à l'affichage.
export const traduireResume = (texte: string, _langue: string) => texte
export const partieAffichee = <P extends object>(_message: object, partie: P, _langue: () => string) => partie
