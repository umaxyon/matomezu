// 郵便箱の画面が描く物に、使い方のツアー「郵便の読み方」のランドマーク（tour.ts）を付ける ref と、その準備。ツアーの場面で利用者が押すランドマーク（usage-tour/press-landmarks.ts）も付ける。
// 準備は、描いているスクリーンの選んでいる郵便・タブ・チェックだけを替える（郵便を見たことにはしない。スポットを離れると、入れた値のままなら前に戻す）。
// ツアー用の郵便があれば（tour-data.ts）それを選び、無ければタブの最初の郵便を選ぶ
import { useCallback, useMemo } from "react"
import { NO_STATE } from "../../../core/def/plugin-state"
import { useReadPluginState, useResetPluginState, useSetPluginState } from "../../../ui/plugin-state-hooks"
import { TOUR_ANSWER_SHEET_OPEN } from "../answer-sheet"
import { INBOX_QUESTION, questionMailOf } from "../answer-sheet/question-mail"
import { kit } from "../kit"
import { useLandmarkPrepare, useLandmarkRef } from "../landmark/landmarks"
import { putForLandmark } from "../landmark/prepared-value"
import { useTourMade } from "../tour-run/hooks"
import { useIsTourMail } from "../usage-tour/last-made"
import {
  INBOX_AI_TAB_TO_OPEN_LANDMARK,
  INBOX_QUESTION_TAB_TO_OPEN_LANDMARK,
  TOUR_MAIL_OPEN_LANDMARK,
  TOUR_MAIL_ROW_LANDMARK,
} from "../usage-tour/press-landmarks"
import { useInboxRows, useMailbox } from "./hooks"
import { FIRST_TAB, isOutboxTab, type MailboxTab, OUTBOX_LETTER_TAB } from "./inbox"
import { INBOX_AI, INBOX_USER } from "./inbox-section"
import type { Mail } from "./mail"
import { MAILBOX_PICKED, MAILBOX_REVEAL, MAILBOX_TAB } from "./states"
import {
  INBOX_AI_TAB_LANDMARK,
  INBOX_LIST_LANDMARK,
  INBOX_PEOPLE_TAB_LANDMARK,
  INBOX_QUESTION_TAB_LANDMARK,
  INBOX_TABS_LANDMARK,
  MAIL_CHECK_ALL_LANDMARK,
  MAIL_CHECK_LANDMARK,
  MAIL_OPEN_BUTTON_LANDMARK,
  MAIL_OPENED_LANDMARK,
  MAIL_REMOVE_CHECKED_LANDMARK,
  MAIL_ROW_LANDMARK,
  MAIL_SENDER_LINE_LANDMARK,
  MAIL_TEXT_LANDMARK,
  MAILBOX_WHOLE_LANDMARK,
  OUTBOX_WRITE_LANDMARK,
  QUESTION_OPEN_BUTTON_LANDMARK,
} from "./tour"
import { TOUR_MAILS_MAKE, TourMailsSchema } from "./tour-data"

type Ref<E> = (el: E | null) => void

function both<E>(a: Ref<E>, b: Ref<E>): Ref<E> {
  return el => {
    a(el)
    b(el)
  }
}

// ツアーが見せる郵便とレターの id（ツアー用データを作っていなければ、どれも無い）
interface TourMails {
  unread?: string
  read?: string
  person?: string
  draft?: string
  question?: string
}

function useTourMails(): TourMails {
  const mails = TourMailsSchema.safeParse(useTourMade(TOUR_MAILS_MAKE.id)).data
  const opened = useTourMade(TOUR_ANSWER_SHEET_OPEN.id)
  const mailbox = useMailbox()
  if (!mails) return {}
  const { sheet } = (typeof opened === "object" && opened !== null ? opened : {}) as { sheet?: unknown }
  const question = mailbox.find(m => sheet !== undefined && questionMailOf(m.props)?.sheet === sheet)
  return { ...mails, ...(question ? { question: question.id } : {}) }
}

