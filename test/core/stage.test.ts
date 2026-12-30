import { describe, expect, test } from "bun:test"
import { NO_BINDER } from "../../web/src/core/book"
import {
  areaOf,
  binderOf,
  editingDraftOf,
  editingOf,
  NO_AREA,
  NO_EDITING_DRAFT,
  NO_ORIGIN,
  NO_PAGE,
  NO_PAPER,
  NO_SHIFT,
  newStage,
  ORIGIN,
  openedPage,
  paperOf,
  placement,
  type Stage,
  shownPageId,
  toPaper,
} from "../../web/src/core/stage"
import {
  closePrintPreview,
  endBackground,
  openPrintPreview,
  previewEditing,
  select,
  setEditing,
  startBackground,
} from "../../web/src/core/stage-mode"
import { followBook, openBinder, openBook, openPage } from "../../web/src/core/stage-open"
import { panBy, resetView, resize, setArea, setStart, zoomTo } from "../../web/src/core/stage-viewport"
import { contentSize, MARGIN } from "../../web/src/core/viewport"
import { drawingPage, SLIDE, testBinder, testBook, testPage } from "../lineup"
import { CORE_CATALOG } from "../support"

// 紙の大きさ（紙が無ければテストを落とす）
const sheetOf = (stage: Parameters<typeof paperOf>[0]) => {
  const paper = paperOf(stage)
  if (paper === NO_PAPER) throw new Error("no paper")
  return paper
}
// 開いているページ（開いていなければテストを落とす）
const pageOf = (opened: Parameters<typeof openedPage>[0]) => {
  const page = openedPage(opened)
  if (page === NO_PAGE) throw new Error("no page")
  return page
}

// 紙を置く位置（紙を置いていなければ落とす）
function placed(stage: Stage) {
  const at = placement(stage)
  if (at === "none") throw new Error("no paper")
  return at
}

