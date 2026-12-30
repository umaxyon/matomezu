// サブミットした直後のレイヤー（スロット book-layers に置くウィジェット）: サブミットを押したステージを覆う。常駐の答えを待つ間は「送っています」、
// 断られたら「送れませんでした」と［答えに戻る］［もう一度サブミット］（送り直しても通らないなら、その理由と［答えに戻る］だけ）を出す。
// 受け取られたら、真ん中に ✓ と「回答済み」と、問うたワーカーブックの作業のレコードへのリンク（WorkRecordLink）と［閉じる］を出す。ステージのページが替わったら消す（submitted.ts）。
// ［閉じる］は、ステージを分けていればこのステージを閉じ、分けていなければブックスクリーンを閉じる（ステージの下の行の閉じると同じ）。
// どちらも出せない（窓の最後の 1 枚）ときは ✓ だけを消す
import { useCallback, useEffect } from "react"
import { NO_STATE } from "../../../core/def/plugin-state"
import { NO_RECORD } from "../../../core/records"
import { NO_STAGE, shownPageId } from "../../../core/stage"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import {
  usePluginState,
  useReadPluginState,
  useResetPluginState,
  useSetPluginState,
} from "../../../ui/plugin-state-hooks"
import { useRecord } from "../../../ui/record-hooks"
import { useMatomezuState } from "../../../ui/store-context"
import { useActions, useAllowedOn, useCoreCatalog, useStage } from "../../../ui/view-hooks"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { PAGE_OPEN } from "../pages"
import { WORKROOM } from "../participant"
import { WorkRecordLink } from "../record-open/WorkRecordLink"
import { STAGE_CLOSE } from "../stage"
import { refusalToast } from "../utils/refusal"
import { BOOK_SCREEN_CLOSE } from "../window"
import { useCanSend } from "../window-io/hooks"
import { ANSWER_RECEIPT } from "./receipt"
import styles from "./SubmittedLayer.module.css"
import { ANSWER_SHEET_SETTLE } from "./settle"
import { ANSWER_SHEET } from "./sheet"
import { NOT_SEEN, resendOf, SUBMITTED_SHOWN, type SubmittedShown, submittedShownNext } from "./submitted"
import { TOUR_ANSWER_SHEET_SUBMIT } from "./tour"

export function SubmittedLayer() {
  const stage = useStage()
  const value = usePluginState(kit, SUBMITTED_SHOWN)
  const set = useSetPluginState(kit, SUBMITTED_SHOWN)
  const reset = useResetPluginState(kit, SUBMITTED_SHOWN)
  const shown = stage === NO_STAGE ? NOT_SEEN : shownPageId(stage.opened)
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
        <div className={styles.body} role="status">
          <Said value={value} />
        </div>
      </div>
    </div>
  )
}

function Said({ value }: { value: SubmittedShown }) {
  if (value.stage === "sending") return <Sending />
  if (value.stage === "submitted") return <Answered receipt={value.receipt} />
  return <Refused value={value} stage={value.stage} />
}

function Mark({ mark, text }: { mark: string; text: string }) {
  return (
    <>
      <span className={styles.mark} aria-hidden="true">
        {mark}
      </span>
      <p className={styles.text}>{text}</p>
    </>
  )
}

function Sending() {
  const t = useMessages(kit)
  return <Mark mark="…" text={t("Sending the answers")} />
}

function Answered({ receipt }: { receipt: string }) {
  const t = useMessages(kit)
  const reset = useResetPluginState(kit, SUBMITTED_SHOWN)
  const closeStage = useCommand(STAGE_CLOSE.id)
  const closeScreen = useCommand(BOOK_SCREEN_CLOSE.id)
  const answered = useRecord(ANSWER_RECEIPT.id, receipt)
  const close = () => {
    reset()
    if (closeStage.shown) closeStage.run()
    else if (closeScreen.shown) closeScreen.run()
  }
  return (
    <>
      <Mark mark="✓" text={t("Answered")} />
      {answered === NO_RECORD ? null : <WorkRecordLink book={answered.book} />}
      <ActionButton onClick={close}>{t("Close")}</ActionButton>
    </>
  )
}

