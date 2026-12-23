import { Show, createMemo, createSignal } from "solid-js"
import { Avatar } from "@kilocode/kilo-ui/avatar"
import { githubUrl } from "./pr-comment-payload"

export function PRAvatar(props: { author: string; avatar?: string }) {
  const [failed, setFailed] = createSignal<string[]>([])
  // kua_change: les robots GitHub de Kilo n'ont plus d'image à eux : leur ancien logo porte celui de Kua.
  const source = createMemo(() => {
    const src = githubUrl(props.avatar)
    return src && !failed().includes(src) ? src : undefined
  })

  return (
    <Show when={source()} keyed fallback={<Avatar fallback={props.author} size="small" aria-hidden="true" />}>
      {(src) => (
        <Avatar
          src={src}
          fallback={props.author}
          size="small"
          aria-hidden="true"
          ref={(node) => node.addEventListener("error", () => setFailed((prev) => [...prev, src]), true)}
        />
      )}
    </Show>
  )
}
