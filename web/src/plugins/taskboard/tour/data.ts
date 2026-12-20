// 使い方のツアー「タスクボード」「ストーリーマップ」「チケット」のツアー用データ: プロジェクト 1 つと、ストーリー 3 つ（矢印でつなぐ。1 つ目はチケットが全部済んだ物）、レーンに散らしたチケット 7 枚。担当は付けない。
// base がツアーを始めるとき、窓の中だけの書き込みで行う
import { z } from "zod"
import type { ActionContext, MessageKey, RecordRead } from "../../../plugin-api"
import { NO_RECORD } from "../../../plugin-api"
import { TourDataArgsSchema } from "../../base"
import { byOf } from "../by"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { newProject, prefixesRead } from "../project/actions"
import { freePrefix, type Project, STORY_PREFIX_DEFAULT } from "../project/project"
import { sayIn } from "../project/template"
import { newStory } from "../story/actions"
import { STORY } from "../story/story"
import { newTicket } from "../ticket/actions"
import { TICKET } from "../ticket/ticket"
import { HISTORY_SUBJECT } from "../ticket-history/rows"
import { TICKET_SCREEN } from "../ticket-screen"
import { TICKET_SCREEN_PROPS } from "../ticket-screen/props"

// ツアー用のストーリー
const STORIES = [
  kit.message("Tour story: sign up"),
  kit.message("Tour story: login"),
  kit.message("Tour story: settings"),
]
// ツアー用のチケット: 入れるストーリー（STORIES の番号）と、レーン（雛形のレーンの番号。足りなければ最後のレーン）
const TICKETS = [
  { name: kit.message("Tour ticket: sign up form"), story: 0, lane: 2, volume: "m" },
  { name: kit.message("Tour ticket: sign up mail"), story: 0, lane: 2, volume: "s" },
  { name: kit.message("Tour ticket: screen"), story: 1, lane: 2, volume: "m" },
  { name: kit.message("Tour ticket: fields"), story: 1, lane: 1, volume: "s" },
  { name: kit.message("Tour ticket: errors"), story: 1, lane: 0, volume: "s" },
  { name: kit.message("Tour ticket: settings"), story: 2, lane: 0, volume: "m" },
  { name: kit.message("Tour ticket: save"), story: 2, lane: 0, volume: "xs" },
] as const
// チケットのツアーが開くチケット（TICKETS の番号。作業中の物）
const OPENED_TICKET = 3

// 作ったプロジェクトの id（useTourProject が読み、タスクボードはこのプロジェクトだけを出す）と、
// ストーリーマップのツアーが見せるストーリーの id（story は進めている途中の物、finished はチケットが全部済んで終了させられる物）と、
// チケットのツアーが開くスクリーン（screen と props。base の MadeScreenSchema の形）
export const TourProjectSchema = z.object({
  project: z.string().min(1),
  story: z.string().min(1),
  finished: z.string().min(1),
  screen: z.string().min(1),
  props: TICKET_SCREEN_PROPS,
})

// ツアーが選んで見せるストーリー（この窓の中だけ。ランドマークの準備が入れ、ストーリーの地図は、入っている間それを選んでいることにする）
export const TOUR_STORY = kit.definePluginStateOf<string>()({ id: "tour-story", scope: "window" })

// newTourProject を呼ぶアクションが読む物（空いたプレフィクスを探す）
export const READS_TOUR_PROJECT: RecordRead[] = [{ subject: PROJECT.id, where: [], keysOnly: true }]

// ツアー用の、空のプロジェクト（名前は文言 name。プレフィクスは、ほかのプロジェクトと重ならない物）
export function newTourProject(ctx: ActionContext, name: MessageKey): Project | { declined: string } {
  const prefix = freePrefix(prefixesRead(ctx))
  if (prefix === "") return { declined: "every prefix of up to 3 letters is used" }
  const say = sayIn(ctx.catalog.messages, ctx.lang)
  return newProject(ctx, { name: say(name), prefix, storyPrefix: STORY_PREFIX_DEFAULT })
}

// ツアーが開いて見せる、プロジェクト設定の所（全般・その中のほかのプラグインの行・チケットタグ・レーン。この窓の中だけ。ランドマークの準備が入れる）
export type TourSettings = "general" | "rows" | "tags" | "lanes"
export const TOUR_SETTINGS = kit.definePluginStateOf<TourSettings>()({ id: "tour-settings", scope: "window" })

export const TOUR_PROJECT_MAKE = kit.defineAction({
  id: "tour-project-make",
  title: "Make the project of the task board tours",
  aiDescription:
    "Make the project the usage tours of the task board show: three stories and seven tickets. matomezu does it in the window only, when the user starts the tour, and it is gone when the tour ends.",
  target: PROJECT.id,
  userOnly: true,
  windowOnly: true,
  writes: [STORY.id, TICKET.id, HISTORY_SUBJECT],
  reads: () => READS_TOUR_PROJECT,
  args: TourDataArgsSchema,
  run: (now, _args, ctx) => {
    if (now !== NO_RECORD) return { declined: "this makes a new project: leave on out" }
    const { numberOf } = ctx
    const createdBy = byOf(ctx.actor, ctx)
    if (!numberOf || !createdBy) return { declined: "only the user makes the project of the tour" }
    const project = newTourProject(ctx, kit.message("Tour project"))
    if ("declined" in project) return project
    const say = sayIn(ctx.catalog.messages, ctx.lang)
    const lanes = project.lanes.flatMap(l => (l.kind === "lane" ? [l.id] : []))
    const made = STORIES.map((name, x) =>
      newStory(ctx, {
        project: project.id,
        number: numberOf(STORY.id, project.id),
        name: say(name),
        pos: { x, y: 0 },
        createdBy,
      }),
    )
    const stories = made.map((s, i) => ({ ...s, links: made.slice(i + 1, i + 2).map(next => next.id) }))
    const tickets = TICKETS.map(t =>
      newTicket(ctx, ctx.newId(), {
        project: project.id,
        number: numberOf(TICKET.id, project.id),
        name: say(t.name),
        body: say(kit.message("Tour ticket body")),
        lane: lanes[t.lane] ?? lanes.at(-1) ?? "",
        volume: t.volume,
        tags: project.tags.slice(0, 1).map(tag => tag.id),
        story: stories[t.story]?.id,
        createdBy,
      }),
    )
    return {
      next: project,
      others: [
        ...stories.map(s => ({ subject: STORY.id, id: s.id, record: s })),
        ...tickets.flatMap(t => [{ subject: TICKET.id, id: t.ticket.id, record: t.ticket }, t.created]),
      ],
      result: {
        project: project.id,
        story: stories[1]?.id,
        finished: stories[0]?.id,
        screen: TICKET_SCREEN.id,
        props: { ticket: tickets[OPENED_TICKET]?.ticket.id },
      },
    }
  },
})
