// シーケンス図のコマンド: 矢印のキーで選ぶ物を替え、Enter・F2 で字を書き始め、Tab で下に矢印を足し、Delete で消す。右クリックのメニューで、
// 呼び出しと返事を替える・囲む・囲みを外す・分岐の区切りを足す・補足を足す・ライフラインを足す・ライフラインの箱か絵・箱の絵と色を選ぶ。
// 編集の道具の間だけ。キーはシーケンス図のキーの範囲で探す
import type { CommandContext } from "../../../plugin-api"
import { NOT_EDITING } from "../../../plugin-api"
import { hasOpenedPage, refusalMessage, whenPerformed } from "../../base"
import {
  LIFELINE_ADD,
  LIFELINE_REMOVE,
  LIFELINE_UPDATE,
  SECTION_ADD,
  STEP_ADD,
  STEP_REMOVE,
  STEP_UNWRAP,
  STEP_UPDATE,
  STEP_WRAP,
} from "./actions"
import { altWith } from "./edit"
import { kit } from "./kit"
import {
  ADDED_EDIT,
  type Arrow,
  afterRemove,
  CAPTION_EDIT,
  LOOK_PICK,
  moveFrom,
  newArrow,
  type Selected,
  selectedIn,
  selectedSteps,
} from "./select"
import { LIFELINE_PICTURE_DIALOG, SEQUENCE_KEY_SCOPE } from "./sequence"
import { holdersOf, isBlock, type Sequence, sequenceOf } from "./steps"
import { EDIT_TOOL } from "./tools"

// 開いているページと、その中身（シーケンス図でなければ null）
export function sequenceAt(ctx: CommandContext) {
  if (!hasOpenedPage(ctx)) return null
  const data = sequenceOf(ctx.page)
  return data ? { page: ctx.page, data } : null
}

const editingSequence = (ctx: CommandContext) => ctx.stage.tool === EDIT_TOOL.id && hasOpenedPage(ctx)

// その場の編集中でなく、選んでいる物が fits に合うか（when）
const selecting = (fits: (s: Selected | undefined, data: Sequence) => boolean) => (ctx: CommandContext) => {
  const open = editingSequence(ctx) && ctx.stage.editing === NOT_EDITING ? sequenceAt(ctx) : null
  return open !== null && fits(selectedIn(open.data, ctx.stage.selection), open.data)
}

// 断られたわけを知らせるトースト（認可ステップが止めたのでなければ、断られるのは紙に入らないとき）
export const fitRefusal = (catalog: CommandContext["catalog"], done: Parameters<typeof refusalMessage>[1]) =>
  ({ kind: "warn", message: refusalMessage(catalog, done, kit.message("Does not fit on the paper")) }) as const

const cannot = (ctx: CommandContext, a: Pick<Ops, "showToast">, why: Parameters<typeof refusalMessage>[1]) =>
  a.showToast(fitRefusal(ctx.catalog, why))

// シーケンスステップを 1 つ足して選び、続けて字を書き始める
function addStep(ctx: CommandContext, a: Ops, page: string, args: NonNullable<ReturnType<typeof newArrow>>) {
  const done = a.perform(STEP_ADD.id, args, { page })
  if (!done.ok) return cannot(ctx, a, done)
  whenPerformed(done, made => {
    const id = made.steps[0]?.id
    if (!id) return
    a.select([id])
    a.setEditing(ADDED_EDIT)
  })
}

export const SELECT_MOVE = kit.defineCommand({
  id: "select-move",
  shownToVisitors: true,
  title: "Move selection",
  run: (ctx, a, args: { to: Arrow }) => {
    const open = sequenceAt(ctx)
    const next = open && moveFrom(open.data, selectedIn(open.data, ctx.stage.selection), args.to)
    if (next) a.select([next])
  },
  when: editingSequence,
})

