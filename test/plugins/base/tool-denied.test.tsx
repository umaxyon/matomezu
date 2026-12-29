// 自動判定の断りのダイアログ: 断られた操作とわけを見せ、「印を消す」で印を消す。止まっていなくなったら閉じる
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { TOOL_DENIED_DIALOG } from "../../../web/src/plugins/base/participant/dialogs"
import { ToolDeniedDialog } from "../../../web/src/plugins/base/participant/ToolDeniedDialog"
import { WAIT_NUDGE_MAIL } from "../../../web/src/plugins/base/wait-nudge/mail"
import { WaitNudgeActions } from "../../../web/src/plugins/base/wait-nudge/WaitNudgeActions"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { DialogViewScope } from "../../../web/src/ui/dialog-view-scope"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { showFirstBook, worldRows } from "../../support"

afterEach(cleanup)

test("断られた操作とわけを見せ、「印を消す」は断りの id で頼む。消せなければ伝え、止まっていなくなると閉じる", async () => {
  const dismissed: string[] = []
  let fails = true
  let closed = 0
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    plugins: BUILTIN_UI,
    permissionHost: {
      call: async () => undefined,
      answer: async () => {},
      denied: async id =>
        id === "t1" ? { call: { kind: "command", text: "git push" }, why: "頼まれていない" } : undefined,
      dismiss: async id => {
        if (fails) throw new Error("no answer")
        dismissed.push(id)
        store.setToolDenials([])
      },
    },
  })
  store.setToolDenials([{ id: "t1", participant: "p1", at: "2026-12-23T00:00:00Z" }])
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <DialogViewScope>
        <ToolDeniedDialog args={{ denial: "t1" }} onClose={() => closed++} />
      </DialogViewScope>
    </MatomezuProvider>,
  )
  await waitFor(() => expect(document.body.textContent).toContain("git push"))
  expect(document.body.textContent).toContain("頼まれていない")
  const clear = screen.getByRole("button", { name: "印を消す", hidden: true })
  await act(async () => void fireEvent.click(clear))
  await waitFor(() => expect(document.body.textContent).toContain("印を消せませんでした"))
  expect(closed).toBe(0)
  fails = false
  await act(async () => void fireEvent.click(clear))
  await waitFor(() => expect(closed).toBeGreaterThan(0))
  expect(dismissed).toEqual(["t1"])
})

test("待ち催促の郵便の断りの行は、［開く］でダイアログを開き、止まっていなくなると「答えた」になる", () => {
  const store = createMatomezu({ lang: "ja", plugins: BUILTIN_UI })
  act(() => store.receive({ ...worldRows([]), settings: {}, records: {} }, []))
  showFirstBook(store)
  store.setToolDenials([{ id: "t1", participant: "p1", at: "2026-12-23T00:00:00Z" }])
  const mail = {
    id: "nudge",
    mail: WAIT_NUDGE_MAIL.id,
    from: "matomezu",
    senderKind: "matomezu" as const,
    sentAt: "2026-12-23T01:00:00Z",
    order: 1,
    props: {
      workroom: "w",
      room: "あ",
      work: { subject: "@matomezu/taskboard:ticket", id: "t" },
      workTitle: "T",
      minutes: 60,
      waits: [{ kind: "tool-denied", key: "tool-denied:t1", denial: "t1" }],
    },
  }
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <WaitNudgeActions mail={mail} />
    </MatomezuProvider>,
  )
  expect(document.body.textContent).toContain("自動モードに断られた")
  fireEvent.click(screen.getByRole("button", { name: "開く", hidden: true }))
  expect(store.state.getState().dialog).toMatchObject({ id: TOOL_DENIED_DIALOG.id, args: { denial: "t1" } })
  act(() => store.setToolDenials([]))
  expect(screen.queryByRole("button", { name: "開く", hidden: true })).toBeNull()
  expect(document.body.textContent).toContain("回答済み")
})

test("待ち催促の郵便が回答済みでも、断りが残っている間は、断りの行に［開く］を出す", () => {
  const store = createMatomezu({ lang: "ja", plugins: BUILTIN_UI })
  act(() => store.receive({ ...worldRows([]), settings: {}, records: {} }, []))
  showFirstBook(store)
  store.setToolDenials([{ id: "t1", participant: "p1", at: "2026-12-23T00:00:00Z" }])
  const mail = {
    id: "nudge",
    mail: WAIT_NUDGE_MAIL.id,
    from: "matomezu",
    senderKind: "matomezu" as const,
    sentAt: "2026-12-23T01:00:00Z",
    order: 1,
    props: {
      workroom: "w",
      room: "あ",
      work: { subject: "@matomezu/taskboard:ticket", id: "t" },
      workTitle: "T",
      minutes: 60,
      answeredAt: "2026-12-23T02:00:00Z",
      waits: [{ kind: "tool-denied", key: "tool-denied:t1", denial: "t1" }],
    },
  }
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <WaitNudgeActions mail={mail} />
    </MatomezuProvider>,
  )
  expect(screen.queryByRole("button", { name: "開く", hidden: true })).not.toBeNull()
  expect(document.body.textContent).not.toContain("回答済み")
  act(() => store.setToolDenials([]))
  expect(screen.queryByRole("button", { name: "開く", hidden: true })).toBeNull()
  expect(document.body.textContent).toContain("回答済み")
})
