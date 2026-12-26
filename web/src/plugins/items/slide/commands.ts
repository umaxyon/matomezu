// 描画シェイプのコマンド: 画面の操作（置く・動かす・大きさを変える・項目を変える・消す）から、描画シェイプのアクション（slide プラグイン）を呼ぶ。
// 位置と大きさは、プレゼンテーションが決めた紙の上の px で受け取る。置けたら置くのをやめ、置いたアイテムを選ぶ
import {
  type CommandActions,
  type CommandContext,
  type ItemId,
  NO_CLIP_DATA,
  NO_DIALOG,
  NO_PAPER,
  NO_PLACING,
  NO_PROPS,
  NO_STATE,
  NOTHING_OPENED,
  type Point,
  type Rect,
  SENT_TO_HOST,
  type ShapeAddArgs,
  type ShapeEditArgs,
  type Size,
  slideOf,
  WRITTEN,
} from "../../../plugin-api"
import {
  amongSelected,
  hasEditedPage,
  paperSize,
  pasteFromClipboard,
  shapeDialogsOf,
  shapesText,
  slideOffsetOf,
  windowClipIn,
  writesSize,
} from "../../base"

import {
  SLIDE_ALIGN,
  SLIDE_DISTRIBUTE,
  SLIDE_MOVE,
  SLIDE_PASTE,
  SLIDE_PLACE,
  SLIDE_REMOVE,
  SLIDE_REORDER,
  SLIDE_RESIZE,
  SLIDE_UPDATE,
} from "./actions"
import type { Align, AlignTo, Direction } from "./align"
import {
  clipAt,
  clipPlaceableOn,
  clipShiftedOff,
  PASTE_SHIFT,
  type SlideClip,
  slideClipOf,
  slideClipOfData,
} from "./clip"
import { curveJoinOf, curvePointsOf, placedCurve, refittedCurve, removedCurvePoint } from "./curve"
import { CURVE_DRAW, CURVE_POINT_PICK } from "./curve-draw"
import { kit } from "./kit"
import { isBareText } from "./layer"
import { type Order, orderSteps } from "./order"
import { alignOf, changedBox, type TextBox, vAlignOf } from "./props"
import { alignedFittedRect, rectOf, rotationOf, roundRect, shapeProps, sizedShapes } from "./rect"
import { ADDED_EDIT, SLIDE_CURVE_KEY_SCOPE, SLIDE_KEY_SCOPE, SLIDE_TEXT_KEY_SCOPE, TEXT_EDIT } from "./scope"
import { CURVE, MIN_SIZE } from "./slide"
import { insetRect, type TextLook, textBoxPad, textFitSize } from "./text-fit"

const PLACE = SLIDE_PLACE.id
const PASTE = SLIDE_PASTE.id
const MOVE = SLIDE_MOVE.id
const RESIZE = SLIDE_RESIZE.id
const UPDATE = SLIDE_UPDATE.id
const REMOVE = SLIDE_REMOVE.id
const REORDER = SLIDE_REORDER.id

type Ctx = CommandContext
type Actions = CommandActions

// 開いているページの slide のアイテムの id（後ろから前への並び）
function slideIds(ctx: Ctx): string[] {
  return hasEditedPage(ctx) ? slideOf(ctx.editedPage).map(s => s.id) : []
}

// 選んでいる物のうち、開いているページの slide にあるアイテムの id（選択には、自分の扱わない id が混じる）
function selectedOnSlide(ctx: Ctx): string[] {
  const ids = new Set(slideIds(ctx))
  return ctx.stage.selection.filter(id => ids.has(id))
}

