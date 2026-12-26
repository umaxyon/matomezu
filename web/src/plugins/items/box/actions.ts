// 箱のブロックのアクション: ブロックを足す・変える・消す・動かす。ブロックの形は base の BlockSchema（書かなかった項目は既定）。
// ブロックが変わったら、箱の大きさを合わせ（grow.ts の fitBlocks。右の形は押さずに広げ、下の形は押して伸ばす）、置き直す。
// 縦の位置だけを替えたときは、箱の大きさを文に合わせない。
// 下の形が押せず置けなければ断る
import { z } from "zod"
import type { CoreCatalog, Declined } from "../../../plugin-api"
import { findShape, type ItemPage, NO_ITEM, type PlacedShape, type ShownDraft } from "../../../plugin-api"
import {
  type Block,
  BlockSchema,
  CANNOT_PLACE,
  mergedProps,
  nextItemId,
  replaceAnywhere,
  settleChildren,
  settledShape,
} from "../../base"
import { BOX, type BoxShape, linesSettled, NEST_BOX, NestBlockSchema } from "./box"
import { fitBlocks } from "./grow"
import { kit } from "./kit"
import { VALIGNS } from "./size"

// ブロックのアクションは、箱か内包ボックスを置けるタイプについて来る
const ON_BOXES = { items: [BOX.id, NEST_BOX.id] }

type PlacedBox = PlacedShape & BoxShape

// ページの箱 box（どの深さの子の形も探す。無いか、箱でなければ null）
function findBox(page: ItemPage, box: string): PlacedBox | null {
  const found = findShape(page, box)
  return found !== NO_ITEM && (found.shape.item === BOX.id || found.shape.item === NEST_BOX.id)
    ? (found.shape as PlacedBox)
    : null
}

const blocksOf = (box: PlacedBox): readonly Block[] => box.blocks ?? []

// 箱 box のブロックを blocks にして置き直したページ（置けなければ断る）
function withBlocks(
  catalog: CoreCatalog,
  page: ItemPage,
  box: PlacedBox,
  blocks: readonly Block[],
): ItemPage | Declined {
  const next = replaceAnywhere(catalog, page, refitted(catalog, page, box, blocks), false)
  return next === CANNOT_PLACE
    ? { declined: `box ${box.id} cannot grow to fit its blocks: the shapes below it cannot move` }
    : next
}

// 箱 box のブロックを blocks にして、大きさと子を合わせた形
function refitted(catalog: CoreCatalog, page: ItemPage, box: PlacedBox, blocks: readonly Block[]): PlacedShape {
  return settleChildren(catalog, settledShape(catalog, fitBlocks(catalog, page, box, blocks), box))
}

// 文の縦の位置だけを替えた箱 next を置き直したページ（before は替える前の箱）。箱の大きさは文に合わせない（利用者が決めた大きさを保つ。
// 収まらない文は … で切れる）。子は並びを崩さずに移し、子まで入らなければ箱が伸びる（base の replaceAnywhere。置けなければ断る）
function repositioned(catalog: CoreCatalog, page: ItemPage, before: PlacedBox, next: PlacedBox): ItemPage | Declined {
  const placed = replaceAnywhere(catalog, page, settledShape(catalog, next, before), false)
  return placed === CANNOT_PLACE ? { declined: "the box would not fit on the paper" } : placed
}

// ページ page の箱 box のブロックを blocks にしたときの、その場の編集の下書き（ブロックのアクションと同じ大きさにした箱の、ブロック・幅・高さ・子）。
// 下の形が押せず置けない・箱が無ければ null。その場で書いている間に使う（書いている字で箱を描き、収まらない字を受け付けない）
export function writingDraft(
  catalog: CoreCatalog,
  page: ItemPage,
  box: string,
  blocks: readonly Block[],
): ShownDraft | null {
  const found = findBox(page, box)
  if (!found) return null
  const next = refitted(catalog, page, found, blocks) as PlacedBox & { shapes?: unknown }
  if (replaceAnywhere(catalog, page, next, false) === CANNOT_PLACE) return null
  const { w, h, shapes } = next
  return { item: box, props: {}, content: { blocks: next.blocks ?? [], w, h, ...(shapes ? { shapes } : {}) } }
}

