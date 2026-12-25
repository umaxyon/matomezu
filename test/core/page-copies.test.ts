// ページの写しを持つ種類（対象の定義の pageCopies）のレコードの写しを、ページと同じに今の定義の版に合わせる（core/records.ts の matchPageCopies）
import { expect, test } from "bun:test"
import { z } from "zod"
import type { CoreCatalog } from "../../web/src/core/core-catalog"
import { matchPageCopies } from "../../web/src/core/records"
import { NEST_BOX as BOX, boxData } from "../boxes"
import { DRAWING, currentDrawingPage as drawingPage } from "../lineup"
import { CORE_CATALOG } from "../support"

const HOLDER = "@ex/holder:holder"

// 四角を版 2 にし（版 1 の props の legacy を落とす。legacy が "boom" なら投げる）、写しを pages に持つ種類 holder を足した機能台帳
function catalogOf(): CoreCatalog {
  const box = CORE_CATALOG.items.get(BOX)!
  const dropLegacy = (d: unknown) => {
    const item = d as { props: Record<string, unknown> }
    if (item.props.legacy === "boom") throw new Error("boom")
    const { legacy: _, ...props } = item.props
    return { ...item, props }
  }
  type Holder = { id: string; pages: unknown[] }
  return {
    ...CORE_CATALOG,
    items: new Map(CORE_CATALOG.items).set(BOX, { ...box, version: 2, migrate: { 1: dropLegacy } }),
    subjects: new Map([
      ...CORE_CATALOG.subjects,
      [
        HOLDER,
        {
          id: HOLDER,
          record: z.strictObject({ id: z.string(), pages: z.array(z.unknown()) }),
          pageCopies: { of: (r: Holder) => r.pages, with: (r: Holder, pages: unknown[]) => ({ ...r, pages }) },
        } as never,
      ],
    ]),
  } as CoreCatalog
}

const boxWith = (legacy: unknown) => {
  const box = { ...boxData("a", 0, 0, "A"), item: BOX }
  return { ...box, props: { ...box.props, legacy } }
}
const pageWith = (id: string, legacy: unknown, defVersions?: Record<string, number>) =>
  ({ ...drawingPage(id, { items: [boxWith(legacy)] } as never), ...(defVersions ? { defVersions } : {}) }) as never

test("古い版の物を持つ写しは移し替えて今の版を記し、写しの数を古い物の定義のプラグインごとに数える", () => {
  const catalog = catalogOf()
  const done = matchPageCopies(catalog, HOLDER, { h1: { id: "h1", pages: [pageWith("p1", 1), pageWith("p2", 1)] } })
  expect(done.migrated).toHaveLength(1)
  const pages = (done.migrated[0]!.record as { pages: { items: { props: object }[]; defVersions?: object }[] }).pages
  for (const p of pages) {
    expect(p.items[0]!.props).not.toHaveProperty("legacy")
    expect(p.defVersions).toEqual({ [BOX]: 2, [DRAWING]: 2 })
  }
  expect(done.counts).toEqual([{ plugin: BOX.split(":")[0]!, pages: 2 }])
})

test("今の版の写しだけのレコードは返さない（2 回目は何も書かない）", () => {
  const catalog = catalogOf()
  const first = matchPageCopies(catalog, HOLDER, { h1: { id: "h1", pages: [pageWith("p1", 1)] } })
  const again = matchPageCopies(catalog, HOLDER, { h1: first.migrated[0]!.record })
  expect(again).toEqual({ migrated: [], warnings: [], counts: [] })
})

test("定義より新しい版の写しと、移し替えが投げた写しは書き換えず W043 にし、ほかの写しだけ移し替える", () => {
  const catalog = catalogOf()
  const newer = pageWith("p1", 1, { [BOX]: 3 })
  const boom = pageWith("p2", "boom")
  const done = matchPageCopies(catalog, HOLDER, {
    h1: { id: "h1", pages: [newer, boom] },
    h2: { id: "h2", pages: [newer, pageWith("p3", 1)] },
  })
  expect(done.migrated.map(m => m.id)).toEqual(["h2"])
  const pages = (done.migrated[0]!.record as { pages: unknown[] }).pages
  expect(pages[0]).toEqual(newer)
  expect(done.warnings.map(w => [w.code, w.params?.id, w.params?.pages])).toEqual([
    ["W043", "h1", "2"],
    ["W043", "h2", "1"],
  ])
})

test("pageCopies の with が受けたレコードを書き換えて投げても、元のレコードは変わらない", () => {
  const catalog = catalogOf()
  const inPlace = {
    ...catalog.subjects.get(HOLDER)!,
    pageCopies: {
      of: (r: { pages: unknown[] }) => r.pages,
      with: (r: { pages: { items: unknown[] }[] }) => {
        r.pages[0]!.items.length = 0
        throw new Error("boom")
      },
    },
  }
  const saved = { id: "h1", pages: [pageWith("p1", 1)] }
  const before = JSON.stringify(saved)
  const done = matchPageCopies(
    { ...catalog, subjects: new Map(catalog.subjects).set(HOLDER, inPlace as never) },
    HOLDER,
    { h1: saved },
  )
  expect(done.migrated).toEqual([])
  expect(done.warnings.map(w => w.code)).toEqual(["W043"])
  expect(JSON.stringify(saved)).toBe(before)
})

test("pageCopies を書かない種類と、形に合わないレコードには何もしない", () => {
  const catalog = catalogOf()
  expect(matchPageCopies(catalog, "@ex/none:none", { a: {} })).toEqual({ migrated: [], warnings: [], counts: [] })
  // h2 は写しを取り出せない
  expect(matchPageCopies(catalog, HOLDER, { h1: { id: 1, pages: [pageWith("p1", 1)] }, h2: { id: "h2" } })).toEqual({
    migrated: [],
    warnings: [],
    counts: [],
  })
})