// 置こうとしているアイテムを、枠 rect に置く。props はそのアイテムの項目（文字枠なら text など）。大きさが項目で決まる形（スクラップ）は、左上だけを渡す。置けなければトーストで知らせる
export const SLIDE_PUT = kit.defineCommand({
  id: "slide-put",
  performs: [PLACE],
  permissionScope: "edited-page",
  placesItem: true,
  title: "Place on slide",
  run: (ctx, a, args: { item: ItemId; rect: Rect; props: Record<string, unknown> }) => {
    if (!hasEditedPage(ctx)) return
    const page = ctx.editedPage.id
    const place = (props: Readonly<Record<string, unknown>>) => {
      const done = a.perform(
        PLACE,
        {
          item: args.item,
          at: { x: args.rect.x, y: args.rect.y },
          ...(writesSize(ctx.catalog, args.item) ? {} : { w: args.rect.w, h: args.rect.h }),
          props: { ...props },
        },
        { page },
      )
      if (!done.ok) return kit.message("Cannot place here")
      a.stopPlacing()
      // 開いているページは中身を持つので、常駐へ送らずに画面で行う（送ったなら、選ばない）
      if (done.result !== SENT_TO_HOST) a.select([done.result.item])
      return WRITTEN
    }
    // 形の定義が名指す追加のダイアログ（無ければそのまま置く。置こうとしている物が項目の値を持っていれば、聞かずにその値で置く）
    const dialog = shapeDialogsOf(ctx.catalog, args.item).add
    if (dialog !== NO_DIALOG && (ctx.stage.placing === NO_PLACING || ctx.stage.placing.props === NO_PROPS)) {
      a.stopPlacing()
      const dialogArgs: ShapeAddArgs = { page, place }
      a.openDialog(dialog, dialogArgs)
      return
    }
    const refused = place(args.props)
    if (refused !== WRITTEN) a.showToast({ kind: "warn", message: refused })
  },
  when: ctx => hasEditedPage(ctx) && ctx.stage.placing !== NO_PLACING,
})

// 外から落としたか貼ったファイルから作ったアイテム item（項目の値 props。大きさが項目で決まる形）を、左上が at（紙の上。NO_PAPER なら紙の左上）から右へ shift の所になるよう置く（置こうとしている物は変えない）。
// ファイルを取り込む間に開いているページが替わっていたら（落としたページ page でなければ）置かない。置けなければトーストで知らせる
export const SLIDE_DROP = kit.defineCommand({
  id: "slide-drop",
  performs: [PLACE],
  permissionScope: "edited-page",
  placesItem: true,
  title: "Place on slide",
  run: (
    ctx,
    a,
    args: { page: string; item: ItemId; at: Point | typeof NO_PAPER; shift: number; props: Record<string, unknown> },
  ) => {
    if (!hasEditedPage(ctx) || ctx.editedPage.id !== args.page) return
    const from = args.at === NO_PAPER ? { x: 0, y: 0 } : args.at
    const at = { x: Math.round(from.x + args.shift), y: Math.round(from.y) }
    const done = a.perform(PLACE, { item: args.item, at, props: args.props }, { page: ctx.editedPage.id })
    if (!done.ok) {
      a.showToast({ kind: "warn", message: kit.message("Cannot place here") })
      return
    }
    // 開いているページは中身を持つので、常駐へ送らずに画面で行う（送ったなら、選ばない）
    if (done.result !== SENT_TO_HOST) a.select([done.result.item])
  },
  when: hasEditedPage,
})

// クリップボードに書く写しの種類
const CLIP_KIND = "clip"

// matomezuクリップ置き場の物（無いか、プラグインの版が違えば NO_CLIP_DATA）
const windowClipOf = (ctx: Ctx): SlideClip | typeof NO_CLIP_DATA => windowClipIn<SlideClip>(ctx, CLIP_KIND)

// 写し clip を、開いているページの slide に貼り、貼った物を選ぶ。全部の形を置けるか先に確かめ、置けなければ何も置かずにトーストで知らせる
function pasteClip(ctx: Ctx, a: Actions, clip: SlideClip): void {
  if (!hasEditedPage(ctx)) return
  const page = ctx.editedPage
  if (!clipPlaceableOn(ctx.catalog, page, clip)) {
    a.showToast({ kind: "warn", message: kit.message("Cannot place here") })
    return
  }
  const done = a.perform(PASTE, { shapes: clip.shapes }, { page: page.id })
  if (!done.ok) {
    a.showToast({ kind: "warn", message: kit.message("Cannot place here") })
    return
  }
  // 開いているページは中身を持つので、常駐へ送らずに画面で行う（送ったなら、選ばない）
  if (done.result !== SENT_TO_HOST) a.select(done.result.items)
}

