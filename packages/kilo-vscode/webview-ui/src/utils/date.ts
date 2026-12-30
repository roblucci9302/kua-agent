// kua_change start: dans la langue affichée, que la page porte dans <html lang> (context/language.tsx) ; l'anglais reste celui de l'amont
type Unite = "second" | "minute" | "hour" | "day" | "month"

function relative(diff: number): string | undefined {
  const lang = typeof document === "undefined" ? "" : document.documentElement.lang
  if (!lang || lang.startsWith("en")) return undefined
  const minutes = Math.floor(Math.max(diff, 0) / 60_000)
  const [nombre, unite]: [number, Unite] =
    minutes < 1
      ? [0, "second"]
      : minutes < 60
        ? [minutes, "minute"]
        : minutes < 1_440
          ? [Math.floor(minutes / 60), "hour"]
          : minutes < 43_200
            ? [Math.floor(minutes / 1_440), "day"]
            : [Math.floor(minutes / 43_200), "month"]
  try {
    const style = unite === "month" ? "long" : "short"
    return new Intl.RelativeTimeFormat(lang, { style, numeric: nombre ? "always" : "auto" }).format(-nombre, unite)
  } catch {
    return undefined // langue illisible : l'anglais
  }
}
// kua_change end

export function formatRelativeDate(iso: string): string {
  const now = Date.now()
  const parsed = Date.parse(iso)
  const then = Number.isFinite(parsed) ? parsed : now
  const diff = now - then
  const traduite = relative(diff) // kua_change
  if (traduite) return traduite // kua_change

  if (diff <= 0) return "just now"

  const seconds = Math.floor(diff / 1000)
  if (seconds < 60) return "just now"

  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`

  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`

  const days = Math.floor(hours / 24)
  if (days < 30) return `${days}d ago`

  const months = Math.floor(days / 30)
  return `${months}mo ago`
}
