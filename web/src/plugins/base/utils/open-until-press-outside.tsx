// 開いた物を、外（HTML のページの中も）を押したら閉じるフック。外の押しだけで閉じる物と、Esc でも閉じる物
import { type Dispatch, type RefObject, type SetStateAction, useEffect, useRef, useState } from "react"
import { onPressAnywhere } from "./iframes"

type Inside = RefObject<Element | null> | Element

const pressedIn = (inside: readonly Inside[], target: EventTarget | null): boolean =>
  target instanceof Node && inside.some(i => (i instanceof Element ? i : i.current)?.contains(target) === true)

// 押して開き、外（ref の外）を押したら閉じる物の、開いているかの状態
export function useOpenUntilPressOutside(
  ref: RefObject<HTMLElement | null>,
): [boolean, Dispatch<SetStateAction<boolean>>] {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    return onPressAnywhere(e => {
      if (!pressedIn([ref], e.target)) setOpen(false)
    })
  }, [open, ref])
  return [open, setOpen]
}

// open の間、外（inside のどれの中でもない所）を押すか Esc で onClose を呼ぶ。開いたボタンが自分の onClick で閉じるなら、ボタンも inside に入れる（入れないと、押しで閉じたあとの onClick がまた開く）。
// Esc は閉じるだけにする（窓のキーの操作へ渡さず、ブラウザの動きも止める）。文字の変換中の Esc では閉じない。
// 入力補助パネルの押しも外と見るので、中に文字を打つ入力Form を持つ物には使わない
export function useCloseOnPressOutsideOrEscape(open: boolean, inside: readonly Inside[], onClose: () => void): void {
  const now = useRef({ inside, onClose })
  now.current = { inside, onClose }
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing || e.keyCode === 229) return
      e.stopPropagation()
      e.preventDefault()
      now.current.onClose()
    }
    const stopPress = onPressAnywhere(e => {
      if (!pressedIn(now.current.inside, e.target)) now.current.onClose()
    })
    document.addEventListener("keydown", onKeyDown, true)
    return () => {
      stopPress()
      document.removeEventListener("keydown", onKeyDown, true)
    }
  }, [open])
}
