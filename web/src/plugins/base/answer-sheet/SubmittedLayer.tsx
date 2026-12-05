// サブミットした直後の ✓ のレイヤー（スロット book-layers に置くウィジェット）: サブミットを押したステージを覆い、真ん中に ✓ と「回答済み」と、
// 問うたワーカーブックの作業のレコードへのリンク（WorkRecordLink）と［閉じる］を出す。ステージのページが替わったら消す（submitted.ts）
import { useCallback, useEffect } from "react"
import { NO_STATE } from "../../../core/def/plugin-state"
import { NO_STAGE, shownPageId } from "../../../core/stage"
import { useMessages } from "../../../ui/i18n"
import { usePluginState, useResetPluginState, useSetPluginState } from "../../../ui/plugin-state-hooks"
import { useMatomezuState } from "../../../ui/store-context"
import { useActions, useStage } from "../../../ui/view-hooks"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { WorkRecordLink } from "../record-open/WorkRecordLink"
import { ANSWER_SHEET_SETTLE } from "./index"
import { ANSWER_RECEIPT } from "./receipt"
import styles from "./SubmittedLayer.module.css"
import { NOT_SEEN, SUBMITTED_SHOWN, submittedShownNext } from "./submitted"

export function SubmittedLayer() {
  const t = useMessages(kit)
  const stage = useStage()
  const value = usePluginState(kit, SUBMITTED_SHOWN)
  const set = useSetPluginState(kit, SUBMITTED_SHOWN)
  const reset = useResetPluginState(kit, SUBMITTED_SHOWN)
  const shown = stage === NO_STAGE ? NOT_SEEN : shownPageId(stage.opened)
  const book = useMatomezuState(s =>
    value === NO_STATE
      ? undefined
      : ANSWER_RECEIPT.record.safeParse(s.records[ANSWER_RECEIPT.id]?.[value.receipt]).data?.book,
  )
  useEffect(() => {
    if (value === NO_STATE) return
    const next = submittedShownNext(value, shown)
    if (next === "clear") reset()
    else if (next !== value) set(next)
  }, [value, shown, set, reset])
  if (value === NO_STATE) return null
  return (
    <div className={styles.cover}>
      <div className={styles.column}>
        <div className={styles.body}>
          <span className={styles.mark} aria-hidden="true">
            ✓
          </span>
          <p className={styles.text}>{t("Answered")}</p>
          {book === undefined ? null : <WorkRecordLink book={book} />}
          <ActionButton onClick={() => reset()}>{t("Close")}</ActionButton>
        </div>
      </div>
    </div>
  )
}

// アンサーシート sheet（ブック book のクエスチョン。ページ pages）をサブミットし、通ったらこのステージに ✓ を出す関数。通ったか
export function useSubmitAnswers(): (sheet: string, book: string, pages: readonly string[]) => boolean {
  const actions = useActions()
  const set = useSetPluginState(kit, SUBMITTED_SHOWN)
  return useCallback(
    (sheet, book, pages) => {
      const done = actions.perform(ANSWER_SHEET_SETTLE.id, { sheet, book, outcome: "submitted" })
      if (done.ok) set({ receipt: sheet, gone: pages, seen: NOT_SEEN })
      return done.ok
    },
    [actions, set],
  )
}
