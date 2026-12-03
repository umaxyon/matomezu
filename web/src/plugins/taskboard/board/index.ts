// タスクボードの画面の状態: レーンごとの並べ方とタスクボードが見せている物（ストーリーの地図・プロジェクトボード・ストーリーのボード）（この 2 つは画面の場所に入り、読み直しても残る）・
// タスクボードとレーンの最大化・鳥のチケットカードへの立ち寄り（この 2 つは窓の中だけ。読み直すと消える）。
// チケットカードの右クリックのメニュー（受け取るのは、右クリックしたチケットの id）と、その行のコマンド: チケットのストーリーのボードを見せる
import { z } from "zod"
import type { ScreenCommandContext } from "../../../plugin-api"
import { kit } from "../kit"
import { STORY } from "../story"
import { type ShownBoard, shownBoardOf, storiesOf, storyBoardOf, withShownBoard } from "../story/shown"
import { TICKET } from "../ticket"
import type { Maximized } from "./maximize"
import { SORT_KEYS } from "./sort"
import type { CardVisit } from "./visit"

// 1 つのレーンの並べ方: 項目を並びの順に全部 1 つずつ（並べ方の吹き出しが、5 つの項目が揃っている事を前提に並びを入れ替える）
const SORT_RULES = z
  .array(z.object({ key: z.enum(SORT_KEYS), desc: z.boolean(), on: z.boolean() }))
  .refine(rules => rules.length === SORT_KEYS.length && new Set(rules.map(r => r.key)).size === SORT_KEYS.length)
  .readonly()
// レーンごとの並べ方: プロジェクトの id → レーンの id（未分類は unsorted）→ 並べ方（無ければ既定）
const LANE_SORTS_SCHEMA = z.record(z.string(), z.record(z.string(), SORT_RULES).readonly()).readonly()
// 並べ方を変えたレーンが無いときの値
const NO_LANE_SORTS = {}
// 画面の場所に入れるが、並べ方を変えても履歴には積まない（戻るで並べ方だけが戻らないように）
export const LANE_SORTS = kit.definePluginState({
  id: "lane-sorts",
  scope: "window",
  schema: LANE_SORTS_SCHEMA,
  address: "replace",
  default: NO_LANE_SORTS,
})

// 最大化しているタスクボードとレーン（無ければ何も最大化していない）
export const MAXIMIZED = kit.definePluginStateOf<Maximized>()({ id: "maximized", scope: "window" })

// 鳥がチケットカードに立ち寄っているか（無ければ立ち寄りなし）
export const CARD_VISIT = kit.definePluginStateOf<CardVisit>()({ id: "card-visit", scope: "window" })

// タスクボードが見せている物: プロジェクトの id → ストーリーの地図・プロジェクトボード・ストーリーのボード（無ければストーリーの地図）。
// 画面の場所に入れ、読み直しても同じ物を見せる。コンテンツエリアの表示と同じく、見せる物を替えるとブラウザの履歴に積む（戻るで前に見せていた物に戻る）
const SHOWN_BOARD_SCHEMA = z
  .record(
    z.string(),
    z.union([
      z.strictObject({ kind: z.literal("map") }),
      z.strictObject({ kind: z.literal("project") }),
      z.strictObject({ kind: z.literal("story"), story: z.string().min(1) }),
    ]),
  )
  .readonly()
const NO_SHOWN_BOARD: Readonly<Record<string, ShownBoard>> = {}
export const SHOWN_BOARD = kit.definePluginState({
  id: "shown-board",
  scope: "window",
  schema: SHOWN_BOARD_SCHEMA,
  address: "push",
  default: NO_SHOWN_BOARD,
})

// チケットカードの右クリックのメニュー
export const TICKET_CONTEXT = kit.name("ticket-context")

// チケット ticket の、プロジェクトの id と、替える先のストーリーのボード（替えないなら undefined）
function storyBoardFor(ctx: ScreenCommandContext, ticket: string): { project: string; board: ShownBoard } | undefined {
  const record = TICKET.record.safeParse(ctx.read.record(TICKET.id, ticket)).data
  if (record === undefined) return undefined
  const stories = storiesOf(
    ctx.read
      .find(STORY.id, [{ key: "project", eq: record.project }])
      .flatMap(r => STORY.record.safeParse(r).data ?? []),
    record.project,
  )
  const shown = shownBoardOf(ctx.pluginState(SHOWN_BOARD)[record.project], stories)
  const board = storyBoardOf(record, stories, shown)
  return board === undefined ? undefined : { project: record.project, board }
}

export const STORY_BOARD_SHOW = kit.defineScreenCommand({
  id: "story-board-show",
  title: "Show story board",
  shownToVisitors: true, // 見せる物を替えるだけ
  readsSubjects: () => [TICKET.id, STORY.id],
  when: () => true,
  accepts: (ctx, { ticket }: { ticket: string }) => storyBoardFor(ctx, ticket) !== undefined,
  run: (ctx, a, { ticket }: { ticket: string }) => {
    const to = storyBoardFor(ctx, ticket)
    if (to) a.updatePluginState(SHOWN_BOARD, now => withShownBoard(now, to.project, to.board))
  },
})

export { PROJECT_ORDER, SHOWN_PROJECTS } from "./user-settings"
