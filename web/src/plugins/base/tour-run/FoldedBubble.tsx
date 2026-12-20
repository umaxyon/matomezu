// 畳んだツアーの吹き出し: 鳥の止まる所と、前へ（◀）・n / m・次へか終わる（▶）・開く（□）だけを 1 行に出す
import type { ReactNode, RefObject } from "react"
import { useMessages } from "../../../ui/i18n"
import { kit } from "../kit"
import styles from "./Tour.module.css"

export function FoldedBubble({
  bird,
  at,
  count,
  previous,
  next,
  onPrevious,
  onNext,
  onUnfold,
}: {
  bird: ReactNode // 鳥の止まる所
  at: number // 見せているスポット（0 から）
  count: number // スポットの数
  previous: RefObject<HTMLButtonElement | null>
  next: RefObject<HTMLButtonElement | null>
  onPrevious: () => void
  onNext: () => void // 次へ（最後のスポットなら終わる）
  onUnfold: () => void
}) {
  const t = useMessages(kit)
  const last = at === count - 1
  return (
    <div className={styles.folded}>
      {bird}
      <button
        ref={previous}
        type="button"
        className={styles.foldedStep}
        aria-label={t("Previous spot")}
        disabled={at === 0}
        onClick={onPrevious}
      >
        ◀
      </button>
      <span className={styles.count}>
        {at + 1} / {count}
      </span>
      <button
        ref={next}
        type="button"
        className={styles.foldedStep}
        aria-label={last ? t("Finish the tour") : t("Next spot")}
        onClick={onNext}
      >
        ▶
      </button>
      <button type="button" className={styles.foldedStep} aria-label={t("Unfold the tour bubble")} onClick={onUnfold}>
        □
      </button>
    </div>
  )
}
