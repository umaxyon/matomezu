// ディレクトリ構成図のページを作るダイアログ（base の共通のダイアログ）に足すペイン: 根のフォルダの名前の行（根はページのフィールド root）。
// 名前は、触るまでページの名前に付いていく（作るときのページの名前で決める）
import { useEffect, useState } from "react"
import { type NewPagePaneProps, useMessages } from "../../../plugin-api/ui"
import { controlClass, Line, TextField } from "../../base/ui"
import { kit } from "./kit"

export function NewDirPane({ title, onChange }: NewPagePaneProps) {
  const t = useMessages(kit)
  const [name, setName] = useState<string | null>(null) // null はページの名前と同じ
  const tell = (n: string | null) => onChange(page => ({ settings: {}, fields: { root: { name: n ?? page } } }))
  // 触らずに作っても、根のフォルダにページの名前を付ける
  // biome-ignore lint/correctness/useExhaustiveDependencies: 初めに 1 度だけ渡す（そのあとは打つたびに渡す）
  useEffect(() => tell(null), [])
  return (
    <Line label={t("Root folder row")}>
      <TextField
        aria-label={t("Root folder name")}
        className={controlClass}
        value={name ?? title}
        onChange={e => {
          setName(e.target.value)
          tell(e.target.value)
        }}
      />
    </Line>
  )
}
