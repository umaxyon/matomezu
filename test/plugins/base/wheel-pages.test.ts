// ステージのホイールによるバインダのページめくり（base の stage/wheel-pages.ts・pages/opened-binder.ts）
import { describe, expect, test } from "bun:test"
import { NO_PAPER, NO_PLACING, NOT_EDITING, newStage, paperOf } from "../../../web/src/core/stage"
import { openBook, openOutsideBinder, openReference } from "../../../web/src/core/stage-open"
import { panBy, resize, setReferenceArea, zoomTo } from "../../../web/src/core/stage-viewport"
import { contentSize, MARGIN } from "../../../web/src/core/viewport"
import { adjacentPageId, binderPageIds, openedBinderIn } from "../../../web/src/plugins/base/pages/opened-binder"
import {
  canStagePanVertically,
  INITIAL_WHEEL_TURN,
  isVerticalWheel,
  stageWheelFallback,
  stageWheelPan,
  stageWheelTurnsPages,
  stepWheelTurn,
  WHEEL_TURN_THRESHOLD,
  wheelPixels,
  wheelTurnsPages,
  wheelTurnTarget,
} from "../../../web/src/plugins/base/stage/wheel-pages"
import { DRAWING, SLIDE, testBinder, testBook, testPage } from "../../lineup"
import { CORE_CATALOG, libraryWith } from "../../support"

const catalog = CORE_CATALOG

const slidePage = (id: string, title: string) =>
  testPage(SLIDE, id, { title, paper: "@matomezu/base:ratio-16x9", orientation: "landscape" })

describe("wheelTurnsPages", () => {
  test("バインダにまとまり紙を置くプレゼンテーションが wheel: turn-pages を宣言していれば true", () => {
    expect(wheelTurnsPages(catalog, SLIDE)).toBe(true)
    expect(wheelTurnsPages(catalog, DRAWING)).toBe(false)
    expect(wheelTurnsPages(catalog, "@matomezu/question:question")).toBe(false)
  })
})

describe("openedBinderIn と wheelTurnTarget", () => {
  test("ブックの中のバインダ: 前後のページを返し、先頭と末尾では null（ループしない）", () => {
    const book = testBook("b1", "スライド", [
      testBinder("bin1", "スライド", SLIDE, slidePage("p1", "1"), slidePage("p2", "2"), slidePage("p3", "3")),
    ])
    const from = { ...libraryWith([book]), books: { b1: book } }
    const s1 = openBook(catalog, newStage("s1"), book)
    const bound = openedBinderIn(from, s1.opened)
    expect(bound?.kind).toBe("binder")
    expect(bound ? binderPageIds(bound) : []).toEqual(["p1", "p2", "p3"])
    expect(wheelTurnTarget(from, s1.opened, -1)).toBeNull()
    expect(wheelTurnTarget(from, s1.opened, 1)).toEqual({ kind: "page", page: "p2" })
    expect(adjacentPageId(["p1", "p2", "p3"], "p3", 1)).toBeNull()
    expect(adjacentPageId(["p1", "p2", "p3"], "p3", -1)).toBe("p2")
  })

  test("ブックの外のバインダでも前後のページを返す", () => {
    const outside = testBinder("ob1", "外スライド", SLIDE, slidePage("op1", "1"), slidePage("op2", "2"))
    const from = { ...libraryWith([], [outside]), books: {} }
    const stage = openOutsideBinder(catalog, newStage("s1"), outside, "op1")
    const bound = openedBinderIn(from, stage.opened)
    expect(bound?.kind).toBe("binder")
    expect(bound?.outermost).toBe("ob1")
    expect(wheelTurnTarget(from, stage.opened, 1)).toEqual({ kind: "page", page: "op2" })
    expect(wheelTurnTarget(from, stage.opened, -1)).toBeNull()
  })

  test("バインダを指す参照エントリでは reference-open 用の先を返す", () => {
    const src = testBook("src", "元", [
      testBinder("bin1", "スライド", SLIDE, slidePage("p1", "1"), slidePage("p2", "2")),
    ])
    const holder = testBook("b2", "参照側", [{ kind: "reference", id: "r1", of: { kind: "binder", id: "bin1" } }])
    const from = { ...libraryWith([src, holder]), books: { src, b2: holder } }
    const opened = openReference(from, openBook(catalog, newStage("s1"), holder), holder, "r1", "p1")
    const bound = openedBinderIn(from, opened.opened)
    expect(bound?.kind).toBe("reference")
    expect(wheelTurnTarget(from, opened.opened, 1)).toEqual({ kind: "reference", reference: "r1", chosen: "p2" })
    expect(wheelTurnTarget(from, opened.opened, -1)).toBeNull()
  })
})