describe("stage", () => {
  const paged = testBook("b1", "見本", [
    drawingPage("p1"),
    drawingPage("p2", { title: "ページ 2", paper: "@matomezu/base:a5", orientation: "portrait" }),
  ])
  const stage = openBook(CORE_CATALOG, newStage("s1"), paged)
  const content = contentSize(sheetOf(stage), 1)
  const small = { w: 400, h: 300 } // 中身が収まらない表示領域

  test("測る前は、ずらしても範囲に収めない（大きさが分からないので）", () => {
    expect(panBy(stage, -50, -60).pan).toEqual({ x: -50, y: -60 })
  })

  test("ずらす量は、いつも範囲に収めた値で持つ", () => {
    const s = resize(stage, small)
    expect(panBy(s, 100, 100).pan).toEqual({ x: 0, y: 0 })
    expect(panBy(s, -99999, -99999).pan).toEqual({ x: small.w - content.w, y: small.h - content.h })
  })

  test("表示領域が広がったら、ずらす量を収め直す（中身が収まれば真ん中）", () => {
    const panned = panBy(resize(stage, small), -200, -100)
    const wide = { w: content.w + 100, h: content.h + 40 }
    expect(resize(panned, wide).pan).toEqual({ x: 50, y: 20 })
  })

  test("表示領域が広がって元の大きさに戻ったら、広がる前のずらす量に戻る。広い間に動かした向きは、動かした量が残る", () => {
    const panned = panBy(resize(stage, small), -200, -100)
    const wide = { w: content.w + 100, h: content.h - 40 } // 横だけ中身が収まる
    const opened = resize(panned, wide)
    expect(opened.pan).toEqual({ x: 50, y: -40 })
    expect(resize(opened, small).pan).toEqual({ x: -200, y: -100 })
    expect(resize(panBy(opened, 0, 30), small).pan).toEqual({ x: -200, y: -10 })
    // 広い間に倍率を変えたら、広がる前の位置には戻さない
    const zoomed = zoomTo(opened, 1.5)
    expect(resize(zoomed, small).pan).toEqual(zoomed.pan)
    // 広い間に別のページを開いたら、そのページの最初の位置
    expect(resize(openPage(CORE_CATALOG, opened, paged, "p2"), small).pan).toEqual({ x: 0, y: 0 })
  })

  test("背景編集モードの間に表示領域が広がり、出て元の大きさに戻ったら、入る前のずらす量に戻る", () => {
    const panned = panBy(resize(stage, small), -200, -100)
    const wide = { w: content.w + 100, h: small.h }
    const editing = resize(startBackground(CORE_CATALOG, panned), wide)
    expect(resize(endBackground(editing), small).pan).toEqual(panned.pan)
  })

  test("可変ページで、印刷プレビューの間にビューが外れて広さが無くなっても、閉じて広さが届いたら、開く前のずらす量に戻る", () => {
    const sheet = sheetOf(stage)
    const area = { w: sheet.w * 2, h: sheet.h * 3 }
    const panned = panBy(setArea(resize(stage, small), area, { x: 1, y: 0 }), -200, -900)
    const wide = { w: small.w + 300, h: small.h }
    for (const view of [small, wide]) {
      const during = setArea(resize(openPrintPreview(panned), view), null)
      const back = setArea(closePrintPreview(during), area, { x: 1, y: 0 })
      expect(resize(back, small).pan).toEqual(panned.pan)
    }
  })

  test("表示領域が広い間に可変ページの広さが変わっても、見えている所は動かず、元の大きさに戻ったら元のずらす量に戻る", () => {
    const sheet = sheetOf(stage)
    const panned = panBy(setArea(resize(stage, small), { w: sheet.w, h: sheet.h }), -200, -100)
    const wide = resize(panned, { w: content.w + 100, h: small.h })
    const grown = setArea(wide, { w: sheet.w, h: sheet.h * 2 })
    expect(grown.pan).toEqual(wide.pan)
    expect(resize(grown, small).pan).toEqual(panned.pan)
  })

  test("表示領域が広い間に、開いたときの見え方に戻したら、元の大きさに戻っても、戻す前の位置にはならない", () => {
    const roomy = { w: sheetOf(stage).w + 2 * MARGIN - 10, h: small.h }
    const panned = panBy(resize(stage, roomy), -10, -100)
    expect(panned.pan).toEqual({ x: -10, y: -100 })
    const home = resetView(resize(panned, { w: content.w + 100, h: small.h }))
    expect(home.zoom).toBe(1)
    expect(resize(home, roomy).pan).toEqual({ x: 0, y: 0 })
  })

  test("印刷プレビューの間に表示領域が広がり、閉じて元の大きさに戻ったら、開く前のずらす量に戻る", () => {
    const panned = panBy(resize(stage, small), -200, -100)
    const wide = { w: content.w + 100, h: small.h }
    const closed = closePrintPreview(resize(openPrintPreview(panned), wide))
    expect(resize(closed, small).pan).toEqual(panned.pan)
  })

  test("同じ大きさ・動かない操作は、同じ値を返す", () => {
    const s = resize(stage, small)
    expect(resize(s, { ...small })).toBe(s)
    expect(panBy(s, 10, 10)).toBe(s)
    expect(openPage(CORE_CATALOG, s, paged, "p1")).toBe(s)
    expect(openPage(CORE_CATALOG, s, paged, "nope")).toBe(s)
  })

  test("ページを開くと、そのページの紙になり、ずらす量は最初の位置に戻る", () => {
    const s = panBy(resize(stage, small), -200, -100)
    const next = openPage(CORE_CATALOG, s, paged, "p2")
    expect(next).toMatchObject({
      opened: {
        type: "@matomezu/drawing:drawing",
        outermost: { kind: "book", id: "b1" },
        page: "p2",
        paper: { status: "known", size: { w: 559, h: 794 } },
      },
      pan: { x: 0, y: 0 },
    })
    expect(paperOf(next)).toMatchObject({ w: 559, h: 794 })
  })

  test("紙は、ずらす量から余白の分だけ内側に置く", () => {
    const s = panBy(resize(stage, small), -30, -40)
    expect(placement(s)).toEqual({ x: MARGIN - 30, y: MARGIN - 40, ...sheetOf(s), zoom: 1 })
  })

  test("倍率を変えても、渡した点（無ければ表示領域の真ん中）の下の紙の点は動かない。開いたときの見え方に戻せる", () => {
    const s = panBy(resize(stage, small), -200, -100)
    const at = { x: 120, y: 80 }
    const under = toPaper(s, at)
    const big = zoomTo(s, 1.25, at)
    expect(big.zoom).toBe(1.25)
    expect(toPaper(big, at)).toEqual(under)
    const mid = { x: small.w / 2, y: small.h / 2 }
    expect(toPaper(zoomTo(s, 0.75), mid)).toEqual(toPaper(s, mid))
    expect(zoomTo(s, 1)).toBe(s)
    // 紙の幅が入らない表示領域なので、戻すと幅が入る倍率で左右の真ん中
    const home = resetView(big)
    const fitted = Math.floor(((small.w - 48) / sheetOf(s).w) * 100) / 100
    expect(home.zoom).toBe(fitted)
    expect(placed(home).x).toBeCloseTo((small.w - sheetOf(s).w * fitted) / 2)
    expect(placed(home).y).toBe(MARGIN)
    expect(resetView(home)).toBe(home)
    // 入る表示領域なら、倍率 1 で紙の左上
    const wide = { w: sheetOf(s).w + 2 * MARGIN, h: small.h }
    const wideHome = resetView(resize(big, wide))
    expect(wideHome).toMatchObject({ zoom: 1, pan: { x: 0, y: 0 } })
    expect(resetView(wideHome)).toBe(wideHome)
  })

  test("何も開いていないステージは、紙が無く、ずらせない", () => {
    const empty = resize(newStage("s2"), small)
    expect(paperOf(empty)).toBe(NO_PAPER)
    expect(placement(empty)).toBe(NO_PAPER)
    expect(panBy(empty, -10, -10)).toBe(empty)
    expect(openPage(CORE_CATALOG, empty, paged, "p1")).toBe(empty)
  })

  test("ブックを開くと、最初のページを開き、ずらす量は範囲に収めた最初の位置", () => {
    const book = testBook("b9", "見本", [
      drawingPage("p4", { title: "ページ 4" }),
      drawingPage("p5", { title: "ページ 5" }),
    ])
    const opened = openBook(CORE_CATALOG, resize(newStage("s2"), small), book)
    expect(opened.opened).toEqual({
      kind: "page",
      type: "@matomezu/drawing:drawing",
      outermost: { kind: "book", id: "b9" },
      page: "p4",
      paper: { status: "known", size: { w: 1123, h: 794 } },
      area: NO_AREA,
      shift: NO_SHIFT,
      origin: NO_ORIGIN,
    })
    expect([opened.pan, opened.starting]).toEqual([{ x: 0, y: 0 }, true])
  })

  test("ページの無いブックを開くと、ページも紙も開かず、ずらせない", () => {
    const opened = openBook(CORE_CATALOG, resize(stage, small), testBook("b0", "見本", []))
    expect(opened.opened).toEqual({ kind: "none", outermost: { kind: "book", id: "b0" } })
    expect(placement(opened)).toBe(NO_PAPER)
    expect(panBy(opened, -10, -10)).toBe(opened)
  })
})

