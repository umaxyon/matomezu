// ロックの切り替えのボタン（基本設定のダイアログの名前の行の右に置く）: 鍵のアイコンで今の値を見せ、押すと掛ける・外すを切り替える
import { LockIcon } from "./LockIcon"
import styles from "./LockToggle.module.css"

export function LockToggle({
  locked,
  label,
  onChange,
  disabled = false,
}: {
  locked: boolean
  disabled?: boolean // 掛け外しを行えないとき（認可ステップが止めているなど）
  label: string // ボタンの名前（読み上げと、ポインタを乗せたときに出す）
  onChange: (locked: boolean) => void
}) {
  return (
    <button
      type="button"
      className={styles.toggle}
      aria-label={label}
      aria-pressed={locked}
      title={label}
      disabled={disabled}
      onClick={() => onChange(!locked)}
    >
      <LockIcon open={!locked} />
    </button>
  )
}
