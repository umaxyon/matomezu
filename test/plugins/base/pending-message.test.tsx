// 承認待ちの AI 間メッセージ: 受け手の行の吹き出し（承認待ちがあるときだけ出る）と、確認のダイアログ（承認・キャンセル。閉じるだけなら何も頼まない）
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { PENDING_MESSAGE_DIALOG } from "../../../web/src/plugins/base/participant/dialogs"
import { PendingBalloon } from "../../../web/src/plugins/base/participant/PendingBalloon"
import { PendingMessageDialog } from "../../../web/src/plugins/base/participant/PendingMessageDialog"
import { WAIT_NUDGE_MAIL } from "../../../web/src/plugins/base/wait-nudge/mail"
import { WaitNudgeActions } from "../../../web/src/plugins/base/wait-nudge/WaitNudgeActions"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import type { PendingMessage } from "../../../web/src/store/host-state"
import { DialogViewScope } from "../../../web/src/ui/dialog-view-scope"
import { MatomezuProvider } from "../../../web/src/ui/store-context"

afterEach(cleanup)

const message: PendingMessage = {
  id: "m1",
  receiver: "p-receiver",
  senderRoom: "ひよこ",
  senderHost: "h-id",
  senderHostName: "macbook",
  body: "確認してください",
  at: "2026-11-25T00:00:00Z",
}

function setup(answers: [string, string][]) {
  const store = createMatomezu({
    books: [],
    lang: "ja",
    plugins: BUILTIN_UI,
    messageHost: {
      answer: async (id, answer) => {
        answers.push([id, answer])
      },
    },
  })
  return store
}

function renderDialog(store: ReturnType<typeof setup>, onClose: () => void = () => {}) {
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <DialogViewScope>
        <PendingMessageDialog args={{ message: "m1" }} onClose={onClose} />
      </DialogViewScope>
    </MatomezuProvider>,
  )
}

test("承認待ちが無ければ吹き出しは出ず、届くと受け手の行に出る", () => {
  const store = setup([])
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <PendingBalloon receiver="p-receiver" />
    </MatomezuProvider>,
  )
  expect(screen.queryByRole("button", { name: "承認待ちのメッセージ", hidden: true })).toBeNull()
  act(() => store.setPendingMessages([message]))
  expect(screen.getByRole("button", { name: "承認待ちのメッセージ", hidden: true })).toBeTruthy()
})

test("待ち催促の承認待ちは AI なら部屋名、利用者なら該当するホストの利用者を示し、承認後も空の送り手を出さない", () => {
  const store = setup([])
  store.setPendingMessages([message, { ...message, id: "m2", senderRoom: "", senderHostName: "pc" }])
  const mail = {
    id: "nudge",
    mail: WAIT_NUDGE_MAIL.id,
    from: "matomezu",
    senderKind: "matomezu" as const,
    sentAt: message.at,
    order: 1,
    props: {
      workroom: "w",
      room: "あ",
      work: { subject: "@matomezu/taskboard:ticket", id: "t" },
      workTitle: "T",
      minutes: 60,
      waits: [
        { kind: "message", key: "message:m1", message: "m1", senderRoom: "ひよこ" },
        { kind: "message", key: "message:m2", message: "m2", senderRoom: "" },
      ],
    },
  }
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <WaitNudgeActions mail={mail} />
    </MatomezuProvider>,
  )
  expect(screen.getByText("ひよこ からの承認待ちのメッセージ")).toBeTruthy()
  expect(screen.getByText("pc の利用者 からの承認待ちのメッセージ")).toBeTruthy()
  act(() => store.setPendingMessages([]))
  expect(screen.getByText("承認待ちのメッセージ")).toBeTruthy()
  expect(screen.getByText("ひよこ からの承認待ちのメッセージ")).toBeTruthy()
})

test("ダイアログは送り手のワークルームとホストエイリアスと本文を出し、承認を頼んで閉じる", async () => {
  const answers: [string, string][] = []
  const store = setup(answers)
  store.setPendingMessages([message])
  let closed = 0
  renderDialog(store, () => closed++)
  expect(screen.getByText("確認してください")).toBeTruthy()
  expect(screen.getByText("送り手: macbook の ひよこ")).toBeTruthy()
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "承認", hidden: true }))
  })
  expect(answers).toEqual([["m1", "approve"]])
  expect(closed).toBe(1)
})

test("キャンセルは cancel を頼む", async () => {
  const answers: [string, string][] = []
  const store = setup(answers)
  store.setPendingMessages([message])
  renderDialog(store)
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "キャンセル", hidden: true }))
  })
  expect(answers).toEqual([["m1", "cancel"]])
})

test("ダイアログを閉じるだけなら、何も頼まずに閉じる（吹き出しは残る）", async () => {
  const answers: [string, string][] = []
  const store = setup(answers)
  store.setPendingMessages([message])
  let closed = 0
  renderDialog(store, () => closed++)
  // 外側を押して閉じる（押し始めも外側）
  const dialog = document.querySelector("dialog") as HTMLElement
  await act(async () => {
    fireEvent.pointerDown(dialog)
    fireEvent.click(dialog)
  })
  expect(answers).toEqual([])
  expect(closed).toBe(1)
})

test("ダイアログは、何を見せているか（鳥レンジ表示対象）を答えない（送り先の AI は、承認の前に届いた事を view で知れない）", () => {
  expect(PENDING_MESSAGE_DIALOG.content).toBeUndefined()
})
