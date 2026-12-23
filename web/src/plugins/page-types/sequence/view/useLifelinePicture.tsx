// ライフラインの絵（列挙 lifeline-icon の値の id から引く）。開け閉めのある絵は、閉じた絵にする
import type { ReactNode } from "react"
import { useUiCatalog } from "../../../../plugin-api/ui"

export function useLifelinePicture(): (id: string) => ReactNode {
  const icons = useUiCatalog().enumValueIcons
  return id => {
    const icon = icons.get(id)
    return typeof icon === "object" && icon !== null && "closed" in icon && "open" in icon ? icon.closed : icon
  }
}
