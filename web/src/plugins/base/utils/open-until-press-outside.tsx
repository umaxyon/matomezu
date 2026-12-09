// 押して開き、外（ref の外。HTML のページの中も）を押したら閉じる物の、開いているかの状態
import { type Dispatch, type RefObject, type SetStateAction, useEffect, useState } from "react"
import { onPressAnywhere } from "./iframes"

export function useOpenUntilPressOutside(
  ref: RefObject<HTMLElement | null>,
): [boolean, Dispatch<SetStateAction<boolean>>] {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => {
      if (!(e.target instanceof Node && ref.current?.contains(e.target))) setOpen(false)
    }
    return onPressAnywhere(down)
  }, [open, ref])
  return [open, setOpen]
}
