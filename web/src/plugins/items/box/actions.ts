// 箱のブロックのアクション: ブロックを足す・変える・消す・動かす。ブロックの形は base の BlockSchema（書かなかった項目は既定）。
// ブロックが変わったら、箱の大きさを合わせ（grow.ts の fitBlocks。右の形は押さずに広げ、下の形は押して伸ばす）、置き直す。
// 下の形が押せず置けなければ断る
import { z } from "zod"
import type { CoreCatalog, Declined } from "../../../plugin-api"
import { findShape, type ItemPage, NO_ITEM, type PlacedShape, type ShownDraft } from "../../../plugin-api"
import {
  type Block,
  type BlockLines,
  BlockSchema,
  CANNOT_PLACE,
  nextItemId,
  replaceAnywhere,
  settleChildren,
} from "../../base"
import { BOX, type BoxShape, NEST_BOX } from "./box"
import { fitBlocks } from "./grow"
import { kit } from "./kit"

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
const refitted = (catalog: CoreCatalog, page: ItemPage, box: PlacedBox, blocks: readonly Block[]): PlacedShape =>
  settleChildren(catalog, fitBlocks(catalog, page, box, [...blocks]))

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
const { id: _id, ...BLOCK_FIELDS } = BlockSchema.shape
const BlockNewSchema = z.strictObject(BLOCK_FIELDS)
// ブロックの項目 b の lines を 1 つの形にする: 折り返すなら lines を持たない
function linesSettled<T extends { lines?: BlockLines | undefined }>(b: T): Omit<T, "lines"> {
  const { lines, ...rest } = b
  return lines === "single" ? { ...rest, lines } : rest
}

const BlockPatchSchema = z.strictObject({
  text: BLOCK_FIELDS.text.optional(),
  align: BLOCK_FIELDS.align.unwrap().nullable().optional(),
  width: BLOCK_FIELDS.width.unwrap().nullable().optional(),
  lines: BLOCK_FIELDS.lines.unwrap().nullable().optional(),
})

export const BLOCK_ADD = kit.defineAction({
  id: "block-add",
  attach: ON_BOXES,
  aiDescription: `Add a block (a text) to a box (an item ${BOX.id} or ${NEST_BOX.id}) before the block before (or at the end without it); a divider is drawn between blocks. The box widens to show the first line of its first block up to 20 characters, but not into the shapes on its right (the text wraps there, or is cut with … when lines is "single"; a single-line block shows its newlines as spaces and keeps them), and grows down to show all its blocks, pushing the shapes below; it is refused when they cannot move. Returns the new block's id. To place a box with its texts, perform ${"@matomezu/paper:item-place"} and then this in one call, filling box with what item-place returned.`,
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
    "Change some props of a block of a box. Props not given stay; align, width or lines given as null is removed (back to left, to the whole inside of the box, and to wrap). Making a block single-line does not change its text. The box grows as with block-add.",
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
    const merged = Object.fromEntries(Object.entries({ ...now, ...args.props }).filter(([, v]) => v !== null))
    const block = BlockSchema.safeParse(linesSettled(merged as Block))
    if (!block.success) return { declined: "the props would not fit a block of a box" }
    const next = withBlocks(
      ctx.catalog,
      page,
      box,
      blocksOf(box).map(b => (b.id === args.block ? block.data : b)),
    )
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
