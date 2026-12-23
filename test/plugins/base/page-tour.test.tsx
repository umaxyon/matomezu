// 使い方のツアー「ページの直し方」とツアー用データ: 始めるとツアー用のブックを窓の中だけの書き込みで作って一時スクリーンに開き、終えると消えて始めた所に戻る（常駐には何も送らず、終わりのアクションは捨てたあとに送る）。
// ツアー用データの値の食い違いは台帳アセンブルで error
import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"
import { act, cleanup, fireEvent, renderHook, screen, within } from "@testing-library/react"
import { USER, VISITOR } from "../../../web/src/core/actor"
import { buildCoreCatalog } from "../../../web/src/core/core-catalog"
import { backyardBookOf } from "../../../web/src/core/entries"
import { backyardIdOf, type Folder, isHeld, pageMetaRowOf } from "../../../web/src/core/folders"
import { bookOf } from "../../../web/src/core/folders-books"
import { withChanges } from "../../../web/src/core/folders-changes"
import { performIn, type World } from "../../../web/src/core/perform-world"
import type { AnyPage } from "../../../web/src/core/schema/book"
import { currentScreen } from "../../../web/src/core/window"
import type { ExampleDef } from "../../../web/src/plugins/base/examples"
import { landmarkElement } from "../../../web/src/plugins/base/landmark/landmarks"
import { MAIL } from "../../../web/src/plugins/base/mail"
import type { Mail } from "../../../web/src/plugins/base/mail/mail"
import { BIRD_TOOL } from "../../../web/src/plugins/base/note"
import { useWindowOnlyWrites } from "../../../web/src/plugins/base/tour-run/hooks"
import { startPlaceOf, TOUR_RUN } from "../../../web/src/plugins/base/tour-run/state"
import {
  PAGE_TOUR,
  PAGE_TOUR_BOOK_MAKE,
  TOUR_BOOK,
  TOUR_EXAMPLES_CHECK,
} from "../../../web/src/plugins/base/usage-tour/page-tour"
import { BIRD_TOOL_LANDMARK, TOOL_SWITCH_LANDMARK } from "../../../web/src/plugins/base/usage-tour/page-tour-landmarks"
import {
  type SpotTourData,
  USAGE_TOUR,
  USAGE_TOUR_CHECK,
  USAGE_TOURS_DIALOG,
  WITHOUT_TOUR_DATA,
} from "../../../web/src/plugins/base/usage-tour/usage-tour"
import { RIGHT_PRESS_PICTURE } from "../../../web/src/plugins/control-center/usage-tour"
import { TOUR_REPORT } from "../../../web/src/plugins/tour/actions"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { pluginValueOf, WINDOW_PLACE } from "../../../web/src/store/plugin-state"
import type { DoneBulk } from "../../../web/src/store/state"
import type { AnyPluginUi } from "../../../web/src/ui/plugin"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { SAMPLE_BOOKS } from "../../sample-books"
import { renderScreen } from "../../screen"
import { actionCtx, BUILTIN_PARTS, joinedWorkroom, libraryWith, worldRows } from "../../support"

// 窓の中で見えているかは大きさで測るので、どの要素にも大きさを持たせる。鳥が描き直し続けないよう、動きを減らす設定にする
const rect = HTMLElement.prototype.getBoundingClientRect
const media = globalThis.matchMedia
beforeAll(() => {
  HTMLElement.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 10, 10)
  globalThis.matchMedia = (query: string) =>
    Object.defineProperty(media(query), "matches", { value: query.includes("reduced-motion") })
})
afterAll(() => {
  HTMLElement.prototype.getBoundingClientRect = rect
  globalThis.matchMedia = media
})
afterEach(cleanup)