describe("stageWheelTurnsPages のガード", () => {
  const book = testBook("b1", "スライド", [
    testBinder("bin1", "スライド", SLIDE, slidePage("p1", "1"), slidePage("p2", "2")),
  ])
  const from = { ...libraryWith([book]), books: { b1: book } }
  const baseStage = openBook(catalog, newStage("s1"), book)

  test("通常のスライド編集画面では true、印刷プレビュー・背景編集・その場の編集・配置中・ドラッグ中は false", () => {
    expect(stageWheelTurnsPages(catalog, from, baseStage, false)).toBe(true)
    expect(stageWheelTurnsPages(catalog, from, baseStage, true)).toBe(false)
    expect(
      stageWheelTurnsPages(
        catalog,
        from,
        {
          ...baseStage,
          mode: { kind: "print-preview", area: "none", back: { zoom: 1, pan: { x: 0, y: 0 } }, range: "whole" },
        },
        false,
      ),
    ).toBe(false)
    expect(stageWheelTurnsPages(catalog, from, { ...baseStage, edits: "binder-background" }, false)).toBe(false)
    expect(
      stageWheelTurnsPages(
        catalog,
        from,
        { ...baseStage, editing: { name: "@matomezu/slide:text", draft: "none" } },
        false,
      ),
    ).toBe(false)
    expect(
      stageWheelTurnsPages(
        catalog,
        from,
        { ...baseStage, placing: { item: "@matomezu/slide:slide-text", props: "none" } },
        false,
      ),
    ).toBe(false)
    expect(
      stageWheelTurnsPages(catalog, from, { ...baseStage, editing: NOT_EDITING, placing: NO_PLACING }, false),
    ).toBe(true)
  })
})