test("その場で編集中（editing）は、選んでいる物があるときだけ始められ、選びが替わると終わる", () => {
  const stage = newStage("s1")
  expect(editingOf(setEditing(stage, "test:edit"))).toBe("none") // 何も選んでいない
  const picked = select(stage, ["a"])
  const editing = setEditing(picked, "test:edit")
  expect(editingOf(editing)).toBe("test:edit")
  expect(editingOf(select(editing, ["a"]))).toBe("test:edit") // 同じ選びなら続く
  expect(editingOf(select(editing, ["b"]))).toBe("none")
  expect(editingOf(setEditing(editing, "none"))).toBe("none")
  // @ts-expect-error 名前は kit.name の形（<プラグインの id>:<名前>）か "none" だけ。true・false やただの文字は渡せない
  setEditing(picked, true)
  // @ts-expect-error ただの文字
  setEditing(picked, "edit")
})

test("その場の編集の下書きは、編集している間だけ置け、選びが替わる・編集を終える・名前を替えると消え、同じ名前なら残る", () => {
  const draft = { item: "a", props: {}, content: { blocks: [] } }
  const picked = select(newStage("s1"), ["a"])
  expect(previewEditing(picked, draft)).toBe(picked) // 編集していない
  const drafted = previewEditing(setEditing(picked, "test:edit"), draft)
  expect(editingDraftOf(drafted)).toBe(draft)
  expect(editingDraftOf(setEditing(drafted, "test:edit"))).toBe(draft)
  expect(editingDraftOf(setEditing(drafted, "test:other"))).toBe(NO_EDITING_DRAFT)
  expect(editingDraftOf(setEditing(drafted, "none"))).toBe(NO_EDITING_DRAFT)
  expect(editingDraftOf(select(drafted, ["b"]))).toBe(NO_EDITING_DRAFT)
  expect(editingDraftOf(previewEditing(drafted, NO_EDITING_DRAFT))).toBe(NO_EDITING_DRAFT)
})

