// Combien de jetons un texte peut coûter, au plus, sans le vocabulaire du fournisseur.
//
// Lettres : la moitié de leur nombre par mot, arrondie au-dessus. Chiffres, espaces, symboles et octets hors
// ASCII : un jeton chacun. Un octet hors ASCII ou un symbole ne peut pas coûter plus d'un jeton, et les
// chiffres en coûtent un chacun chez plusieurs fournisseurs. Pour les lettres, c'est une estimation haute et non
// une garantie : une longue suite tirée au hasard (base64, empreinte, clé) peut la dépasser.

const LETTRES = new Uint8Array(256)
for (const lettre of "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ") LETTRES[lettre.charCodeAt(0)] = 1

export function majorerJetons(texte: string): number {
  const octets = new TextEncoder().encode(texte)
  let jetons = 0
  // Vaut 1 à la première lettre d'un mot, puis à la troisième, la cinquième… Sans branche : dix mégaoctets
  // passent ici d'un trait.
  let impaire = 0
  for (let rang = 0; rang < octets.length; rang += 1) {
    const lettre = LETTRES[octets[rang] ?? 0] ?? 0
    impaire = (impaire ^ 1) & lettre
    jetons += impaire + 1 - lettre
  }
  return jetons
}
