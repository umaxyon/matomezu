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
import { clampPan, contentSize, paperOrigin } from "./viewport"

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
  const dx = (next.x - was.x) * sheet.w * stage.zoom
  const dy = (next.y - was.y) * sheet.h * stage.zoom
  return reachStart(settle({ ...stage, opened }, { x: stage.pan.x - dx, y: stage.pan.y - dy }))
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

// 開いたばかり（starting）で start が届いていれば、初めの位置に合わせて印を下ろす。紙の左上でない start は、プレゼンテーションの広さが届くまで待つ
// （届く前は紙 1 枚の範囲に収めてしまう）
function reachStart(stage: Stage): Stage {
  const s = stage.start
  if (!stage.starting || !s) return stage
  const o = openedPage(stage.opened)
  if ((s.x !== 0 || s.y !== 0) && (o === NO_PAGE || o.area === NO_AREA)) return stage
  return settle(stopStart(stage), startPan(stage, stage.zoom))
}

// ずらす量を pan にして範囲に収める。見え方が変われば、利用者やコマンドが動かしたので、初めの位置に合わせる印を下ろす
function moveTo(stage: Stage, pan: Point): Stage {
  const next = settle(stage, pan)
  return next === stage ? stage : stopStart(next)
}

// 利用者やコマンドが見え方を動かした（URL の場所を当てはめたときも）: 初めの位置に合わせる印を下ろす
export function stopStart(stage: Stage): Stage {
  return stage.starting ? { ...stage, starting: false } : stage
}

// ずらす量を pan にして、範囲に収める
export function settle(stage: Stage, pan: Point): Stage {
  const paper = extentOf(stage)
  const next = stage.view && paper ? clampPan(stage.view, contentSize(paper, stage.zoom), pan) : pan
  if (next.x === stage.pan.x && next.y === stage.pan.y) return stage
  return { ...stage, pan: next }
}

export function resize(stage: Stage, view: Size): Stage {
  if (stage.view && stage.view.w === view.w && stage.view.h === view.h) return stage
  return settle({ ...stage, view }, stage.pan)
}

// 紙が無ければずらさない
export function panBy(stage: Stage, dx: number, dy: number): Stage {
  if (!extentOf(stage)) return stage
  return moveTo(stage, { x: stage.pan.x + dx, y: stage.pan.y + dy })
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

// 開いたときの見え方に戻す: 倍率 1 で、start（中身の載った印刷区画の左上）を表示領域の左上に置く。印刷プレビューの間は、並べた広さの左上
export function resetView(stage: Stage): Stage {
  const pan = previewing(stage) ? ORIGIN : startPan(stage, 1)
  return stage.zoom === 1 ? moveTo(stage, pan) : moveTo({ ...stage, zoom: 1 }, pan)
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
