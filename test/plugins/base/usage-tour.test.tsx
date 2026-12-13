// 使い方のツアーの値の表: 組み込みのプラグインが足した値ごとに、始める画面が機能台帳に在り、スポットの文の鍵が英語と日本語の訳を持ち（どちらもスポットの文の長さに収まる）、指すランドマークが機能台帳に在る。
// 使い方のツアーの一覧: 今の画面で始められないツアーは、始められる画面を言い、［始める］を押せない
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, screen, within } from "@testing-library/react"
import { enumValuesOf } from "../../../web/src/core/enum"
import { LANDMARK } from "../../../web/src/plugins/base/landmark/landmark"
import { TourSpotsSchema } from "../../../web/src/plugins/base/tour-run/spot"
import { USAGE_TOUR, USAGE_TOURS_DIALOG, type UsageTourData } from "../../../web/src/plugins/base/usage-tour/usage-tour"
import { renderScreen } from "../../screen"
import { CORE_CATALOG } from "../../support"

afterEach(cleanup)

const tours = enumValuesOf(CORE_CATALOG, USAGE_TOUR.id)
const landmarks = new Set(enumValuesOf(CORE_CATALOG, LANDMARK.id).map(v => v.id))

test("組み込みのプラグインは使い方のツアーを足している", () => {
  expect(tours.map(v => v.id)).toContain("@matomezu/control-center:overview-tour")
})

for (const tour of tours) {
  test(`${tour.id}: 始める画面・スポットの文の訳・指すランドマークが在る`, () => {
    const data = USAGE_TOUR.value.parse(tour.data) as UsageTourData
    expect(CORE_CATALOG.screens.has(data.screen)).toBe(true)
    for (const spot of data.spots) {
      const shown = CORE_CATALOG.messages.get(spot.text)
      expect({ key: spot.text, en: !!shown?.en, ja: !!shown?.ja }).toEqual({ key: spot.text, en: true, ja: true })
      if (spot.landmark !== undefined) expect(landmarks.has(spot.landmark)).toBe(true)
    }
    for (const lang of ["en", "ja"] as const) {
      const spots = data.spots.map(spot => ({ ...spot, text: CORE_CATALOG.messages.get(spot.text)?.[lang] ?? "" }))
      expect(TourSpotsSchema.safeParse(spots).success).toBe(true)
    }
  })
}

test("ブックスクリーンで開いた一覧では、画面のあらましは始められる画面を言い、［始める］を押せない", () => {
  const store = renderScreen()
  act(() => store.actions.openDialog("s1", USAGE_TOURS_DIALOG.id))
  const row = within(screen.getByRole("dialog", { name: "使い方のツアー" }))
    .getAllByRole("listitem")
    .find(li => li.textContent?.includes("画面のあらまし"))!
  expect(row.textContent).toContain("コントロールセンターで始められます")
  expect((within(row).getByRole("button", { name: "始める" }) as HTMLButtonElement).disabled).toBe(true)
})
