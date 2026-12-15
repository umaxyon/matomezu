// 使い方のツアー「タスクボード」のツアー用データ: プロジェクト 1 つと、ストーリー 2 つ（矢印でつなぐ）、レーンに散らしたチケット 5 枚。担当は付けない。
// base がツアーを始めるとき、窓の中だけの書き込みで行う
import { z } from "zod"
import { NO_RECORD } from "../../../plugin-api"
import { TourDataArgsSchema } from "../../base"
import { byOf } from "../by"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { newProject, prefixesRead } from "../project/actions"
import { freePrefix, STORY_PREFIX_DEFAULT } from "../project/project"
import { sayIn } from "../project/template"
import { newStory } from "../story/actions"
import { STORY } from "../story/story"
import { newTicket } from "../ticket/actions"
import { TICKET } from "../ticket/ticket"
import { HISTORY_SUBJECT } from "../ticket-history/rows"

// ツアー用のチケット: 入れるストーリー（STORIES の番号）と、レーン（雛形のレーンの番号。足りなければ最後のレーン）
const STORIES = [kit.message("Tour story: login"), kit.message("Tour story: settings")]
const TICKETS = [
  { name: kit.message("Tour ticket: screen"), story: 0, lane: 2, volume: "m" },
  { name: kit.message("Tour ticket: fields"), story: 0, lane: 1, volume: "s" },
  { name: kit.message("Tour ticket: errors"), story: 0, lane: 0, volume: "s" },
  { name: kit.message("Tour ticket: settings"), story: 1, lane: 0, volume: "m" },
  { name: kit.message("Tour ticket: save"), story: 1, lane: 0, volume: "xs" },
] as const

// 作った物の id（ランドマークの準備が、useTourMade で読んで、出すプロジェクトと開くチケットを決める）
export const TourProjectSchema = z.object({ project: z.string().min(1), ticket: z.string().min(1) })

export const TOUR_PROJECT_MAKE = kit.defineAction({
  id: "tour-project-make",
  title: "Make the project of the task board tours",
  aiDescription:
    "Make the project the usage tours of the task board show: two stories and five tickets. matomezu does it in the window only, when the user starts the tour, and it is gone when the tour ends.",
  target: PROJECT.id,
  userOnly: true,
  writes: [STORY.id, TICKET.id, HISTORY_SUBJECT],
  reads: () => [{ subject: PROJECT.id, where: [], keysOnly: true }],
  args: TourDataArgsSchema,
  run: (now, _args, ctx) => {
    if (now !== NO_RECORD) return { declined: "this makes a new project: leave on out" }
    const { numberOf } = ctx
    const createdBy = byOf(ctx.actor, ctx)
    if (!numberOf || !createdBy) return { declined: "only the user makes the project of the tour" }
    const prefix = freePrefix(prefixesRead(ctx))
    if (prefix === "") return { declined: "every prefix of up to 3 letters is used" }
    const say = sayIn(ctx.catalog.messages, ctx.lang)
    const project = newProject(ctx, {
      name: say(kit.message("Tour project")),
      prefix,
      storyPrefix: STORY_PREFIX_DEFAULT,
    })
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
      result: { project: project.id, ticket: tickets[1]?.ticket.id ?? "" },
    }
  },
})
