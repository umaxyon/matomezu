// 節の色のスタンド（base の ColorStand）: 色を選んでいる間（その場の編集 NODE_COLOR_PICK）、選んでいる節のすぐ下に立つ。
// 子はアクション node-update、根は base の page-update（ページのフィールドの受け方で根の色だけ）で塗る（useNodeWrite）。塗れなければ（ロックなど）色は押せない形で出す。
// 断られたら、トーストで知らせる
import { useActions, useCoreCatalog, useMessages } from "../../../../plugin-api/ui"
import { ColorStand, NO_COLOR, type Swatches } from "../../../base/ui"
import { fitRefusal } from "../commands"
import { kit } from "../kit"
import { useNodeWrite } from "./useNodeWrite"

export function NodeColorStand({
  page,
  node,
  isRoot,
  color,
  swatches,
}: {
  page: string
  node: string
  isRoot: boolean
  color: string | undefined
  swatches: Swatches
}) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const { setEditing, showToast } = useActions()
  const { allowed, write } = useNodeWrite(page, isRoot)
  return (
    <ColorStand
      anchor={node}
      label={t("Node color")}
      swatches={swatches}
      value={color ?? NO_COLOR}
      disabled={!allowed}
      onPaint={next => {
        const done = write(page, node, { color: next === NO_COLOR ? null : next })
        if (!done.ok) showToast(fitRefusal(catalog, done))
      }}
      onClose={() => setEditing("none")}
    />
  )
}
