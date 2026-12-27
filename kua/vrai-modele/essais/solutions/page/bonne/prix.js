const HEURE = { simple: 1200, double: 1800 }

export function prixLocation({ type, heures, gilet }) {
  if (!Object.hasOwn(HEURE, type)) throw new Error("Type de kayak inconnu")
  if (!Number.isInteger(heures) || heures < 1 || heures > 8) throw new Error("De 1 à 8 heures")
  const location = HEURE[type] * heures
  return Math.round(heures >= 4 ? location * 0.9 : location) + (gilet ? 300 : 0)
}

export function euros(centimes) {
  return `${(centimes / 100).toFixed(2).replace(".", ",")} €`
}
