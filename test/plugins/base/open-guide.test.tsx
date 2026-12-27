// 開き方の案内: 案内の文とターミナルの行は、利用者が打つ名前（Windows で npm から入れたなら matomezu.cmd）で matomezu open を出す
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { OPEN_GUIDE_MESSAGES } from "../../../web/src/plugins/base/open-guide/messages"
import {
  BUILTIN_UI,
  PANE_GUIDE_LAYOUT,
  TOO_MANY_WINDOWS_LAYOUT,
  UNKNOWN_BROWSER_LAYOUT,
} from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"

afterEach(cleanup)

const HOW = OPEN_GUIDE_MESSAGES["Ask your AI to “run {command}”, or run it in a terminal"].ja

function renderGuide(command?: string) {
  const store = createMatomezu({ plugins: BUILTIN_UI, lang: "ja", ...(command ? { command } : {}) })
  render(
    <MatomezuProvider instance={store} layout={UNKNOWN_BROWSER_LAYOUT} warnings={[]}>
      <WindowRoot />
    </MatomezuProvider>,
  )
}

test("the guide names matomezu open", () => {
  renderGuide()
  expect(screen.getByText(HOW.replace("{command}", "matomezu open"))).toBeTruthy()
})

test("the guide names the command the user types", () => {
  renderGuide("matomezu.cmd")
  expect(screen.getByText(HOW.replace("{command}", "matomezu.cmd open"))).toBeTruthy()
  expect(screen.getByText("matomezu.cmd open")).toBeTruthy()
})

test("ほかのマシンのブラウザ（コードを打てる窓）には、matomezu open の代わりにコードを入れる所と［開く］を出す。受けたら読み込み直し、違えばそう出す", async () => {
  const typed: string[] = []
  let reloaded = 0
  const store = createMatomezu({
    plugins: BUILTIN_UI,
    lang: "ja",
    redeemCode: async code => {
      typed.push(code)
      return code === "482913"
    },
    reloadWindow: () => {
      reloaded++
    },
  })
  render(
    <MatomezuProvider instance={store} layout={UNKNOWN_BROWSER_LAYOUT} warnings={[]}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  expect(screen.queryByText(HOW.replace("{command}", "matomezu open"))).toBeNull()
  const input = screen.getByRole("textbox", { name: "コード" })
  fireEvent.change(input, { target: { value: "111 111" } })
  fireEvent.click(screen.getByRole("button", { name: "開く" }))
  expect(await screen.findByText("コードが違うか、切れています")).toBeTruthy()
  fireEvent.change(input, { target: { value: "482 913" } })
  fireEvent.click(screen.getByRole("button", { name: "開く" }))
  await waitFor(() => expect(reloaded).toBe(1))
  expect(typed).toEqual(["111111", "482913"])
  expect(reloaded).toBe(1)
})

test("内蔵ブラウザの窓の案内は、AI に頼む言葉とコピーだけを出し、コードを入れる所は出さない", () => {
  const store = createMatomezu({ plugins: BUILTIN_UI, lang: "ja" })
  render(
    <MatomezuProvider instance={store} layout={PANE_GUIDE_LAYOUT} warnings={[]}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  expect(screen.getByRole("heading", { name: "matomezu を横で開くには" })).toBeTruthy()
  expect(screen.getByText("AI に、次のように頼んでください")).toBeTruthy()
  expect(screen.getByText("「matomezu を横で開いて」")).toBeTruthy()
  expect(screen.getByRole("button", { name: "コピー" })).toBeTruthy()
  expect(screen.queryByRole("textbox")).toBeNull()
})

test("窓が多すぎるときの案内は、ほかの窓を閉じればここに開くと出す", () => {
  const store = createMatomezu({ plugins: BUILTIN_UI, lang: "ja" })
  render(
    <MatomezuProvider instance={store} layout={TOO_MANY_WINDOWS_LAYOUT} warnings={[]}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  expect(screen.getByRole("heading", { name: "開いている窓が多すぎます" })).toBeTruthy()
  expect(screen.getByText("このブラウザのほかの窓を閉じると、ここに開きます")).toBeTruthy()
})
