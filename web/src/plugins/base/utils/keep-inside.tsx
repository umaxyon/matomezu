// 描いたレイヤーの外（ステージなど）へ操作の知らせを渡さない箱の受け口（スタンドと角の押す物の箱）。
// React の知らせは描いたレイヤーの木を上るので、箱で止めないと、下の物を押したのと同じになる。
// 右クリックは画面の根まで届かないので、ブラウザのメニューもここで止める（テキストFormの中は止めない）。
// キーは、自分でキーの範囲（data-key-scope）を名乗るテキストFormの中のものだけ、キーの受け口へ渡す（その範囲のキーバインドで引く）
import type { KeyboardEvent, SyntheticEvent } from "react"
import { stopBrowserMenu } from "../../../ui/context-menu"
import { editableOf } from "../../../ui/editable"

const stop = (e: SyntheticEvent) => e.stopPropagation()

export const KEEP_INSIDE = {
  onPointerDown: stop,
  onClick: stop,
  onDoubleClick: stop,
  onContextMenu: (e: SyntheticEvent<Element, MouseEvent>) => {
    stop(e)
    stopBrowserMenu(e)
  },
  onWheel: stop,
  onKeyDown: (e: KeyboardEvent) => {
    const field = e.target instanceof Element ? editableOf(e.target) : null
    if (!field?.hasAttribute("data-key-scope")) stop(e)
  },
}
