// text を写す［コピー］（押すと、字を少しの間だけ、書けたか書けなかったかに替える）
import { ActionButton } from "../dialog-host/FormParts"
import { useCopied } from "./hooks"

export function CopyButton({ text }: { text: string }) {
  const { label, copy } = useCopied()
  return <ActionButton onClick={() => copy(text)}>{label}</ActionButton>
}
