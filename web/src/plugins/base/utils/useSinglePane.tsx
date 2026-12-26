// 書庫・郵便箱・チケットは窓を分けたときにも使う。窓全体でなく、左右の画面区画を合わせた場所の幅で切り替える。
import { type RefObject, useState } from "react"
import { useResize } from "./useResize"

export function useSinglePane(root: RefObject<HTMLElement | null>, threshold = 640) {
  const [single, setSingle] = useState(false)
  useResize(root, ({ w }) => setSingle(w < threshold))
  return single
}
