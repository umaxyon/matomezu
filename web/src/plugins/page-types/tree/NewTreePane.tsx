// ツリーのページ作成ダイアログ（base の共通のダイアログ）に足すペイン: 木の向きと根のキャプションの行。
// 木の向きはページの設定の項目 grow（初めは設定の項目の既定の向きで、既定を選んでいればページに書かない）、根はページのフィールド root（空のキャプションでも書く。タイプが根を求めるため）
import { useEffect, useState } from "react"
import { type NewPagePaneProps, useCoreCatalog, useMessages } from "../../../plugin-api/ui"
import { NO_HOLDER, settingValue } from "../../base"
import { Choices, controlClass, Line, TextField } from "../../base/ui"
import { useGrowOptions } from "./GrowSetting"
import { GROW, type Grow } from "./grow"
import { kit } from "./kit"

export function NewTreePane({ onChange }: NewPagePaneProps) {
  const t = useMessages(kit)
  const options = useGrowOptions()
  const catalog = useCoreCatalog()
  const inherited = settingValue(catalog, NO_HOLDER, GROW) // 書かないときの向き（設定の項目の既定）
  const [grow, setGrow] = useState<Grow | undefined>(undefined) // undefined は既定の向き
  const [caption, setCaption] = useState("")
  const tell = (g: Grow | undefined, c: string) =>
    onChange(() => ({ settings: g ? { [GROW.id]: g } : {}, fields: { root: { caption: c } } }))
  // 触らずに作っても、空のキャプションの根を付ける
  // biome-ignore lint/correctness/useExhaustiveDependencies: 初めに 1 度だけ渡す（そのあとは選ぶ・打つたびに渡す）
  useEffect(() => tell(undefined, ""), [])
  return (
    <>
      <Line label={t("Grow direction")}>
        <Choices<Grow>
          label={t("Grow direction")}
          value={grow ?? inherited}
          options={options}
          onChange={v => {
            const next = v === inherited ? undefined : v
            setGrow(next)
            tell(next, caption)
          }}
        />
      </Line>
      <Line label={t("Root row")}>
        <TextField
          aria-label={t("Root caption")}
          className={controlClass}
          value={caption}
          onChange={e => {
            setCaption(e.target.value)
            tell(grow, e.target.value)
          }}
        />
      </Line>
    </>
  )
}