// 足すときと変えるときに渡すブロックの項目（id は振る）
const { id: _id, ...BLOCK_FIELDS } = NestBlockSchema.shape
const BlockNewSchema = z.strictObject(BLOCK_FIELDS)

const BlockPatchSchema = z.strictObject({
  vAlign: BLOCK_FIELDS.vAlign.unwrap().nullable().optional(),
  text: BLOCK_FIELDS.text.optional(),
  align: BLOCK_FIELDS.align.unwrap().nullable().optional(),
  width: BLOCK_FIELDS.width.unwrap().nullable().optional(),
  lines: BLOCK_FIELDS.lines.unwrap().nullable().optional(),
})

// 箱のバーで同じ位置を選び直したときも、個別の指定をまとめて解除する。
export const BOX_VALIGN_SET = kit.defineAction({
  id: "box-valign-set",
  attach: { items: [NEST_BOX.id] },
  aiDescription:
    "Set the vertical position of all blocks in a nest box, clearing individual positions. Use null for automatic. The box is not resized to fit its texts: texts that no longer fit are cut with …. A box with children may change height a little to hold them, and it is refused when that does not fit on the paper.",
  title: "Set vertical position of blocks",
  target: "page",
  args: z.strictObject({ box: z.string().min(1), vAlign: z.enum(VALIGNS).nullable() }),
  permissionScope: { item: "box" },
  run: (page, args, ctx) => {
    const box = findBox(page, args.box)
    if (!box || box.item !== NEST_BOX.id) return { declined: "expected a nest box" }
    const { vAlign: _old, ...rest } = box.props
    const props = args.vAlign ? { ...rest, vAlign: args.vAlign } : rest
    const blocks = (box.blocks ?? []).map(({ vAlign: _position, ...block }) => block)
    const next = repositioned(ctx.catalog, page, box, { ...box, props, blocks })
    return "declined" in next ? next : { next, result: {} }
  },
})

export const BLOCK_ADD = kit.defineAction({
  id: "block-add",
  attach: ON_BOXES,
  aiDescription: `Add a block (a text) to a box (an item ${BOX.id} or ${NEST_BOX.id}) before the block before (or at the end without it); dividers separate blocks on the same side. The box widens to show the first line of its first block up to 20 characters, but not into the shapes on its right (the text wraps there, or is cut with … when lines is "single"; a single-line block shows its newlines as spaces and keeps them), and grows down to show all its blocks, pushing the shapes below; it is refused when they cannot move. Returns the new block's id. To place a box with its texts, give them as blocks in content of ${"@matomezu/paper:item-place"}.`,
  title: "Add block",
  target: "page",
  args: z.strictObject({
    box: z.string().min(1),
    props: BlockNewSchema,
    before: z.string().min(1).optional(),
  }),
  permissionScope: { item: "box" },
  run: (page, args, ctx) => {
    const box = findBox(page, args.box)
    if (!box) return { declined: `there is no box ${args.box} on the page` }
    const blocks = blocksOf(box)
    if (args.props.vAlign && box.item !== NEST_BOX.id) return { declined: "only nest boxes support block vAlign" }
    const at = args.before === undefined ? blocks.length : blocks.findIndex(b => b.id === args.before)
    if (at < 0) return { declined: `box ${args.box} has no block ${args.before}` }
    const block = { id: nextItemId(page, ctx.newId), ...linesSettled(args.props) }
    const next = withBlocks(ctx.catalog, page, box, [...blocks.slice(0, at), block, ...blocks.slice(at)])
    return "declined" in next ? next : { next, result: { block: block.id } }
  },
})

