// 箱のブロックをその場で書く: 書いている字はステージごとのプラグイン状態 BOX_DRAFT に置く（ビューの入力Formが書く。書く先の id は、ブロックを書くならブロックの、
// 足すブロックなら箱の id）。入力Formが名乗るキーの範囲 BOX_WRITE_KEY_SCOPE の Escape で書いた字のまま終え、Tab・Shift+Tab で書いた字のまま次・前のブロックへ移る
// （端からは反対の端へ）。Enter は、折り返すブロックなら改行（入力Formが受ける）、1 行のブロックなら書いた字のまま終える（範囲のキー）。焦点が外れたとき・ほかの物を押したときも、書いた字のまま終える（ビュー）。
// 書き始めは、ブロックのダブルクリック・ブロックを 1 つ選んでいる間の Enter・＋文追加・箱を置いたとき（紙が "@matomezu/paper:in-place" の added を始める）。
// 書き終えてすることは write.ts の writeEnd が決める。書き換えが断られたら、トーストで知らせる
import type { CommandContext, ItemPage } from "../../../plugin-api"
import { findShape, NO_ITEM, NO_STATE } from "../../../plugin-api"
import {
  type Block,
  endInPlace,
  hasOpenedPage,
  type InPlaceDraft,
  inPlaceText,
  NO_DRAFT,
  refusalMessage,
  textForLines,
  whenPerformed,
} from "../../base"
import { BLOCK_ADD, BLOCK_REMOVE, BLOCK_UPDATE } from "./actions"
import { ADDED_WRITE, BLOCK_WRITE, BOX, BOX_BLOCKS_SCOPE, type BoxShape, NEST_BOX, PLACED_WRITE } from "./box"
import { kit } from "./kit"
import { selectedBlocks } from "./select"
import { cycled, NEW_BLOCK, type WriteTarget, writeEnd } from "./write"

const ITEM_REMOVE = "@matomezu/paper:item-remove"

// 書いている字（どのブロックか、足すブロックならどの箱か）
export const BOX_DRAFT = kit.definePluginStateOf<InPlaceDraft>()({ id: "in-place-draft", scope: "stage" })

// ブロックのバーで替える、ブロックの見え方（横の寄せと、折り返すか 1 行か）
export type BlockBarLook = Pick<Block, "align" | "lines">

// 一番下に足すブロックを書いている間に、ブロックのバーで選んだ見え方（どの箱のか）。書き終えたら消す
export const BOX_ADD_LOOK = kit.definePluginStateOf<{ box: string } & BlockBarLook>()({
  id: "add-look",
  scope: "stage",
})

// 箱 box の一番下に足すブロックの見え方（BOX_ADD_LOOK の値 state から。選んでいなければ左寄せ。折り返すなら lines は持たない）
export function addLookOf(state: ({ box: string } & BlockBarLook) | typeof NO_STATE, box: string): BlockBarLook {
  if (state === NO_STATE || state.box !== box) return { align: "left" }
  return state.lines === "single" ? { align: state.align, lines: "single" } : { align: state.align }
}

// 書いている字（書く先の id が target）の改行を空白にする（書いている間に 1 行にしたとき。折り返すに戻しても改行は戻らない）
export function draftToLine(
  ctx: Pick<CommandContext, "pluginState">,
  a: Pick<Actions, "updatePluginState">,
  target: string,
): void {
  const draft = ctx.pluginState(BOX_DRAFT)
  if (draft === NO_STATE || draft.target !== target || !draft.text.includes("\n")) return
  a.updatePluginState(BOX_DRAFT, () => ({ ...draft, text: textForLines(draft.text, "single") }))
}

// ブロックを書く入力Formが名乗るキーの範囲
export const BOX_WRITE_KEY_SCOPE = kit.defineKeyScope({
  id: "in-place",
  title: "Box writing in place",
  commandsFrom: "stage",
})

// 書いている所: 箱とそのブロック・書く先・書く先の id（BOX_DRAFT の target）・置いた直後の箱か
export interface Writing {
  box: string
  blocks: readonly Block[]
  target: WriteTarget
  key: string
  placed: boolean
}

