// 道具の倍率のフック: 道具が替わったら、道具の倍率にする（節のフォーカスを外している間は、見え方を変えない）
import { useEffect } from "react"
import { toolZoom } from "../edit"

// 道具が替わったら（初めて描くときも）、道具の倍率にする（edit.ts の toolZoom）
// （節のフォーカスを外している間は、見え方を変えない。付き直したら、道具の倍率にする）
export function useToolZoom(usingEdit: boolean, focused: boolean, zoomStage: (zoom: number) => void) {
  useEffect(() => {
    if (focused) zoomStage(toolZoom(usingEdit))
  }, [usingEdit, focused, zoomStage])
}
