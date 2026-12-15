// 練習用の AI: チュートリアルなど、使い方のツアーの間だけ、利用者の相手をする参加者とそのワークルーム。本物の AI のプログラムはつながっていない

import { z } from "zod"
import { NO_WORKROOM } from "../../../core/actor"
import type { ActionContext, RecordRead } from "../../../core/def/action"
import { freeTitle } from "../../../core/entry-titles"
import { translate } from "../../../core/i18n/i18n"
import { NO_RECORD } from "../../../core/records"
import { BIRD_KIND_TSUNAGIDORI } from "../birds/kinds"
import { kit } from "../kit"
import { TourDataArgsSchema } from "../usage-tour/usage-tour"
import { indexKeyRowsIn } from "../utils/index-key-rows"
import type { Participant } from "."
import { ADMIN_MARK, adminWorkroom, autoAdminMark, READS_ADMIN } from "./admin-mark"
import { PARTICIPANT } from "./participant-subject"
import { READS_WORKROOM_KEYS, WORKROOM } from "./workroom"
import { newWorkroom } from "./workroom-args"

const TOUR_AI_NAME = kit.message("Practice AI")

// 練習用の AI を作るアクションが読む物（重ならない名前と、AI のいる管理者の有無を決める）
const READS_TOUR_AI: readonly RecordRead[] = [
  READS_WORKROOM_KEYS,
  READS_ADMIN,
  { subject: PARTICIPANT.id, where: [{ key: "state", eq: "joined" }], keysOnly: true },
]

// 管理者のワークルームに AI がいるか（いなければ、管理者へ頼む練習ができないので、練習用の AI が窓の中だけで管理者になる）
function adminPresent(ctx: ActionContext): boolean {
  const admin = adminWorkroom(ctx)
  return admin !== NO_WORKROOM && indexKeyRowsIn(ctx, PARTICIPANT.id).some(p => p.keys.workroom === admin)
}

// 練習用の AI の参加者とワークルーム（READS_TOUR_AI を読んだアクションが呼ぶ）。AI のいる管理者がいなければ、others に管理者の印も入る
function newTourAI(ctx: ActionContext) {
  const taken = indexKeyRowsIn(ctx, WORKROOM.id).map(w => String(w.keys.name))
  const name = freeTitle(translate(ctx.catalog.messages, ctx.lang, TOUR_AI_NAME), taken)
  const workroom = newWorkroom(ctx, { name, bird: BIRD_KIND_TSUNAGIDORI.id })
  const participant: Participant = {
    id: ctx.newId(),
    state: "joined",
    ai: "matomezu-tour",
    model: "",
    env: "",
    sessionName: "",
    link: ctx.newId(),
    workroom: workroom.id,
    requestedAt: ctx.now,
    joinedAt: ctx.now,
  }
  const others = [
    { subject: WORKROOM.id, id: workroom.id, record: workroom },
    ...(!adminPresent(ctx) ? [autoAdminMark(workroom.id)] : []),
  ]
  return { participant, workroom, others }
}

// 練習用の AI を作ったアクションが返す物（郵便の送り手の印と同じ形）
export const TourAISchema = z.object({ participant: z.string().min(1), workroom: z.string().min(1) })

export const TOUR_AI_MAKE = kit.defineAction({
  id: "tour-ai-make",
  title: "Make the practice AI",
  aiDescription:
    "Make the practice AI of a usage tour: a workroom with a participant in it, which no AI program is behind. matomezu does it in the window only, and it is gone when the tour ends.",
  target: PARTICIPANT.id,
  userOnly: true,
  windowOnly: true,
  writes: [WORKROOM.id, ADMIN_MARK.id],
  reads: () => READS_TOUR_AI,
  args: TourDataArgsSchema,
  run: (now, _args, ctx) => {
    if (now !== NO_RECORD) return { declined: "this makes a new participant: leave on out" }
    const { participant, workroom, others } = newTourAI(ctx)
    return { next: participant, others, result: { participant: participant.id, workroom: workroom.id } }
  },
})