test("プレゼンテーションが知らせた広さ（可変ページ）は、紙の枠とずらす量の範囲に効き、紙 1 枚の大きさ（paperOf）は変えない。紙が変われば捨てる", () => {
  const page = drawingPage("p1", { orientation: "portrait" })
  const book = testBook("b1", "見本", [page])
  const opened = resize(openBook(CORE_CATALOG, newStage("s1"), book), { w: 400, h: 300 })
  const sheet = sheetOf(opened)
  expect(areaOf(opened)).toEqual(sheet)
  const area = { w: sheet.w, h: sheet.h * 3 }
  const grown = setArea(opened, area)
  expect(paperOf(grown)).toEqual(sheet)
  expect(areaOf(grown)).toEqual(area)
  expect(placement(grown)).toMatchObject({ w: area.w, h: area.h })
  // 下へは、3 枚分の広さまでずらせる
  expect(panBy(grown, 0, -100000).pan.y).toBe(300 - contentSize(area, 1).h)
  // 同じ広さなら同じ値。null で紙 1 枚に戻し、ずらす量も収め直す
  expect(setArea(grown, { ...area })).toBe(grown)
  const back = setArea(panBy(grown, 0, -100000), null)
  expect(areaOf(back)).toEqual(sheet)
  expect(back.pan.y).toBe(300 - contentSize(sheet, 1).h)
  // 開いているページの紙が変われば、知らせた広さは捨てる（知らせ直すまで紙 1 枚）
  const a3 = { ...book, lineup: [{ ...page, paper: "@matomezu/base:a3" }] }
  expect(areaOf(followBook(CORE_CATALOG, grown, a3))).toEqual(paperOf(followBook(CORE_CATALOG, grown, a3)))
})

test("開いているページの中身をずらした（ページの shift が変わった）なら、中身が同じ所に見えるようパンを合わせ、知らせた広さも先に広げる", () => {
  const page = drawingPage("p1", { orientation: "portrait" })
  const book = testBook("b1", "見本", [page])
  const sheet = sheetOf(openBook(CORE_CATALOG, newStage("s1"), book))
  const view = { w: 400, h: 300 }
  const start = setArea(resize(openBook(CORE_CATALOG, newStage("s1"), book), view), { w: sheet.w * 3, h: sheet.h * 3 })
  const at = panBy(start, -sheet.w, -sheet.h) // 2 つ目の印刷区画の左上あたりを見ている
  // 右へ印刷区画 1 つ分、下へは動かさずにずらす
  const shifted = followBook(CORE_CATALOG, at, { ...book, lineup: [{ ...page, shift: { x: 1, y: 0 } }] })
  expect(shifted.pan).toEqual({ x: at.pan.x - sheet.w, y: at.pan.y })
  expect(areaOf(shifted)).toEqual({ w: sheet.w * 4, h: sheet.h * 3 })
  // 詰めて戻せば、パンも戻る
  const back = followBook(CORE_CATALOG, shifted, book)
  expect(back.pan).toEqual(at.pan)
  // ずらしていなければ同じ値
  expect(followBook(CORE_CATALOG, back, book)).toBe(back)
})

