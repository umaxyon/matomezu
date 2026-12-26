// ライフラインの絵（列挙 lifeline-icon の値の id から引く）。開け閉めのある絵は、閉じた絵にする
import type { ReactNode } from "react"
import { enumValueIconAt, useUiCatalog } from "../../../../plugin-api/ui"

export function useLifelineIcon(): (id: string) => ReactNode {
  const icons = useUiCatalog().enumValueIcons
  return id => enumValueIconAt(icons.get(id), false)
}
