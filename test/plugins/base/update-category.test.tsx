// 設定カテゴリ「更新」: 今のバージョン・新しいバージョン・確かめた時刻と［更新を確認］・自動で確かめるスイッチ。新しい版があれば、
// 画面から上げられるなら［更新する］、上げられないなら端末で打つコマンドを出す
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { UPDATE_CATEGORY } from "../../../web/src/plugins/base/update/ui"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import type { UpdateStatus } from "../../../web/src/store/host-state"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"

afterEach(cleanup)

// 設定画面の「更新」を開く。［更新を確認］と［更新する］で頼んだ数を数える。run は画面から版を上げる様子、reach が偽なら常駐に頼めない
function renderUpdates({
  run = undefined as UpdateStatus["run"],
  reach = true,
  command = undefined as string | undefined,
} = {}) {
  let runs = 0
  let checks = 0
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    books: [],
    lang: "ja",
    plugins: BUILTIN_UI,
    ...(command ? { command } : {}),
    updateHost: {
      check: async () => {
        checks++
        store.setUpdateStatus({
          state: "current",
          version: "0.3.0",
          latest: "0.3.0",
          checkedAt: "2026-11-22T03:00:00Z",
        })
      },
      run: async () => {
        runs++
        if (!reach) throw new Error("no answer")
        tell("running")
        return true
      },
      log: async () => "npm error E404",
    },
  })
  const tell = (run: UpdateStatus["run"], state: UpdateStatus["state"] = "newer") =>
    store.setUpdateStatus({
      state,
      version: "0.3.0",
      latest: "0.3.1",
      checkedAt: "2026-11-22T02:00:00Z",
      ...(run ? { run } : {}),
    })
  const stop = (programs: readonly string[]) =>
    store.setUpdateStatus({ state: "current", version: "0.3.1", run: "ready", hooksStopped: programs })
  store.setAiPrograms([
    {
      id: "codex",
      title: "Codex",
      command: "matomezu plugin install codex",
      asksHookTrust: true,
      trustTip: "codex-desktop-hooks",
    },
    { id: "muse", title: "Muse", command: "matomezu plugin install muse", asksHookTrust: true, trustTip: "unknown" },
  ])
  tell(run)
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  fireEvent.click(screen.getByRole("button", { name: "全体設定", hidden: true }))
  fireEvent.click(screen.getByRole("tab", { name: "更新" }))
  return {
    panel: () => screen.getByRole("tabpanel", { name: "更新" }),
    checks: () => checks,
    runs: () => runs,
    tell,
    stop,
    store,
  }
}

test("「更新」は既定の UI マッピングの設定カテゴリの、最後から 2 つ目に並ぶ（最後は「バックアップ」）", () => {
  expect(DEFAULT_LAYOUT.slots["@matomezu/base:settings-categories"]?.at(-2)).toBe(UPDATE_CATEGORY.id)
})

test("画面から上げられなければ、新しい版と、端末で打つコマンドだけを出す。確かめ直して最新なら、「最新です」にしてコマンドを消す", async () => {
  const { panel, checks } = renderUpdates()
  expect(panel().textContent).toContain("0.3.1")
  expect(within(panel()).getByText("matomezu update")).toBeTruthy()
  expect(within(panel()).queryByRole("button", { name: "更新する" })).toBeNull()
  expect(within(panel()).getByLabelText("更新を自動で確かめる")).toBeTruthy()
  await act(async () => fireEvent.click(within(panel()).getByRole("button", { name: "更新を確認" })))
  expect(checks()).toBe(1)
  expect(panel().textContent).toContain("最新です")
  expect(within(panel()).queryByText("matomezu update")).toBeNull()
})

const press = (name: string) => act(async () => fireEvent.click(screen.getByRole("button", { name })))
// 確かめのダイアログの［更新する］（設定の行のボタンより後ろにある）
const confirm = () => act(async () => fireEvent.click(screen.getAllByRole("button", { name: "更新する" }).at(-1)!))

test("［更新する］は確かめてから頼み、上げている間は押せない", async () => {
  const { panel, runs } = renderUpdates({ run: "ready" })
  expect(within(panel()).queryByText("matomezu update")).toBeNull()
  await press("更新する")
  expect(screen.getByText("matomezu を更新しますか？")).toBeTruthy()
  await press("更新しない")
  expect(screen.queryByText("matomezu を更新しますか？")).toBeNull()
  expect(runs()).toBe(0)
  await press("更新する")
  await confirm()
  expect(runs()).toBe(1)
  expect((within(panel()).getByRole("button", { name: "更新しています…" }) as HTMLButtonElement).disabled).toBe(true)
})

