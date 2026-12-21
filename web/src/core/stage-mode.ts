// ステージのモードと、その間の操作を変える操作: 背景編集モード・印刷プレビュー・置こうとしているアイテム・選択・その場の編集

import { NO_PAGE } from "./book"
import type { ItemId } from "./catalog"
import type { CoreCatalog } from "./core-catalog"
import { hasBinderBackground, slideIsBackground } from "./def/page-type"
import type { Size } from "./geom"
import { sameData } from "./same"
import type { ShownDraft } from "./shown-draft"
import {
  EDIT_MODE,
  type Editing,
  editingBackground,
  editingOf,
  NO_AREA,
  NO_EDITING_DRAFT,
  NO_PLACING,
  NO_PROPS,
  NO_SELECTION,
  NOT_EDITING,
  NOTHING_OPENED,
  openedPage,
  type Placing,
  type PrintRange,
  previewing,
  type Stage,
  WHOLE_RANGE,
} from "./stage"
import { settle, stopStart } from "./stage-viewport"

// 開くものが変わったときに、置こうとしているアイテムと選択を捨てる（その場の編集も終える。右プレスメニューは store が閉じる: store/picker.ts）
export function leave(stage: Stage): Stage {
  if (stage.placing === NO_PLACING && stage.selection.length === 0 && stage.editing === NOT_EDITING) return stage
  return { ...stage, placing: NO_PLACING, selection: NO_SELECTION, editing: NOT_EDITING }
}

// 背景編集モードに入る（背景を持つタイプか、バインダ背景を持つタイプのブックのページを開いていて、編集の間だけ）。置こうとしているアイテム・選択・その場の編集・右プレスメニューは捨てる
export function startBackground(catalog: CoreCatalog, stage: Stage): Stage {
  const o = openedPage(stage.opened)
  if (o === NO_PAGE || previewing(stage) || editingBackground(stage)) return stage
  const type = catalog.pageTypes.get(o.type)
  if (type && slideIsBackground(type)) return leave({ ...stage, edits: "slide" })
  if (hasBinderBackground(type)) return leave({ ...stage, edits: "binder-background" })
  return stage
}

// 背景編集モードを終える（置こうとしているアイテム・選択・その場の編集・右プレスメニューは捨てる）
export function endBackground(stage: Stage): Stage {
  return editingBackground(stage) ? leave({ ...stage, edits: "items" }) : stage
}

// 印刷プレビューを、印刷範囲 range（言わなければステージエントリの全部）で開く（ステージエントリを開いていて、編集の間だけ）。
// 置こうとしているアイテム・選択・その場の編集・右プレスメニューは捨てる。並べた広さをプレゼンテーションが知らせるまで、ずらす量は収めない
export function openPrintPreview(stage: Stage, range: PrintRange = WHOLE_RANGE): Stage {
  if (stage.opened === NOTHING_OPENED || previewing(stage)) return stage
  return {
    ...leave(stopStart(stage)),
    mode: { kind: "print-preview", area: NO_AREA, back: { zoom: stage.zoom, pan: stage.pan }, range },
  }
}

// 印刷プレビューの印刷範囲を range にする（印刷プレビューの間でなければ、同じ値を返す）。並べた広さは、プレゼンテーションが知らせ直す
export function setPrintRange(stage: Stage, range: PrintRange): Stage {
  const mode = stage.mode
  if (mode.kind !== "print-preview" || sameData(mode.range, range)) return stage
  return { ...stage, mode: { ...mode, range } }
}

// 印刷プレビューを閉じ、開く前の倍率とずらす量に戻す（印刷プレビューの間でなければ、同じ値を返す）
export function closePrintPreview(stage: Stage): Stage {
  if (stage.mode.kind !== "print-preview") return stage
  const { zoom, pan } = stage.mode.back
  return settle({ ...stage, mode: EDIT_MODE, zoom }, pan)
}

// 編集の間のステージ（印刷プレビューの間なら閉じ、開く前の倍率にする。ずらす量は呼ぶ側が決める）
export function edited(stage: Stage): Stage {
  return stage.mode.kind === "print-preview" ? { ...stage, mode: EDIT_MODE, zoom: stage.mode.back.zoom } : stage
}

// 印刷プレビューで並べた広さを area にする（プレゼンテーションが知らせる。印刷プレビューの間でなければ、同じ値を返す）。ずらす量は範囲に収め直す
export function setPreviewArea(stage: Stage, area: Size): Stage {
  const mode = stage.mode
  if (mode.kind !== "print-preview") return stage
  if (mode.area !== NO_AREA && mode.area.w === area.w && mode.area.h === area.h) return stage
  return settle({ ...stage, mode: { ...mode, area } }, stage.pan)
}

// アイテムを置こうとする。同じアイテムをもう一度選べば取り消す（道具を選択にするのは workspace.ts の togglePlacing）
export function togglePlacing(stage: Stage, item: ItemId, props: Placing["props"] = NO_PROPS): Stage {
  if (previewing(stage)) return stage
  const next: Placing = { item, props }
  return { ...stage, placing: sameData(stage.placing, next) ? NO_PLACING : next }
}

export function stopPlacing(stage: Stage): Stage {
  return stage.placing === NO_PLACING ? stage : { ...stage, placing: NO_PLACING }
}

// 選ぶ物を替える（替われば、その場の編集は終える）
export function select(stage: Stage, ids: readonly string[]): Stage {
  if (previewing(stage)) return stage
  const same = ids.length === stage.selection.length && ids.every((id, i) => stage.selection[i] === id)
  return same ? stage : { ...stage, selection: ids.length === 0 ? NO_SELECTION : [...ids], editing: NOT_EDITING }
}

// 選んでいる物を、その場で編集し始める・終える（何も選んでいなければ始めない）
// 名前が替われば、下書きは消える
export function setEditing(stage: Stage, editing: Editing): Stage {
  if (previewing(stage)) return stage
  const next = stage.selection.length > 0 ? editing : NOT_EDITING
  if (next === editingOf(stage)) return stage
  return { ...stage, editing: next === NOT_EDITING ? NOT_EDITING : { name: next, draft: NO_EDITING_DRAFT } }
}

// その場の編集の下書きを draft にする（NO_EDITING_DRAFT なら消す）。その場の編集をしていなければ置かない
export function previewEditing(stage: Stage, draft: ShownDraft | typeof NO_EDITING_DRAFT): Stage {
  if (stage.editing === NOT_EDITING || stage.editing.draft === draft) return stage
  return { ...stage, editing: { ...stage.editing, draft } }
}