// 選んでいる物の字を書き始める（分岐は、最初の区切りの字）
export const CAPTION_WRITE = kit.defineCommand({
  id: "caption-write",
  performs: [STEP_UPDATE.id, LIFELINE_UPDATE.id],
  permissionScope: "opened-page",
  title: "Edit caption",
  run: (ctx, a) => {
    const open = sequenceAt(ctx)
    const selected = open && selectedIn(open.data, ctx.stage.selection)
    if (!selected) return
    const section = selected.kind === "step" && selected.step.kind === "alt" ? selected.step.sections[0] : undefined
    a.select([section?.id ?? selected.id])
    a.setEditing(CAPTION_EDIT)
  },
  when: selecting(s => s !== undefined),
})

type Ops = Parameters<(typeof ARROW_ADD)["run"]>[1]

// 選んでいる物の下に矢印を足して選び、続けて字を書き始める
export const ARROW_ADD = kit.defineCommand({
  id: "arrow-add",
  performs: [STEP_ADD.id],
  permissionScope: "opened-page",
  title: "Add arrow below",
  run: (ctx, a) => {
    const open = sequenceAt(ctx)
    const args = open && newArrow(open.data, selectedIn(open.data, ctx.stage.selection))
    if (open && args) addStep(ctx, a, open.page.id, args)
  },
  when: selecting(() => true),
})

// 選んでいる矢印（無ければ選んでいるライフライン）のライフラインの上に補足を足して選び、続けて字を書き始める
export const REMARK_ADD = kit.defineCommand({
  id: "remark-add",
  performs: [STEP_ADD.id],
  permissionScope: "opened-page",
  title: "Add remark below",
  run: (ctx, a) => {
    const open = sequenceAt(ctx)
    const args = open && newArrow(open.data, selectedIn(open.data, ctx.stage.selection))
    const like = args?.steps[0]
    if (!open || !args || like?.kind !== "call") return
    const selected = selectedIn(open.data, ctx.stage.selection)
    const ends = selected?.kind === "step" && like.from !== like.to ? { to: like.to } : {}
    addStep(ctx, a, open.page.id, { ...args, steps: [{ kind: "remark", from: like.from, ...ends, caption: "" }] })
  },
  when: selecting(() => true),
})

// 呼び出しと返事・くり返しと条件を替える
const kindCommand = <
  const Id extends string,
  Title extends "Make it a reply" | "Make it a call" | "Make it a loop" | "Make it a condition",
>(
  id: Id,
  title: Title,
  from: "call" | "reply" | "loop" | "opt",
  to: "call" | "reply" | "loop" | "opt",
) =>
  kit.defineCommand({
    id,
    performs: [STEP_UPDATE.id],
    permissionScope: "opened-page",
    title,
    run: (ctx, a) => {
      const open = sequenceAt(ctx)
      const selected = open && selectedIn(open.data, ctx.stage.selection)
      if (!open || !selected) return
      const done = a.perform(STEP_UPDATE.id, { step: selected.id, kind: to }, { page: open.page.id })
      if (!done.ok) cannot(ctx, a, done)
    },
    when: selecting(s => s?.kind === "step" && s.step.kind === from),
  })
export const TO_REPLY = kindCommand("to-reply", "Make it a reply", "call", "reply")
export const TO_CALL = kindCommand("to-call", "Make it a call", "reply", "call")
export const TO_LOOP = kindCommand("to-loop", "Make it a loop", "opt", "loop")
export const TO_OPT = kindCommand("to-opt", "Make it a condition", "loop", "opt")

// 選んでいるシーケンスステップを囲んで、囲みの字を続けて書き始める
const wrapCommand = <
  const Id extends string,
  Title extends "Wrap in a loop" | "Wrap in a condition" | "Wrap in branches",
>(
  id: Id,
  title: Title,
  kind: "loop" | "opt" | "alt",
) =>
  kit.defineCommand({
    id,
    performs: [STEP_WRAP.id],
    permissionScope: "opened-page",
    title,
    run: (ctx, a) => {
      const open = sequenceAt(ctx)
      if (!open) return
      const steps = selectedSteps(open.data, ctx.stage.selection)
      const done = a.perform(STEP_WRAP.id, { steps, kind }, { page: open.page.id })
      if (!done.ok) return cannot(ctx, a, done)
      whenPerformed(done, made => {
        a.select([made.sections[0] ?? made.step]) // 分岐は、1 つ目の区切りの字から書く
        a.setEditing(ADDED_EDIT)
      })
    },
    when: selecting(s => s?.kind === "step"),
  })