// ページ page で、ステージ stage がその場で書いている所（書いていなければ null）
export function writingIn(page: ItemPage, stage: { editing: string; selection: readonly string[] }): Writing | null {
  const { editing, selection } = stage
  if (selection.length !== 1) return null
  const only = selection[0] as string
  if (editing === BLOCK_WRITE) {
    const found = selectedBlocks(page, selection)
    const box = found && findShape(page, found.box)
    if (!found || !box || box === NO_ITEM) return null
    const blocks = (box.shape as BoxShape).blocks ?? []
    return { box: found.box, blocks, target: { block: only }, key: only, placed: false }
  }
  if (editing !== ADDED_WRITE && editing !== PLACED_WRITE) return null
  const box = findShape(page, only)
  if (box === NO_ITEM || (box.shape.item !== BOX.id && box.shape.item !== NEST_BOX.id)) return null
  const blocks = (box.shape as BoxShape).blocks ?? []
  return { box: only, blocks, target: { block: NEW_BLOCK }, key: only, placed: editing === PLACED_WRITE }
}

const writing = (ctx: CommandContext) => (hasOpenedPage(ctx) ? writingIn(ctx.page, ctx.stage) : null)

type Actions = Parameters<typeof BOX_WRITE_END.run>[1]

// 書いている字のまま書き終える。step があれば、書き終えたあと、そのぶん巡ったブロックを続けて書く（端からは反対の端へ）
function endWrite(ctx: CommandContext, a: Actions, step?: 1 | -1): void {
  const w = writing(ctx)
  if (!w || !hasOpenedPage(ctx)) return
  const on = { page: ctx.page.id }
  const draft = inPlaceText(ctx, BOX_DRAFT, w.key)
  const look = addLookOf(ctx.pluginState(BOX_ADD_LOOK), w.box)
  const todo = writeEnd(w.blocks, w.target, draft === NO_DRAFT ? null : draft, w.placed)
  const ids = w.blocks.map(b => b.id)
  const at = w.target.block === NEW_BLOCK ? ids.length : ids.indexOf(w.target.block)
  const to = step ? cycled(ids.length + (w.target.block === NEW_BLOCK ? 1 : 0), at, step) : at
  // 書き終えたあと、続けて書くなら、巡った先のブロック（巡って自分に戻れば、書いたブロック written）を選んで書く。
  // 続けて書かなければ、選びは書いている間のまま（ブロックを書いていたらそのブロック、足すブロックなら箱）
  const after = (written: string | null) => {
    const next = to !== at ? ids[to] : written
    if (!step || !next) return
    a.select([next])
    a.setEditing(BLOCK_WRITE)
  }
  // 書き換え（その場の編集をやめてから、結果で選び直す。やめる前に選ぶと、やめるのが続けて書くのを消す）
  let done: ReturnType<Actions["perform"]> | null = null
  endInPlace(ctx, a, BOX_DRAFT, w.placed, () => {
    if (todo.kind === "remove-box") {
      if (a.perform(ITEM_REMOVE, { items: [w.box] }, on).ok) a.select([])
      return
    }
    if (todo.kind === "none") return
    done =
      todo.kind === "update"
        ? a.perform(BLOCK_UPDATE.id, { box: w.box, block: todo.block, props: { text: todo.text } }, on)
        : todo.kind === "add"
          ? a.perform(BLOCK_ADD.id, { box: w.box, props: { text: todo.text, ...look } }, on)
          : a.perform(BLOCK_REMOVE.id, { box: w.box, blocks: [todo.block] }, on)
  })
  a.resetPluginState(BOX_ADD_LOOK)
  if (todo.kind === "none") {
    after(w.target.block === NEW_BLOCK ? null : w.key)
    return
  }
  const answer = done as ReturnType<Actions["perform"]> | null
  if (!answer) return
  if (!answer.ok) {
    a.showToast({
      kind: "warn",
      message: refusalMessage(ctx.catalog, answer, kit.message("Does not fit on the paper")),
    })
    return
  }
  whenPerformed(answer, r => {
    if (todo.kind === "remove") return to !== at ? after(null) : a.select([w.box])
    after(todo.kind === "add" ? (r as { block: string }).block : todo.kind === "update" ? todo.block : null)
  })
}

// 書いている字のまま書き終える（Escape。焦点が外れたとき・ほかの物を押したときはビューが行う）
export const BOX_WRITE_END = kit.defineCommand({
  id: "box-write-end",
  performs: [BLOCK_UPDATE.id, BLOCK_ADD.id, BLOCK_REMOVE.id, ITEM_REMOVE],
  permissionScope: "opened-page",
  title: "OK",
  run: (ctx, a) => endWrite(ctx, a),
  when: ctx => writing(ctx) !== null,
})

