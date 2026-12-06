// 常駐とつながらないときの札: つながりが長く切れたままの間だけ出し、「？」の文を利用者の窓とビジターの窓で分ける
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { VISITOR } from "../../../web/src/core/actor"
import { OFFLINE_MARK } from "../../../web/src/plugins/base/offline/ui"
import { BUILTIN_UI } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { defineLayout } from "../../../web/src/ui/layout"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"

afterEach(cleanup)

const LAYOUT = defineLayout({ id: "t", slots: { root: [OFFLINE_MARK.id] }, menus: {} })

const shown = (visitor: boolean) => {
  const instance = createMatomezu({ plugins: BUILTIN_UI, lang: "ja", ...(visitor ? { actor: VISITOR } : {}) })
  render(
    <MatomezuProvider instance={instance} layout={LAYOUT} warnings={[]}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  return instance
}

test("つながりが長く切れたままの間だけ札を出し、「？」で、直した物が窓に残ること・閉じると消えること・起動し直すことを出す", () => {
  const instance = shown(false)
  expect(screen.queryByRole("status", { name: "matomezu とつながっていません" })).toBeNull()
  act(() => instance.setOffline(true))
  screen.getByRole("status", { name: "matomezu とつながっていません" })
  fireEvent.click(screen.getByRole("button", { name: "matomezu とつながっていません" }))
  expect(screen.getByRole("note").textContent).toBe(
    "直した物はこの窓に残り、つながると送ります。この窓を閉じると、まだ送っていない物は消えます。AI の変更も、つながるまで届きません。つながらないままなら matomezu を起動し直してください。",
  )
  act(() => instance.setOffline(false))
  expect(screen.queryByRole("status")).toBeNull()
})

test("ビジターの窓では、「？」で相手の matomezu とつながっていないことと、つながると読み直すことを出す", () => {
  const instance = shown(true)
  act(() => instance.setOffline(true))
  fireEvent.click(screen.getByRole("button", { name: "matomezu とつながっていません" }))
  expect(screen.getByRole("note").textContent).toBe(
    "相手の matomezu とつながっていません。つながると最新の中身を読み直します。",
  )
})
