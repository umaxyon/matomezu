// ステージの表示領域の大きさ・倍率・ずらす量と、プレゼンテーションや描く側が知らせた描く広さ・初めの位置を変える操作。
// ずらす量は、ここで範囲に収める（settle）

import { NO_PAGE } from "./book"
import type { Point, Size } from "./geom"
import {
  extentOf,
  NO_AREA,
  NO_ORIGIN,
  NO_PAPER,
  NO_REFERENCE,
  NOTHING_OPENED,
  type OpenedPage,
  type OpenedReference,
  ORIGIN,
  openedPage,
  openedReference,
  paperOf,
  pointOrOrigin,
  previewing,
  type Stage,
} from "./stage"
import { clampPan, contentSize, fitWidthZoom, MARGIN, paperOrigin } from "./viewport"

// プレゼンテーションが描く広さを area に、描く中身をずらした量を origin にする（null なら紙 1 枚に戻し、ずらさない）。origin が変わったら、
// 中身が画面の同じ所に見えるよう、変わった分だけパンを合わせる。ずらす量は範囲に収め直す
export function setArea(stage: Stage, area: Size | null, origin: Point | null = null): Stage {
  const o = openedPage(stage.opened)
  const sheet = paperOf(stage)
  if (o === NO_PAGE || sheet === NO_PAPER) return stage
  const now = o.area === NO_AREA ? null : o.area
  const was = pointOrOrigin(o.origin)
  const next = area ? (origin ?? ORIGIN) : ORIGIN
  const sameArea = now === area || (now && area && now.w === area.w && now.h === area.h)
  if (sameArea && was.x === next.x && was.y === next.y) return stage
  const opened: OpenedPage = {
    ...o,
    area: area ?? NO_AREA,
    origin: next.x !== 0 || next.y !== 0 ? next : NO_ORIGIN,
  }
  const by = { x: (was.x - next.x) * sheet.w, y: (was.y - next.y) * sheet.h }
  // 広さが無い間は紙 1 枚の範囲に収めているので、届いたら、収める前のずらす量から収め直す
  const shown = now === null && !previewing(stage) ? { ...stage, pan: stage.panBeforeClamp } : stage
  return reachStart(shiftContent({ ...shown, opened }, by))
}

// 描く中身が by（紙の px）だけ動いた・描く広さが変わったときに、中身が画面の同じ所に見えるようにずらし、範囲に収める。収める前の
// ずらす量も同じだけ動かす。印刷プレビューの間は、閉じたときに戻すずらす量を動かす（並べた印刷区画は動かない）
export function shiftContent(stage: Stage, by: Point): Stage {
  const moved = (pan: Point, zoom: number): Point => ({ x: pan.x + by.x * zoom, y: pan.y + by.y * zoom })
  if (stage.mode.kind === "print-preview") {
    const back = stage.mode.back
    return { ...stage, mode: { ...stage.mode, back: { ...back, pan: moved(back.pan, back.zoom) } } }
  }
  return {
    ...stage,
    pan: clamped(stage, moved(stage.pan, stage.zoom)),
    panBeforeClamp: moved(stage.panBeforeClamp, stage.zoom),
  }
}

// 初めの位置で表示領域の左上に置く紙の点を start にする（ビューが知らせる）。開いたばかりなら、初めの位置に合わせる
export function setStart(stage: Stage, start: Point): Stage {
  const was = stage.start
  if (stage.opened === NOTHING_OPENED || (was && was.x === start.x && was.y === start.y)) return stage
  return reachStart({ ...stage, start })
}

// 倍率 zoom で、start が表示領域の左上に来るずらす量（知らせる前は紙の左上）
function startPan(stage: Stage, zoom: number): Point {
  const s = stage.start ?? ORIGIN
  return { x: 0 - s.x * zoom, y: 0 - s.y * zoom }
}

// 初めの位置の見え方（倍率 zoom から）: 紙 1 枚の幅が、周りの余白ごと表示領域に入れば、その倍率で start を表示領域の左上に置く。
// 入らなければ、その紙の幅が入る倍率（zoom より大きくしない）にして、start から紙 1 枚を左右の真ん中に、start の上を余白の所に置く。
// 縦は見ない（はみ出せばスクロールする）。表示領域が無ければ倍率を変えない
function startView(stage: Stage, zoom: number): { zoom: number; pan: Point } {
  const sheet = paperOf(stage)
  const view = stage.view
  if (!view || sheet === NO_PAPER || sheet.w * zoom + 2 * MARGIN <= view.w) return { zoom, pan: startPan(stage, zoom) }
  const fitted = Math.min(zoom, fitWidthZoom(sheet.w, view.w))
  const s = stage.start ?? ORIGIN
  return { zoom: fitted, pan: { x: view.w / 2 - MARGIN - (s.x + sheet.w / 2) * fitted, y: 0 - s.y * fitted } }
}

// 開いたばかり（starting）で start が届き、開いてから表示領域を測っていれば、初めの位置の見え方（今の倍率から）にして印を下ろす。
// 紙の左上でない start は、プレゼンテーションの広さが届くまで待つ（届く前は紙 1 枚の範囲に収めてしまう）
function reachStart(stage: Stage): Stage {
  const s = stage.start
  if (!stage.starting || !s || !stage.measured) return stage
  const o = openedPage(stage.opened)
  if ((s.x !== 0 || s.y !== 0) && (o === NO_PAGE || o.area === NO_AREA)) return stage
  const v = startView(stage, stage.zoom)
  return settle(stopStart({ ...stage, zoom: v.zoom }), v.pan)
}

