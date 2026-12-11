// 選択肢から選ぶ設定の項目のコンポーネント（項目のビューが options を渡して使う）: 名前と、選択肢のボタンの並びの 1 行（置き方は SettingLine）。
// 選択肢から選び、既定（値が無いときに使う値）を選べば値を消す。書けない選択肢（refused）は押せなくし、その理由を行の下に添える
import type { ReactNode } from "react"
import { useMessages } from "../../../ui/i18n"
import { NO_REFUSAL, type SettingControlProps } from "../../../ui/plugin"
import { Choices, NO_CHOICE, Note } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { settingOr } from "../utils/setting-or"
import { SettingLine } from "./SettingLine"

export function ChoiceSetting<V extends string>({
  label,
  help,
  value,
  inherited,
  onChange,
  onReset,
  refused,
  options,
}: Omit<SettingControlProps<V>, "book" | "of"> & {
  options: readonly { value: V; label: string; icon: ReactNode }[]
}) {
  const refusedLabel = useRefusedLabel()
  const current = settingOr(value, settingOr(inherited, NO_CHOICE))
  // 選んでいる物は押せなくしない（もう一度押しても書かない）
  const shown = options.map(o => {
    const why: string | typeof NO_REFUSAL = o.value === current ? NO_REFUSAL : refused(o.value)
    return { ...o, why, disabled: why !== NO_REFUSAL }
  })
  return (
    <>
      <SettingLine label={label} help={help}>
        <Choices<V>
          label={label}
          value={current}
          options={shown}
          clearable // 既定の無い項目は、値が無ければどれも選んでいない（選んでいる物をもう一度押しても消さない）
          onChange={v => {
            if (v === NO_CHOICE) return
            if (v === inherited) onReset()
            else onChange(v)
          }}
        />
      </SettingLine>
      {shown.flatMap(o =>
        typeof o.why === "string" ? [<Note key={o.value}>{refusedLabel(o.label, o.why)}</Note>] : [],
      )}
    </>
  )
}

// 選択肢の名前 label に、書けない理由 why を添えた文（書けるなら名前のまま）を返す関数（セレクトFormの選択肢など、行の下に理由を添えられない所で使う）
export function useRefusedLabel(): (label: string, why: string | typeof NO_REFUSAL) => string {
  const t = useMessages(kit)
  return (label, why) => (why === NO_REFUSAL ? label : t("{choice}: {reason}", { choice: label, reason: why }))
}
