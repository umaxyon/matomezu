// リフレッシュリクエストのアクション（refresh-request）: AI が、このターンの終わりに会話のクリアか会話のコンパクト（args.mode。省くとクリア）を頼む（リフレッシュリクエストを返す）。
// ページは書かない。AI は前もって、参加のときに中身ごと渡されるワークルーム自身のブックのページ（ノート）を直し、離れた作業に付く事はその作業のレコードに書く（説明で頼む）。
// クリアしたあとの会話には、常駐が参加の文（ノートの中身を含む）を渡し直す。クリアなら、ワークルームの引継ぎ対象チケットがあれば外す（無ければ、ワークルームのレコードを変えない）。
// コンパクトはワークルームのレコードを変えない（前の作業が要約に残るので、引継ぎ対象チケットは外さず、引継ぎはこのあともクリアで頼む）。コンパクトのあとは、常駐が参加を伝える文を渡し直す。
// そのやり方を名乗っていない参加者の頼みは、常駐が断る。
// 引継ぎ対象チケットができたら、常駐が作業の替わった知らせのあとに頼む。頼むまでは、ターンの終わりに AI のプログラムの部品も止めて頼ませる（どちらも handoffDueIn の文を常駐が渡す）。
// 引継ぎ対象チケットがあって空にしたあとの会話は、今の作業の afterSwitch（ワークルームのレコードが写して持つ）が start なら、待たずに今の作業を読んで始める。
// wait か、今の作業が無ければ、利用者に、作業を替えるときに一緒に出した指示をもう一度出してもらい、待つ
import { z } from "zod"
import { NO_WORKROOM, workroomOfActor } from "../../../core/actor"
import type { CoreCatalog } from "../../../core/core-catalog"
import { REFRESH_CLEAR, REFRESH_COMPACT, REFRESH_MODES } from "../../../core/def/action"
import { CREATES_NOTHING } from "../../../core/def/permission-scope"
import type { WorkKey } from "../../../core/folders"
import { splitId } from "../../../core/names"
import { type RecordSource, readerOf } from "../../../core/record-source"
import { NO_RECORD } from "../../../core/records"
import { kit } from "../kit"
import { MY_WORKDESK } from "../library/system-folders"
import { readerIn } from "../utils/record-readers"
import { workRecordNameReadsOf, workTitleOf } from "./activity"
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
  aiDescription: `Have your conversation cleared (mode clear, the default: it is emptied) or compacted (mode compact: it is summarized and goes on) at the end of this turn. Nothing is written by it: first bring up to date the pages of your workroom's own book whose contents matomezu gives you when you join (your workroom's notes; each tells how to change it), so that the next conversation goes on from them, and put those changes before this in the same perform with actions (when one of them is refused, nothing is done and your conversation is not cleared). When your workroom has a handoff target (handoffTarget in your workroom's record: the work your workroom had before its current work), also write what belongs to that work (what was decided and why, what was promised, what you found) in its record, as the actions of its plugin tell. After the conversation is cleared, the new conversation is given what matomezu gives when you join (your workroom's notes too) and told to read your workdesk; when you had a handoff target, it is also told to start your current work, or, when your current work is to wait for the user's instructions (or you have none), to ask the user to give again any instructions given together with the change of work. When your workroom gets a handoff target, matomezu asks you for this (with mode clear) right after it tells you that your work changed, and, until you do it, at the end of each turn; clearing clears it, compacting does not. After the conversation is compacted, matomezu gives it again what it gives when you join (your workroom's notes too). Refused when your AI program cannot have its conversation cleared, or compacted, from matomezu; then nothing of that perform is done and your conversation is not cleared or compacted: tell the user, and go on with the rest of what you were asked without waiting for it.`,
  title: "Refresh the conversation",
  target: "library",
  permissionScope: () => ({ books: [], creates: CREATES_NOTHING }),
  writes: [WORKROOM.id],
  readsSubjects: (catalog: CoreCatalog) => [
    ...new Set([WORKROOM.id, ...workSubjectsOf(catalog), ...workRecordNameReadsOf(catalog)]),
  ],
  args: z.strictObject({ mode: z.enum(REFRESH_MODES).optional() }),
  run: (library, args, ctx) => {
    const room = workroomOfActor(ctx.actor)
    if (room === NO_WORKROOM)
      return {
        declined: "you are not in a workroom: only an AI in a workroom has its conversation cleared or compacted",
      }
    if (args.mode === REFRESH_COMPACT) return { next: library, result: {}, refreshRequest: { mode: REFRESH_COMPACT } }
    const read = readerIn(ctx)
    const record = workroomIn(read, room)
    // レコードが無い引継ぎ対象チケット（作業のプラグインを止めた間など）は、無いのと同じに扱い、外す
    const kept = record === NO_RECORD ? undefined : record.handoffTarget
    const target = kept && read.record(kept.subject, kept.id) !== NO_RECORD ? kept : undefined
    // 常駐は、空にしたあとの会話をこの文との完全一致で引く。ワークルームの名前で、ほかの参加者の文と重ならない（1 つのワークルームに参加者は 1 人）
    const readIt = `Your conversation was refreshed (workroom ${record === NO_RECORD ? room : record.name}). matomezu gives you your workroom's notes with this message: go on from them. Then read your workdesk (read_folder with folder "${MY_WORKDESK}") for your current work.`
    const title = target ? workTitleOf(ctx.catalog, read, target) : ""
    const text = !target
      ? readIt
      : record !== NO_RECORD && record.afterSwitch === "start"
        ? `${readIt} Then tell the user that your conversation was cleared because you left ${title}, and start your current work: what you are asked is in it.`
        : `${readIt} Then tell the user that your conversation was cleared because you left ${title}, and that any instructions given together with the change of work should be given again; wait for them, and do not start your current work before that.`
    return {
      next: library,
      result: {},
      ...(kept && record !== NO_RECORD
        ? { others: [{ subject: WORKROOM.id, id: room, record: withoutHandoff(record) }] }
        : {}),
      refreshRequest: { mode: REFRESH_CLEAR, text },
    }
  },
})

// ワークルーム room の AI が、離れた作業の事とノートを書いて会話を空にする頼み（refresh-request を行えと AI に渡す英語の文 text）と、その作業のレコード target、
// 文を書いたプラグイン plugin（常駐が AI に届く行の出どころに出す）。
// 引継ぎ対象チケットが無い・そのレコードが無い（書く先が無い）なら undefined。常駐が、会話のクリアを名乗った AI のプログラムにだけ渡す
// （作業が替わった常駐メッセージのあとに 1 度と、頼むまでターンの終わりのフックに。target で同じ作業かを見る）
export function handoffDueIn(
  catalog: CoreCatalog,
  source: RecordSource,
  room: string,
): { text: string; target: WorkKey; plugin: string } | undefined {
  const read = readerOf(catalog, source, [WORKROOM.id, ...workSubjectsOf(catalog), ...workRecordNameReadsOf(catalog)])
  const record = workroomIn(read, room)
  const target = record === NO_RECORD ? undefined : record.handoffTarget
  if (!target || read.record(target.subject, target.id) === NO_RECORD) return undefined
  const title = workTitleOf(catalog, read, target)
  return {
    text: `You left ${title}. Before you stop, write what belongs to ${title} (what was decided and why, what was promised, what you found) in its record as the actions of its plugin tell, bring your workroom's notes up to date with the state now, and perform ${REFRESH_REQUEST.id}; your conversation is cleared at the end of this turn. Do not start other work now.`,
    target,
    plugin: splitId(REFRESH_REQUEST.id).owner ?? "",
  }
}