const WORK_KEY = { subject: USAGE_TOUR.id, id: PAGE_TOUR.id }
const tour = { tour: PAGE_TOUR.id }
// バックヤードのフォルダ（常駐が起動のときに作る）
const YARD_ROW: Folder = { folderRole: "backyard", id: backyardIdOf(TOUR_BOOK.id), backyard: TOUR_BOOK.id, lineup: [] }
// others が "metas" なら、開いているブック（1 冊目）のほかは、窓が中身を持たない（実際の窓の形）
const rows = (others: "held" | "metas" = "held") => {
  const { pages: all, folders } = worldRows(SAMPLE_BOOKS)
  const opened = new Set(SAMPLE_BOOKS[0]!.lineup.map(entry => entry.id))
  const pages = others === "held" ? all : (all as AnyPage[]).map(row => (opened.has(row.id) ? row : pageMetaRowOf(row)))
  return { pages, folders: [...folders, YARD_ROW], settings: {} }
}
type Store = ReturnType<typeof renderScreen>
const tourBook = (store: Store) => backyardBookOf(store.state.getState(), TOUR_BOOK.id, WORK_KEY)
const tourPanel = () => screen.getByRole("dialog", { name: "ツアー" })
const press = (name: string) => fireEvent.click(within(tourPanel()).getByRole("button", { name }))

// 常駐に送った物を sent に集める画面を出す
function sending(others: "held" | "metas" = "held") {
  const sent: DoneBulk[] = []
  const store = renderScreen({
    observe: bulk => {
      sent.push(bulk)
      return new Promise(() => {})
    },
  })
  act(() => store.receive(rows(others), []))
  return { store, sent }
}

function start(store: Store, title: string) {
  act(() => store.actions.openDialog("s1", USAGE_TOURS_DIALOG.id))
  const row = within(screen.getByRole("dialog", { name: "matomezu ヘルプセンター" }))
    .getAllByRole("listitem")
    .find(li => li.textContent?.includes(title))!
  fireEvent.click(within(row).getByRole("button", { name: "始める" }))
}

// ツアー「ページの直し方」のスポットの数
const SPOTS = (PAGE_TOUR.data as SpotTourData).spots.length

test("作例 2 枚のブックをバックヤードに作り、利用者の言語の題を付ける", () => {
  const base = libraryWith(SAMPLE_BOOKS)
  const library = { ...base, folders: { ...base.folders, [YARD_ROW.id]: YARD_ROW } }
  const world: World = { ...library, settings: {}, annotations: {}, records: {}, counters: {} }
  const done = performIn(world, PAGE_TOUR_BOOK_MAKE.id, tour, undefined, {
    ...actionCtx({ lang: "ja" }),
    actor: USER,
    inWindowOnly: true,
  })
  if (!done.ok || "confirmed" in done) throw new Error(JSON.stringify(done))
  const { book, page } = done.result as { book: string; page: string }
  const after = withChanges(library, done.changes!)
  const made = bookOf(after, book)!
  expect(made.title).toBe("ページの直し方")
  expect(made.lineup).toHaveLength(2)
  expect(made.lineup[0]?.id).toBe(page)
  expect(backyardBookOf(after, TOUR_BOOK.id, WORK_KEY)).toBe(book)
})

test("どのページも中身を持たない書庫でも行え、中身を持っている書庫と同じ変わりになる。名乗らない書庫のアクションは needs-rows のまま", () => {
  const base = libraryWith(SAMPLE_BOOKS)
  const folders = { ...base.folders, [YARD_ROW.id]: YARD_ROW }
  const metas = Object.fromEntries(Object.entries(base.pages).map(([id, row]) => [id, pageMetaRowOf(row)]))
  const run = (pages: World["pages"], action: string, args: unknown) => {
    const world: World = { pages, folders, settings: {}, annotations: {}, records: {}, counters: {} }
    return performIn(world, action, args, undefined, { ...actionCtx({ lang: "ja" }), actor: USER, inWindowOnly: true })
  }
  const held = run(base.pages, PAGE_TOUR_BOOK_MAKE.id, tour)
  expect(held.ok).toBe(true)
  expect(run(metas, PAGE_TOUR_BOOK_MAKE.id, tour)).toEqual(held)
  // 変わるのは、足したブックとその 2 ページと、バックヤードの並びだけ
  if (!held.ok || "confirmed" in held) throw new Error("not done")
  expect(Object.keys(held.changes!.pages)).toHaveLength(2)
  expect(Object.keys(held.changes!.folders)).toHaveLength(2)
  expect(run(metas, "@matomezu/base:book-create", { title: "x" })).toMatchObject({ ok: false, reason: "needs-rows" })
})

