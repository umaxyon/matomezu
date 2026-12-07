// 隠しページのテストの手伝い: 隠しページにする・戻すテスト用のアクションと、それを入れた機能台帳、隠しページを入れた書庫
// （test/core と test/plugins/base の隠しページのテストが使う）
import { z } from "zod"
import { USER } from "../web/src/core/actor"
import { buildCoreCatalog, type CoreCatalog } from "../web/src/core/core-catalog"
import { type ActionDef, defineAction } from "../web/src/core/def/action"
import { BORN_HIDDEN } from "../web/src/core/def/page-type"
import { HOME_ID, type Library, TRASH_ID } from "../web/src/core/folders"
import { withChanges } from "../web/src/core/folders-changes"
import { type PerformedIn, performIn, type World } from "../web/src/core/perform-world"
import type { ItemPage } from "../web/src/core/placed"
import type { AnyPage, Book } from "../web/src/core/schema/book"
import { DRAWING, drawingPage, SLIDE, testBook, testPage } from "./lineup"
import { type BUILTIN_PARTS, CORE_CATALOG, libraryWith, sequence } from "./support"

export const HIDE = "test:hide"
export const UNCLAIMED = "test:hide-unclaimed"

// 書庫のエントリ entry（ページ）を、hidden のとおりに隠しページにする・戻す（許可スコープの where "hide" を名乗る）
export const hide = defineAction({
  id: HIDE,
  title: "@matomezu/base:Change pages",
  aiDescription: "",
  target: "library",
  permissionScope: { entry: "entry", where: "hide" },
  history: false,
  args: z.strictObject({ entry: z.string(), hidden: z.boolean() }),
  run: (library, args) => {
    const { hidden: _, ...page } = library.pages[args.entry]!
    const next = args.hidden ? { ...page, hidden: true as const } : page
    return { next: { ...library, pages: { ...library.pages, [args.entry]: next } }, result: {} }
  },
})

// 宛先のページを隠しページにする（where "hide" を名乗らない）
const unclaimed = defineAction({
  id: UNCLAIMED,
  title: "@matomezu/base:Change pages",
  aiDescription: "",
  target: "page",
  attach: { pages: true },
  permissionScope: "page",
  args: z.strictObject({}),
  run: page => ({ next: { ...page, hidden: true } as ItemPage, result: {} }),
})

// 台帳を組んだときの error の番号
export const codesOf = (parts: typeof BUILTIN_PARTS): string[] => {
  try {
    buildCoreCatalog(parts)
  } catch (e) {
    return ((e as { details?: readonly { code: string }[] }).details ?? []).map(d => d.code)
  }
  return []
}

// 図面とスライドのタイプが hideable を名乗るか（BORN_HIDDEN なら図面だけが隠しページで生まれ、スライドは true）を選べる機能台帳（テスト用のアクションも入れる）
const catalogOf = (hideable: Hideable, actions: readonly ActionDef[] = []): CoreCatalog => {
  const added = [hide, unclaimed, ...actions] as ActionDef[]
  const hideableType = (id: string) => [
    id,
    {
      ...CORE_CATALOG.pageTypes.get(id)!,
      ...(hideable === BORN_HIDDEN && id === DRAWING ? { hideable } : hideable ? { hideable: true as const } : {}),
    },
  ]
  return {
    ...CORE_CATALOG,
    actions: new Map([...CORE_CATALOG.actions, ...added.map(a => [a.id, a as never] as const)]),
    controlCenters: new Map(
      [...CORE_CATALOG.controlCenters].map(([id, c]) => [
        id,
        { ...c, actions: [...c.actions, ...added.filter(a => a.target === "library").map(a => a.id as never)] },
      ]),
    ),
    pageTypes: new Map([...CORE_CATALOG.pageTypes, hideableType(DRAWING) as never, hideableType(SLIDE) as never]),
  }
}
type Hideable = boolean | typeof BORN_HIDDEN
export const ctxOf = (hideable: Hideable = true, actions: readonly ActionDef[] = []) => ({
  catalog: catalogOf(hideable, actions),
  controlCenter: "@matomezu/control-center:control-center",
  lang: "en" as const,
  newId: sequence(),
  now: "2026-01-01T00:00:00.000Z",
  today: "2026-01-01",
  actor: USER,
})
export const worldOf = (library: Library): World => ({
  ...library,
  settings: {},
  annotations: {},
  records: {},
  counters: {},
})
export const base = (id: string) => `@matomezu/base:${id}`
export const slide = (id: string, rest: object = {}) => testPage(SLIDE, id, { title: id, ...rest }) as AnyPage

// 行った答え done を world に当てた書庫（行えなければ投げる）
export function applied(world: World, done: PerformedIn): Library {
  if (!done.ok) throw new Error(JSON.stringify(done))
  return withChanges(world, done.changes ?? { pages: {}, folders: {} })
}

// ブック b1 に、見えるページ p1・隠しページ p2・見えるページ p3。書庫ホームに、隠しページ x1 とゴミ箱の中のページ x2
export const book = testBook("b1", "ブック", [
  drawingPage("p1", { title: "前" }),
  drawingPage("p2", { title: "秘密", hidden: true }),
  drawingPage("p3", { title: "後" }),
])
export function library(b: Book = book): Library {
  const lib = libraryWith([b], [drawingPage("x1", { title: "外", hidden: true })])
  return {
    pages: { ...lib.pages, x2: drawingPage("x2") },
    folders: {
      ...lib.folders,
      [TRASH_ID]: {
        folderRole: "trash",
        id: TRASH_ID,
        lineup: [{ kind: "page", id: "x2", trashed: "2026-01-01T00:00:00.000Z", from: [HOME_ID] }],
      },
    },
  }
}

// world で、test のアクション def を足した台帳で id を行う
export const performWith = (world: World, def: ActionDef, args: unknown) =>
  performIn(world, def.id, args, undefined, ctxOf(true, [def]))
