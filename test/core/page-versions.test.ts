// 定義の版: 古い版のページは読むときに migrate で今の形にし（アイテムを先に、そのあとページのタイプ）、
// 定義より新しい版の物と、移し替えても合わない物は、元のデータのまま読めない物にする
import { describe, expect, test } from "bun:test"
import { checkBooks, readablePage, readLibrary, unreadableCodeOf } from "../../web/src/core/book-read"
import type { CoreCatalog } from "../../web/src/core/core-catalog"
import { BROKEN } from "../../web/src/core/folders"
import { settleLibrary } from "../../web/src/core/library-settle"
import { stampVersions, versionsDiffer } from "../../web/src/core/page-versions"
import { performIn, type World } from "../../web/src/core/perform-world"
import { NEST_BOX as BOX, boxData } from "../boxes"
import { DRAWING, drawingPage, SLIDE, testBinder, testBook, testPage } from "../lineup"
import { actionCtx, CORE_CATALOG, NAMING, sequence, worldRows } from "../support"

// 四角を版 2 にした機能台帳: 版 1 の四角は props に legacy を持ち、版 2 で落とす。ページのタイプ（描画）も版 2 にし、移す前の中のアイテムを seen に写す
function catalogV2(): { catalog: CoreCatalog; seen: unknown[] } {
  const seen: unknown[] = []
  const box = CORE_CATALOG.items.get(BOX)!
  const drawing = CORE_CATALOG.pageTypes.get(DRAWING)!
  const dropLegacy = (d: unknown) => {
    const item = d as { props: Record<string, unknown> }
    const { legacy: _, ...props } = item.props
    return { ...item, props }
  }
  const catalog = {
    ...CORE_CATALOG,
    items: new Map(CORE_CATALOG.items).set(BOX, { ...box, version: 2, migrate: { 1: dropLegacy } }),
    pageTypes: new Map(CORE_CATALOG.pageTypes).set(DRAWING, {
      ...drawing,
      version: 2,
      migrate: {
        1: (p: unknown) => {
          seen.push((p as { items: unknown }).items)
          return p
        },
      },
    }),
  } as CoreCatalog
  return { catalog, seen }
}

const oldBox = () => {
  const box = { ...boxData("a", 0, 0, "A"), item: BOX }
  return { ...box, props: { ...box.props, legacy: 1 } }
}

describe("版を合わせて読む", () => {
  test("版 1 のページは、アイテムを先に移し替えてからページのタイプの migrate に渡り、今の版を記して読む", () => {
    const { catalog, seen } = catalogV2()
    const saved = drawingPage("p1", { items: [oldBox()] } as never)
    const read = readablePage(catalog, saved, false)
    expect(read).toBeDefined()
    expect(versionsDiffer(catalog, saved)).toBe(true)
    expect((read as unknown as { defVersions: unknown }).defVersions).toEqual({ [BOX]: 2, [DRAWING]: 2 })
    expect((seen[0] as { props: object }[])[0]!.props).not.toHaveProperty("legacy")
    expect(saved.items?.[0]).toHaveProperty("props.legacy", 1) // 残したデータには手を付けない
  })

  test("アイテムの migrate もページのタイプの migrate も、受けたデータを書き換えても、元のページは変わらない（読めない物になるときも）", () => {
    const { catalog } = catalogV2()
    const dropInPlace = (d: unknown) => {
      delete (d as { props: Record<string, unknown> }).props.legacy
      return d
    }
    const byItem = { ...catalog.items.get(BOX)!, migrate: { 1: dropInPlace } }
    const byPage = (answer: (p: unknown) => unknown) => ({
      ...catalog.pageTypes.get(DRAWING)!,
      migrate: {
        1: (p: unknown) => {
          for (const i of (p as { items: unknown[] }).items) dropInPlace(i)
          return answer(p)
        },
      },
    })
    const saved = drawingPage("p1", { items: [oldBox()] } as never)
    const before = JSON.stringify(saved)
    const read = (items: CoreCatalog["items"], type: object) =>
      readablePage(
        { ...catalog, items, pageTypes: new Map(catalog.pageTypes).set(DRAWING, type as never) } as CoreCatalog,
        saved,
        false,
      )
    expect(read(new Map(catalog.items).set(BOX, byItem), catalog.pageTypes.get(DRAWING)!)).toBeDefined()
    expect(JSON.stringify(saved)).toBe(before)
    // 四角が今の版なら、ページのタイプの migrate が受けるのは、アイテムの移し替えで写されていない物
    expect(
      read(
        CORE_CATALOG.items,
        byPage(p => p),
      ),
    ).toBeDefined()
    expect(
      read(
        CORE_CATALOG.items,
        byPage(() => "not a page"),
      ),
    ).toBeUndefined()
    expect(JSON.stringify(saved)).toBe(before)
  })

  test("今の版のページは移し替えない", () => {
    const { catalog } = catalogV2()
    const saved = stampVersions(
      catalog,
      drawingPage("p1", { items: [{ ...boxData("a", 0, 0, "A"), item: BOX }] } as never),
    )
    const read = readablePage(catalog, saved, false)
    expect(read).toBeDefined()
    expect(versionsDiffer(catalog, saved)).toBe(false)
  })

  test("定義より新しい版の物は W041、移し替えても形に合わない物は W028 で、読めない", () => {
    const { catalog } = catalogV2()
    const newer = { ...drawingPage("p1"), defVersions: { [DRAWING]: 3 } }
    expect(unreadableCodeOf(catalog, newer, false)).toBe("W041")
    expect(unreadableCodeOf(CORE_CATALOG, { ...drawingPage("p2"), defVersions: { [DRAWING]: 3 } }, false)).toBe("W041")
    const misfit = drawingPage("p3", { items: [{ ...oldBox(), props: { legacy: 1, nope: 2 } }] } as never)
    expect(unreadableCodeOf(catalog, misfit, false)).toBe("W028")
  })

  test("ブックの中の版 1 のページも、ブックごと読むときに移し替える（今の形にも合う古いページを、今の版として読まない）", () => {
    const { catalog } = catalogV2()
    const read = checkBooks(catalog, [
      testBook("b1", "B", [drawingPage("p1", { items: [{ ...boxData("a", 0, 0, "A"), item: BOX }] } as never)]),
    ])
    expect(read.warnings).toEqual([])
    expect(read.books[0]!.lineup[0]).toHaveProperty("defVersions", { [BOX]: 2, [DRAWING]: 2 })
  })

  // スライドのページのタイプの版 2（版 1 → 2 で、題を「移した」にする）
  const slideV2 = (): CoreCatalog => {
    const slide = CORE_CATALOG.pageTypes.get(SLIDE)!
    const migrate = { 1: (p: unknown) => ({ ...(p as object), title: "移した" }) }
    return {
      ...CORE_CATALOG,
      pageTypes: new Map(CORE_CATALOG.pageTypes).set(SLIDE, { ...slide, version: 2, migrate }),
    } as CoreCatalog
  }
  const slideBook = (background?: object) => {
    const binder = testBinder("s1", "S", SLIDE, testPage(SLIDE, "s1-p1", { title: "1" }))
    return testBook("b1", "B", [
      background ? { ...binder, background: { ...binder.background, ...background } } : binder,
    ] as never)
  }

  test("バインダ背景のページも、ブックごと読むときに移し替える", () => {
    const read = checkBooks(slideV2(), [slideBook()])
    expect(read.warnings).toEqual([])
    const binder = read.books[0]!.lineup[0] as unknown as {
      background?: { title: string; defVersions?: unknown }
      lineup: { title: string }[]
    }
    expect(binder.background).toMatchObject({ title: "移した", defVersions: { [SLIDE]: 2 } })
    expect(binder.lineup[0]!.title).toBe("移した")
  })

  test("バインダ背景のページが定義より新しい版なら、ブックは新しい版の訳（W041）で読めない", () => {
    const read = checkBooks(slideV2(), [slideBook({ defVersions: { [SLIDE]: 3 } })])
    expect(read.warnings.map(w => w.code)).toEqual(["W041"])
  })
})