for (const others of ["held", "metas"] as const)
  test(`ほかのブックの中身を${others === "held" ? "持つ" : "持たない"}窓で始めるとツアー用のブックを一時スクリーンに開き、読み直しても同じ id で残り、終えると消えて始めた所に戻る。常駐には送らない`, async () => {
    const { store, sent } = sending(others)
    const unheld = Object.values(store.state.getState().pages).filter(row => !isHeld(row))
    expect(unheld.length > 0).toBe(others === "metas")
    const before = currentScreen(store.state.getState().window).id
    const screens = store.state.getState().window.screens.length
    start(store, "ページの直し方")
    const made = tourBook(store)
    expect(typeof made).toBe("string")
    press("次へ")
    expect(store.state.getState().window.screens).toHaveLength(screens + 1)
    expect(JSON.stringify(store.state.getState().window)).toContain(made as string)
    const drawn = () => document.querySelectorAll('[data-stage]:not([data-stage="s1"]) [data-item]').length
    const items = drawn()
    expect(items).toBeGreaterThan(0)
    const pageIds = () => bookOf(store.state.getState(), made as string)?.lineup.map(e => e.id)
    const ids = pageIds()
    await act(() => Bun.sleep(1)) // 始めたときのアクションバルクが閉じる
    act(() => store.receive(rows(others), []))
    expect(tourBook(store)).toBe(made)
    expect(ids).toHaveLength(2)
    expect(pageIds()).toEqual(ids)
    expect(drawn()).toBe(items)
    for (let i = 0; i < SPOTS - 2; i++) press("次へ")
    press("終わる")
    expect(tourBook(store)).not.toBe(made)
    expect(store.windowOnly()).toBe(false)
    expect(currentScreen(store.state.getState().window).id).toBe(before)
    expect(store.state.getState().window.screens).toHaveLength(screens)
    await Bun.sleep(1)
    expect(sent).toEqual([])
  })

test("ツアー用データを作れなければ、書き込みを捨てて始めず、トーストで知らせる", () => {
  const { store, sent } = sending()
  const { folders, pages } = rows()
  act(() => store.receive({ pages, folders: folders.filter(f => f !== YARD_ROW), settings: {} }, []))
  start(store, "ページの直し方")
  expect(screen.queryByRole("dialog", { name: "ツアー" })).toBeNull()
  expect(screen.getByText("ツアーを準備できませんでした")).toBeDefined()
  expect(store.windowOnly()).toBe(false)
  expect(sent).toEqual([])
})

test("鳥ツールを指すスポットは、道具を鳥ツールに替え、離れると前の道具に戻す", async () => {
  const { store } = sending()
  act(() => void joinedWorkroom(store)) // 伝言の宛先が無いと、鳥ツールは使えない
  const tool = () => document.querySelector('[data-stage="s1"]')?.getAttribute("data-tool")
  const before = tool()
  expect(before).not.toBe(BIRD_TOOL.id)
  const spots = [{ text: "鳥です", landmark: BIRD_TOOL_LANDMARK.id }, { text: "おしまい" }]
  const from = startPlaceOf(store.state.getState().window)
  const run = { key: "k", spots, at: 0, seen: 1, asking: false, tourScreen: "none", from }
  act(() => store.setPluginState(TOUR_RUN.id, WINDOW_PLACE, run))
  const frames = async () => {
    for (let i = 0; i < 3; i++) await act(() => new Promise<void>(done => requestAnimationFrame(() => done())))
  }
  await frames()
  expect(tool()).toBe(BIRD_TOOL.id)
  press("次へ")
  await frames()
  expect(tool()).toBe(before)
})

