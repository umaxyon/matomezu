// ペアリングしたホストの画面のポート（WSL で動いていれば · WSL を添える）。同じ機で動く常駐を見分けるため、ほかのホストの行と詳しい所に出す。聞いていなければ出さない。
// short は狭い行の書き方（「ポート 7351」。吹き出しには「画面のポート 7351」）
import { useMessages } from "../../../plugin-api/ui"
import { NOT_TOLD, type PeerLive } from "../../base/ui"
import { kit } from "../kit"

export function ScreenPortNote({
  live,
  short = false,
  className,
}: {
  live: PeerLive | undefined
  short?: boolean
  className?: string
}) {
  const t = useMessages(kit)
  if (!live || live.screenPort === NOT_TOLD) return null
  const wsl = (s: string) => (live.os === "wsl" ? `${s} · WSL` : s)
  const full = wsl(t("Screen port {port}", { port: live.screenPort }))
  return (
    <span className={className} title={full}>
      {short ? wsl(t("Port {port}", { port: live.screenPort })) : full}
    </span>
  )
}