// ずらす量を pan にして範囲に収める。見え方が変われば、利用者やコマンドが動かしたので、初めの位置に合わせる印を下ろす
function moveTo(stage: Stage, pan: Point): Stage {
  const next = settle(stage, clamped(stage, pan))
  return next === stage ? stage : stopStart(next)
}

// 倍率を変えずに、ずらす量を pan にして範囲に収める。動かなかった向きは、収める前のずらす量を残す
function slideTo(stage: Stage, pan: Point): Stage {
  const next = clamped(stage, pan)
  if (samePoint(next, stage.pan)) return stage
  const before = stage.panBeforeClamp
  const panBeforeClamp = {
    x: next.x === stage.pan.x ? before.x : next.x,
    y: next.y === stage.pan.y ? before.y : next.y,
  }
  return stopStart({ ...stage, pan: next, panBeforeClamp })
}

// 利用者やコマンドが見え方を動かした（URL の場所を当てはめたときも）: 初めの位置に合わせる印を下ろす
export function stopStart(stage: Stage): Stage {
  return stage.starting ? { ...stage, starting: false } : stage
}

const samePoint = (a: Point, b: Point): boolean => a.x === b.x && a.y === b.y

// ずらす量 pan を範囲に収めた値（表示領域か紙が無ければそのまま）
function clamped(stage: Stage, pan: Point): Point {
  const paper = extentOf(stage)
  return stage.view && paper ? clampPan(stage.view, contentSize(paper, stage.zoom), pan) : pan
}

// ずらす量を pan にして、範囲に収める（収める前の pan も持つ）
export function settle(stage: Stage, pan: Point): Stage {
  const next = clamped(stage, pan)
  if (samePoint(next, stage.pan) && samePoint(pan, stage.panBeforeClamp)) return stage
  return { ...stage, pan: next, panBeforeClamp: pan }
}

// 表示領域の大きさを view にし、収める前のずらす量から収め直す。開いてから初めて測ったなら、初めの位置に合わせる（そのあと大きさが変わっても、倍率は変えない）
export function resize(stage: Stage, view: Size): Stage {
  if (stage.measured && stage.view && stage.view.w === view.w && stage.view.h === view.h) return stage
  return reachStart(settle({ ...stage, view, measured: true }, stage.panBeforeClamp))
}

// 紙が無ければずらさない
export function panBy(stage: Stage, dx: number, dy: number): Stage {
  if (!extentOf(stage)) return stage
  return slideTo(stage, { x: stage.pan.x + dx, y: stage.pan.y + dy })
}

// 倍率を zoom にする。表示領域の中の点 at（無ければ真ん中）の下にある紙の点が動かないように、ずらす量を合わせる。
// 紙を置かないページを開いていれば、倍率だけ変える（ずらす量も at も使わない。そのビューが倍率を使うなら、中身をその倍率で描き、スクロールを自分で合わせる）。
// ほかに紙が無ければ変えない
export function zoomTo(stage: Stage, zoom: number, at?: Point): Stage {
  if (zoom === stage.zoom) return stage
  if (!extentOf(stage)) {
    const o = openedPage(stage.opened)
    return o !== NO_PAGE && o.paper === NO_PAPER && !previewing(stage) ? stopStart({ ...stage, zoom }) : stage
  }
  const view = stage.view
  if (!view) return moveTo({ ...stage, zoom }, stage.pan)
  const p = at ?? { x: view.w / 2, y: view.h / 2 }
  const origin = paperOrigin(stage.pan)
  const k = zoom / stage.zoom
  const pan = { x: stage.pan.x + (p.x - origin.x) * (1 - k), y: stage.pan.y + (p.y - origin.y) * (1 - k) }
  return moveTo({ ...stage, zoom }, pan)
}

// 開いたときの見え方に戻す: 倍率 1 からの初めの位置の見え方（startView。紙 1 枚の幅が入らなければ、入る倍率で左右の真ん中）。印刷プレビューの間は、倍率 1 で並べた広さの左上
export function resetView(stage: Stage): Stage {
  const v = previewing(stage) ? { zoom: 1, pan: ORIGIN } : startView(stage, 1)
  if (stage.zoom === v.zoom && samePoint(clamped(stage, v.pan), stage.pan)) return stage
  return stopStart(settle({ ...stage, zoom: v.zoom }, v.pan))
}

// 参照エントリを開いているとき、描く側が知らせた描いた広さ area を持つ（描く物が無ければ null）。初めて届いたら、左上を表示領域の左上に置く
export function setReferenceArea(stage: Stage, area: Size | null): Stage {
  const o = openedReference(stage.opened)
  if (o === NO_REFERENCE) return stage
  const now = o.area === NO_AREA ? null : o.area
  if (now === area || (now && area && now.w === area.w && now.h === area.h)) return stage
  const opened: OpenedReference = { ...o, area: area ?? NO_AREA }
  const next = { ...stage, opened }
  return settle(next, now === null ? ORIGIN : stage.pan)
}