test("位置をデータに持たないプレゼンテーションが、描く中身をずらした量（origin）を広さと一緒に知らせて変われば、中身が同じ所に見えるようパンを合わせる", () => {
  const page = drawingPage("p1", { orientation: "portrait" })
  const book = testBook("b1", "見本", [page])
  const sheet = sheetOf(openBook(CORE_CATALOG, newStage("s1"), book))
  const view = { w: 400, h: 300 }
  const area = { w: sheet.w * 3, h: sheet.h * 2 }
  const start = setArea(resize(openBook(CORE_CATALOG, newStage("s1"), book), view), area, { x: 1, y: 0 })
  const at = panBy(start, -sheet.w, 0)
  // 左へ印刷区画 1 つ分あふれて、右へ印刷区画 2 つ分ずらすことになった
  const moved = setArea(at, { w: sheet.w * 4, h: sheet.h * 2 }, { x: 2, y: 0 })
  expect(moved.pan).toEqual({ x: at.pan.x - sheet.w, y: at.pan.y })
  expect(pageOf(moved.opened).origin).toEqual({ x: 2, y: 0 })
  // 同じ広さとずらした量なら同じ値。紙 1 枚に戻せば、ずらした量も無くなる
  expect(setArea(moved, { w: sheet.w * 4, h: sheet.h * 2 }, { x: 2, y: 0 })).toBe(moved)
  expect(pageOf(setArea(moved, null).opened).origin).toBe(NO_ORIGIN)
})

test("開いたばかりのページは、知らせた初めの位置（start）を表示領域の左上に置く。紙の左上でなければ広さが届くまで待ち、動かしたあとや開き直すまでは合わせない", () => {
  const page = drawingPage("p1", { orientation: "portrait" })
  const book = testBook("b1", "見本", [page])
  const first = openBook(CORE_CATALOG, newStage("s1"), book)
  const view = { w: sheetOf(first).w + 2 * MARGIN, h: 300 } // 紙の幅がちょうど入る
  const opened = resize(first, view)
  const sheet = sheetOf(opened)
  const area = { w: sheet.w * 3, h: sheet.h * 2 }
  const start = { x: sheet.w, y: sheet.h }
  // 初めの位置が先に届いても、広さが届くまでは動かさない
  const early = setStart(opened, start)
  expect([early.pan, early.starting]).toEqual([{ x: 0, y: 0 }, true])
  const reached = setArea(early, area)
  expect([reached.pan, reached.starting]).toEqual([{ x: -sheet.w, y: -sheet.h }, false])
  // 広さが先でも同じ所
  expect(setStart(setArea(opened, area), start).pan).toEqual(reached.pan)
  // 合わせたあとは、知らせが変わっても動かさない。戻せば、今の初めの位置へ
  const later = setStart(panBy(reached, 100, 100), { x: sheet.w * 2, y: 0 })
  expect(later.pan).toEqual({ x: -sheet.w + 100, y: -sheet.h + 100 })
  expect(resetView(later).pan).toEqual({ x: -sheet.w * 2, y: 0 })
  // 合わせる前に動かせば、合わせない
  const panned = panBy(opened, -10, -10)
  expect(panned.starting).toBe(false)
  expect(setStart(setArea(panned, area), start).pan).toEqual(panned.pan)
  // 紙の左上なら、広さを待たずに印を消す
  expect(setStart(opened, { x: 0, y: 0 }).starting).toBe(false)
  // 開き直せば、また合わせる
  const reopened = resize(openBook(CORE_CATALOG, { ...newStage("s1"), view }, book), view)
  expect(setStart(setArea(reopened, area), start).pan).toEqual(reached.pan)
})