export const WRAP_LOOP = wrapCommand("wrap-loop", "Wrap in a loop", "loop")
export const WRAP_OPT = wrapCommand("wrap-opt", "Wrap in a condition", "opt")
export const WRAP_ALT = wrapCommand("wrap-alt", "Wrap in branches", "alt")

export const UNWRAP = kit.defineCommand({
  id: "unwrap",
  performs: [STEP_UNWRAP.id],
  permissionScope: "opened-page",
  title: "Take the frame off",
  run: (ctx, a) => {
    const open = sequenceAt(ctx)
    const selected = open && selectedIn(open.data, ctx.stage.selection)
    if (!open || selected?.kind !== "step") return
    const first = holdersOf(selected.step).flatMap(h => h.steps)[0]
    if (!a.perform(STEP_UNWRAP.id, { step: selected.id }, { page: open.page.id }).ok) return
    a.select(first ? [first.id] : [])
  },
  when: selecting(s => s?.kind === "step" && (isBlock(s.step) || s.step.kind === "alt")),
})

// 選んでいる分岐（区切りを選んでいれば、その後ろ）に区切りを足し、続けて字を書き始める
export const BRANCH_ADD = kit.defineCommand({
  id: "branch-add",
  performs: [SECTION_ADD.id],
  permissionScope: "opened-page",
  title: "Add a branch",
  run: (ctx, a) => {
    const open = sequenceAt(ctx)
    const selected = open && selectedIn(open.data, ctx.stage.selection)
    const alt = open && selected && altOf(open.data, selected)
    if (!open || !selected || !alt) return
    const at = alt.sections.findIndex(s => s.id === selected.id)
    const args = { alt: alt.id, ...(at < 0 ? {} : { index: at + 1 }) }
    const done = a.perform(SECTION_ADD.id, args, { page: open.page.id })
    if (!done.ok) return cannot(ctx, a, done)
    whenPerformed(done, made => {
      a.select([made.section])
      a.setEditing(ADDED_EDIT)
    })
  },
  when: selecting((s, data) => s !== undefined && altOf(data, s) !== undefined),
})

// 右端にライフラインを足して選び、続けて名前を書き始める
export const LIFELINE_NEW = kit.defineCommand({
  id: "lifeline-new",
  performs: [LIFELINE_ADD.id],
  permissionScope: "opened-page",
  title: "Add lifeline",
  run: (ctx, a) => {
    const open = sequenceAt(ctx)
    if (!open) return
    const done = a.perform(LIFELINE_ADD.id, { caption: "" }, { page: open.page.id })
    if (!done.ok) return cannot(ctx, a, done)
    whenPerformed(done, made => {
      a.select([made.lifeline])
      a.setEditing(ADDED_EDIT)
    })
  },
  when: selecting(() => true),
})

// 選んでいるライフラインの絵と色を選び始める（そばに出すスタンドはビューが出す）
export const LIFELINE_LOOK = kit.defineCommand({
  id: "lifeline-look",
  performs: [LIFELINE_UPDATE.id],
  permissionScope: "opened-page",
  title: "Icon and color",
  run: (_ctx, a) => a.setEditing(LOOK_PICK),
  when: selecting(s => s?.kind === "lifeline" && !s.lifeline.picture),
})
// シェイプの絵の色を選び始める（サービスアイコンは色を変えない）
export const LIFELINE_COLOR = kit.defineCommand({
  id: "lifeline-color",
  performs: [LIFELINE_UPDATE.id],
  permissionScope: "opened-page",
  title: "Color",
  run: (_ctx, a) => a.setEditing(LOOK_PICK),
  when: selecting(s => s?.kind === "lifeline" && s.lifeline.picture !== undefined && "shape" in s.lifeline.picture),
})