export const BLOCK_UPDATE = kit.defineAction({
  id: "block-update",
  attach: ON_BOXES,
  aiDescription:
    "Change some props of a block of a box. Props not given stay; vAlign (nest box only, back to the box position), align, width or lines given as null is removed (back to left, to the whole inside of the box, and to wrap). Making a block single-line does not change its text. The box grows as with block-add, except when only vAlign is given: then it is as with box-valign-set.",
  title: "Update block",
  target: "page",
  args: z.strictObject({
    box: z.string().min(1),
    block: z.string().min(1),
    props: BlockPatchSchema,
  }),
  permissionScope: { item: "box" },
  // 検索の置換は、当たりのブロック（検索単位の名前はブロックの id）の文字を替える（base の検索）
  searchReplace: (box, { piece, after }) => ({ box: box.id, block: piece, props: { text: after } }),
  run: (page, args, ctx) => {
    const box = findBox(page, args.box)
    const now = box && blocksOf(box).find(b => b.id === args.block)
    if (!box || !now)
      return {
        declined: !box ? `there is no box ${args.box} on the page` : `box ${args.box} has no block ${args.block}`,
      }
    const merged = mergedProps(now, args.props)
    const block = (box.item === NEST_BOX.id ? NestBlockSchema : BlockSchema).safeParse(linesSettled(merged as Block))
    if (!block.success) return { declined: "the props would not fit a block of a box" }
    const blocks = blocksOf(box).map(b => (b.id === args.block ? block.data : b))
    const onlyPosition = Object.entries(args.props).every(([prop, v]) => prop === "vAlign" || v === undefined)
    const next = onlyPosition
      ? repositioned(ctx.catalog, page, box, { ...box, blocks })
      : withBlocks(ctx.catalog, page, box, blocks)
    return "declined" in next ? next : { next, result: {} }
  },
})

export const BLOCK_REMOVE = kit.defineAction({
  id: "block-remove",
  attach: ON_BOXES,
  aiDescription: "Remove blocks from a box. The box keeps its size.",
  title: "Remove blocks",
  target: "page",
  args: z.strictObject({
    box: z.string().min(1),
    blocks: z.array(z.string().min(1)).min(1),
  }),
  permissionScope: { item: "box" },
  run: (page, args, ctx) => {
    const box = findBox(page, args.box)
    const blocks = box ? blocksOf(box) : []
    if (!box || !args.blocks.every(id => blocks.some(b => b.id === id)))
      return {
        declined: !box
          ? `there is no box ${args.box} on the page`
          : `box ${args.box} has no block ${args.blocks.filter(id => !blocks.some(b => b.id === id)).join(", ")}`,
      }
    const next = withBlocks(
      ctx.catalog,
      page,
      box,
      blocks.filter(b => !args.blocks.includes(b.id)),
    )
    return "declined" in next ? next : { next, result: {} }
  },
})

export const BLOCK_MOVE = kit.defineAction({
  id: "block-move",
  attach: ON_BOXES,
  aiDescription:
    "Move a block of a box before the block before (or to the end without it), in the same box. The box grows as with block-add.",
  title: "Move block",
  target: "page",
  args: z.strictObject({
    box: z.string().min(1),
    block: z.string().min(1),
    before: z.string().min(1).optional(),
  }),
  permissionScope: { item: "box" },
  run: (page, args, ctx) => {
    const box = findBox(page, args.box)
    const moving = box && blocksOf(box).find(b => b.id === args.block)
    if (!box || !moving || args.before === args.block)
      return {
        declined: !box
          ? `there is no box ${args.box} on the page`
          : !moving
            ? `box ${args.box} has no block ${args.block}`
            : "a block cannot be moved before itself",
      }
    const rest = blocksOf(box).filter(b => b.id !== args.block)
    const at = args.before === undefined ? rest.length : rest.findIndex(b => b.id === args.before)
    if (at < 0) return { declined: `box ${args.box} has no block ${args.before}` }
    const next = withBlocks(ctx.catalog, page, box, [...rest.slice(0, at), moving, ...rest.slice(at)])
    return "declined" in next ? next : { next, result: {} }
  },
})
