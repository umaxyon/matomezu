// ツアーの吹き出し: スポットの文は Markdown で描く。指す物の無い（窓の真ん中に出す）吹き出しは、指す吹き出しより大きく出す。畳むと小さく出し、スポットを替えると開き直す
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, screen, within } from "@testing-library/react"
import { TOUR_RUN, type TourRun } from "../../../web/src/plugins/base/tour-run/state"
import { WINDOW_PLACE } from "../../../web/src/store/plugin-state"
import { renderScreen } from "../../screen"

afterEach(cleanup)

test("文だけのスポットは、Markdown の太字と箇条書きを描き、吹き出しを真ん中に大きく出す", () => {
  const store = renderScreen()
  const run = {
    key: "k",
    spots: [{ text: "ここは **コントロールセンター** です。\n\n* プロジェクト\n* 郵便" }],
    at: 0,
    seen: 1,
    asking: false,
    tourScreen: "none",
    from: { screen: "c2", stage: "s1", to: "nothing" },
  } as unknown as TourRun
  act(() => store.setPluginState(TOUR_RUN.id, WINDOW_PLACE, run))
  const tour = screen.getByRole("dialog", { name: "ツアー" })
  expect(within(tour).getByText("コントロールセンター").closest("strong")).not.toBeNull()
  expect(
    within(tour)
      .getAllByRole("listitem")
      .map(li => li.textContent),
  ).toEqual(["プロジェクト", "郵便"])
  expect(tour.querySelector("[data-centered]")).not.toBeNull()
})

test("幕が出たあとにダイアログが開くと（開き直しも）、幕をその上に重ね直す。確かめのダイアログが開いたときは重ね直さない", () => {
  const store = renderScreen()
  const run = {
    key: "k",
    spots: [{ text: "文" }],
    at: 0,
    seen: 1,
    asking: false,
    tourScreen: "none",
    from: { screen: "c2", stage: "s1", to: "nothing" },
  } as unknown as TourRun
  act(() => store.setPluginState(TOUR_RUN.id, WINDOW_PLACE, run))
  const tour = screen.getByRole("dialog", { name: "ツアー" }) as HTMLDialogElement
  let raised = 0
  const showModal = tour.showModal.bind(tour)
  tour.showModal = () => {
    raised++
    showModal()
  }
  const opened = (frame: boolean) => {
    const d = document.createElement("dialog")
    if (frame) d.setAttribute("data-dialog-frame", "")
    document.body.append(d)
    act(() => {
      d.dispatchEvent(Object.assign(new Event("toggle"), { newState: "open" }))
    })
    d.remove()
  }
  opened(false)
  expect(raised).toBe(0)
  opened(true)
  expect(raised).toBe(1)
  expect(tour.open).toBe(true)
})

test("吹き出しの — で畳むと、前へ・n / m・次へ・開くだけを小さく出し、次のスポットへ進むと開き直す。開くで畳む前に戻る", () => {
  const store = renderScreen()
  const run = {
    key: "k",
    spots: [{ text: "一つ目" }, { text: "二つ目" }],
    at: 0,
    seen: 1,
    asking: false,
    tourScreen: "none",
    from: { screen: "c2", stage: "s1", to: "nothing" },
  } as unknown as TourRun
  act(() => store.setPluginState(TOUR_RUN.id, WINDOW_PLACE, run))
  const tour = screen.getByRole("dialog", { name: "ツアー" })
  act(() => within(tour).getByRole("button", { name: "畳む" }).click())
  expect(within(tour).queryByText("一つ目")).toBeNull()
  expect(within(tour).getByText("1 / 2")).toBeDefined()
  expect(tour.querySelector("[data-small]")).not.toBeNull()
  expect(tour.querySelector("[data-centered]")).toBeNull()
  act(() => within(tour).getByRole("button", { name: "開く" }).click())
  expect(within(tour).getByText("一つ目")).toBeDefined()
  expect(tour.querySelector("[data-small]")).toBeNull()
  act(() => within(tour).getByRole("button", { name: "畳む" }).click())
  act(() => within(tour).getByRole("button", { name: "次へ" }).click())
  expect(within(tour).getByText("二つ目")).toBeDefined()
  expect(within(tour).getByText("2 / 2")).toBeDefined()
  expect(within(tour).getByRole("button", { name: "畳む" })).toBeDefined()
})
