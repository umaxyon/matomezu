// 右プレスメニューを見せたまま持つフック（ランドマークの準備が使う）
import { useCallback } from "react"
import type { Point } from "../../../core/geom"
import { useReadPluginState, useResetPluginState, useSetPluginState } from "../../../ui/plugin-state-hooks"
import { useReadState } from "../../../ui/store-context"
import { kit } from "../kit"
import { HELD_PICKER } from "./held"

// 右プレスメニューを center の返す画面の点に開いて持ち、離して閉じる関数を返す関数（開けなければ、戻す物は無い）。持っている間に窓の大きさが変われば、そのときの center に開き直す。
// 開く・閉じる操作 picker は、開く所を決める側が渡す
export function useHoldPicker(): (
  picker: { open: (at: Point) => void; close: () => void },
  center: () => Point,
) => () => void {
  const state = useReadState()
  const held = useReadPluginState(kit, HELD_PICKER)
  const set = useSetPluginState(kit, HELD_PICKER)
  const clear = useResetPluginState(kit, HELD_PICKER)
  return useCallback(
    (picker, center) => {
      let at = center()
      const mine = () => state().picker?.at === at
      picker.open(at)
      if (!mine()) return () => {}
      set(at)
      const again = () => {
        if (!mine() || held() !== at) return
        at = center()
        set(at)
        picker.open(at)
      }
      window.addEventListener("resize", again)
      return () => {
        window.removeEventListener("resize", again)
        if (held() === at) clear()
        if (mine()) picker.close()
      }
    },
    [state, held, set, clear],
  )
}
