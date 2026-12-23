// 自動の判定の断りのダイアログ: 断られた操作とわけを見せ、「印を消す」で印を消す。止まっていなくなったら閉じる
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { ToolDeniedDialog } from "../../../web/src/plugins/base/participant/ToolDeniedDialog"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { DialogViewScope } from "../../../web/src/ui/dialog-view-scope"
import { MatomezuProvider } from "../../../web/src/ui/store-context"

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
