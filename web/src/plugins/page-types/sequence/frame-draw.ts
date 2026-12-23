// フッタメニューから囲む: 囲みの種類のボタンを押すと、紙の上を縦に引いて範囲を決める間に入り（ステージごとのプラグイン状態 FRAME_DRAW）、
// 離すと、範囲の触れたシーケンスステップを囲む（何も触れなければ、空の囲みを置く）。引くのはビュー、囲む所はここで決める。
// もう一度押すか Escape でやめる。別の事（ほかのページ・背景編集モード・字を書く・鳥ツール）を始めると終わり（view/useFrameDraw）、
// ハンドで紙をずらす間は効かずに残る
import type { CommandContext, StageView } from "../../../plugin-api"
import { NO_STATE, NOT_EDITING } from "../../../plugin-api"
import { STEP_ADD, STEP_WRAP } from "./actions"
import { sequenceAt } from "./commands"
import { kit } from "./kit"
import type { SequenceLayout, Slot } from "./layout"
import { SEQUENCE_KEY_SCOPE } from "./sequence"
import { type Alt, type Block, holdersOf, type Sequence, type Step } from "./steps"
import { EDIT_TOOL } from "./tools"

export type FrameKind = Block["kind"] | Alt["kind"]

export const FRAME_DRAW = kit.definePluginStateOf<{ page: string; kind: FrameKind }>()({
  id: "frame-draw",
  scope: "stage",
})
type FrameDraw = { page: string; kind: FrameKind } | typeof NO_STATE

// ページ page を開いたステージ stage で、いま引いて置く囲みの種類（引く間でなければ undefined）
export const frameDrawn = (
  drawn: FrameDraw,
  stage: Pick<StageView, "tool" | "edits" | "editing">,
  page: string,
): FrameKind | undefined =>
  drawn !== NO_STATE &&
  drawn.page === page &&
  stage.tool === EDIT_TOOL.id &&
  stage.edits === "items" &&
  stage.editing === NOT_EDITING
    ? drawn.kind
    : undefined

// 別の事を始めたので、引く間を終えるか（ハンドの間は残す）
export const drawEnds = (
  drawn: FrameDraw,
  stage: Pick<StageView, "tool" | "edits" | "editing">,
  page: string,
): boolean =>
  drawn !== NO_STATE &&
  frameDrawn(drawn, stage.tool === "@matomezu/base:hand" ? { ...stage, tool: EDIT_TOOL.id } : stage, page) === undefined

const drawnAt = (ctx: CommandContext): FrameKind | undefined => {
  const open = sequenceAt(ctx)
  return open ? frameDrawn(ctx.pluginState(FRAME_DRAW), ctx.stage, open.page.id) : undefined
}

const drawCommand = <const Id extends string, Title extends "loop" | "opt" | "alt">(id: Id, title: Title) =>
  kit.defineCommand({
    id,
    performs: [STEP_WRAP.id, STEP_ADD.id],
    permissionScope: "opened-page",
    title,
    run: (ctx, a) => {
      const open = sequenceAt(ctx)
      if (!open) return
      if (drawnAt(ctx) === title) return a.resetPluginState(FRAME_DRAW)
      a.setEditing(NOT_EDITING)
      a.setTool(EDIT_TOOL.id)
      a.select([])
      a.updatePluginState(FRAME_DRAW, () => ({ page: open.page.id, kind: title }))
    },
    active: ctx => drawnAt(ctx) === title,
    when: ctx => sequenceAt(ctx) !== null && ctx.stage.edits === "items",
  })
export const DRAW_LOOP = drawCommand("draw-loop", "loop")
export const DRAW_OPT = drawCommand("draw-opt", "opt")
export const DRAW_ALT = drawCommand("draw-alt", "alt")
export const DRAW_FRAMES = [DRAW_LOOP, DRAW_OPT, DRAW_ALT] as const

export const DRAW_CANCEL = kit.defineCommand({
  id: "draw-cancel",
  title: "Stop placing the loop, condition or branch",
  run: (_ctx, a) => a.resetPluginState(FRAME_DRAW),
  when: ctx => drawnAt(ctx) !== undefined,
})
export const DRAW_KEYS = [
  kit.defineKey({ id: "draw-cancel-escape", key: "Escape", command: DRAW_CANCEL.id, scope: SEQUENCE_KEY_SCOPE.id }),
]

// 高さ y1 から y2 まで引いたときに囲む所: 範囲を丸ごと含む、いちばん内側の並びの中で、触れたシーケンスステップ。
// 囲みの見出しに触れたら、その囲みを丸ごと数える。何も触れなければ、その並びの、一番近い入れられる所
export function enclosed(
  data: Sequence,
  laid: Pick<SequenceLayout, "rows" | "blocks" | "slots">,
  y1: number,
  y2: number,
): { steps: string[] } | { slot: Slot } | undefined {
  const [top, bottom] = [Math.min(y1, y2), Math.max(y1, y2)]
  const rows = new Map(laid.rows.map(r => [r.id, r]))
  const sections = new Map(laid.blocks.flatMap(b => b.sections.map(s => [s.id, s] as const)))
  let into: string | undefined
  let list: readonly Step[] = data.steps
  for (;;) {
    const inner = list.flatMap(holdersOf).find(h => {
      const s = sections.get(h.id)
      return s !== undefined && s.y + s.headH <= top && bottom <= s.y + s.h
    })
    if (!inner) break
    into = inner.id
    list = inner.steps
  }
  const steps = list.flatMap(s => {
    const r = rows.get(s.id)
    return r && r.top <= bottom && top <= r.bottom ? [s.id] : []
  })
  if (steps.length > 0) return { steps }
  const middle = (top + bottom) / 2
  const slot = laid.slots
    .filter(s => s.into === into)
    .reduce<Slot | undefined>((a, s) => (a && Math.abs(a.y - middle) <= Math.abs(s.y - middle) ? a : s), undefined)
  return slot && { slot }
}

// 置く空の囲み
export const emptyFrame = (kind: FrameKind) =>
  kind === "alt" ? { kind, sections: [{ caption: "" }, { caption: "" }] } : { kind, caption: "" }