test("参加している AI が無ければ、鳥ツールを指すスポットは道具を替えず、道具の切り替えのボタンを指す。あれば鳥の絵を指す", () => {
  const { store } = sending()
  const pointed = () => landmarkElement(BIRD_TOOL_LANDMARK.id)
  expect(pointed()).toBe(landmarkElement(TOOL_SWITCH_LANDMARK.id))
  expect(pointed()?.tagName).toBe("BUTTON")
  act(() => void joinedWorkroom(store))
  expect(pointed()?.tagName).toBe("SPAN")
})

const BINDER_EXAMPLE = "@matomezu/slide-page:cover" // スライド（いつもバインダに入るタイプ）の作例
// ページのタイプの定義の、claim が true と答える作例だけが使い方のツアー tour を名乗る形
const claiming = <T extends { examples?: readonly ExampleDef[] }>(
  types: readonly T[],
  claim: (id: string) => boolean,
  tour: string = PAGE_TOUR.id,
) =>
  types.map(t => ({
    ...t,
    ...(t.examples && {
      examples: t.examples.map(({ usageTour: _, ...e }) =>
        claim(e.id) ? { ...e, usageTour: tour as typeof PAGE_TOUR.id } : e,
      ),
    }),
  }))

// 「ページの直し方」を、ツアー用データなしでもビジターの窓に出せると名乗らせたプラグインの並び（スポットはツアー用のブックを開くか、開けなければ絵を見せる）
const namedTour = (): AnyPluginUi[] => {
  const spots = [
    { text: "Page tour: page", madeBook: PAGE_TOUR_BOOK_MAKE.id, picture: RIGHT_PRESS_PICTURE.id },
    { text: "Page tour: footer row" },
  ]
  return BUILTIN_UI.map((p: AnyPluginUi) => ({
    ...p,
    ...(p.enumValues && {
      enumValues: p.enumValues.map(v =>
        v.id === PAGE_TOUR.id ? { ...v, data: { ...(v.data as object), visitors: WITHOUT_TOUR_DATA, spots } } : v,
      ),
    }),
  }))
}
const NAMED_KEY = { subject: USAGE_TOUR.id, id: PAGE_TOUR.id }

test("名乗るツアーは、ビジターの窓ではツアー用データを作らずに始まり、スポットはブックの代わりに絵を見せ、ここに留まれる", () => {
  const store = renderScreen({ plugins: namedTour(), actor: VISITOR })
  act(() => store.receive(rows(), []))
  const screens = store.state.getState().window.screens.length
  start(store, "ページの直し方")
  expect(tourPanel().querySelector("img")).not.toBeNull()
  expect(store.windowOnly()).toBe(false)
  expect(backyardBookOf(store.state.getState(), TOUR_BOOK.id, NAMED_KEY)).toBeUndefined()
  expect(store.state.getState().window.screens).toHaveLength(screens)
  press("ツアーを終える")
  expect(screen.getByRole("button", { name: "ここに留まる" })).toBeDefined()
})

test("名乗るツアーも、利用者の窓ではツアー用のブックを作って開き、絵は見せない", () => {
  const store = renderScreen({ plugins: namedTour() })
  act(() => store.receive(rows(), []))
  const screens = store.state.getState().window.screens.length
  start(store, "ページの直し方")
  expect(tourPanel().querySelector("img")).toBeNull()
  expect(store.windowOnly()).toBe(true)
  expect(backyardBookOf(store.state.getState(), TOUR_BOOK.id, NAMED_KEY)).toBeDefined()
  expect(store.state.getState().window.screens).toHaveLength(screens + 1)
})

