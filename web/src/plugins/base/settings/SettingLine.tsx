// 設定の項目のコンポーネントが、自分の名前と入力を置く行。置き方は並べる側が SettingLinePlace で決める:
// row は名前の横に入力（印刷プレビューの右サイドパネルなど。決めなければこれ）、line は名前の列のある行（基本設定・タイプの設定のダイアログ。help があれば名前の後ろに「？」）、
// part は並べる側の行の中に、小さな名前を添えて入力だけ、bare は入力だけ（並べる側が名前を出す）
import { createContext, type ReactNode, useContext } from "react"
import type { NO_HELP } from "../../../ui/plugin"
import { Line, LinePart, rowClass } from "../dialog-host/FormParts"

export type SettingLineMode = "row" | "line" | "part" | "bare"

const Mode = createContext<SettingLineMode>("row")

export function SettingLinePlace({ mode, children }: { mode: SettingLineMode; children: ReactNode }) {
  return <Mode.Provider value={mode}>{children}</Mode.Provider>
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
