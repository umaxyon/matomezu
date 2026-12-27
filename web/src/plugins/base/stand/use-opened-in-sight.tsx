// 押すボタンを囲む箱の中に absolute で開くパネルやメニューを、見えている所（切る箱と窓の重なり）に収める置き方。開いたとき、描く前に測る。
// opener は押すボタンを囲む箱、opened は開いた物。返す x は左右へずらす幅（opened の left に足す）、above は上に開くか（下に入らず、上なら入るとき）
import { type RefObject, useLayoutEffect, useState } from "react"
import { keepOpenedIn } from "./opened-in-sight"
import { seenBoxIn } from "./seen-box"

const AS_IS = { x: 0, above: false }

export function useOpenedInSight(
  opener: RefObject<HTMLElement | null>,
  opened: RefObject<HTMLElement | null>,
  open: boolean,
): { x: number; above: boolean } {
  const [at, setAt] = useState(AS_IS)
  useLayoutEffect(() => {
    const el = opened.current
    const from = opener.current
    const seen =
      open && el
        ? seenBoxIn(el, document.documentElement, {
            within: { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight },
          })
        : null
    setAt(el && from && seen ? keepOpenedIn(el.getBoundingClientRect(), from.getBoundingClientRect(), seen) : AS_IS)
  }, [opener, opened, open])
  return at
}