test("終わりのアクションは、ツアー用データを捨てたあとに本物として常駐に送る", async () => {
  const { store, sent } = sending()
  const mail: Mail = {
    id: "t1",
    mail: "@matomezu/tour:tour",
    senderKind: "ai",
    from: "claude",
    sentAt: "2026-11-24T00:00:00.000Z",
    props: { title: "見どころ", spots: [{ text: "ここです" }], state: "offered" },
    order: 1,
  }
  act(() => store.receive({ ...rows(), records: { [MAIL.id]: { t1: mail } } }, []))
  start(store, "ページの直し方")
  const made = tourBook(store)
  const run = pluginValueOf(store.state.getState().pluginValues, WINDOW_PLACE, TOUR_RUN)!
  const report = { action: TOUR_REPORT.id, record: "t1" } as const
  act(() => store.setPluginState(TOUR_RUN.id, WINDOW_PLACE, { ...run, report }))
  for (let i = 0; i < SPOTS - 1; i++) press("次へ")
  press("終わる")
  await act(() => Bun.sleep(1))
  expect(sent.map(bulk => bulk.map(a => a.action))).toEqual([[TOUR_REPORT.id]])
  expect(tourBook(store)).not.toBe(made)
})

test("ツアー用データのあるツアーを途中でやめるとき、［ここに留まる］は出さない", () => {
  const { store } = sending()
  start(store, "ページの直し方")
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" })
  expect(screen.getByRole("button", { name: "開始前の場所に戻る" })).toBeDefined()
  expect(screen.queryByRole("button", { name: "ここに留まる" })).toBeNull()
})

test("ビジターの窓では、ツアー用データなしで出せると名乗らないツアーを一覧に出さない", () => {
  const store = renderScreen({ actor: VISITOR })
  act(() => store.actions.openDialog("s1", USAGE_TOURS_DIALOG.id))
  const list = screen.getByRole("dialog", { name: "matomezu ヘルプセンター" })
  expect(list.textContent).toContain("画面のあらまし")
  expect(list.textContent).not.toContain("ページの直し方")
})

// 使い方のツアーの確かめのうち、「ページの直し方」の物（同じアクションを名指すほかのツアーの分は数えない）
const pageTourProblems = (catalog: Parameters<typeof USAGE_TOUR_CHECK>[0]) =>
  USAGE_TOUR_CHECK(catalog).filter(p => "params" in p && p.params.id === PAGE_TOUR.id)

test("ツアー用データのアクションが無い・利用者だけの物でない・windowOnly でない・スポットの madeBook・madeScreen が tourData に無いときは error", () => {
  const codes = (data: object, parts = BUILTIN_PARTS) => {
    const enumValues = parts.enumValues.map(v =>
      v.id === PAGE_TOUR.id ? { ...v, data: { ...(v.data as object), ...data } } : v,
    )
    const catalog = buildCoreCatalog({ ...parts, enumValues })
    return [...pageTourProblems(catalog), ...TOUR_EXAMPLES_CHECK(catalog)].map(p => p.code)
  }
  const spots = [{ text: "Page tour: new" }]
  expect(codes({})).toEqual([])
  expect(codes({ visitors: WITHOUT_TOUR_DATA })).toEqual([])
  expect(codes({ tourData: ["@matomezu/base:nothing"], spots })).toEqual(["E452"])
  expect(codes({ tourData: ["@matomezu/base:book-create"], spots })).toEqual(["E453", "E456"])
  const { windowOnly: _, ...kept } = PAGE_TOUR_BOOK_MAKE
  const actions = BUILTIN_PARTS.actions.map(a => (a.id === kept.id ? kept : a)) as typeof BUILTIN_PARTS.actions
  expect(codes({}, { ...BUILTIN_PARTS, actions })).toEqual(["E453"])
  expect(codes({ spots: [{ ...spots[0], madeBook: "@matomezu/base:nothing" }] })).toEqual(["E454"])
  expect(codes({ spots: [{ ...spots[0], madeScreen: "@matomezu/base:nothing" }] })).toEqual(["E454"])
})