// 1 行のブロックを書いている間の Enter: 書いている字のまま書き終える（折り返すブロックでは行えず、Enter は入力Formの改行になる）
export const BOX_WRITE_END_LINE = kit.defineCommand({
  id: "box-write-end-line",
  performs: [BLOCK_UPDATE.id, BLOCK_ADD.id, BLOCK_REMOVE.id, ITEM_REMOVE],
  permissionScope: "opened-page",
  title: "OK",
  run: (ctx, a) => endWrite(ctx, a),
  when: ctx => {
    const w = writing(ctx)
    if (!w) return false
    const lines =
      w.target.block === NEW_BLOCK
        ? addLookOf(ctx.pluginState(BOX_ADD_LOOK), w.box).lines
        : w.blocks.find(b => b.id === w.key)?.lines
    return lines === "single"
  },
})

// 一番下に足すブロックを書いている間に、ブロックのバーでその見え方（look）を替える。1 行にしたら、書いている字の改行を空白にする
export const BOX_SET_ADD_LOOK = kit.defineCommand({
  id: "box-set-add-look",
  permissionScope: "opened-page",
  title: "Change block",
  run: (ctx, a, { box, look }: { box: string; look: Partial<BlockBarLook> }) => {
    const next = { ...addLookOf(ctx.pluginState(BOX_ADD_LOOK), box), ...look }
    const single = next.lines === "single"
    a.updatePluginState(BOX_ADD_LOOK, () => ({
      box,
      align: next.align,
      ...(single ? { lines: "single" as const } : {}),
    }))
    if (single) draftToLine(ctx, a, box)
  },
  when: ctx => writing(ctx) !== null,
})

// 書いている字のまま、次のブロックを書く（最後のブロックからは最初へ）
export const BOX_WRITE_NEXT = kit.defineCommand({
  id: "box-write-next",
  performs: [BLOCK_UPDATE.id, BLOCK_ADD.id, BLOCK_REMOVE.id, ITEM_REMOVE],
  permissionScope: "opened-page",
  title: "Next block",
  run: (ctx, a) => endWrite(ctx, a, 1),
  when: ctx => writing(ctx) !== null,
})

// 書いている字のまま、前のブロックを書く（最初のブロックからは最後へ）
export const BOX_WRITE_PREV = kit.defineCommand({
  id: "box-write-prev",
  performs: [BLOCK_UPDATE.id, BLOCK_ADD.id, BLOCK_REMOVE.id, ITEM_REMOVE],
  permissionScope: "opened-page",
  title: "Previous block",
  run: (ctx, a) => endWrite(ctx, a, -1),
  when: ctx => writing(ctx) !== null,
})

// 選んでいる 1 つのブロックを書き始める（Enter。ダブルクリックは、ビューがそのブロックを選んでから行う）
export const BOX_WRITE_START = kit.defineCommand({
  id: "box-write-start",
  performs: [BLOCK_UPDATE.id],
  permissionScope: "opened-page",
  title: "Write block",
  run: (ctx, a) => {
    if (hasOpenedPage(ctx) && ctx.stage.selection.length === 1 && selectedBlocks(ctx.page, ctx.stage.selection))
      a.setEditing(BLOCK_WRITE)
  },
  when: ctx =>
    hasOpenedPage(ctx) && ctx.stage.selection.length === 1 && selectedBlocks(ctx.page, ctx.stage.selection) !== null,
})

// 箱 box の一番下に足すブロックを書き始める（＋文追加）
export const BOX_ADD_WRITE = kit.defineCommand({
  id: "box-add-write",
  performs: [BLOCK_ADD.id],
  permissionScope: "opened-page",
  title: "Add text",
  run: (ctx, a, { box }: { box: string }) => {
    if (!hasOpenedPage(ctx) || findShape(ctx.page, box) === NO_ITEM) return
    a.select([box])
    a.setEditing(ADDED_WRITE)
  },
  when: hasOpenedPage,
})

export const BOX_WRITE_KEYS = [
  kit.defineKey({ id: "box-write-start-enter", key: "Enter", command: BOX_WRITE_START.id, scope: BOX_BLOCKS_SCOPE }),
  kit.defineKey({
    id: "box-write-end-escape",
    key: "Escape",
    command: BOX_WRITE_END.id,
    scope: BOX_WRITE_KEY_SCOPE.id,
  }),
  kit.defineKey({
    id: "box-write-end-enter",
    key: "Enter",
    command: BOX_WRITE_END_LINE.id,
    scope: BOX_WRITE_KEY_SCOPE.id,
  }),
  kit.defineKey({ id: "box-write-next-tab", key: "Tab", command: BOX_WRITE_NEXT.id, scope: BOX_WRITE_KEY_SCOPE.id }),
  kit.defineKey({
    id: "box-write-prev-shift-tab",
    key: "Shift+Tab",
    command: BOX_WRITE_PREV.id,
    scope: BOX_WRITE_KEY_SCOPE.id,
  }),
]