// 写し clip を、全体の左上が at（slide の上の点）になるよう貼る。at が紙の外か NO_PAPER なら、写したときの位置に
// （同じページに同じアイテムが同じ位置にあれば、無くなるまで右下へずらして）貼る
function pasteAt(ctx: Ctx, a: Actions, clip: SlideClip, at: Point | typeof NO_PAPER): void {
  if (!hasEditedPage(ctx)) return
  const page = ctx.editedPage
  const paper = paperSize(ctx.catalog, page)
  const offset = slideOffsetOf(ctx.catalog, page)
  const onPaper =
    at !== NO_PAPER &&
    at.x + offset.x >= 0 &&
    at.y + offset.y >= 0 &&
    at.x + offset.x <= paper.w &&
    at.y + offset.y <= paper.h
  pasteClip(ctx, a, onPaper ? clipAt(clip, at) : clipShiftedOff(page, clip))
}

// 選んでいる物の写し（無ければ null）
const selectedClip = (ctx: Ctx): SlideClip | null =>
  hasEditedPage(ctx) ? slideClipOf(ctx.editedPage, ctx.stage.selection) : null

// 選んでいるアイテムを写しにする（matomezuクリップ置き場と OS のクリップボードに置く）。ブックは変えない
export const SLIDE_COPY = kit.defineCommand({
  id: "slide-copy",
  title: "Copy",
  clipboard: "copy",
  run: (ctx, a) => {
    const clip = selectedClip(ctx)
    if (clip) a.clipboard.write(CLIP_KIND, clip, shapesText(ctx.catalog, clip.shapes))
  },
  when: ctx => hasEditedPage(ctx) && selectedOnSlide(ctx).length > 0,
})

// 写してから消す（画面の履歴は 1 段）
export const SLIDE_CUT = kit.defineCommand({
  id: "slide-cut",
  performs: [REMOVE],
  permissionScope: "selection",
  title: "Cut",
  clipboard: "cut",
  run: (ctx, a) => {
    const clip = selectedClip(ctx)
    if (!hasEditedPage(ctx) || !clip) return
    for (const s of clip.shapes) if (!a.perform(REMOVE, { item: s.id }, { page: ctx.editedPage.id }).ok) return
    a.clipboard.write(CLIP_KIND, clip, shapesText(ctx.catalog, clip.shapes))
    a.select([])
  },
  when: ctx => hasEditedPage(ctx) && selectedOnSlide(ctx).length > 0,
})

// matomezuクリップ置き場の物を、右クリックした所か、ビューが読んだポインタの所 pointer（表示領域の左上から）に貼る（紙の外か、pointer が無ければ写したときの位置に）
export const SLIDE_PASTE_AT = kit.defineCommand({
  id: "slide-paste-at",
  performs: [PASTE],
  permissionScope: "edited-page",
  title: "Paste",
  keyLabelFrom: kit.name("slide-paste-clipboard"),
  run: (ctx, a, args: { pointer?: Point } = {}) => {
    const clip = windowClipOf(ctx)
    if (clip === NO_CLIP_DATA || !hasEditedPage(ctx)) return
    const onPaper = args.pointer ? ctx.toPaper(args.pointer) : NO_PAPER
    const offset = slideOffsetOf(ctx.catalog, ctx.editedPage)
    pasteAt(ctx, a, clip, onPaper === NO_PAPER ? NO_PAPER : { x: onPaper.x - offset.x, y: onPaper.y - offset.y })
  },
  when: hasEditedPage,
  enabled: ctx => windowClipOf(ctx) !== NO_CLIP_DATA,
})

// OS のクリップボードから貼る（キー）。slide の写しなら、確かめて matomezuクリップ置き場に置き、slide のレイヤーに渡す（レイヤーがポインタの所に slide-paste-at で貼る。
// 受けるレイヤーが無ければ、写したときの位置に貼る）。ほかの常駐の写しはトーストで断る。写しが無くファイル（画像など）があれば、レイヤーに渡す（取り込んでスクラップを置く）。
// クリップボードのイベントの外で呼ばれたら（イベントを起こさないキーに替えたときなど）、 matomezuクリップ置き場の物を同じく貼る
export const SLIDE_PASTE_CLIPBOARD = kit.defineCommand({
  id: "slide-paste-clipboard",
  performs: [PASTE],
  permissionScope: "edited-page",
  title: "Paste",
  clipboard: "paste",
  run: (ctx, a) =>
    pasteFromClipboard(
      ctx,
      a,
      CLIP_KIND,
      data => slideClipOfData(ctx.catalog, data) ?? NO_CLIP_DATA,
      clip => {
        if (!a.clipboard.passClip(clip)) pasteAt(ctx, a, clip, NO_PAPER)
      },
      { files: true },
    ),
  when: hasEditedPage,
})

