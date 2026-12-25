// 使い方のツアー「郵便の読み方」のランドマークの準備（base/mail/tour-refs.tsx）: 一覧を指すスポットは、何も選んでいなければ最初の郵便を選び（見たことにはしない）、
// 質問のタブ・［書く］を指すスポットはそのタブにする。スポットを離れると、前の選んでいる郵便とタブに戻す
import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import { NO_STATE } from "../../../web/src/core/def/plugin-state"
import { INBOX_QUESTION } from "../../../web/src/plugins/base/answer-sheet/question-mail"
import { MAIL, mailboxOf } from "../../../web/src/plugins/base/mail"
import { FIRST_TAB, type MailboxTab, OUTBOX_LETTER_TAB } from "../../../web/src/plugins/base/mail/inbox"
import type { Mail } from "../../../web/src/plugins/base/mail/mail"
import { MAILBOX_SCREEN } from "../../../web/src/plugins/base/mail/screen"
import { MAILBOX_PICKED, MAILBOX_TAB } from "../../../web/src/plugins/base/mail/states"
import {
  INBOX_LIST_LANDMARK,
  INBOX_QUESTION_TAB_LANDMARK,
  MAIL_OPENED_LANDMARK,
  OUTBOX_WRITE_LANDMARK,
} from "../../../web/src/plugins/base/mail/tour"
import { startPlaceOf, TOUR_RUN, type TourRun } from "../../../web/src/plugins/base/tour-run/state"
import { CONTENT_AREA, CONTROL_CENTER_SCREEN } from "../../../web/src/plugins/control-center/control-center"
import { MAILBOX_AREA } from "../../../web/src/plugins/control-center/slots"
import { pluginValueOf, WINDOW_PLACE } from "../../../web/src/store/plugin-state"
import { SAMPLE_BOOKS } from "../../sample-books"
import { renderScreen } from "../../screen"
import { worldRows } from "../../support"

// 窓の中で見えているかは大きさで測るので、テストの間はどの要素にも大きさを持たせる。鳥が描き直し続けないよう、動きを減らす設定にする
const rect = HTMLElement.prototype.getBoundingClientRect
const media = globalThis.matchMedia
beforeAll(() => {
  HTMLElement.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 10, 10)
  globalThis.matchMedia = (query: string) =>
    Object.defineProperty(media(query), "matches", { value: query.includes("reduced-motion") })
})
afterAll(() => {
  HTMLElement.prototype.getBoundingClientRect = rect
  globalThis.matchMedia = media
})
afterEach(cleanup)

type Store = ReturnType<typeof renderScreen>

const letter: Mail = {
  id: "a1",
  mail: "@matomezu/base:letter",
  senderKind: "ai",
  from: "claude",
  sentAt: "2026-11-24T00:00:00.000Z",
  props: { title: "知らせ", body: "本文" },
  order: 1,
}

const controlCenter = (store: Store) =>
  store.state.getState().window.screens.find(s => s.def === CONTROL_CENTER_SCREEN.id)!.id
const values = (store: Store) => store.state.getState().pluginValues
const picked = (store: Store) => pluginValueOf(values(store), controlCenter(store), MAILBOX_PICKED) ?? NO_STATE
const tab = (store: Store) => pluginValueOf(values(store), controlCenter(store), MAILBOX_TAB) ?? FIRST_TAB
const seen = (store: Store) => !!mailboxOf(store.state.getState().records).find(m => m.id === letter.id)?.seenAt

async function frames() {
  for (let i = 0; i < 3; i++) await act(() => new Promise<void>(done => requestAnimationFrame(() => done())))
}

