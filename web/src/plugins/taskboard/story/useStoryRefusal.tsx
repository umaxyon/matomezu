// ストーリーの地図と右の枠で、行ったアクションが断られたとき・行う前に断ったときの文（断られなければ null に戻す）
import { useState } from "react"
import type { MessageKey } from "../../../plugin-api"
import { useCoreCatalog, useMessages } from "../../../plugin-api/ui"
import { refusalMessage } from "../../base"
import { kit } from "../kit"

export function useStoryRefusal() {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const [refused, setRefused] = useState<string | null>(null)
  const check = (d: { ok: boolean; reason?: string; kind?: string | symbol; permission?: string | symbol }) =>
    setRefused(
      d.ok
        ? null
        : t(
            refusalMessage(
              catalog,
              {
                ...(d.kind === undefined ? {} : { kind: d.kind }),
                reason: d.reason ?? "",
                ...(d.permission === undefined ? {} : { permission: d.permission }),
              },
              kit.message("The story could not be changed"),
            ),
          ),
    )
  // アクションを行う前に、画面で断るとき（その文 message を出す）
  const say = (message: MessageKey) => setRefused(t(message))
  return { refused, check, say }
}