// 選んでいるアイテムの複製: 写して、少し右下に貼る（matomezuクリップ置き場は変えない）
export const SLIDE_DUPLICATE = kit.defineCommand({
  id: "slide-duplicate",
  performs: [PASTE],
  permissionScope: "edited-page",
  title: "Duplicate",
  run: (ctx, a) => {
    const clip = selectedClip(ctx)
    if (!clip) return
    const x = Math.min(...clip.shapes.map(s => s.x))
    const y = Math.min(...clip.shapes.map(s => s.y))
    pasteClip(ctx, a, clipAt(clip, { x: x + PASTE_SHIFT, y: y + PASTE_SHIFT }))
  },
  when: ctx => hasEditedPage(ctx) && selectedOnSlide(ctx).length > 0,
})

// アイテムを、左上が at（紙の上）になるよう動かす（複数のアイテムを一度に。画面の履歴は 1 段）
export const SLIDE_MOVE_TO = kit.defineCommand({
  id: "slide-move-to",
  performs: [MOVE],
  permissionScope: "edited-page",
  title: "Move on slide",
  run: (ctx, a, args: { moves: readonly { item: string; at: { x: number; y: number } }[] }) => {
    if (!hasEditedPage(ctx)) return
    for (const m of args.moves) a.perform(MOVE, { item: m.item, at: m.at }, { page: ctx.editedPage.id })
  },
  when: hasEditedPage,
})

// アイテムの枠を rect にする。withContent なら中身も幅の倍率で拡大する（拡大率を持つ形の拡大率。文字枠の角のつまみは、字の大きさを props で渡す）。
// props があれば、先にその項目を変える（線の点と枠、角のつまみで拡大した字の大きさと枠のように、項目と枠を一緒に変えても画面の履歴は 1 段）。
// figure があれば、枠でなく絵の描いた大きさを変え、左上を rect の左上にする（ピクトを持つ形の、ピクトの角のつまみ）
export const SLIDE_RESHAPE = kit.defineCommand({
  id: "slide-reshape",
  performs: [RESIZE, UPDATE],
  permissionScope: "edited-page",
  title: "Resize on slide",
  run: (
    ctx,
    a,
    args: { item: string; rect: Rect; withContent: boolean; props?: Record<string, unknown>; figure?: Size },
  ) => {
    if (!hasEditedPage(ctx)) return
    const { rect } = args
    if (args.props) a.perform(UPDATE, { item: args.item, props: args.props }, { page: ctx.editedPage.id })
    if (args.figure) {
      a.perform(
        RESIZE,
        { item: args.item, at: { x: rect.x, y: rect.y }, figureW: args.figure.w, figureH: args.figure.h },
        { page: ctx.editedPage.id },
      )
      return
    }
    a.perform(
      RESIZE,
      {
        item: args.item,
        at: { x: rect.x, y: rect.y },
        w: rect.w,
        h: rect.h,
        withContent: args.withContent,
      },
      { page: ctx.editedPage.id },
    )
  },
  when: hasEditedPage,
})

// アイテムの項目を変える（null の項目は消す）。複数のアイテムを同じ項目に一度に変える（画面の履歴は 1 段）
export const SLIDE_SET = kit.defineCommand({
  id: "slide-set",
  performs: [UPDATE],
  permissionScope: "edited-page",
  title: "Change on slide",
  run: (ctx, a, { items, props }: { items: readonly string[]; props: Record<string, unknown> }) => {
    if (!hasEditedPage(ctx)) return
    for (const item of items) a.perform(UPDATE, { item, props }, { page: ctx.editedPage.id })
  },
  when: hasEditedPage,
})

