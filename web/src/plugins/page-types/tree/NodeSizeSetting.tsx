// 節の大きさの選び方のコンポーネント（設定の項目 node-size のビュー）: 伸びる・N 字で折り返す・N 字で固定から選ぶ。
// 既定を選べば値を消す

import { NO_REFUSAL, type SettingControlProps, useMessages } from "../../../plugin-api/ui"
import { settingOr } from "../../base"
import { compactControlClass, controlClass, SettingLine, useRefusedLabel } from "../../base/ui"
import { kit } from "./kit"
import { DEFAULT_NODE_SIZE, NODE_SIZES, type NodeSize, sizeRule } from "./size"

// 選び方の名前を引く関数
function useSizeName() {
  const t = useMessages(kit)
  return (size: NodeSize) => {
    const { mode, chars } = sizeRule(size)
    return mode === "grow" ? t("Grows") : t(mode === "wrap" ? "Wraps at {n}" : "Fixed at {n}", { n: chars ?? 0 })
  }
}

const INHERIT = ""

// 選び方の選択（inherit を渡せば、先頭に「ページを継承（その選び方）」を置き、それを選ぶと undefined）。refused が理由を返す選び方は、押せなくして名前に理由を添える
export function NodeSizeSelect({
  label,
  value,
  inherit,
  refused = () => NO_REFUSAL,
  compact = false,
  onChange,
}: {
  label: string
  compact?: boolean // 中身の幅だけにする（設定の項目の行で、ほかの入力と並べるとき）
  value: NodeSize | undefined
  inherit?: { size: NodeSize }
  refused?: (size: NodeSize) => string | typeof NO_REFUSAL
  onChange: (value: NodeSize | undefined) => void
}) {
  const t = useMessages(kit)
  const name = useSizeName()
  const refusedLabel = useRefusedLabel()
  return (
    <select
      aria-label={label}
      className={compact ? compactControlClass : controlClass}
      value={value ?? INHERIT}
      onChange={e => {
        const picked = NODE_SIZES.find(s => s === e.target.value)
        onChange(picked)
      }}
    >
      {inherit && <option value={INHERIT}>{t("Inherit from page ({size})", { size: name(inherit.size) })}</option>}
      {NODE_SIZES.map(s => {
        const why = s === value ? NO_REFUSAL : refused(s)
        return (
          <option key={s} value={s} disabled={why !== NO_REFUSAL}>
            {refusedLabel(name(s), why)}
          </option>
        )
      })}
    </select>
  )
}

export function NodeSizeSetting({
  label,
  help,
  value,
  inherited: given,
  refused,
  onChange,
  onReset,
}: SettingControlProps<NodeSize>) {
  const inherited = settingOr(given, DEFAULT_NODE_SIZE)
  return (
    <SettingLine label={label} help={help}>
      <NodeSizeSelect
        label={label}
        compact
        value={settingOr(value, inherited)}
        refused={refused}
        onChange={v => (v === undefined || v === inherited ? onReset() : onChange(v))}
      />
    </SettingLine>
  )
}
