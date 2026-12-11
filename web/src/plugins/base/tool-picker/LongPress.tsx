// 右プレスメニューを開ける長押し（右ボタンの押し続け）を見るフックと、押している間の輪。右プレスメニューを開ける所（ステージか、ステージを並べないスクリーン。store/picker.ts）で右ボタンを押し続けると、
// 押している間はポインタの周りに輪が満ちていき、利用者の設定の長押しの時間（hold.ts）で右プレスメニューを開く。押し続けている間に MOVE_SLOP より動いたら取り消す。
// 長押しで出したら、右クリックのメニューは出さない（右クリックのメニューと右プレスメニューは、片方を開くともう片方を閉じる）。押し続けの途中の様子と最後のポインタの位置だけはビューに持つ

import { useEffect, useRef, useState } from "react"
import { useShallow } from "zustand/react/shallow"
import type { Point } from "../../../core/geom"
import { bookScreenCurrent, screenOf, shownScreens } from "../../../core/window"
import { pickerOpenableAt } from "../../../store/commands"
import { dialogToolAt } from "../../../store/picker"
import { suppressContextMenu } from "../../../ui/context-menu"
import { editableOf } from "../../../ui/editable"
import { useCatalog, useInstance, useMatomezuState, useStoreActions } from "../../../ui/store-context"
import { useUserSetting } from "../../../ui/view-hooks"
import { holdMsOf, TOOL_PICKER_HOLD } from "./hold"
import styles from "./ToolPickerView.module.css"

const MOVE_SLOP = 5 // 長押しを取り消さない動きの遊び（px）
const RING_R = 14 // 押している間の輪の半径
const RING_SHOW = 120 // 輪を出し始めるまで（ふつうの右クリックで輪がちらつかないように）

// 右ボタンの押し続け（stage は押した所: ステージか、ステージを並べないスクリーン）
interface Press {
  stage: string
  start: Point
  at: Point
  timer: number
}

// 長押しを見て、押している間の輪の位置 ring（押していなければ null）と、長押しに要る時間 holdMs と、最後のポインタの位置 last を返す
export function useLongPress() {
  const { openPicker, closeContextMenu } = useStoreActions()
  const last = useRef<Point | null>(null)
  const press = useRef<Press | null>(null)
  const [ring, setRing] = useState<Point | null>(null)
  // 長押しで開ける所（ダイアログも右プレスメニューも開いていないときの、右プレスメニューを開ける所: store/picker.ts）: ブックスクリーンがカレントスクリーンなら、そのステージ。
  // ほかに、見せているステージを並べないスクリーン。押したときに読むので ref に写す
  const catalog = useCatalog().core
  const defs = useInstance()
  const pressable = useMatomezuState(
    useShallow(s => {
      if (s.picker !== null) return []
      // ダイアログが開いている間は、ダイアログの中で道具を問う所だけ（押すのはダイアログの枠の中）
      if (s.dialog !== null) {
        const at = dialogToolAt(catalog, s, s.dialog)
        return at !== null && pickerOpenableAt(defs, s, at) ? [at] : []
      }
      const stages = bookScreenCurrent(s.window) ? screenOf(s.window).stages.map(st => st.id) : []
      const plain = shownScreens(catalog, s.window).filter(id => s.window.screens.some(x => x.id === id && !x.stages))
      return [...stages, ...plain].filter(at => pickerOpenableAt(defs, s, at))
    }),
  )
  const pressableRef = useRef(pressable)
  pressableRef.current = pressable
  const holdMs = holdMsOf(useUserSetting(TOOL_PICKER_HOLD.id))
  const holdRef = useRef(holdMs)
  holdRef.current = holdMs

  useEffect(() => {
    const end = () => {
      if (press.current) clearTimeout(press.current.timer)
      press.current = null
      setRing(null)
    }
    const onDown = (e: PointerEvent) => {
      if (e.button !== 2 || e.pointerType !== "mouse") return
      end()
      const target = e.target instanceof Element ? e.target : null
      if (!target || editableOf(target)) return
      // ダイアログが開いていれば、その枠の中ならダイアログの中で道具を問う所。ほかは、ステージの中ならそのステージ、
      // ステージを並べないスクリーンの中ならそのスクリーン（どちらでもない所、サイドパネルなどでは開かない）
      const stage = dialogOpen()
        ? target.closest("dialog[data-dialog-frame]") && pressableRef.current[0]
        : (target.closest("[data-stage]")?.getAttribute("data-stage") ??
          target.closest("[data-screen]")?.getAttribute("data-screen"))
      if (!stage || !pressableRef.current.includes(stage)) return
      const at = { x: e.clientX, y: e.clientY }
      const timer = window.setTimeout(() => {
        const p = press.current
        if (!p || p.timer !== timer) return
        end()
        suppressContextMenu()
        closeContextMenu()
        openPicker(p.stage, p.at)
      }, holdRef.current)
      press.current = { stage, start: at, at, timer }
      setRing(at)
    }
    const onMove = (e: PointerEvent) => {
      last.current = { x: e.clientX, y: e.clientY }
      const p = press.current
      if (!p) return
      p.at = last.current
      if (Math.hypot(p.at.x - p.start.x, p.at.y - p.start.y) > MOVE_SLOP) end()
      else setRing(p.at)
    }
    const onUp = (e: MouseEvent) => {
      if (e.button === 2) end()
    }
    // 窓から焦点が外れたら取り消す（HTML のページの iframe の中を押して、焦点が窓の中の iframe へ移っただけなら続ける）
    const onBlur = () => {
      if (!document.hasFocus()) end()
    }
    window.addEventListener("pointerdown", onDown, true)
    window.addEventListener("pointermove", onMove, { passive: true })
    window.addEventListener("mouseup", onUp)
    window.addEventListener("blur", onBlur)
    return () => {
      end()
      window.removeEventListener("pointerdown", onDown, true)
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("mouseup", onUp)
      window.removeEventListener("blur", onBlur)
    }
  }, [openPicker, closeContextMenu])
  return { last, ring, holdMs }
}

// 開いているダイアログの枠（無ければ null）
export const dialogOpen = (): HTMLDialogElement | null => document.querySelector("dialog[data-dialog-frame][open]")

// 押している間の輪（真上から満ちる）
export function Ring({ at, holdMs }: { at: Point; holdMs: number }) {
  const size = RING_R * 2 + 6
  const len = 2 * Math.PI * RING_R
  return (
    <svg
      className={styles.ring}
      width={size}
      height={size}
      style={{ left: at.x - size / 2, top: at.y - size / 2, ["--len" as string]: len }}
      aria-hidden="true"
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={RING_R}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{
          strokeDasharray: len,
          animationDelay: `${RING_SHOW}ms`,
          animationDuration: `${holdMs - RING_SHOW}ms`,
        }}
      />
    </svg>
  )
}
