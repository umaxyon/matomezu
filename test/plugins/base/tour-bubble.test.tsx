// ツアーの吹き出し: スポットの文は Markdown で描く。指す物の無い（窓の真ん中に出す）吹き出しは、指す吹き出しより大きく出す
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