// 文字枠 items の箱を、それぞれ patch で変えるか（changedBox）、外す（null）。字は紙の上で動かさず、枠を余白と枠の太さの分だけ外へ広げるか縮める（画面の履歴は 1 段）。
// 箱が外れるときは、今の余白を項目に残し（付け直すと同じ余白に戻る）、枠は字が切れない高さより低くしない（寄せた辺は動かさない）
export const SLIDE_SET_BOX = kit.defineCommand({
  id: "slide-set-box",
  performs: [UPDATE, RESIZE],
  permissionScope: "edited-page",
  title: "Change on slide",
  run: (
    ctx,
    a,
    { items, patch }: { items: readonly string[]; patch: Partial<Record<keyof TextBox, unknown>> | null },
  ) => {
    if (!hasEditedPage(ctx)) return
    const on = { page: ctx.editedPage.id }
    for (const shape of sizedShapes(ctx.catalog, slideOf(ctx.editedPage)).filter(s => items.includes(s.id))) {
      const props = shapeProps(shape)
      const look = props as TextLook
      const text = typeof props.text === "string" ? props.text : ""
      const box = patch && changedBox(look.box, patch)
      const pad = look.box && !box ? { pad: textBoxPad(look) } : {}
      const { box: _, ...bare } = { ...look, ...pad }
      a.perform(UPDATE, { item: shape.id, props: { box, ...pad } }, on)
      const from = rectOf(shape)
      const moved = insetRect(from, look, box ? { ...bare, box } : bare)
      const w = Math.max(moved.w, MIN_SIZE)
      const h = Math.max(moved.h, look.box && !box ? textFitSize(text, bare, w).h : MIN_SIZE)
      const rect = roundRect(
        alignedFittedRect(moved, rotationOf(shape), { w, h }, alignOf(props.align), vAlignOf(props.vAlign)),
      )
      if (rect.x === from.x && rect.y === from.y && rect.w === from.w && rect.h === from.h) continue
      a.perform(RESIZE, { item: shape.id, at: { x: rect.x, y: rect.y }, w: rect.w, h: rect.h }, on)
    }
  },
  when: hasEditedPage,
})

// アイテム item の中身を変えるダイアログを開く（アイテムの定義の dialogs.edit）。項目は slide-update で書く。開いているページの slide に無いアイテムなら何もしない。
// 右クリックのメニューでは「設定」として出す
export const SLIDE_EDIT = kit.defineCommand({
  id: "slide-edit",
  performs: [UPDATE],
  permissionScope: "edited-page",
  title: "Settings…",
  run: (ctx, a, { item }: { item: string }) => {
    const dialog = editDialogOf(ctx, item)
    if (!hasEditedPage(ctx) || dialog === NO_DIALOG) return
    const page = ctx.editedPage.id
    const update = (props: Readonly<Record<string, unknown>>) =>
      a.perform(UPDATE, { item, props: { ...props } }, { page }).ok ? WRITTEN : kit.message("Cannot change this")
    const args: ShapeEditArgs = { page, item, update }
    a.openDialog(dialog, args)
  },
  when: hasEditedPage,
  // 編集のダイアログを持つアイテムで、いくつか選んだ中の物を右クリックしたのでないときだけ出す（メニューは選んだ物全部に向けるので）
  accepts: (ctx, { item }) => editDialogOf(ctx, item) !== NO_DIALOG && !amongSelected(ctx.stage.selection, item),
})

// 開いているページの slide のアイテム item の、編集のダイアログ（無ければ NO_DIALOG）
function editDialogOf(ctx: Ctx, item: string) {
  const shape = hasEditedPage(ctx) ? slideOf(ctx.editedPage).find(s => s.id === item) : undefined
  return shape ? shapeDialogsOf(ctx.catalog, shape.item).edit : NO_DIALOG
}

