// 郵便箱の画面が描く物に、使い方のツアー「郵便の読み方」のランドマーク（tour.ts）を付ける ref と、その準備。
// 準備は、描いているスクリーンの選んでいる郵便とタブだけを替える（郵便を見たことにはしない。スポットを離れると、入れた値のままなら前に戻す）
import { useMemo } from "react"
import { NO_STATE } from "../../../core/def/plugin-state"
import { useReadPluginState, useResetPluginState, useSetPluginState } from "../../../ui/plugin-state-hooks"
import { INBOX_QUESTION } from "../answer-sheet/question-mail"
import { kit } from "../kit"
import { useLandmarkPrepare, useLandmarkRef } from "../landmark/landmarks"
import { putForLandmark } from "../landmark/prepared-value"
import { INBOX_AI_TAB_TO_OPEN_LANDMARK, INBOX_QUESTION_TAB_TO_OPEN_LANDMARK } from "../usage-tour/press-landmarks"
import { useInboxRows } from "./hooks"
import { FIRST_TAB, isOutboxTab, type MailboxTab, OUTBOX_LETTER_TAB } from "./inbox"
import type { Mail } from "./mail"
import { MAILBOX_PICKED, MAILBOX_TAB } from "./states"
import {
  INBOX_LIST_LANDMARK,
  INBOX_QUESTION_TAB_LANDMARK,
  INBOX_TABS_LANDMARK,
  MAIL_OPENED_LANDMARK,
  MAILBOX_WHOLE_LANDMARK,
  OUTBOX_WRITE_LANDMARK,
} from "./tour"

type Ref<E> = (el: E | null) => void

function both<E>(a: Ref<E>, b: Ref<E>): Ref<E> {
  return el => {
    a(el)
    b(el)
  }
}

// ランドマークごとの ref: whole は郵便箱の画面の根、tabs はタブの並び、list は一覧を包む箱、opened は右の郵便、question は区分「質問」のタブ、write は［書く］。
// toQuestion・toAI は、ほかのタブを出している間の区分「質問」「AI」のタブ。
// rows は今のタブの受信トレイの行（送信箱のタブでは空）
export function useMailTourRefs(rows: readonly Mail[]) {
  const readPicked = useReadPluginState(kit, MAILBOX_PICKED)
  const setPicked = useSetPluginState(kit, MAILBOX_PICKED)
  const resetPicked = useResetPluginState(kit, MAILBOX_PICKED)
  const readTab = useReadPluginState(kit, MAILBOX_TAB)
  const setTab = useSetPluginState(kit, MAILBOX_TAB)
  const firstTabRows = useInboxRows(FIRST_TAB)
  // 今のタブで何も選んでいなければ、最初の郵便を選ぶ（郵便が無ければ何もしない）。送信箱のタブなら、初めのタブの受信トレイにしてから選ぶ
  const pickFirst = () => {
    const toInbox = isOutboxTab(readTab())
    const shown = toInbox ? firstTabRows : rows
    const back = toInbox ? putForLandmark(() => readTab(), setTab, FIRST_TAB) : () => {}
    const first = shown[0]
    const was = readPicked()
    if (!first || shown.some(m => m.id === was)) return back
    const unpick = putForLandmark<string | typeof NO_STATE>(
      () => readPicked(),
      v => (v === NO_STATE ? resetPicked() : setPicked(v)),
      first.id,
    )
    return () => {
      unpick()
      back()
    }
  }
  const showTab = (tab: MailboxTab) => () => putForLandmark(() => readTab(), setTab, tab)
  const list = useLandmarkRef<HTMLDivElement>(INBOX_LIST_LANDMARK.id)
  const listPrepare = useLandmarkPrepare<HTMLDivElement>(INBOX_LIST_LANDMARK.id, pickFirst)
  const opened = useLandmarkRef<HTMLElement>(MAIL_OPENED_LANDMARK.id)
  const openedPrepare = useLandmarkPrepare<HTMLElement>(MAIL_OPENED_LANDMARK.id, pickFirst)
  const question = useLandmarkRef<HTMLButtonElement>(INBOX_QUESTION_TAB_LANDMARK.id)
  const questionPrepare = useLandmarkPrepare<HTMLButtonElement>(
    INBOX_QUESTION_TAB_LANDMARK.id,
    showTab({ section: INBOX_QUESTION.id }),
    INBOX_LIST_LANDMARK.id,
  )
  const toQuestion = useLandmarkRef<HTMLButtonElement>(INBOX_QUESTION_TAB_TO_OPEN_LANDMARK.id)
  const write = useLandmarkRef<HTMLButtonElement>(OUTBOX_WRITE_LANDMARK.id)
  const writePrepare = useLandmarkPrepare<HTMLButtonElement>(
    OUTBOX_WRITE_LANDMARK.id,
    showTab(OUTBOX_LETTER_TAB),
    INBOX_LIST_LANDMARK.id,
  )
  return {
    whole: useLandmarkRef<HTMLElement>(MAILBOX_WHOLE_LANDMARK.id),
    tabs: useLandmarkRef<HTMLDivElement>(INBOX_TABS_LANDMARK.id),
    list: useMemo(() => both(list, listPrepare), [list, listPrepare]),
    opened: useMemo(() => both(opened, openedPrepare), [opened, openedPrepare]),
    question: useMemo(() => both(question, questionPrepare), [question, questionPrepare]),
    toQuestion: useMemo(
      () => both(both(question, questionPrepare), toQuestion),
      [question, questionPrepare, toQuestion],
    ),
    toAI: useLandmarkRef<HTMLButtonElement>(INBOX_AI_TAB_TO_OPEN_LANDMARK.id),
    write: useMemo(() => both(write, writePrepare), [write, writePrepare]),
  }
}