async function start(mails: readonly Mail[], startTab?: MailboxTab, before?: (store: Store) => Promise<void>) {
  const store = renderScreen()
  act(() =>
    store.receive(
      {
        ...worldRows(SAMPLE_BOOKS),
        settings: {},
        records: { [MAIL.id]: Object.fromEntries(mails.map(m => [m.id, m])) },
      },
      [],
    ),
  )
  if (startTab) act(() => store.setPluginState(MAILBOX_TAB.id, controlCenter(store), startTab))
  await before?.(store)
  const view = MAILBOX_SCREEN.id
  const run: TourRun = {
    key: "k",
    spots: [
      { text: "一覧です", landmark: INBOX_LIST_LANDMARK.id, view },
      { text: "開いた郵便です", landmark: MAIL_OPENED_LANDMARK.id, view },
      { text: "質問です", landmark: INBOX_QUESTION_TAB_LANDMARK.id, view },
      { text: "書きます", landmark: OUTBOX_WRITE_LANDMARK.id, view },
      { text: "おしまい" },
    ],
    at: 0,
    seen: 1,
    asking: false,
    tourScreen: "none",
    from: startPlaceOf(store.state.getState().window),
  }
  act(() => store.setPluginState(TOUR_RUN.id, WINDOW_PLACE, run))
  await frames()
  return store
}
const next = async () => {
  fireEvent.click(within(screen.getByRole("dialog", { name: "ツアー" })).getByRole("button", { name: "次へ" }))
  await frames()
}

test("一覧と開いた郵便を指すスポットは最初の郵便を選ぶが、見たことにはしない。離れると選んでいないのに戻す", async () => {
  const store = await start([letter])
  expect(picked(store)).toBe(letter.id)
  expect(seen(store)).toBe(false)
  await next()
  expect(picked(store)).toBe(letter.id)
  expect(seen(store)).toBe(false)
  await next()
  expect(picked(store)).toBe(NO_STATE)
  expect(seen(store)).toBe(false)
})

test("質問のタブを指すスポットは質問の区分に、［書く］を指すスポットは送信箱にし、離れると前のタブに戻す", async () => {
  const store = await start([letter])
  await next()
  await next()
  expect(tab(store)).toEqual({ section: INBOX_QUESTION.id })
  await next()
  expect(tab(store)).toEqual(OUTBOX_LETTER_TAB)
  await next()
  expect(tab(store)).toEqual(FIRST_TAB)
})

test("郵便が無ければ、一覧を指すスポットは何も選ばない", async () => {
  const store = await start([])
  expect(picked(store)).toBe(NO_STATE)
  expect(screen.queryByText("（指す物は今の画面に出ていません）")).toBeNull()
})

test("送信箱のタブから始めると、一覧を指すスポットは初めのタブにして最初の郵便を選び、離れると送信箱に戻す", async () => {
  const store = await start([letter], OUTBOX_LETTER_TAB)
  expect(tab(store)).toEqual(FIRST_TAB)
  expect(picked(store)).toBe(letter.id)
  expect(seen(store)).toBe(false)
  await next()
  await next()
  expect(picked(store)).toBe(NO_STATE)
  await next()
  await next()
  expect(tab(store)).toEqual(OUTBOX_LETTER_TAB)
})

test("一覧を指すスポットは最初の郵便の範囲を出し、離れると、選んでいた郵便と見ていた範囲に戻す", async () => {
  const mails = Array.from({ length: 95 }, (_, i) => ({ ...letter, id: `m${i}`, order: i + 1 }))
  const range = (text: string) => expect(screen.getByText(text)).toBeTruthy()
  const store = await start(mails, undefined, async store => {
    act(() => store.setPluginState(CONTENT_AREA.id, controlCenter(store), MAILBOX_AREA))
    act(() => store.setPluginState(MAILBOX_PICKED.id, controlCenter(store), "gone"))
    await frames()
    fireEvent.click(screen.getByRole("button", { name: "古い郵便" }))
    fireEvent.click(screen.getByRole("button", { name: "古い郵便" }))
    range("61–90 / 95")
  })
  range("1–30 / 95")
  expect(picked(store)).toBe("m94")
  await next()
  range("1–30 / 95")
  // 質問のタブを指してから離れ、おしまいまで進む
  await next()
  await next()
  await next()
  expect(picked(store)).toBe("gone")
  range("61–90 / 95")
})