// 選んでいるアイテムを消し、選択を外す
export const SLIDE_DELETE = kit.defineCommand({
  id: "slide-delete",
  performs: [REMOVE, UPDATE, RESIZE],
  permissionScope: "selection",
  title: "Delete",
  run: (ctx, a) => {
    if (!hasEditedPage(ctx)) return
    const pick = ctx.pluginState(CURVE_POINT_PICK)
    const chosen = selectedOnSlide(ctx)
    if (pick !== NO_STATE && chosen.length === 1 && chosen[0] === pick.item) {
      const shape = sizedShapes(ctx.catalog, slideOf(ctx.editedPage)).find(s => s.id === pick.item)
      if (shape?.item === CURVE.id) {
        const props = shapeProps(shape)
        const held = curvePointsOf(props)
        const points = pick.count === held.length ? removedCurvePoint(held, pick.index) : null
        if (points) {
          const fitted = refittedCurve(rectOf(shape), rotationOf(shape), points, curveJoinOf(props), MIN_SIZE)
          const rect = roundRect(fitted.rect)
          a.perform(
            UPDATE,
            { item: pick.item, props: { points: fitted.points, rotation: null } },
            { page: ctx.editedPage.id },
          )
          a.perform(
            RESIZE,
            { item: pick.item, at: { x: rect.x, y: rect.y }, w: rect.w, h: rect.h, withContent: false },
            { page: ctx.editedPage.id },
          )
          a.resetPluginState(CURVE_POINT_PICK)
          return
        }
      }
    }
    a.resetPluginState(CURVE_POINT_PICK)
    for (const item of selectedOnSlide(ctx)) a.perform(REMOVE, { item }, { page: ctx.editedPage.id })
    a.select([])
  },
  when: ctx => hasEditedPage(ctx) && selectedOnSlide(ctx).length > 0,
})

export const SLIDE_CURVE_FINISH = kit.defineCommand({
  id: "slide-curve-finish",
  performs: [PLACE],
  permissionScope: ctx => {
    const draw = ctx.pluginState(CURVE_DRAW)
    if (draw !== NO_STATE) return { page: draw.page }
    return hasEditedPage(ctx) ? { page: ctx.editedPage.id } : {}
  },
  title: "Finish curve",
  run: (ctx, a) => {
    const draw = ctx.pluginState(CURVE_DRAW)
    const placingCurve = ctx.stage.placing !== NO_PLACING && ctx.stage.placing.item === CURVE.id
    if (draw === NO_STATE) {
      if (placingCurve) a.stopPlacing()
      return
    }
    a.resetPluginState(CURVE_DRAW)
    const placed = placedCurve(draw.points, draw.join)
    if (!placed) {
      if (placingCurve) a.stopPlacing()
      return
    }
    const done = a.perform(
      PLACE,
      {
        item: CURVE.id,
        at: { x: placed.rect.x, y: placed.rect.y },
        w: placed.rect.w,
        h: placed.rect.h,
        props: placed.props,
      },
      { page: draw.page },
    )
    if (!done.ok) {
      a.updatePluginState(CURVE_DRAW, () => draw)
      a.showToast({ kind: "warn", message: kit.message("Cannot place here") })
      return
    }
    if (placingCurve) a.stopPlacing()
    if (done.result !== SENT_TO_HOST && hasEditedPage(ctx) && ctx.editedPage.id === draw.page)
      a.select([done.result.item])
  },
  when: ctx => ctx.pluginState(CURVE_DRAW) !== NO_STATE,
})

export const SLIDE_CURVE_UNDO = kit.defineCommand({
  id: "slide-curve-undo",
  title: "Undo curve point",
  run: (ctx, a) => {
    const draw = ctx.pluginState(CURVE_DRAW)
    if (draw === NO_STATE) return
    a.updatePluginState(CURVE_DRAW, () => ({ ...draw, points: draw.points.slice(0, -1) }))
    a.resetPluginState(CURVE_POINT_PICK)
  },
  when: ctx => {
    const draw = ctx.pluginState(CURVE_DRAW)
    return draw !== NO_STATE && draw.points.length > 0
  },
})

// 文字を書き換えているアイテム（書き換えの間の、選んでいる 1 つの slide のアイテム）
function editedOnSlide(ctx: Ctx): string | null {
  if (ctx.stage.editing !== TEXT_EDIT && ctx.stage.editing !== ADDED_EDIT) return null
  const chosen = selectedOnSlide(ctx)
  return chosen.length === 1 && ctx.stage.selection.length === 1 ? (chosen[0] ?? null) : null
}

