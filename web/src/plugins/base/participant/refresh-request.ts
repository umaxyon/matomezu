// リフレッシュリクエストのアクション（refresh-request）: AI が、このターンの終わりに会話を空にするよう頼む（リフレッシュリクエストを返す）。
// ページは書かない。AI は前もって、参加のときに中身ごと渡されるワークルーム自身のブックのページ（ノート）を直し、離れた作業に付く事はその作業のレコードに書く（説明で頼む）。
// 空にしたあとの会話には、常駐が参加の文（ノートの中身を含む）を渡し直す。ワークルームの引継ぎ対象チケットがあれば外す（無ければ、ワークルームのレコードを変えない）。
// 空にできると名乗っていない参加者の頼みは、常駐が断る。
// 引継ぎ対象チケットがある間は、ターンの終わりに AI のプログラムの部品が止めて頼ませる（handoffDueIn の文を常駐が渡す）。
// 引継ぎ対象チケットがあって空にしたあとの会話は、今の作業の afterSwitch（ワークルームのレコードが写して持つ）が start なら、待たずに今の作業を読んで始める。
// wait か、今の作業が無ければ、利用者に、作業を替えるときに一緒に出した指示をもう一度出してもらい、待つ
import { z } from "zod"
import { NO_WORKROOM, workroomOfActor } from "../../../core/actor"
import type { CoreCatalog } from "../../../core/core-catalog"
import { CREATES_NOTHING } from "../../../core/def/permission-scope"
import { type RecordSource, readerOf } from "../../../core/record-source"
import { kit } from "../kit"
import { MY_WORKDESK } from "../library/system-folders"
import { readerIn, workRecordNameReadsOf, workTitleOf } from "./activity"
import { WORKROOM, workroomIn } from "./workroom"

// 作業のレコードになれる種類（workClosed を持つ種類。引継ぎ対象チケットのレコードが在るかを読む）
const workSubjectsOf = (catalog: CoreCatalog): string[] =>
  [...catalog.subjects.entries()].flatMap(([id, s]) => (s.workClosed ? [id] : []))

// ワークルームのレコード record から引継ぎ対象チケット（と、それと同じ間だけ持つ afterSwitch）を外した物
const withoutHandoff = <T extends { handoffTarget?: unknown; afterSwitch?: unknown }>({
  handoffTarget: _,
  afterSwitch: _then,
  ...kept
}: T) => kept

export const REFRESH_REQUEST = kit.defineAction({
  id: "refresh-request",
  aiDescription: `Have your conversation cleared at the end of this turn. Nothing is written by it: first bring up to date the pages of your workroom's own book whose contents matomezu gives you when you join (your workroom's notes; each tells how to change it), so that the next conversation goes on from them, and put those changes before this in the same perform with actions (when one of them is refused, nothing is done and your conversation is not cleared). When your workroom has a handoff target (handoffTarget in your workroom's record: the work your workroom had before its current work), also write what belongs to that work (what was decided and why, what was promised, what you found) in its record, as the actions of its plugin tell. After the conversation is cleared, the new conversation is given what matomezu gives when you join (your workroom's notes too) and told to read your workdesk; when you had a handoff target, it is also told to start your current work, or, when your current work is to wait for the user's instructions (or you have none), to ask the user to give again any instructions given together with the change of work. While your workroom has a handoff target, you are asked for this at the end of each turn; this clears it. Refused when your AI program cannot have its conversation cleared from matomezu; then nothing of that perform is done and your conversation is not cleared: tell the user, and go on with the rest of what you were asked without waiting for it to be cleared.`,
  title: "Refresh the conversation",
  target: "library",
  permissionScope: () => ({ books: [], creates: CREATES_NOTHING }),
  writes: [WORKROOM.id],
  readsSubjects: (catalog: CoreCatalog) => [
    ...new Set([WORKROOM.id, ...workSubjectsOf(catalog), ...workRecordNameReadsOf(catalog)]),
  ],
  args: z.strictObject({}),
  run: (library, _args, ctx) => {
    const room = workroomOfActor(ctx.actor)
    if (room === NO_WORKROOM) return null
    const read = readerIn(ctx)
    const record = workroomIn(read, room)
    // レコードが無い引継ぎ対象チケット（作業のプラグインを止めた間など）は、無いのと同じに扱い、外す
    const kept = record?.handoffTarget
    const target = kept && read.record(kept.subject, kept.id) !== "none" ? kept : undefined
    // 常駐は、空にしたあとの会話をこの文との完全一致で引く。ワークルームの名前で、ほかの参加者の文と重ならない（1 つのワークルームに参加者は 1 人）
    const readIt = `Your conversation was refreshed (workroom ${record?.name ?? room}). matomezu gives you your workroom's notes with this message: go on from them. Then read your workdesk (read_folder with folder "${MY_WORKDESK}") for your current work.`
    const title = target ? workTitleOf(ctx.catalog, read, target) : ""
    const text = !target
      ? readIt
      : record?.afterSwitch === "start"
        ? `${readIt} Then tell the user that your conversation was cleared because you left ${title}, and start your current work: what you are asked is in it.`
        : `${readIt} Then tell the user that your conversation was cleared because you left ${title}, and that any instructions given together with the change of work should be given again; wait for them, and do not start your current work before that.`
    return {
      next: library,
      result: {},
      ...(kept && record ? { others: [{ subject: WORKROOM.id, id: room, record: withoutHandoff(record) }] } : {}),
      refreshRequest: { text },
    }
  },
})

// ワークルーム room の AI が、ターンを終える前にする、離れた作業の事とノートを書いて会話を空にする頼み（refresh-request を行えと AI に渡す英語の文）。
// 引継ぎ対象チケットが無い・そのレコードが無い（書く先が無い）なら空。常駐が、ターンの終わりのフックに、会話を空にできる AI のプログラムにだけ渡す
export function handoffDueIn(catalog: CoreCatalog, source: RecordSource, room: string): string {
  const read = readerOf(catalog, source, [WORKROOM.id, ...workSubjectsOf(catalog), ...workRecordNameReadsOf(catalog)])
  const record = WORKROOM.record.safeParse(read.record(WORKROOM.id, room))
  const target = record.success ? record.data.handoffTarget : undefined
  if (!target || read.record(target.subject, target.id) === "none") return ""
  const title = workTitleOf(catalog, read, target)
  return `You left ${title}. Before you stop, write what belongs to ${title} (what was decided and why, what was promised, what you found) in its record as the actions of its plugin tell, bring your workroom's notes up to date with the state now, and perform ${REFRESH_REQUEST.id}; your conversation is cleared at the end of this turn. Do not start other work now.`
}
