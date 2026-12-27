export function euros(centimes: number): string {
  return `${(centimes / 100).toFixed(2).replace(".", ",")} €`
}