// 文字の書き換えをやめる（書いた字は捨てる）。文字が空で箱の無い文字枠（置いた直後）は残さず、置いたばかりなら置いた操作と画面の履歴の 1 段にする。
// 消すのを認可ステップが止めていても押せ、そのときは消さずに書き換えだけをやめる
export const SLIDE_TEXT_CANCEL = kit.defineCommand({
  id: "slide-text-cancel",
  performs: [REMOVE],
  permissionScope: "edited-page",
  denied: "runs",
  title: "Cancel",
  run: (ctx, a) => {
    const item = editedOnSlide(ctx)
    if (!hasEditedPage(ctx) || item === null) return
    if (ctx.stage.editing === ADDED_EDIT && ctx.stage.opened !== NOTHING_OPENED)
      a.continueStep(ctx.stage.opened.outermost.id)
    a.setEditing("none")
    const shape = slideOf(ctx.editedPage).find(s => s.id === item)
    if (
      shape &&
      isBareText(ctx.catalog, shape) &&
      (shapeProps(shape).text ?? "") === "" &&
      a.perform(REMOVE, { item }, { page: ctx.editedPage.id }).ok
    )
      a.select([])
  },
  when: ctx => hasEditedPage(ctx) && editedOnSlide(ctx) !== null,
})

// 選んでいるアイテムの重ねの順を to へ動かす（選んだ物どうしの前後は保つ。画面の履歴は 1 段）
function reorder(ctx: Ctx, a: Actions, to: Order): void {
  if (!hasEditedPage(ctx)) return
  for (const step of orderSteps(slideIds(ctx), new Set(selectedOnSlide(ctx)), to))
    a.perform(REORDER, { item: step.item, to: step.to }, { page: ctx.editedPage.id })
}

// 選んでいるアイテムを最前面へ
export const SLIDE_TO_FRONT = kit.defineCommand({
  id: "slide-to-front",
  performs: [REORDER],
  permissionScope: "selection",
  title: "To front",
  run: (ctx, a) => reorder(ctx, a, "front"),
  when: ctx => hasEditedPage(ctx) && selectedOnSlide(ctx).length > 0,
})

// 選んでいるアイテムを 1 つ前へ
export const SLIDE_FORWARD = kit.defineCommand({
  id: "slide-forward",
  performs: [REORDER],
  permissionScope: "selection",
  title: "Forward",
  run: (ctx, a) => reorder(ctx, a, "forward"),
  when: ctx => hasEditedPage(ctx) && selectedOnSlide(ctx).length > 0,
})

// 選んでいるアイテムを 1 つ後ろへ
export const SLIDE_BACKWARD = kit.defineCommand({
  id: "slide-backward",
  performs: [REORDER],
  permissionScope: "selection",
  title: "Backward",
  run: (ctx, a) => reorder(ctx, a, "backward"),
  when: ctx => hasEditedPage(ctx) && selectedOnSlide(ctx).length > 0,
})

// 選んでいるアイテムを最背面へ
export const SLIDE_TO_BACK = kit.defineCommand({
  id: "slide-to-back",
  performs: [REORDER],
  permissionScope: "selection",
  title: "To back",
  run: (ctx, a) => reorder(ctx, a, "back"),
  when: ctx => hasEditedPage(ctx) && selectedOnSlide(ctx).length > 0,
})

// 選んでいる物（2 つ以上）を揃える（バーの「揃える」から。args.align は揃える所、args.to は揃える先: 選んだ物の全体の外枠か紙）
export const SLIDE_ALIGN_SELECTED = kit.defineCommand({
  id: "slide-align",
  performs: [SLIDE_ALIGN.id],
  permissionScope: "selection",
  title: "Align",
  run: (ctx, a, args: { align: Align; to?: AlignTo }) => {
    if (hasEditedPage(ctx))
      a.perform(
        SLIDE_ALIGN.id,
        { items: selectedOnSlide(ctx), align: args.align, to: args.to },
        { page: ctx.editedPage.id },
      )
  },
  when: ctx => hasEditedPage(ctx) && selectedOnSlide(ctx).length > 1,
})

