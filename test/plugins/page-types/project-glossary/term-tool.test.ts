// 用語の道具を使えるか: 開いている所のプロジェクトの用語集が見えている（On）ときだけ使える。プロジェクトの分からない所では使えず、道具を並べて見せる所にも出さない
import { expect, test } from "bun:test"
import { USER } from "../../../../web/src/core/actor"
import { NO_PAGE } from "../../../../web/src/core/book"
import { backyardIdOf } from "../../../../web/src/core/folders"
import { bookMetaOf } from "../../../../web/src/core/folders-books"
import type { World } from "../../../../web/src/core/perform-world"
import { sourceOf } from "../../../../web/src/core/record-source"
import {
  screenToolPlace,
  screenToolsOf,
  screenToolUsable,
  shownToolsIn,
  stageToolPlace,
  toolUsable,
} from "../../../../web/src/core/tools"
import { BUILTIN_CONTROL_CENTER } from "../../../../web/src/plugins"
import { CONTROL_CENTER_SCREEN } from "../../../../web/src/plugins/control-center/control-center"
import { PROJECTS_AREA } from "../../../../web/src/plugins/control-center/slots"
import { TERM_TOOL } from "../../../../web/src/plugins/page-types/project-glossary/term-tool"
import { drawingPage, testBook } from "../../../lineup"
import { CORE_CATALOG, libraryWith } from "../../../support"
import { G, world } from "./world"

const TERM = TERM_TOOL.id
const TICKET = "@matomezu/taskboard:ticket"

// 世界 x の、ブック book を開いたステージで用語の道具を使えるか（book が無ければ何も開いていない）
const onStage = (x: ReturnType<typeof world>, book?: string, w: World = x.now()) => {
  const meta = book === undefined ? undefined : bookMetaOf(w, book)
  return toolUsable(CORE_CATALOG, TERM, meta ? { book: meta } : null, NO_PAGE, w, sourceOf(w.records), USER)
}

// 世界 x の、スクリーンの定義 def を値 props で開いたときに用語の道具を使えるか
const onScreen = (x: ReturnType<typeof world>, def: string, props: unknown) => {
  const w = x.now()
  const tools = screenToolsOf(CORE_CATALOG, def, () => undefined as never, props)
  if (!tools) throw new Error(`${def} uses no tools`)
  return screenToolUsable(CORE_CATALOG, TERM, tools, BUILTIN_CONTROL_CENTER as never, w, sourceOf(w.records), USER)
}

test("プロジェクト情報のブックでは、用語集が On の間だけ使える", () => {
  const x = world()
  x.turn(USER, "on")
  const book = x.book()
  expect(onStage(x, book)).toBe(true)
  x.turn(USER, "off")
  expect(onStage(x, book)).toBe(false)
})

test("何も開いていないステージでは使えない", () => {
  const x = world()
  x.turn(USER, "on")
  expect(onStage(x)).toBe(false)
})

test("用語提案の画面と、チケットの画面では、そのプロジェクトの用語集が On の間だけ使える", () => {
  const x = world()
  const added = x.act(USER, "@matomezu/taskboard:ticket-add", { project: x.project, name: "t", lane: "作業中" })
  const ticket = (added.result as { ticket: string }).ticket
  expect(x.now().records[TICKET]?.[ticket]).toBeDefined()
  expect(onScreen(x, G("term-proposals"), { project: x.project })).toBe(false)
  expect(onScreen(x, "@matomezu/taskboard:ticket-screen", { ticket })).toBe(false)
  x.turn(USER, "on")
  expect(onScreen(x, G("term-proposals"), { project: x.project })).toBe(true)
  expect(onScreen(x, "@matomezu/taskboard:ticket-screen", { ticket })).toBe(true)
  expect(onScreen(x, G("term-proposals"), { project: "none" })).toBe(false)
})

test("チケットのワーカーブック（tickets-history）では、チケットのプロジェクトの用語集が On の間だけ使える", () => {
  const x = world()
  const added = x.act(USER, "@matomezu/taskboard:ticket-add", { project: x.project, name: "t", lane: "作業中" })
  const ticket = (added.result as { ticket: string }).ticket
  // チケットのワーカーブック wb を tickets-history に置いた世界
  const withWorkerBook = (): World => {
    const w = x.now()
    const yard = backyardIdOf("@matomezu/base:tickets-history")
    const wb = libraryWith([testBook("wb", "wb", [drawingPage("wb-p")])])
    const lineup = (w.folders[yard] as { lineup: readonly unknown[] }).lineup
    return {
      ...w,
      pages: { ...w.pages, ...wb.pages },
      folders: {
        ...w.folders,
        wb: wb.folders.wb,
        [yard]: {
          ...w.folders[yard],
          lineup: [...lineup, { kind: "book", id: "wb", workKey: { subject: TICKET, id: ticket } }],
        },
      } as never,
    }
  }
  expect(onStage(x, "wb", withWorkerBook())).toBe(false)
  x.turn(USER, "on")
  expect(onStage(x, "wb", withWorkerBook())).toBe(true)
  x.turn(USER, "off")
  expect(onStage(x, "wb", withWorkerBook())).toBe(false)
})

// 世界 x の、道具の組 set を問う所 place で並べて見せるときに、用語の道具が出るか
const shownAt = (x: ReturnType<typeof world>, set: string, place: Parameters<typeof shownToolsIn>[2]) => {
  const w = x.now()
  return shownToolsIn(CORE_CATALOG, set, place, w, sourceOf(w.records)).tools.includes(TERM)
}

test("プロジェクトの分からない所（コントロールセンター・何も開いていないステージ）には出さず、用語集が Off の所には出す", () => {
  const x = world()
  const added = x.act(USER, "@matomezu/taskboard:ticket-add", { project: x.project, name: "t", lane: "作業中" })
  const ticket = (added.result as { ticket: string }).ticket
  const SET = "@matomezu/base:select-bird"
  const screen = (def: string, props: unknown) => {
    const tools = screenToolsOf(CORE_CATALOG, def, () => PROJECTS_AREA as never, props)
    if (!tools) throw new Error(`${def} uses no tools`)
    return screenToolPlace(tools)
  }
  const book = x.book()
  const meta = bookMetaOf(x.now(), book)
  expect(shownAt(x, SET, screen(CONTROL_CENTER_SCREEN.id, {}))).toBe(false)
  expect(shownAt(x, SET, stageToolPlace(null, NO_PAGE))).toBe(false)
  // 用語集が Off でも、プロジェクトが分かる所には出す（使えない道具として）
  expect(shownAt(x, SET, screen("@matomezu/taskboard:ticket-screen", { ticket }))).toBe(true)
  expect(shownAt(x, SET, stageToolPlace(meta ? { book: meta } : null, NO_PAGE))).toBe(true)
  x.turn(USER, "on")
  expect(shownAt(x, SET, screen(CONTROL_CENTER_SCREEN.id, {}))).toBe(false)
  expect(shownAt(x, SET, screen("@matomezu/taskboard:ticket-screen", { ticket }))).toBe(true)
})
