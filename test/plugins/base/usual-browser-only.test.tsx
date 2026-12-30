// 内蔵ブラウザの窓に出さない物（許可の問い・自動判定の断り・実行ログ）: 中身の代わりに、知らせと［通常のブラウザで開く］を出す。ほかの操作は、ふつうの窓と同じに行える
import { afterEach, expect, jest, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { DeveloperLogView } from "../../../web/src/plugins/base/developer-log/DeveloperLogView"
import { PermissionAskDialog } from "../../../web/src/plugins/base/participant/PermissionAskDialog"
import { ToolDeniedDialog } from "../../../web/src/plugins/base/participant/ToolDeniedDialog"
import { BundledNewerLine } from "../../../web/src/plugins/base/settings/BundledPluginRows"
import { PairingDialog } from "../../../web/src/plugins/network/pair-requests/PairingDialog"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import type { StoreOptions } from "../../../web/src/store/options"
import { DialogViewScope } from "../../../web/src/ui/dialog-view-scope"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"

afterEach(cleanup)

const NOTE = "ブラウザで見られます"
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

// pane が偽ならふつうの窓。open は［通常のブラウザで開く］の頼み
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

// matomezu やほかのホストを変える操作の、見せ方とボタン
const CHANGES: [string, ReactNode, string, (() => Promise<void>)?][] = [
  [
    "同梱プラグインのインストール",
    <BundledNewerLine key="n" bundled={{ ...bundled, state: "newer" }} onStaged={none} />,
    "更新…",
  ],
  ["版の更新", <WindowRoot key="w" />, "更新する", () => category("更新")],
  ["リストア", <WindowRoot key="w" />, "リストア", () => category("データベース")],
  ["プラグインのインストール", <WindowRoot key="w" />, "追加プラグインをインストール…", () => category("プラグイン")],
]

for (const [what, view, name, reach] of CHANGES)
  test(`${what}は、内蔵ブラウザの窓でも行える`, async () => {
    show(true, view)
    await reach?.()
    expect(button(name).disabled).toBe(false)
    expect(screen.queryByText(NOTE)).toBeNull()
  })

test("許可の問いは、内蔵ブラウザの窓では中身を出さず、読む間が過ぎても断るも許すも押せない", async () => {
  const dialog = (
    <DialogViewScope>
      <PermissionAskDialog args={{ ask: "a" }} onClose={none} />
    </DialogViewScope>
  )
  // 中身が届いてから、読む間が過ぎるまで進める
  const pastReading = async () => {
    await act(async () => {})
    await act(async () => {
      jest.advanceTimersByTime(1500)
    })
  }
  jest.useFakeTimers()
  try {
    show(true, dialog)
    await pastReading()
    expect(screen.queryByText("bun install")).toBeNull()
    expect(button("許す").disabled).toBe(true)
    expect(button("断る").disabled).toBe(true)
    expect(screen.queryByRole("textbox", { hidden: true })).toBeNull()
    expect(screen.getByText(NOTE)).toBeTruthy()
    cleanup()
    // ふつうの窓では、同じだけ待てば押せる
    show(false, dialog)
    await pastReading()
    expect(screen.getByText("bun install")).toBeTruthy()
    expect(button("許す").disabled).toBe(false)
  } finally {
    jest.useRealTimers()
  }
})

test("自動判定の断りは、内蔵ブラウザの窓では断られた物を出さず、通常のブラウザで見ると知らせる", async () => {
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

test("ペアリングは、内蔵ブラウザの窓でも、待ち受けアドレスを入れれば頼める", () => {
  show(
    true,
    <DialogViewScope>
      <PairingDialog args={undefined} onClose={none} />
    </DialogViewScope>,
  )
  const manual = document.querySelector("details")
  if (!manual) throw new Error("no manual address")
  manual.open = true
  fireEvent(manual, new Event("toggle"))
  fireEvent.change(screen.getByRole("textbox", { hidden: true }), { target: { value: "192.168.0.2:7240" } })
  expect(button("つなぐ").disabled).toBe(false)
})

test("［通常のブラウザで開く］は常駐に頼み、開けなければ、端末で打つコマンドを出す", async () => {
  let fails = false
  let asked = 0
  show(true, <DeveloperLogView />, async () => {
    asked++
    if (fails) throw new Error("no browser")
  })
  const press = () => act(async () => fireEvent.click(button("通常のブラウザで開く")))
  await press()
  expect([asked, screen.queryByRole("alert")]).toEqual([1, null])
  fails = true
  await press()
  expect(screen.getByRole("alert").textContent).toBe(
    "開けませんでした。matomezu が止まっていたら、ターミナルで matomezu open を実行してください",
  )
})

test("実行ログは、内蔵ブラウザの窓では出さず、通常のブラウザで見ると知らせる", () => {
  show(true, <DeveloperLogView />)
  expect(screen.queryByRole("tab", { hidden: true })).toBeNull()
  expect(screen.getByText(NOTE)).toBeTruthy()
})