// 選んでいる物（3 つ以上）を、両端を動かさず同じ間隔で並べる（バーの「揃える」から。args.direction は並べる向き）
export const SLIDE_DISTRIBUTE_SELECTED = kit.defineCommand({
  id: "slide-distribute",
  performs: [SLIDE_DISTRIBUTE.id],
  permissionScope: "selection",
  title: "Distribute",
  run: (ctx, a, args: { direction: Direction }) => {
    if (hasEditedPage(ctx))
      a.perform(
        SLIDE_DISTRIBUTE.id,
        { items: selectedOnSlide(ctx), direction: args.direction },
        { page: ctx.editedPage.id },
      )
  },
  when: ctx => hasEditedPage(ctx) && selectedOnSlide(ctx).length > 2,
})

export const SLIDE_KEYS = [
  kit.defineKey({
    id: "slide-curve-finish-enter",
    key: "Enter",
    command: SLIDE_CURVE_FINISH.id,
    scope: SLIDE_CURVE_KEY_SCOPE.id,
  }),
  kit.defineKey({
    id: "slide-curve-finish-escape",
    key: "Escape",
    command: SLIDE_CURVE_FINISH.id,
    scope: SLIDE_CURVE_KEY_SCOPE.id,
  }),
  kit.defineKey({
    id: "slide-curve-undo-mod-z",
    key: "Mod+Z",
    command: SLIDE_CURVE_UNDO.id,
    scope: SLIDE_CURVE_KEY_SCOPE.id,
  }),
  kit.defineKey({
    id: "slide-text-cancel-escape",
    key: "Escape",
    command: SLIDE_TEXT_CANCEL.id,
    scope: SLIDE_TEXT_KEY_SCOPE.id,
  }),
  kit.defineKey({ id: "slide-delete-delete", key: "Delete", command: SLIDE_DELETE.id, scope: SLIDE_KEY_SCOPE.id }),
  kit.defineKey({ id: "slide-copy-mod-c", key: "Mod+C", command: SLIDE_COPY.id, scope: SLIDE_KEY_SCOPE.id }),
  kit.defineKey({ id: "slide-cut-mod-x", key: "Mod+X", command: SLIDE_CUT.id, scope: SLIDE_KEY_SCOPE.id }),
  kit.defineKey({
    id: "slide-paste-mod-v",
    key: "Mod+V",
    command: SLIDE_PASTE_CLIPBOARD.id,
    scope: SLIDE_KEY_SCOPE.id,
  }),
  kit.defineKey({
    id: "slide-duplicate-mod-d",
    key: "Mod+D",
    command: SLIDE_DUPLICATE.id,
    scope: SLIDE_KEY_SCOPE.id,
  }),
  kit.defineKey({
    id: "slide-delete-backspace",
    key: "Backspace",
    command: SLIDE_DELETE.id,
    scope: SLIDE_KEY_SCOPE.id,
  }),
  // 重なり順のキーは、ブラウザの戻る・進む（Mac は Cmd+[ ]）やタブの切り替え（Cmd+Shift+[ ]）と重ならないよう Alt も押す。
  // Alt を押した [ ] は、Mac では別の文字になるので、キーの位置から決まる（Shift は修飾キーとして付く）
  kit.defineKey({
    id: "slide-to-front-mod-alt-shift-bracket-right",
    key: "Mod+Alt+Shift+]",
    command: SLIDE_TO_FRONT.id,
    scope: SLIDE_KEY_SCOPE.id,
  }),
  kit.defineKey({
    id: "slide-to-back-mod-alt-shift-bracket-left",
    key: "Mod+Alt+Shift+[",
    command: SLIDE_TO_BACK.id,
    scope: SLIDE_KEY_SCOPE.id,
  }),
  kit.defineKey({
    id: "slide-forward-mod-alt-bracket-right",
    key: "Mod+Alt+]",
    command: SLIDE_FORWARD.id,
    scope: SLIDE_KEY_SCOPE.id,
  }),
  kit.defineKey({
    id: "slide-backward-mod-alt-bracket-left",
    key: "Mod+Alt+[",
    command: SLIDE_BACKWARD.id,
    scope: SLIDE_KEY_SCOPE.id,
  }),
]
