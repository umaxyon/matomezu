// プロジェクト作成ステッパーの段の並び: 段ごとの丸（済んだ段はチェック、今の段は塗って強調、先の段は番号。最後の完了の段は星）と名前を、線でつないで横に並べる
import styles from "./ProjectCreate.module.css"

// steps は段の並び（id と名前）。at は今の段の番号（0 から）
export function StepperBar({ steps, at }: { steps: readonly { id: string; title: string }[]; at: number }) {
  const last = steps.length - 1
  return (
    <ol className={styles.stepper}>
      {steps.map(({ id, title }, i) => {
        const state = i < at ? "done" : i === at ? "current" : "ahead"
        return (
          <li
            key={id}
            className={styles.step}
            data-state={state}
            aria-current={state === "current" ? "step" : undefined}
          >
            <span className={styles.stepMark} aria-hidden="true">
              {state === "done" ? "✓" : i === last ? "★" : String(i + 1)}
            </span>
            <span className={styles.stepTitle}>{title}</span>
          </li>
        )
      })}
    </ol>
  )
}