const REFUSED_NOTE = {
  again: kit.message("Your answers are kept"),
  recheck: kit.message("Check the answers and submit again"),
  "not-asked": kit.message("This question no longer takes answers"),
  "no-workroom": kit.message("The workroom that asked is gone"),
} as const

function Refused({ value, stage }: { value: SubmittedShown; stage: "refused" | "recheck" }) {
  const t = useMessages(kit)
  const reset = useResetPluginState(kit, SUBMITTED_SHOWN)
  const submit = useSubmitAnswers()
  const openPage = useCommand(PAGE_OPEN.id)
  const stageNow = useStage()
  const sheet = useRecord(ANSWER_SHEET.id, value.receipt)
  const asker = useRecord(WORKROOM.id, sheet === NO_RECORD ? "" : sheet.workroom)
  const receipt = useRecord(ANSWER_RECEIPT.id, value.receipt)
  const book = sheet === NO_RECORD ? "" : sheet.book
  const allowed = useAllowedOn(ANSWER_SHEET_SETTLE.id, { sheet: value.receipt, book, outcome: "submitted" }).ok
  const canSend = useCanSend()
  const resend = resendOf(stage, { receipt: receipt !== NO_RECORD, sheet, workroom: asker !== NO_RECORD })
  if (resend === "received") return <Answered receipt={value.receipt} />
  // ステージがクエスチョンから隣のページへ移っていれば、クエスチョンの最初のページを開き直す
  const back = () => {
    const [first] = value.gone
    const shown = stageNow === NO_STAGE ? NOT_SEEN : shownPageId(stageNow.opened)
    reset()
    if (sheet !== NO_RECORD && first !== undefined && !value.gone.includes(shown)) openPage.run(first)
  }
  return (
    <>
      <Mark mark="!" text={t("The answers were not sent")} />
      <p className={styles.note}>{t(REFUSED_NOTE[resend])}</p>
      <div className={styles.buttons}>
        <ActionButton onClick={back}>{t("Back to the answers")}</ActionButton>
        {resend === "again" ? (
          <ActionButton primary disabled={!allowed || !canSend} onClick={() => submit(value.receipt, book, value.gone)}>
            {t("Submit again")}
          </ActionButton>
        ) : null}
      </div>
    </>
  )
}

// アンサーシート sheet（ブック book のクエスチョン。ページ pages）をサブミットし、このステージの覆いに様子を出す関数。常駐が受け取ったか。
// 答えが来る前に覆いが消えていれば（ステージを閉じた・ページを替えた）、覆いは出し直さず、断られたことをトーストで知らせる
export function useSubmitAnswers(): (sheet: string, book: string, pages: readonly string[]) => Promise<boolean> {
  const actions = useActions()
  const set = useSetPluginState(kit, SUBMITTED_SHOWN)
  const read = useReadPluginState(kit, SUBMITTED_SHOWN)
  const inTour = useMatomezuState(s => s.windowOnly)
  const catalog = useCoreCatalog()
  return useCallback(
    async (sheet, book, pages) => {
      const shown = { receipt: sheet, gone: pages, seen: NOT_SEEN }
      if (inTour) {
        const done = actions.perform(TOUR_ANSWER_SHEET_SUBMIT.id, { sheet, book })
        if (done.ok) set({ ...shown, stage: "submitted" })
        return done.ok
      }
      set({ ...shown, stage: "sending" })
      const done = await actions.performConfirmed(ANSWER_SHEET_SETTLE.id, { sheet, book, outcome: "submitted" })
      const now = read()
      if (now !== NO_STATE && now.receipt === sheet) {
        if (done.ok) set({ ...now, stage: "submitted" })
        else set({ ...shown, stage: "by" in done ? "refused" : "recheck" })
      } else if (!done.ok) actions.showToast(refusalToast(catalog, done, kit.message("The answers were not sent")))
      return done.ok
    },
    [actions, set, read, inTour, catalog],
  )
}