describe("版を記す", () => {
  test("アクションが書いたページには、今の定義の版を記す（版 1 の定義は記さない）", () => {
    const { catalog } = catalogV2()
    const rows = worldRows([testBook("b1", "B", [drawingPage("p1")])])
    const read = readLibrary(catalog, rows.pages, rows.folders)
    const world: World = { ...read.library, settings: {}, annotations: {}, records: {}, counters: {} }
    const done = performIn(
      world,
      "@matomezu/paper:item-place",
      { item: BOX, at: { x: 40, y: 40 } },
      { page: "p1" },
      actionCtx({ catalog }),
    )
    expect(done.ok).toBe(true)
    const page = done.ok ? done.changes?.pages.p1 : undefined
    expect(page).toHaveProperty("defVersions", { [BOX]: 2, [DRAWING]: 2 })
    const plain = performIn(
      {
        ...readLibrary(CORE_CATALOG, rows.pages, rows.folders).library,
        settings: {},
        annotations: {},
        records: {},
        counters: {},
      },
      "@matomezu/paper:item-place",
      { item: BOX, at: { x: 40, y: 40 } },
      { page: "p1" },
      actionCtx(),
    )
    expect(plain.ok ? plain.changes?.pages.p1 : undefined).toHaveProperty("defVersions", { [DRAWING]: 2 })
  })
})

describe("書庫を整えるときに移し替える", () => {
  test("版の古いページは移し替えた形で書き、移し替えたプラグインごとの数を返す。移し替えると合わないページは、元のまま読めない物のフォルダへ", () => {
    const { catalog } = catalogV2()
    const misfit = drawingPage("p2", { items: [{ ...oldBox(), id: "z", props: { legacy: 1, nope: 2 } }] } as never)
    const rows = worldRows([
      testBook("b1", "B", [drawingPage("p1", { items: [oldBox()] } as never)]),
      testBook("b2", "C", [misfit]),
    ])
    const done = settleLibrary(catalog, rows.pages, rows.folders, {
      naming: NAMING,
      now: "2026-01-01T00:00:00.000Z",
      newId: sequence("f"),
    })
    if (done === BROKEN) throw new Error("broken")
    const p1 = done.writes.pages.p1 as { defVersions?: unknown; items: { props: object }[] }
    expect(p1.defVersions).toEqual({ [BOX]: 2, [DRAWING]: 2 })
    expect(p1.items[0]!.props).not.toHaveProperty("legacy")
    expect(done.migrated).toEqual([
      { plugin: "@matomezu/drawing", pages: 1 },
      { plugin: "@matomezu/box", pages: 1 },
    ])
    expect(done.writes.pages.p2).toBeUndefined()
    expect(done.moved.map(u => [u.element.id, u.code])).toEqual([["p2", "W028"]])
  })
})
