// 許可の問い: 鳥の「?」（画面で答えられるときだけ押せる）と、ダイアログ（中身を全部見せる・許す・断る・次の問い・画面の外で終わったら閉じる）
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import type { Participant } from "../../../web/src/plugins/base/participant"
import { PERMISSION_ASK_DIALOG, TOOL_DENIED_DIALOG } from "../../../web/src/plugins/base/participant/dialogs"
import { PermissionAskDialog } from "../../../web/src/plugins/base/participant/PermissionAskDialog"
import { PermissionBalloon } from "../../../web/src/plugins/base/participant/PermissionBalloon"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import type { PermissionAnswer, PermissionAsk, PermissionCall } from "../../../web/src/store/host-state"
import { DialogViewScope } from "../../../web/src/ui/dialog-view-scope"
import { StageScope } from "../../../web/src/ui/scope"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { showFirstBook, worldRows } from "../../support"

afterEach(cleanup)

const ask = (id: string, participant = "p1"): PermissionAsk => ({ id, participant, at: "2026-12-23T00:00:00Z" })
const P1: Participant = {
  id: "p1",
  state: "joined",
  ai: "Claude Code",
  model: "m",
  env: "e",
  sessionName: "s",
  link: "l",
  requestedAt: "2026-12-23T00:00:00Z",
}
const CALLS: Record<string, PermissionCall> = {
  a: {
    kind: "command",
    text: "bun install",
    reason: "依存を入れる",
    extra: "dangerouslyDisableSandbox: true",
    subagent: true,
  },
  b: { kind: "edit", name: "src/config.ts", text: " x\n-1\n+2" },
}

function setup(asks: readonly PermissionAsk[], fails = false) {
  const answers: [string, PermissionAnswer][] = []
  let closed = 0
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    plugins: BUILTIN_UI,
    permissionHost: {
      call: async id => CALLS[id],
      denied: async () => undefined,
      dismiss: async () => {},
      answer: async (id, answer) => {
        if (fails) throw new Error("no answer")
        answers.push([id, answer])
        store.setPermissionAsks(store.state.getState().permissionAsks.filter(a => a.id !== id))
      },
    },
  })
  store.setPermissionAsks(asks)
  const open = (id: string) =>
    render(
      <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
        <DialogViewScope>
          <PermissionAskDialog
            args={{ ask: id }}
            onClose={() => {
              closed++
            }}
          />
        </DialogViewScope>
      </MatomezuProvider>,
    )
  return { store, answers, open, closed: () => closed }
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name, hidden: true })
const pressable = (name: string) => waitFor(() => expect(button(name).disabled).toBe(false), { timeout: 3000 })

test("画面で答えられる問いのある参加者の鳥だけ、「?」を押せて、いちばん古い問いのダイアログを開く", () => {
  const { store } = setup([])
  act(() => store.receive({ ...worldRows([]), settings: {}, records: {} }, []))
  showFirstBook(store)
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <StageScope stage="s1">
        <PermissionBalloon row={{ participant: P1 }}>
          <i>bird</i>
        </PermissionBalloon>
      </StageScope>
    </MatomezuProvider>,
  )
  expect(screen.getByText("bird")).toBeTruthy()
  expect(screen.queryByRole("button", { hidden: true })).toBeNull()
  act(() => store.setPermissionAsks([ask("other", "p2")]))
  expect(screen.queryByRole("button", { hidden: true })).toBeNull()
  act(() => store.setPermissionAsks([ask("a"), ask("b")]))
  fireEvent.click(button("許可の問いに答える"))
  expect(store.state.getState().dialog).toMatchObject({ id: PERMISSION_ASK_DIALOG.id, args: { ask: "a" } })
})

test("自動判定の断りの説明を渡すと、断りで止まっている間「!」を押せて、断りのダイアログを開く。許可の問いがあれば「?」が先", () => {
  const { store } = setup([])
  act(() => store.receive({ ...worldRows([]), settings: {}, records: {} }, []))
  showFirstBook(store)
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <StageScope stage="s1">
        <PermissionBalloon row={{ participant: P1 }} denied={"停止\n確認"}>
          <i>bird</i>
        </PermissionBalloon>
      </StageScope>
    </MatomezuProvider>,
  )
  expect(screen.queryByRole("button", { hidden: true })).toBeNull()
  act(() => store.setToolDenials([{ id: "t1", participant: P1.id, at: "2026-12-23T00:00:00Z" }]))
  const mark = button("停止 確認")
  fireEvent.pointerEnter(mark.parentElement!)
  expect(document.body.textContent).toContain("停止確認")
  fireEvent.click(mark)
  expect(store.state.getState().dialog).toMatchObject({ id: TOOL_DENIED_DIALOG.id, args: { denial: "t1" } })
  act(() => store.setPermissionAsks([ask("a")]))
  expect(screen.queryByRole("button", { name: "停止 確認", hidden: true })).toBeNull()
  expect(button("許可の問いに答える")).toBeTruthy()
})

test("中身を全部見せ、出てすぐは押せない。断る理由を添えて答えると次の問いを出し、最後に許すと閉じる", async () => {
  const { answers, open, closed } = setup([ask("a"), ask("b")])
  open("a")
  await waitFor(() => screen.getByText("bun install"))
  for (const shown of ["コマンドの実行", "依存を入れる", "dangerouslyDisableSandbox: true", "ほかに 1 件"])
    expect(screen.getByText(shown)).toBeTruthy()
  expect(screen.getByText(/のサブエージェント$/)).toBeTruthy()
  expect(button("許す").disabled).toBe(true)
  await pressable("断る")
  fireEvent.change(screen.getByRole("textbox", { name: "断る理由", hidden: true }), {
    target: { value: " 今はしない " },
  })
  fireEvent.click(button("断る"))
  await waitFor(() => screen.getByText("src/config.ts"))
  expect(answers).toEqual([["a", { decision: "deny", message: "今はしない" }]])
  expect(button("許す").disabled).toBe(true)
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "断る理由", hidden: true }).value).toBe("")
  expect([...document.querySelectorAll("[data-mark]")].map(e => e.getAttribute("data-mark"))).toEqual([
    "same",
    "removed",
    "added",
  ])
  await pressable("許す")
  expect(closed()).toBe(0)
  fireEvent.click(button("許す"))
  await waitFor(() => expect(closed()).toBeGreaterThan(0))
  expect(answers[1]).toEqual(["b", { decision: "allow" }])
})

test("見せている問いが画面の外で終わったら、ほかの問いに替えずに閉じる", async () => {
  const { store, answers, open, closed } = setup([ask("a"), ask("b")])
  open("a")
  await waitFor(() => screen.getByText("bun install"))
  act(() => store.setPermissionAsks([ask("b")]))
  await waitFor(() => expect(closed()).toBeGreaterThan(0))
  expect(screen.queryByText("src/config.ts")).toBeNull()
  expect(answers).toEqual([])
})

test("答えを渡せなければ、閉じずに知らせ、もう 1 度押せる", async () => {
  const { open, closed } = setup([ask("a")], true)
  open("a")
  await pressable("許す")
  fireEvent.click(button("許す"))
  await waitFor(() => screen.getByText("返事を送れませんでした"))
  expect(button("許す").disabled).toBe(false)
  expect(closed()).toBe(0)
})
