// kua_change: fichier propre à Kua (banc public). Extension de Pi 1.12.0, chargée par agent_pi.py. Pi renvoie la réflexion d'un tour sous
// le nom où il l'a reçue (« reasoning », « reasoning_details ») ; la passerelle ne laisse passer que « reasoning_content », nom sous lequel
// Kua et OpenCode la renvoient (« interleaved » de modele.json). Sans ceci, Pi serait le seul à la perdre. Consignes et outils intacts.

/** Le corps d'une demande au format chat, la réflexion de chaque tour de l'assistant sous « reasoning_content ». */
export function enReasoningContent(corps) {
  const messages = corps.messages.map((message) => {
    if (message.role !== "assistant") return message;
    const { reasoning, reasoning_details: details, ...reste } = message;
    const texte = reste.reasoning_content || reasoning || (details ?? []).filter(({ type }) => type === "reasoning.text").map(({ text }) => text).join("");
    return texte ? { ...reste, reasoning_content: texte } : reste;
  });
  return { ...corps, messages };
}

export default function (pi) {
  pi.on("before_provider_request", ({ payload }) => enReasoningContent(payload));
}
