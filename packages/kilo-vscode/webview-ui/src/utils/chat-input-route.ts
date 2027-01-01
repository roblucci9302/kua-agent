// Explain Code, Add to Context, and review comments land in the prompt box, which exists only in the chat.
// From History, switch to the chat and re-post so the mounted prompt box gets it.
export function routeChatInput(
  message: { type?: string },
  view: string,
  show: () => void,
  post: (message: { type?: string }) => void,
) {
  const ajouts = ["triggerTask", "appendChatContext", "appendReviewComments", "appendChatBoxMessage"] // kua_change: le dernier
  ajouts.push("kuaAnnexeEchec", "kuaAnnexeAjoute") // kua_change: ce que la conversation à côté rend ou dit
  if (!ajouts.includes(message.type ?? "")) return
  if (view === "newTask") return
  show()
  post(message)
}