// 郵便箱の画面の ref: whole は画面の根（どのランドマークの準備も、いつも描かれているここに結ぶ）、tabs はタブの並び、tab は区分 section のタブ（on は、それを開いているか）、
// list は一覧を包む箱、opened は右の郵便、write は［書く］。rows は今のタブの受信トレイの行（送信箱のタブでは空）、check は郵便 id だけをチェックし、戻す関数を返す。
// showBefore は、一覧を、郵便 id を見せる前の範囲に戻す
export function useMailTourRefs(
  rows: readonly Mail[],
  check: (id: string) => () => void,
  showBefore: (id: string) => void,
) {
  const made = useTourMails()
  const readPicked = useReadPluginState(kit, MAILBOX_PICKED)
  const setPicked = useSetPluginState(kit, MAILBOX_PICKED)
  const resetPicked = useResetPluginState(kit, MAILBOX_PICKED)
  const setReveal = useSetPluginState(kit, MAILBOX_REVEAL)
  const readTab = useReadPluginState(kit, MAILBOX_TAB)
  const setTab = useSetPluginState(kit, MAILBOX_TAB)
  const firstTabRows = useInboxRows(FIRST_TAB)
  const showTab = (tab: MailboxTab) => () => putForLandmark(() => readTab(), setTab, tab)
  const pick = (id: string | undefined) => {
    if (id === undefined || readPicked() === id) return () => {}
    const unpick = putForLandmark<string | typeof NO_STATE>(
      () => readPicked(),
      v => (v === NO_STATE ? resetPicked() : setPicked(v)),
      id,
    )
    setReveal(id)
    return () => {
      unpick()
      showBefore(id)
    }
  }
  // タブ tab にして、その中の郵便（レター）id を選ぶ（id が無ければタブだけ）
  const showMail = (tab: MailboxTab, id: string | undefined) => () => {
    const back = showTab(tab)()
    const unpick = pick(id)
    return () => {
      unpick()
      back()
    }
  }
  // ツアー用の郵便を選ぶ。無ければ、今のタブで何も選んでいないときに最初の郵便を選ぶ（送信箱のタブなら、初めのタブの受信トレイにしてから）
  const pickFirst = () => {
    if (made.unread !== undefined) return showMail(FIRST_TAB, made.unread)()
    const toInbox = isOutboxTab(readTab())
    const shown = toInbox ? firstTabRows : rows
    const back = toInbox ? showTab(FIRST_TAB)() : () => {}
    const was = readPicked()
    const unpick = shown.some(m => m.id === was) ? () => {} : pick(shown[0]?.id)
    return () => {
      unpick()
      back()
    }
  }
  // チェックした郵便を消すボタンは、読んだ郵便をチェックして押せる様子にする
  const checkRead = () => {
    const back = pickFirst()
    const uncheck = made.read === undefined ? () => {} : check(made.read)
    return () => {
      uncheck()
      back()
    }
  }
  const question: MailboxTab = { section: INBOX_QUESTION.id }
  const people: MailboxTab = { section: INBOX_USER.id }
  const listed = INBOX_LIST_LANDMARK.id
  const prepares = [
    useLandmarkPrepare<HTMLElement>(INBOX_AI_TAB_LANDMARK.id, showTab(FIRST_TAB), listed),
    useLandmarkPrepare<HTMLElement>(INBOX_LIST_LANDMARK.id, pickFirst),
    useLandmarkPrepare<HTMLElement>(MAIL_ROW_LANDMARK.id, pickFirst),
    useLandmarkPrepare<HTMLElement>(MAIL_CHECK_LANDMARK.id, pickFirst),
    useLandmarkPrepare<HTMLElement>(MAIL_CHECK_ALL_LANDMARK.id, pickFirst),
    useLandmarkPrepare<HTMLElement>(MAIL_REMOVE_CHECKED_LANDMARK.id, checkRead),
    useLandmarkPrepare<HTMLElement>(MAIL_OPENED_LANDMARK.id, pickFirst),
    useLandmarkPrepare<HTMLElement>(MAIL_SENDER_LINE_LANDMARK.id, pickFirst),
    useLandmarkPrepare<HTMLElement>(MAIL_TEXT_LANDMARK.id, pickFirst),
    useLandmarkPrepare<HTMLElement>(MAIL_OPEN_BUTTON_LANDMARK.id, pickFirst),
    useLandmarkPrepare<HTMLElement>(INBOX_QUESTION_TAB_LANDMARK.id, showMail(question, made.question), listed),
    useLandmarkPrepare<HTMLElement>(QUESTION_OPEN_BUTTON_LANDMARK.id, showMail(question, made.question)),
    useLandmarkPrepare<HTMLElement>(INBOX_PEOPLE_TAB_LANDMARK.id, showMail(people, made.person), listed),
    useLandmarkPrepare<HTMLElement>(OUTBOX_WRITE_LANDMARK.id, showMail(OUTBOX_LETTER_TAB, made.draft), listed),
  ]
  const whole = useLandmarkRef<HTMLElement>(MAILBOX_WHOLE_LANDMARK.id)
  const aiTab = useLandmarkRef<HTMLButtonElement>(INBOX_AI_TAB_LANDMARK.id)
  const questionTab = useLandmarkRef<HTMLButtonElement>(INBOX_QUESTION_TAB_LANDMARK.id)
  const peopleTab = useLandmarkRef<HTMLButtonElement>(INBOX_PEOPLE_TAB_LANDMARK.id)
  const tabs: Readonly<Record<string, Ref<HTMLButtonElement>>> = useMemo(
    () => ({ [INBOX_AI.id]: aiTab, [INBOX_QUESTION.id]: questionTab, [INBOX_USER.id]: peopleTab }),
    [aiTab, questionTab, peopleTab],
  )
  // 開いていないタブは、ツアーの場面で利用者が押すランドマークにもなる
  const toAI = useLandmarkRef<HTMLButtonElement>(INBOX_AI_TAB_TO_OPEN_LANDMARK.id)
  const toQuestion = useLandmarkRef<HTMLButtonElement>(INBOX_QUESTION_TAB_TO_OPEN_LANDMARK.id)
  const closedTabs: Readonly<Record<string, Ref<HTMLButtonElement>>> = useMemo(
    () => ({ ...tabs, [INBOX_AI.id]: both(aiTab, toAI), [INBOX_QUESTION.id]: both(questionTab, toQuestion) }),
    [tabs, aiTab, questionTab, toAI, toQuestion],
  )
  return {
    // biome-ignore lint/correctness/useExhaustiveDependencies: 中の ref はどれも描き直しで替わらない
    whole: useCallback((el: HTMLElement | null) => {
      for (const ref of [whole, ...prepares]) ref(el)
    }, []),
    tabs: useLandmarkRef<HTMLDivElement>(INBOX_TABS_LANDMARK.id),
    tab: (section: string, on: boolean) => (on ? tabs : closedTabs)[section],
    list: useLandmarkRef<HTMLDivElement>(INBOX_LIST_LANDMARK.id),
    opened: useLandmarkRef<HTMLElement>(MAIL_OPENED_LANDMARK.id),
    write: useLandmarkRef<HTMLButtonElement>(OUTBOX_WRITE_LANDMARK.id),
  }
}

