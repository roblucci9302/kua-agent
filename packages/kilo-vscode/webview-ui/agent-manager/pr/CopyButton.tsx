/** @jsxImportSource solid-js */
import { createSignal } from "solid-js"
import { IconButton } from "@kilocode/kilo-ui/icon-button"
import type { IconProps } from "@kilocode/kilo-ui/icon"
import { useVSCode } from "../../src/context/vscode"
import { useLanguage } from "../../src/context/language" // kua_change

export function CopyButton(props: { text: string; label?: string; class?: string; icon?: IconProps["name"] }) {
  const vscode = useVSCode()
  const { t } = useLanguage() // kua_change
  const [copied, setCopied] = createSignal(false)
  const copy = () => {
    vscode.postMessage({ type: "agentManager.copyToClipboard", text: props.text })
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <IconButton
      icon={copied() ? "check" : (props.icon ?? "copy")}
      size="small"
      variant="ghost"
      aria-label={props.label ?? t("kua.fusion.copier")} // kua_change
      class={props.class}
      onClick={copy}
    />
  )
}
