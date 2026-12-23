// 使い方のツアーの値の表: 組み込みのプラグインが足した値ごとに、スポットの文の鍵が英語と日本語の訳を持ち（どちらもスポットの文の長さに収まる）、指すランドマークと見せる画面（スクリーンの定義か、スクリーンが viewsInside に名乗った画面）が機能台帳に在る。
// ヘルプセンター: どこからでも始められ、案内する画面はスポットが窓に出す
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import { enumValuesOf } from "../../../web/src/core/enum"
import { backyardIdOf, type Folder } from "../../../web/src/core/folders"
import { currentScreen } from "../../../web/src/core/window"
import { LANDMARK } from "../../../web/src/plugins/base/landmark/landmark"
import { TourSpotsSchema } from "../../../web/src/plugins/base/tour-run/spot"
import { TOUR_BOOK } from "../../../web/src/plugins/base/usage-tour/page-tour"
import {
  isSceneTour,
  TOUR_PICTURE,
  USAGE_TOUR,
  USAGE_TOURS_DIALOG,
  type UsageTourData,
  usageToursOf,
} from "../../../web/src/plugins/base/usage-tour/usage-tour"
import { CONTROL_CENTER_SCREEN } from "../../../web/src/plugins/control-center/control-center"
import { SAMPLE_BOOKS } from "../../sample-books"
import { renderScreen } from "../../screen"
import { CORE_CATALOG, worldRows } from "../../support"

afterEach(cleanup)

const tours = enumValuesOf(CORE_CATALOG, USAGE_TOUR.id)
const landmarks = new Set(enumValuesOf(CORE_CATALOG, LANDMARK.id).map(v => v.id))
const shownViews = new Set([
  ...CORE_CATALOG.screens.keys(),
  ...[...CORE_CATALOG.screens.values()].flatMap(s => Object.keys(s.viewsInside ?? {})),
])

test("組み込みのプラグインは使い方のツアーを足している", () => {
  expect(tours.map(v => v.id)).toContain("@matomezu/control-center:overview-tour")
  expect(tours.map(v => v.id)).toContain("@matomezu/base:mail-tour")
  expect(tours.map(v => v.id)).toContain("@matomezu/taskboard:taskboard-tour")
})

test("ヘルプセンターの一覧は、画面のあらまし・基本のチュートリアル・ページの直し方・タスクボード・チケット・ストーリーマップ・郵便の読み方の順に並ぶ", () => {
  expect(usageToursOf(CORE_CATALOG).map(v => v.id)).toEqual([
    "@matomezu/control-center:overview-tour",
    "@matomezu/taskboard:tutorial",
    "@matomezu/base:page-tour",
    "@matomezu/taskboard:taskboard-tour",
    "@matomezu/taskboard:ticket-tour",
    "@matomezu/taskboard:story-map-tour",
    "@matomezu/base:mail-tour",
  ])
})

for (const tour of tours) {
  test(`${tour.id}: スポットの文の訳・指すランドマーク・見せる画面が在る`, () => {
    const data = USAGE_TOUR.value.parse(tour.data) as UsageTourData
    const said = (key: string) => {
      const shown = CORE_CATALOG.messages.get(key)
      expect({ key, en: !!shown?.en, ja: !!shown?.ja }).toEqual({ key, en: true, ja: true })
    }
    const pictured = (id: string | undefined) => {
      if (id !== undefined) expect(CORE_CATALOG.enumValues.get(id)?.enum).toBe(TOUR_PICTURE.id)
    }
    const viewed = (id: string | undefined) => {
      if (id !== undefined) expect({ id, shown: shownViews.has(id) }).toEqual({ id, shown: true })
    }
    if (isSceneTour(data)) {
      for (const s of data.scenes) {
        for (const key of [s.step, s.title, s.text, s.result.title, s.result.text, ...s.presses.map(p => p.text)])
          said(key)
        for (const name of [...s.presses.flatMap(p => p.landmarks), ...(s.result.landmark ? [s.result.landmark] : [])])
          expect({ name, there: landmarks.has(name) }).toEqual({ name, there: true })
        viewed(s.view)
        viewed(s.result.view)
        pictured(s.picture)
      }
      said(data.ending.title)
      said(data.ending.text)
      pictured(data.ending.picture)
      return
    }
    for (const spot of data.spots) {
      const shown = CORE_CATALOG.messages.get(spot.text)
      expect({ key: spot.text, en: !!shown?.en, ja: !!shown?.ja }).toEqual({ key: spot.text, en: true, ja: true })
      if (spot.landmark !== undefined) expect(landmarks.has(spot.landmark)).toBe(true)
      // 見せる画面は、スクリーンの定義か、どれかのスクリーンが中に描くと名乗った画面
      if (spot.view !== undefined) expect(shownViews.has(spot.view)).toBe(true)
      if (spot.withoutBook) expect(landmarks.has(spot.withoutBook.landmark)).toBe(true)
      viewed(spot.withoutBook?.view)
      if (spot.picture !== undefined) expect(CORE_CATALOG.enumValues.get(spot.picture)?.enum).toBe(TOUR_PICTURE.id)
    }
    for (const lang of ["en", "ja"] as const) {
      // 絵と、開くツアー用のブック・スクリーンは、使い方のツアーだけが持つ（AI のスポットの形には無い）
      const spots = data.spots.map(spot => {
        const text = CORE_CATALOG.messages.get(spot.text)?.[lang] ?? ""
        const {
          picture: _picture,
          pictureBelow: _below,
          madeBook: _madeBook,
          madeScreen: _madeScreen,
          withoutBook: _without,
          ...place
        } = spot
        return { ...place, text }
      })
      expect(TourSpotsSchema.safeParse(spots).success).toBe(true)
    }
  })
}

test("ブックスクリーンで画面のあらましを始めると、最初のスポットでコントロールセンターに替わり、最後まで見て終えるとブックスクリーンに戻る", () => {
  const store = renderScreen()
  // ツアー用のブックを置くバックヤードのフォルダ（常駐が起動のときに作る）
  const yard: Folder = {
    folderRole: "backyard",
    id: backyardIdOf(TOUR_BOOK.id),
    backyard: TOUR_BOOK.id,
    lineup: [],
  }
  const { pages, folders } = worldRows(SAMPLE_BOOKS)
  act(() => store.receive({ pages, folders: [...folders, yard], settings: {} }, []))
  const current = () => currentScreen(store.state.getState().window).def
  const bookScreen = current()
  act(() => store.actions.openDialog("s1", USAGE_TOURS_DIALOG.id))
  const row = within(screen.getByRole("dialog", { name: "matomezu ヘルプセンター" }))
    .getAllByRole("listitem")
    .find(li => li.textContent?.includes("画面のあらまし"))!
  fireEvent.click(within(row).getByRole("button", { name: "始める" }))
  expect(current()).toBe(CONTROL_CENTER_SCREEN.id)
  const tour = screen.getByRole("dialog", { name: "ツアー" })
  for (;;) {
    const end = within(tour).queryByRole("button", { name: "終わる" })
    if (end) {
      fireEvent.click(end)
      break
    }
    fireEvent.click(within(tour).getByRole("button", { name: "次へ" }))
  }
  expect(current()).toBe(bookScreen)
})
