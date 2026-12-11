// 列の型と、（数の列だけ）空を 0 にするか: 列の設定の行と、インポートのプレビューの列の頭で使う
import { useMessages } from "../../../../plugin-api/ui"
import { controlClass } from "../../../base/ui"
import { kit } from "../kit"
import styles from "./DataDialog.module.css"
import type { ColumnKind } from "./draft"
import type { ColumnType } from "./table"

export function ColumnTypeFields({
  kind,
  label,
  onChange,
}: {
  kind: ColumnKind
  label?: string // どの列かを読み上げに添える（列の名前）
  onChange: (next: ColumnKind) => void
}) {
  const t = useMessages(kit)
  const named = (s: string) => (label ? `${label}: ${s}` : s)
  return (
    <>
      <select
        className={controlClass}
        aria-label={named(t("Column type"))}
        value={kind.type}
        onChange={e => {
          onChange({ ...kind, type: e.target.value as ColumnType })
        }}
      >
        <option value="number">{t("Number")}</option>
        <option value="text">{t("Text")}</option>
      </select>
      <label className={styles.zero} data-hidden={kind.type !== "number"}>
        <input
          type="checkbox"
          checked={kind.required !== true}
          disabled={kind.type !== "number"}
          onChange={e => onChange(e.target.checked ? { type: kind.type } : { type: kind.type, required: true })}
        />
        {t("Empty is 0")}
      </label>
    </>
  )
}