describe("紙の収まり・端の判定と横の回し", () => {
  const book = testBook("b1", "スライド", [
    testBinder("bin1", "スライド", SLIDE, slidePage("p1", "1"), slidePage("p2", "2")),
  ])

  test("余白 MARGIN を含むと表示領域を超えるが、紙そのものは収まるときは即めくり（横は動かさない）", () => {
    // 16:9 の紙は 1280x720。view.h = 750 なら紙(720)は収まるが、contentSize(720 + 2*88 = 896)は超える
    const stage = resize(openBook(catalog, newStage("s1"), book), { w: 1400, h: 750 })
    expect(contentSize({ w: 1280, h: 720 }, stage.zoom).h).toBeGreaterThan(750)
    expect(canStagePanVertically(stage, 100)).toBe(false)
    expect(canStagePanVertically(stage, -100)).toBe(false)
    expect(stageWheelFallback(stage, 0, 100, true)).toBe("turn")
    expect(stageWheelFallback(stage, 100, 0, true)).toBe("stage")
    expect(stageWheelPan(stage, 100, 0, true)).toEqual({ x: 0, y: 0 })
    expect(stageWheelPan(stage, 100, 0, false)).toEqual({ x: -100, y: 0 })
  })

  test("拡大して紙が縦にはみ出ているときは、端に着くまで紙をずらし、端でさらに回すとめくる", () => {
    // view.h = 600、zoom = 1（紙の高さ 720 > 600、content.h = 896、最大スクロール = 296）
    const zoomed = zoomTo(resize(openBook(catalog, newStage("s1"), book), { w: 1400, h: 600 }), 1)
    const atTop = panBy(zoomed, 0, 1000)
    expect(atTop.pan.y).toBe(0)
    expect(stageWheelFallback(atTop, 0, -100, true)).toBe("turn") // 上端で上へ → 前のページ
    expect(stageWheelFallback(atTop, 0, 100, true)).toBe("stage") // 上端で下へ → 紙をずらす
    expect(stageWheelPan(atTop, 0, 100, true)).toEqual({ x: 0, y: -100 })

    const middle = panBy(atTop, 0, -100)
    expect(stageWheelFallback(middle, 0, 100, true)).toBe("stage")
    expect(stageWheelFallback(middle, 0, -100, true)).toBe("stage")

    const atBottom = panBy(atTop, 0, -1000)
    expect(atBottom.pan.y).toBe(600 - (720 + 2 * MARGIN))
    expect(stageWheelFallback(atBottom, 0, 100, true)).toBe("turn") // 下端で下へ → 次のページ
    expect(stageWheelFallback(atBottom, 0, -100, true)).toBe("stage") // 下端で上へ → 紙をずらす
  })

  test("横だけはみ出ているときは、横の回しで横へずらし、縦の回しではめくる", () => {
    const stage = zoomTo(resize(openBook(catalog, newStage("s1"), book), { w: 1000, h: 900 }), 1)
    expect(isVerticalWheel(50, 10)).toBe(false)
    expect(stageWheelFallback(stage, 50, 0, true)).toBe("stage")
    expect(stageWheelPan(stage, 50, 0, true)).toEqual({ x: -50, y: 0 })
    expect(stageWheelFallback(stage, 0, 50, true)).toBe("turn")
  })

  test("参照エントリの紙の大きさ（area）でも収まりと端を判定する", () => {
    const src = testBook("src", "元", [
      testBinder("bin1", "スライド", SLIDE, slidePage("p1", "1"), slidePage("p2", "2")),
    ])
    const holder = testBook("b2", "参照側", [{ kind: "reference", id: "r1", of: { kind: "binder", id: "bin1" } }])
    const from = { ...libraryWith([src, holder]), books: { src, b2: holder } }
    const refStage = setReferenceArea(
      resize(openReference(from, openBook(catalog, newStage("s1"), holder), holder, "r1", "p1"), { w: 1400, h: 600 }),
      { w: 1280, h: 720 },
    )
    expect(paperOf(refStage)).toBe(NO_PAPER)
    expect(stageWheelFallback(refStage, 0, 100, true)).toBe("stage")
    const atBottom = panBy(refStage, 0, -1000)
    expect(stageWheelFallback(atBottom, 0, 100, true)).toBe("turn")
  })
})

describe("stepWheelTurn と wheelPixels", () => {
  test("一続きの回しで閾値を超えたら 1 回だけめくり、続きのイベントではめくらない", () => {
    const s1 = stepWheelTurn(INITIAL_WHEEL_TURN, WHEEL_TURN_THRESHOLD - 1)
    expect(s1.dir).toBe(0)
    expect(s1.state.turned).toBe(false)

    const s2 = stepWheelTurn(s1.state, 2)
    expect(s2.dir).toBe(1)
    expect(s2.state.turned).toBe(true)

    const s3 = stepWheelTurn(s2.state, 120)
    expect(s3.dir).toBe(0)
    expect(s3.state.turned).toBe(true)
  })

  test("上向きと deltaMode の換算", () => {
    expect(stepWheelTurn(INITIAL_WHEEL_TURN, -100).dir).toBe(-1)
    expect(wheelPixels(3, 1)).toBe(48)
    expect(wheelPixels(1, 2)).toBe(400)
    expect(wheelPixels(100, 0)).toBe(100)
  })
})