// 選んでいるライフラインを、箱で描くか、絵の下に名前を描くかを選ぶダイアログを開く
export const LIFELINE_PICTURE = kit.defineCommand({
  id: "lifeline-picture",
  performs: [LIFELINE_UPDATE.id],
  permissionScope: "opened-page",
  title: "Box or picture",
  run: (ctx, a) => {
    const open = sequenceAt(ctx)
    if (!open) return
    const s = selectedIn(open.data, ctx.stage.selection)
    if (s?.kind === "lifeline") a.openDialog(LIFELINE_PICTURE_DIALOG.id, { page: open.page.id, lifeline: s.id })
  },
  when: selecting(s => s?.kind === "lifeline"),
})

// 選んでいる物を消す（囲みは中ごと、ライフラインは矢印ごと。最後のライフラインと、2 つしか無い分岐の区切りには出さない）
export const DELETE = kit.defineCommand({
  id: "delete",
  performs: [STEP_REMOVE.id, LIFELINE_REMOVE.id],
  permissionScope: "opened-page",
  title: "Delete",
  run: (ctx, a) => {
    const open = sequenceAt(ctx)
    const selected = open && selectedIn(open.data, ctx.stage.selection)
    if (!open || !selected) return
    const on = { page: open.page.id }
    if (selected.kind === "lifeline") {
      const next = afterRemove(open.data, [selected.id])
      if (a.perform(LIFELINE_REMOVE.id, { lifeline: selected.id }, on).ok) a.select(next ? [next] : [])
      return
    }
    if (selected.kind === "section") {
      const alt = altOf(open.data, selected)
      if (a.perform(STEP_REMOVE.id, { steps: [selected.id] }, on).ok) a.select(alt ? [alt.id] : [])
      return
    }
    const steps = selectedSteps(open.data, ctx.stage.selection)
    const next = afterRemove(open.data, steps)
    if (a.perform(STEP_REMOVE.id, { steps }, on).ok) a.select(next ? [next] : [])
  },
  when: selecting((s, data) => {
    if (!s) return false
    if (s.kind === "lifeline") return data.lifelines.length > 1
    return s.kind === "step" || (altOf(data, s)?.sections.length ?? 0) > 2
  }),
})

// 選んでいる物の分岐（分岐を選んでいればそれ、区切りを選んでいればその分岐）
const altOf = (data: Sequence, selected: Selected) => {
  if (selected.kind === "step") return selected.step.kind === "alt" ? selected.step : undefined
  if (selected.kind === "lifeline") return undefined
  return altWith(data.steps, selected.id)
}

export const SEQUENCE_KEYS = [
  kit.defineKey({ id: "caption-write-enter", key: "Enter", command: CAPTION_WRITE.id, scope: SEQUENCE_KEY_SCOPE.id }),
  kit.defineKey({ id: "caption-write-f2", key: "F2", command: CAPTION_WRITE.id, scope: SEQUENCE_KEY_SCOPE.id }),
  kit.defineKey({ id: "arrow-add-tab", key: "Tab", command: ARROW_ADD.id, scope: SEQUENCE_KEY_SCOPE.id }),
  kit.defineKey({ id: "delete-delete", key: "Delete", command: DELETE.id, scope: SEQUENCE_KEY_SCOPE.id }),
  kit.defineKey({ id: "delete-backspace", key: "Backspace", command: DELETE.id, scope: SEQUENCE_KEY_SCOPE.id }),
  kit.defineKey({
    id: "select-up",
    title: "Move selection up",
    key: "ArrowUp",
    command: SELECT_MOVE.id,
    args: { to: "up" },
    scope: SEQUENCE_KEY_SCOPE.id,
  }),
  kit.defineKey({
    id: "select-down",
    title: "Move selection down",
    key: "ArrowDown",
    command: SELECT_MOVE.id,
    args: { to: "down" },
    scope: SEQUENCE_KEY_SCOPE.id,
  }),
  kit.defineKey({
    id: "select-left",
    title: "Move selection left",
    key: "ArrowLeft",
    command: SELECT_MOVE.id,
    args: { to: "left" },
    scope: SEQUENCE_KEY_SCOPE.id,
  }),
  kit.defineKey({
    id: "select-right",
    title: "Move selection right",
    key: "ArrowRight",
    command: SELECT_MOVE.id,
    args: { to: "right" },
    scope: SEQUENCE_KEY_SCOPE.id,
  }),
]
