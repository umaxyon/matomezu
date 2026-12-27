// 内蔵ブラウザの窓では行えない操作: ボタンは押せない見た目で、押す場所に知らせと［ふだんのブラウザで開く］を出す。ふつうの窓では何も変わらない
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { DeveloperLogView } from "../../../web/src/plugins/base/developer-log/DeveloperLogView"
import { PermissionAskDialog } from "../../../web/src/plugins/base/participant/PermissionAskDialog"
import { ToolDeniedDialog } from "../../../web/src/plugins/base/participant/ToolDeniedDialog"
import { BundledNewerLine, BundledPluginRows } from "../../../web/src/plugins/base/settings/BundledPluginRows"
import { PairingDialog } from "../../../web/src/plugins/network/pair-requests/PairingDialog"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import type { StoreOptions } from "../../../web/src/store/options"
import { DialogViewScope } from "../../../web/src/ui/dialog-view-scope"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"

afterEach(cleanup)

const NOTE = "この操作は、ふだんのブラウザで行います"
const none = () => {}
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name, hidden: true })

const OPTIONS: Pick<StoreOptions, "hostsHost" | "permissionHost" | "updateHost" | "backupHost"> = {
  hostsHost: { ask: async () => {} },
  permissionHost: {
    call: async () => ({ kind: "command", text: "bun install" }),
    denied: async () => ({ call: { kind: "command", text: "rm -rf x" }, why: "w" }),
    dismiss: async () => {},
    answer: async () => {},
  },
  updateHost: { check: async () => {}, run: async () => true, log: async () => "" },
  backupHost: {
    list: async () => LIST,
    take: async () => LIST,
    configure: async () => ({ ok: true, backups: LIST }),
    restore: async () => ({ ok: true }),
  },
}
const LIST = {
  database: "sqlite:///data.db",
  daily: "on" as const,
  keep: 7,
  dir: "/b",
  defaultDir: "/b",
  restoreFailed: false,
  entries: [{ name: "a.db", kind: "daily", at: "2026-12-11T00:00:00Z", size: 1, newer: false }],
}

// pane が偽ならふつうの窓。open は［ふだんのブラウザで開く］の頼み
function show(pane: boolean, view: ReactNode, open: () => Promise<void> = async () => {}) {
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    books: [],
    lang: "ja",
    plugins: BUILTIN_UI,
    ...OPTIONS,
    ...(pane
      ? { paneHost: { sending: () => "ready", watch: () => () => {}, press: () => "taken", openUsualBrowser: open } }
      : {}),
  })
  store.setPermissionAsks([{ id: "a", participant: "p1", at: "2026-12-23T00:00:00Z" }])
  store.setToolDenials([{ id: "d", participant: "p1", at: "2026-12-23T00:00:00Z" }])
  store.setUpdateStatus({
    state: "newer",
    version: "0.3.0",
    latest: "0.3.1",
    checkedAt: "2026-11-22T02:00:00Z",
    run: "ready",
  })
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      {view}
    </MatomezuProvider>,
  )
}

const category = async (name: string) => {
  fireEvent.click(button("全体設定"))
  fireEvent.click(screen.getByRole("tab", { name }))
  await act(async () => {})
}
const bundled = { id: "@x/y", title: "Y", version: "1.1.0", description: "" }

// 操作ごとの、見せ方と、押せなくなるボタン
const HEAVY: [string, ReactNode, string, (() => Promise<void>)?][] = [
  [
    "同梱プラグインのインストール",
    <BundledNewerLine key="n" bundled={{ ...bundled, state: "newer" }} onStaged={none} />,
    "更新…",
  ],
  ["版の更新", <WindowRoot key="w" />, "更新する", () => category("更新")],
  ["リストア", <WindowRoot key="w" />, "リストア", () => category("データベース")],
  ["プラグインのインストール", <WindowRoot key="w" />, "追加プラグインをインストール…", () => category("プラグイン")],
]

for (const [what, view, name, reach] of HEAVY)
  test(`${what}は、内蔵ブラウザの窓では押せず、ふだんのブラウザで行うと知らせる`, async () => {
    show(true, view)
    await reach?.()
    expect(button(name).disabled).toBe(true)
    expect(screen.getByText(NOTE)).toBeTruthy()
    cleanup()
    show(false, view)
    await reach?.()
    expect(button(name).disabled).toBe(false)
    expect(screen.queryByText(NOTE)).toBeNull()
  })

test("まだ入れていない同梱プラグインのインストールも、内蔵ブラウザの窓では押せない", () => {
  show(true, <BundledPluginRows bundled={[{ ...bundled, state: "absent" }]} onStaged={none} />)
  expect(button("インストール…").disabled).toBe(true)
})

test("許可の問いは、内蔵ブラウザの窓では中身を出さず、読む間が過ぎても断るも許すも押せない", async () => {
  show(
    true,
    <DialogViewScope>
      <PermissionAskDialog args={{ ask: "a" }} onClose={none} />
    </DialogViewScope>,
  )
  await act(() => new Promise(done => setTimeout(done, 1500)))
  expect(screen.queryByText("bun install")).toBeNull()
  expect(button("許す").disabled).toBe(true)
  expect(button("断る").disabled).toBe(true)
  expect(screen.queryByRole("textbox", { hidden: true })).toBeNull()
  expect(screen.getByText(NOTE)).toBeTruthy()
})

test("自動判定の断りは、内蔵ブラウザの窓では断られた物を出さず、ふだんのブラウザで見ると知らせる", async () => {
  const dialog = (
    <DialogViewScope>
      <ToolDeniedDialog args={{ denial: "d" }} onClose={none} />
    </DialogViewScope>
  )
  show(true, dialog)
  await act(async () => {})
  expect(screen.queryByText("rm -rf x")).toBeNull()
  expect(screen.getByText(NOTE)).toBeTruthy()
  cleanup()
  show(false, dialog)
  await waitFor(() => screen.getByText("rm -rf x"))
  expect(screen.queryByText(NOTE)).toBeNull()
})

test("ペアリングは、内蔵ブラウザの窓では待ち受けアドレスを入れても頼めない", () => {
  show(
    true,
    <DialogViewScope>
      <PairingDialog args={undefined} onClose={none} />
    </DialogViewScope>,
  )
  fireEvent.change(screen.getByRole("textbox", { hidden: true }), { target: { value: "192.168.0.2:7240" } })
  expect(button("つなぐ").disabled).toBe(true)
  expect(screen.getByText(NOTE)).toBeTruthy()
})

test("［ふだんのブラウザで開く］は常駐に頼み、開けなければ、端末で打つコマンドを出す", async () => {
  let fails = false
  let asked = 0
  show(true, <BundledNewerLine bundled={{ ...bundled, state: "newer" }} onStaged={none} />, async () => {
    asked++
    if (fails) throw new Error("no browser")
  })
  const press = () => act(async () => fireEvent.click(button("ふだんのブラウザで開く")))
  await press()
  expect([asked, screen.queryByRole("alert")]).toEqual([1, null])
  fails = true
  await press()
  expect(screen.getByRole("alert").textContent).toBe("開けませんでした。ターミナルで matomezu open を実行してください")
})

test("実行ログは、内蔵ブラウザの窓では出さず、ふだんのブラウザで見ると知らせる", () => {
  show(true, <DeveloperLogView />)
  expect(screen.queryByRole("tab", { hidden: true })).toBeNull()
  expect(screen.getByText(NOTE)).toBeTruthy()
})
