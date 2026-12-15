// 離したときに、どのつなぐもので引くかを選ぶメニュー。最後に引いた物を先頭に出し、いま引けない物は薄く出す。Escape か外を押すと、引かずに閉じる。
// 吹き出しは窓の上に出すが、React の知らせは紙へ上るので、KEEP_INSIDE の箱で包む（紙を押したことにして選択を外さないため）
import { useT } from "../../../ui/i18n"
import { useUiCatalog } from "../../../ui/view-hooks"
import { MenuRow } from "../context-menu/MenuRow"
import { Bubble } from "../utils/ChoiceBubble"
import { KEEP_INSIDE } from "../utils/keep-inside"
import styles from "./HandlesView.module.css"
import type { Picking } from "./useConnectDrag"

export function ConnectMenu(props: {
  picking: Picking
  last: string
  onPick(choice: Picking["choices"][number]): void
  onClose(): void
}) {
  const t = useT()
  const icons = useUiCatalog().commandIcons
  const { choices, at } = props.picking
  const sorted = [...choices].sort((a, b) => Number(b.def.id === props.last) - Number(a.def.id === props.last))
  return (
    <div className={styles.keep} {...KEEP_INSIDE}>
      <Bubble at={at} onClose={props.onClose} role="menu">
        {sorted.map(c => (
          <MenuRow
            key={c.def.id}
            icon={icons.get(c.command)}
            label={t(c.def.title)}
            disabled={!c.free}
            onPick={() => props.onPick(c)}
          />
        ))}
      </Bubble>
    </div>
  )
}