test("開いていたページが無くなって隣のページを開いたときも初めの位置に合わせる。印刷プレビューを開けば合わせず、印刷プレビューの間に戻すと並べた広さの左上", () => {
  const p1 = drawingPage("p1", { orientation: "portrait" })
  const p2 = { ...p1, id: "p2", title: "ページ 2" }
  const book = testBook("b1", "見本", [p1, p2])
  const first = openBook(CORE_CATALOG, newStage("s1"), book)
  const view = { w: sheetOf(first).w + 2 * MARGIN, h: 300 } // 紙の幅がちょうど入る
  const opened = resize(first, view)
  const sheet = sheetOf(opened)
  const area = { w: sheet.w * 2, h: sheet.h * 2 }
  const start = { x: sheet.w, y: sheet.h }
  const settledAt = panBy(setStart(setArea(opened, area), start), 50, 50)
  const removed = followBook(CORE_CATALOG, settledAt, { ...book, lineup: [p2] }, book)
  expect([shownPageId(removed.opened), removed.starting, removed.pan]).toEqual(["p2", true, { x: 0, y: 0 }])
  expect(setStart(setArea(resize(removed, view), area), start).pan).toEqual({ x: -sheet.w, y: -sheet.h })
  // 印刷プレビューを開けば印を下ろし、閉じて知らせが届いても合わせない
  const previewed = openPrintPreview(opened)
  expect(previewed.starting).toBe(false)
  expect(setStart(setArea(closePrintPreview(previewed), area), start).pan).toEqual({ x: 0, y: 0 })
  // 印刷プレビューの間に戻すと、並べた広さの左上
  const reached = setStart(setArea(opened, area), start)
  expect(resetView(panBy(openPrintPreview(reached), -10, -10)).pan).toEqual({ x: 0, y: 0 })
})

test("開いたとき、紙 1 枚の幅が表示領域に入らなければ、幅が入る倍率で左右の真ん中に置き、上は余白の所。縦は見ず、入れば今の倍率のまま。測るまで待ち、測り直しでは変えない", () => {
  const p1 = drawingPage("p1")
  const p2 = { ...p1, id: "p2", title: "ページ 2" }
  const book = testBook("b1", "見本", [p1, p2])
  const opened = openBook(CORE_CATALOG, newStage("s1"), book)
  const sheet = sheetOf(opened)
  const narrow = { w: 900, h: 300 }
  // 初めの位置が届いても、開いてから表示領域を測るまでは合わせない
  const early = setStart(opened, ORIGIN)
  expect([early.starting, early.zoom]).toEqual([true, 1])
  const fitted = resize(early, narrow)
  const zoom = Math.floor(((narrow.w - 48) / sheet.w) * 100) / 100
  expect([fitted.starting, fitted.zoom]).toEqual([false, zoom])
  const at = placed(fitted)
  expect(at.x).toBeCloseTo((narrow.w - sheet.w * zoom) / 2)
  expect(at.y).toBe(MARGIN)
  expect(at.x + sheet.w * zoom).toBeLessThanOrEqual(narrow.w)
  // 開いたあとに表示領域が変わっても、倍率は変えない
  expect(resize(fitted, { w: 600, h: 300 }).zoom).toBe(zoom)
  // 測ったあとに初めの位置が届いても同じ
  expect(setStart(resize(opened, narrow), ORIGIN)).toMatchObject({ zoom, pan: fitted.pan })
  // 縦は見ない: 幅が入れば、高さが入らなくても倍率 1 で紙の左上
  const short = { w: sheet.w + 2 * MARGIN, h: 200 }
  expect(setStart(resize(opened, short), ORIGIN)).toMatchObject({ zoom: 1, pan: ORIGIN, starting: false })
  // 次のページを開くと、今の倍率を保ち、入らなければ縮める
  const next = (stage: Stage) => setStart(resize(openPage(CORE_CATALOG, stage, book, "p2"), narrow), ORIGIN)
  expect(next(zoomTo(fitted, 0.5)).zoom).toBe(0.5)
  expect(next(zoomTo(fitted, 1.5)).zoom).toBe(zoom)
  // 戻すは倍率 1 から同じに決める
  expect(resetView(zoomTo(fitted, 0.5))).toMatchObject({ zoom, pan: fitted.pan })
})