test("上げられなければ、その事とログとコマンドを出し、もう一度押せる", async () => {
  const { panel, tell } = renderUpdates({ run: "running" })
  act(() => tell("failed"))
  expect(panel().textContent).toContain("更新できませんでした")
  expect(within(panel()).getByText("matomezu update")).toBeTruthy()
  expect(within(panel()).getByRole("button", { name: "更新する" })).toBeTruthy()
  await press("ログを見る")
  expect(within(panel()).getByText("npm error E404")).toBeTruthy()
  await press("ログを見る")
  expect(within(panel()).queryByText("npm error E404")).toBeNull()
  // 別の窓で更新し直しても、前のログは残らない
  await press("ログを見る")
  act(() => tell("running"))
  act(() => tell("failed"))
  expect(within(panel()).queryByText("npm error E404")).toBeNull()
})

test("新しい版で立ったあとも、できなかった事があれば、その事とログを出す。やり直せれば消える", async () => {
  const { panel, tell } = renderUpdates({ run: "ready" })
  act(() => tell("failed", "current"))
  expect(panel().textContent).toContain("最新です")
  expect(panel().textContent).toContain("更新の途中でできなかった事があります")
  await press("ログを見る")
  expect(within(panel()).getByText("npm error E404")).toBeTruthy()
  act(() => tell("running", "current"))
  expect(within(panel()).getByRole("button", { name: "更新しています…" })).toBeTruthy()
  act(() => tell("ready", "current"))
  expect(within(panel()).queryByRole("button", { name: "更新する" })).toBeNull()
  expect(panel().textContent).not.toContain("できなかった事")
})

test("常駐に頼めなければ、更新できなかったとコマンドを出す（ログは無い）", async () => {
  const { panel } = renderUpdates({ run: "ready", reach: false })
  await press("更新する")
  await confirm()
  expect(panel().textContent).toContain("更新できませんでした")
  expect(within(panel()).getByText("matomezu update")).toBeTruthy()
  expect(within(panel()).queryByRole("button", { name: "ログを見る" })).toBeNull()
})

test("Windows で npm から入れた常駐なら、端末で打つコマンドを matomezu.cmd update にする（matomezu.ps1 は PowerShell の既定で止まる）", () => {
  const { panel } = renderUpdates({ command: "matomezu.cmd" })
  expect(within(panel()).getByText("matomezu.cmd update")).toBeTruthy()
})

test("更新した AI のプログラムがフックを止めていれば、最新でも、その事と直し方を出す。動けば消える", () => {
  const { panel, stop } = renderUpdates({ run: "ready" })
  act(() => stop(["codex"]))
  expect(panel().textContent).toContain("Codex が matomezu のフックを止めています")
  expect(within(panel()).getByText("matomezu plugin install codex")).toBeTruthy()
  expect(panel().textContent).toContain("デスクトップ版では、Codex の Plugins → matomezu → Hooks で承認します")
  expect(within(panel()).queryByRole("button", { name: "更新する" })).toBeNull()
  act(() => stop(["muse"]))
  expect(panel().textContent).toContain("Muse が matomezu のフックを止めています")
  expect(panel().textContent).not.toContain("デスクトップ版")
  act(() => stop([]))
  expect(panel().textContent).not.toContain("フックを止めています")
})

test("読み込み直すダイアログにも、止まったフックと、直し方の在る所を出す", () => {
  const { stop, store } = renderUpdates({ run: "ready" })
  const build = (version: string) => ({ version, dataVersion: 1 })
  act(() => store.setStaleBuild({ from: build("0.3.0"), to: build("0.3.1"), reason: "version", dropped: 0 }))
  const dialog = () => screen.getByRole("alertdialog", { name: "matomezu が更新されました" })
  expect(dialog().textContent).not.toContain("フック")
  act(() => stop(["codex"]))
  expect(dialog().textContent).toContain("Codex が matomezu のフックを止めています")
  expect(dialog().textContent).toContain("直し方は、設定の「更新」にあります")
})
