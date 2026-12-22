// シーケンス図のページ作成ダイアログ（base の共通のダイアログ）に足すペイン: 初めの 2 つのライフラインの名前の行。
// 書かなくても、名前の無い箱 2 つと、左から右への字の無い矢印 1 本で始める
import { useEffect, useState } from "react"
import { type NewPagePaneProps, useMessages } from "../../../plugin-api/ui"
import { controlClass, Line, TextField } from "../../base/ui"
import { kit } from "./kit"

const fieldsOf = (names: readonly [string, string]) => ({
  lifelines: names.map((caption, i) => ({ key: `${i}`, caption })),
  steps: [{ kind: "call", from: "0", to: "1" }],
})

export function NewSequencePane({ onChange }: NewPagePaneProps) {
  const t = useMessages(kit)
  const [names, setNames] = useState<readonly [string, string]>(["", ""])
  const change = (next: readonly [string, string]) => {
    setNames(next)
    onChange(() => ({ settings: {}, fields: fieldsOf(next) }))
  }
  // 触らずに作っても、初めの中身を付ける
  // biome-ignore lint/correctness/useExhaustiveDependencies: 初めに 1 度だけ渡す（そのあとは打つたびに渡す）
  useEffect(() => change(names), [])
  return (
    <Line label={t("Lifelines row")}>
      {([0, 1] as const).map(i => (
        <TextField
          key={i}
          aria-label={t("Lifeline {n}", { n: i + 1 })}
          className={controlClass}
          value={names[i]}
          onChange={e => change(i === 0 ? [e.target.value, names[1]] : [names[0], e.target.value])}
        />
      ))}
    </Line>
  )
}