test('ツアー用データの、書庫が対象のアクションが readsPages: "meta" を書いていなければ error', () => {
  const codes = (readsPages: "meta" | undefined) => {
    const actions = BUILTIN_PARTS.actions.map(a => {
      if (a.id !== PAGE_TOUR_BOOK_MAKE.id) return a
      const { readsPages: _, ...rest } = a
      return readsPages ? { ...rest, readsPages } : rest
    }) as typeof BUILTIN_PARTS.actions
    return pageTourProblems(buildCoreCatalog({ ...BUILTIN_PARTS, actions })).map(p => p.code)
  }
  expect(codes("meta")).toEqual([])
  expect(codes(undefined)).toEqual(["E456"])
})

test("使い方のツアーを名乗った作例がブックの中に写せなければ error。名乗る作例が 1 つも無いのは error にしない", () => {
  const problems = (claim: (id: string) => boolean) =>
    TOUR_EXAMPLES_CHECK(
      buildCoreCatalog({ ...BUILTIN_PARTS, pageTypes: claiming(BUILTIN_PARTS.pageTypes, claim) }),
    ).map(p => [p.code, "params" in p && p.params.example === BINDER_EXAMPLE])
  expect(problems(id => id === "@matomezu/drawing:system")).toEqual([])
  expect(problems(() => false)).toEqual([])
  expect(problems(id => id === BINDER_EXAMPLE)).toEqual([["E455", true]])
})

test("ツアー用データに作例が要るツアーは、名乗る作例が無い組み立てでは一覧に出さない", () => {
  const listed = (plugins: readonly AnyPluginUi[]) => {
    const store = renderScreen({ plugins })
    act(() => store.actions.openDialog("s1", USAGE_TOURS_DIALOG.id))
    const text = screen.getByRole("dialog", { name: "matomezu ヘルプセンター" }).textContent
    cleanup()
    return text
  }
  expect(listed(BUILTIN_UI)).toContain("ページの直し方")
  const without = listed(BUILTIN_UI.filter(p => !["@matomezu/drawing", "@matomezu/flowchart"].includes(p.id)))
  expect(without).toContain("画面のあらまし")
  expect(without).not.toContain("ページの直し方")
})

// useWindowOnlyWrites が描くたびに返した値の並び（store の windowOnly とは別に、描き直されたかを見る）
function writesDrawn(store: Store) {
  const drawn: boolean[] = []
  renderHook(() => drawn.push(useWindowOnlyWrites()), {
    wrapper: ({ children }) => (
      <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
        {children}
      </MatomezuProvider>
    ),
  })
  return drawn
}

test("useWindowOnlyWrites は、ツアー用データのあるツアーを始めると true、終えると false に描き直す", () => {
  const { store } = sending()
  const drawn = writesDrawn(store)
  expect(drawn.at(-1)).toBe(false)
  start(store, "ページの直し方")
  expect(drawn.at(-1)).toBe(true)
  expect(store.windowOnly()).toBe(true)
  press("ツアーを終える")
  fireEvent.click(screen.getByRole("button", { name: "開始前の場所に戻る" }))
  expect(drawn.at(-1)).toBe(false)
  expect(store.windowOnly()).toBe(false)
})

test("useWindowOnlyWrites は、作例が無いのでツアー用データを作らないツアーでは false のまま、ビジターの窓ではいつも true", () => {
  const store = renderScreen({ plugins: BUILTIN_UI.filter(p => p.id !== "@matomezu/flowchart") })
  const drawn = writesDrawn(store)
  start(store, "画面のあらまし")
  expect(tourPanel()).toBeDefined()
  for (let i = 0; i < 9; i++) press("次へ")
  // 右プレスメニューは、ブックを作らないので絵で見せる
  expect(screen.getByRole("img", { name: /開いた右プレスメニュー/ })).toBeDefined()
  expect(screen.queryByText("（指す物は今の画面に出ていません）")).toBeNull()
  expect(new Set(drawn)).toEqual(new Set([false]))
  cleanup()

  const visitor = renderScreen({ actor: VISITOR })
  expect(new Set(writesDrawn(visitor))).toEqual(new Set([true]))
})