test("紙が何枚も並ぶページは、初めの位置の紙 1 枚の幅で決め、その紙を左右の真ん中に置く", () => {
  const page = drawingPage("p1")
  const book = testBook("b1", "見本", [page])
  const opened = openBook(CORE_CATALOG, newStage("s1"), book)
  const sheet = sheetOf(opened)
  const narrow = { w: 900, h: 600 }
  const start = { x: sheet.w, y: sheet.h }
  const reached = setStart(setArea(resize(opened, narrow), { w: sheet.w * 3, h: sheet.h * 2 }), start)
  const zoom = Math.floor(((narrow.w - 48) / sheet.w) * 100) / 100
  expect(reached.zoom).toBe(zoom)
  const at = placed(reached)
  expect(at.x + start.x * zoom).toBeCloseTo((narrow.w - sheet.w * zoom) / 2)
  expect(at.y + start.y * zoom).toBeCloseTo(MARGIN)
})

describe("バインダ（スライド）を開く", () => {
  const slide = (id: string) => testPage(SLIDE, id, { title: id, paper: "@matomezu/base:ratio-16x9" })
  const book = testBook("b1", "混ざる", [
    drawingPage("p1"),
    testBinder("f1", "スライド", SLIDE, slide("s1"), slide("s2"), slide("s3")),
    testBinder("f2", "空", SLIDE),
  ])
  const at = (page: string) => openPage(CORE_CATALOG, openBook(CORE_CATALOG, newStage("s1"), book), book, page)

  test("バインダを開くと中の最初のページ、空のバインダならバインダを開く", () => {
    const opened = openBook(CORE_CATALOG, newStage("s1"), book)
    expect(shownPageId(openBinder(CORE_CATALOG, opened, book, "f1").opened)).toBe("s1")
    expect(openBinder(CORE_CATALOG, opened, book, "f2").opened).toEqual({
      kind: "binder",
      outermost: { kind: "book", id: "b1" },
      binder: "f2",
      type: SLIDE,
    })
    expect(binderOf(book, at("s2").opened)).toBe("f1")
    expect(binderOf(book, at("p1").opened)).toBe(NO_BINDER)
    // 並びの最初がバインダなら、その最初のページを開く
    const first = testBook("b2", "スライドだけ", [testBinder("f1", "スライド", SLIDE, slide("s1"))])
    expect(shownPageId(openBook(CORE_CATALOG, newStage("s1"), first).opened)).toBe("s1")
  })

  test("バインダの中のページが無くなれば、同じバインダの後ろ、無ければ前のページ。全部無くなればバインダ（空）", () => {
    const without = (...ids: string[]) =>
      testBook("b1", "混ざる", [
        drawingPage("p1"),
        testBinder("f1", "スライド", SLIDE, ...["s1", "s2", "s3"].filter(i => !ids.includes(i)).map(slide)),
        testBinder("f2", "空", SLIDE),
      ])
    expect(shownPageId(followBook(CORE_CATALOG, at("s2"), without("s2"), book).opened)).toBe("s3")
    expect(shownPageId(followBook(CORE_CATALOG, at("s3"), without("s3"), book).opened)).toBe("s2")
    expect(followBook(CORE_CATALOG, at("s1"), without("s1", "s2", "s3"), book).opened).toMatchObject({
      kind: "binder",
      binder: "f1",
    })
  })

  test("空のバインダを開いていて、ページが入ればそのページを開く。バインダが無くなれば並びの最初", () => {
    const empty = openBinder(CORE_CATALOG, openBook(CORE_CATALOG, newStage("s1"), book), book, "f2")
    const filled = testBook("b1", "混ざる", [...book.lineup.slice(0, 2), testBinder("f2", "空", SLIDE, slide("s9"))])
    expect(shownPageId(followBook(CORE_CATALOG, empty, filled, book).opened)).toBe("s9")
    const gone = testBook("b1", "混ざる", book.lineup.slice(0, 2))
    expect(shownPageId(followBook(CORE_CATALOG, empty, gone, book).opened)).toBe("p1")
  })
})
