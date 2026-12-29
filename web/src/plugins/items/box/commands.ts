// 箱のコマンドとキー: バーから縦の位置を変える・歯車で編集のダイアログを開く・ブロックの寄せと装飾を変える、
// 選んだブロックを消す（ブロックの並びに焦点があるときの Delete・Backspace）
import type { ActionId } from "../../../plugin-api"
import { type CommandContext, findShape, NO_ITEM, WRITTEN } from "../../../plugin-api"
import {
  type Block,
  type Decoration,
  hasOpenedPage,
  parseRich,
  refusalMessage,
  refusalToast,
  stringifyRich,
} from "../../base"
import { BLOCK_REMOVE, BLOCK_UPDATE, BOX_VALIGN_SET } from "./actions"
import { BOX_BLOCKS_SCOPE, BOX_EDIT_DIALOG, type BoxShape, NEST_BOX } from "./box"
import { kit } from "./kit"
import { selectedBlocks } from "./select"
import type { BlockPosition, VAlign } from "./size"

// 断られたわけを知らせるトースト（認可ステップが止めたのでなければ、断られるのは紙に入らないとき）
export const fitRefusal = (catalog: CommandContext["catalog"], done: Parameters<typeof refusalToast>[1]) =>
  refusalToast(catalog, done, kit.message("Does not fit on the paper"))

const ITEM_UPDATE = "@matomezu/paper:item-update" satisfies ActionId

// 本文 text の字の全部に装飾 d を付けた本文。全部にもう付いていれば外す（太字・マーカー・同じ色）。違う色なら替える（装飾のボックスで範囲に付けるのと同じ）
export function decoratedAll(text: string, d: Decoration): string {
  const lines = parseRich(text, "rich-heads")
  const runs = lines.flatMap(line => line.runs).filter(r => r.text !== "")
  if (runs.length === 0) return text
  const to =
    "bold" in d
      ? { bold: !runs.every(r => r.bold) }
      : "marker" in d
        ? { marker: !runs.every(r => r.marker) }
        : { color: d.color !== null && runs.every(r => r.color === d.color) ? null : d.color }
  return stringifyRich(
    lines.map(line => ({ ...line, runs: line.runs.map(r => ({ ...r, ...to })) })),
    "rich-heads",
  )
}

// 箱 box の縦の位置を vAlign にする（null は消して自動に戻す）。内包ボックスは、ブロックの個別の位置も消す
export const BOX_SET_VALIGN = kit.defineCommand({
  id: "box-set-valign",
  performs: [ITEM_UPDATE, BOX_VALIGN_SET.id],
  permissionScope: "opened-page",
  title: "Vertical position",
  run: (ctx, a, { box, vAlign }: { box: string; vAlign: VAlign | null }) => {
    if (!hasOpenedPage(ctx)) return
    const found = findShape(ctx.page, box)
    const done =
      found !== NO_ITEM && found.shape.item === NEST_BOX.id
        ? a.perform(BOX_VALIGN_SET.id, { box, vAlign }, { page: ctx.page.id })
        : a.perform(ITEM_UPDATE, { item: box, props: { vAlign } }, { page: ctx.page.id })
    if (!done.ok) a.showToast(fitRefusal(ctx.catalog, done))
  },
  when: hasOpenedPage,
})

// 箱 box の編集のダイアログ（テーマと色）を開く
export const BOX_OPEN_SETTINGS = kit.defineCommand({
  id: "box-open-settings",
  performs: [ITEM_UPDATE],
  permissionScope: "opened-page",
  title: "Edit box",
  run: (ctx, a, { box }: { box: string }) => {
    if (!hasOpenedPage(ctx)) return
    const page = ctx.page.id
    // 項目は item-update で書く（紙に収まらなければ断る）
    const update = (props: Readonly<Record<string, unknown>>) => {
      const done = a.perform(ITEM_UPDATE, { item: box, props: { ...props } }, { page })
      return done.ok ? WRITTEN : refusalMessage(ctx.catalog, done, kit.message("Does not fit on the paper"))
    }
    a.openDialog(BOX_EDIT_DIALOG.id, { page, item: box, update })
  },
  when: hasOpenedPage,
})

// 箱 box のブロック block の横の寄せ（align）か列の幅（width。null は消して中いっぱいに戻す）を変える
export const BOX_SET_BLOCK = kit.defineCommand({
  id: "box-set-block",
  performs: [BLOCK_UPDATE.id],
  permissionScope: "opened-page",
  title: "Change block",
  run: (
    ctx,
    a,
    {
      box,
      block,
      props,
    }: {
      box: string
      block: string
      props: {
        vAlign?: BlockPosition | undefined
        align?: Block["align"]
        width?: number | null
        lines?: Block["lines"] | null
      }
    },
  ) => {
    if (!hasOpenedPage(ctx)) return
    const done = a.perform(BLOCK_UPDATE.id, { box, block, props }, { page: ctx.page.id })
    if (!done.ok) a.showToast(fitRefusal(ctx.catalog, done))
  },
  when: hasOpenedPage,
})

// 箱 box のブロック block の字の全部に装飾 decoration を付ける（全部にもう付いていれば外す）
export const BOX_DECORATE_BLOCK = kit.defineCommand({
  id: "box-decorate-block",
  performs: [BLOCK_UPDATE.id],
  permissionScope: "opened-page",
  title: "Body decoration",
  run: (ctx, a, { box, block, decoration }: { box: string; block: string; decoration: Decoration }) => {
    if (!hasOpenedPage(ctx)) return
    const found = findShape(ctx.page, box)
    const now =
      found === NO_ITEM ? undefined : ((found.shape as BoxShape).blocks ?? []).find((b: Block) => b.id === block)
    if (!now) return
    const done = a.perform(
      BLOCK_UPDATE.id,
      { box, block, props: { text: decoratedAll(now.text, decoration) } },
      { page: ctx.page.id },
    )
    if (!done.ok) a.showToast(fitRefusal(ctx.catalog, done))
  },
  when: hasOpenedPage,
})

const selected = (ctx: CommandContext) => (hasOpenedPage(ctx) ? selectedBlocks(ctx.page, ctx.stage.selection) : null)

export const BOX_DELETE_BLOCKS = kit.defineCommand({
  id: "box-delete-blocks",
  performs: [BLOCK_REMOVE.id],
  permissionScope: "opened-page",
  title: "Delete blocks",
  run: (ctx, a) => {
    const found = selected(ctx)
    if (!found || !hasOpenedPage(ctx)) return
    const done = a.perform(BLOCK_REMOVE.id, { box: found.box, blocks: [...found.blocks] }, { page: ctx.page.id })
    if (done.ok) a.select([found.box])
    else a.showToast(fitRefusal(ctx.catalog, done))
  },
  when: ctx => selected(ctx) !== null,
})

export const BOX_KEYS = [
  kit.defineKey({
    id: "box-delete-blocks-delete",
    key: "Delete",
    command: BOX_DELETE_BLOCKS.id,
    scope: BOX_BLOCKS_SCOPE,
  }),
  kit.defineKey({
    id: "box-delete-blocks-backspace",
    key: "Backspace",
    command: BOX_DELETE_BLOCKS.id,
    scope: BOX_BLOCKS_SCOPE,
  }),
]
