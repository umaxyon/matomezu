// 設定の項目のコンポーネントが、自分の名前と入力を置く行。置き方は並べる側が SettingLinePlace で決める:
// row は名前の横に入力（印刷プレビューの右サイドパネルなど。決めなければこれ）、line は名前の列のある行（基本設定・タイプの設定のダイアログと設定画面。help があれば名前の後ろに「？」）、
// part は並べる側の行の中に、小さな名前を添えて入力だけ、bare は入力だけ（並べる側が名前を出す）
import { createContext, type ReactNode, useContext } from "react"
import type { SettingDef } from "../../../core/def/setting"
import type { MessageKey } from "../../../core/i18n/i18n"
import { NO_HELP } from "../../../ui/plugin"
import { Line, LinePart, rowClass } from "../dialog-host/FormParts"

export type SettingLineMode = "row" | "line" | "part" | "bare"

const Mode = createContext<SettingLineMode>("row")

export function SettingLinePlace({ mode, children }: { mode: SettingLineMode; children: ReactNode }) {
  return <Mode.Provider value={mode}>{children}</Mode.Provider>
}

// 項目のコンポーネント controls を 1 行に並べる（基本設定・タイプの設定のダイアログ）: 1 つなら項目の名前の行、2 つからは label の行に、
// 1 つめは入力だけ、2 つめからは小さな名前を添えて。help は行の名前の後ろの「？」（2 つからのとき。1 つなら項目が自分の help を出す）
export function SettingLineGroup({
  label,
  help,
  controls,
}: {
  label: string
  help?: string | typeof NO_HELP
  controls: readonly ReactNode[]
}) {
  if (controls.length < 2) return <SettingLinePlace mode="line">{controls}</SettingLinePlace>
  return (
    <Line label={label} help={help}>
      {controls.map((c, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: 並びは項目の定義の順で変わらない
        <SettingLinePlace key={i} mode={i === 0 ? "bare" : "part"}>
          {c}
        </SettingLinePlace>
      ))}
    </Line>
  )
}

export function SettingLine({
  label,
  help,
  children,
}: {
  label: string
  help?: string | typeof NO_HELP
  children: ReactNode
}) {
  const mode = useContext(Mode)
  if (mode === "bare") return children
  if (mode === "part") return <LinePart label={label}>{children}</LinePart>
  if (mode === "line")
    return (
      <Line label={label} help={help}>
        {children}
      </Line>
    )
  return (
    <div className={rowClass}>
      <span>{label}</span>
      {children}
    </div>
  )
}

// 設定の項目 def の説明を t で訳した文（help が無ければ NO_HELP）。設定のコンポーネントに渡す。文言にあることは台帳アセンブルで確かめてある（OPTION_TITLES_CHECK）
export const helpOf = (def: SettingDef, t: (key: MessageKey) => string): string | typeof NO_HELP =>
  def.help === undefined ? NO_HELP : t(def.help as MessageKey)
