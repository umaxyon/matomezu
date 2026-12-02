// コントロールセンターのプロジェクトの画面（スロット content-areas に置く）: スロット projects に置かれたウィジェット（タスクボードなど）を、奥の面の上に描く
import { Slot } from "../../../plugin-api/ui"
import { Panel } from "../../base/ui"
import { PROJECTS } from "../slots"

export function ProjectsArea() {
  return (
    <Panel recess data-boards-area>
      <Slot name={PROJECTS} props={{}} />
    </Panel>
  )
}