// 一覧の行の ref: ツアー用のまだ読んでいない郵便の行だけが、行とチェックのランドマークになる。
// ツアーの場面が最後に届けた郵便の行は、選んでいない（picked でない）間、利用者が押すランドマークになる
export function useMailRowTour(
  mail: string,
  picked: boolean,
): { row?: Ref<HTMLElement>; check?: Ref<HTMLInputElement> } {
  const { unread } = useTourMails()
  const row = useLandmarkRef<HTMLElement>(MAIL_ROW_LANDMARK.id)
  const check = useLandmarkRef<HTMLInputElement>(MAIL_CHECK_LANDMARK.id)
  const toPress = useLandmarkRef<HTMLElement>(TOUR_MAIL_ROW_LANDMARK.id)
  const isTourMail = useIsTourMail()
  if (mail === unread) return { row, check }
  return !picked && isTourMail(mail) ? { row: toPress } : {}
}

// 開いた郵便 mail の ref: 送り手の行・題と本文と、ツアー用の郵便なら、ボタンの並び。firstOpen は、ツアーの場面が最後に届けた郵便の、開くボタンの 1 つめ
export function useMailReaderTour(mail: string) {
  const { unread, question } = useTourMails()
  const sender = useLandmarkRef<HTMLParagraphElement>(MAIL_SENDER_LINE_LANDMARK.id)
  const text = useLandmarkRef<HTMLDivElement>(MAIL_TEXT_LANDMARK.id)
  const open = useLandmarkRef<HTMLDivElement>(MAIL_OPEN_BUTTON_LANDMARK.id)
  const answer = useLandmarkRef<HTMLDivElement>(QUESTION_OPEN_BUTTON_LANDMARK.id)
  const toPress = useLandmarkRef<HTMLButtonElement>(TOUR_MAIL_OPEN_LANDMARK.id)
  const isTourMail = useIsTourMail()
  return {
    sender,
    text,
    buttons: mail === unread ? open : mail === question ? answer : undefined,
    firstOpen: isTourMail(mail) ? toPress : undefined,
  }
}
