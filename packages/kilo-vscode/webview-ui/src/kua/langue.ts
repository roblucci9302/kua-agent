// La langue écrite dans la page à sa création (`buildWebviewHtml`). Sans elle, le panneau s'affiche en anglais jusqu'à la
// réponse du moteur, qui donne ensuite la langue comme avant.
export function langueDeLaPage(page: object = globalThis): string | undefined {
  const langue = "KUA_LANGUE" in page ? page.KUA_LANGUE : undefined
  return typeof langue === "string" && langue !== "" ? langue : undefined
}
