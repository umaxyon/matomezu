// リフレッシュリクエストのアクション（refresh-request）: AI が、ワークルームのレコードの引継ぎ対象チケット handoffTarget のワーカーブック
// （無ければ、ワークルームが今使うワーカーブック。作業のレコードの物か、ワークルーム自身の物）の最後に引継ぎページを足し、
// このターンの終わりに会話を空にするよう頼む（リフレッシュリクエストを返す）。
// 引継ぎ対象チケットに書けたら、ワークルームの引継ぎ対象チケットを外す（今使うワーカーブックに書いたときは、ワークルームのレコードを変えない）。
// 引継ぎページを足すのと頼むのが 1 つのアクションなので、書かずに空にすることは無い。空にできると名乗っていない参加者の頼みは、常駐が断る。
// 引継ぎ対象チケットがある間は、ターンの終わりに AI のプログラムの部品が止めて書かせる（handoffDueIn の文を常駐が渡す）。
// 引継ぎ対象チケットに書いて空にしたあとの会話は、利用者に、作業を替えるときに一緒に出した指示をもう一度出してもらう
import { NO_WORKROOM, workroomOfActor } from "../../../core/actor"
import type { CoreCatalog } from "../../../core/core-catalog"
import { type RecordSource, readerOf } from "../../../core/record-source"
import { kit } from "../kit"
import { MY_WORKDESK } from "../library/system-folders"
import { describeNewPage } from "../pages/page-add"
import { readerIn, workRecordNameOf, workRecordNameReadsOf, workTitleOf } from "./activity"
import { REFRESH_REQUEST_ID } from "./refresh-request-id"
import { workerBookOf, workerBookReadsOf } from "./worker-book"
import { PAGE_ARGS, withWorkerPage } from "./worker-page-add"
import { WORKROOM } from "./workroom"

// 作業のレコードになれる種類（completesWork を持つ種類。引継ぎ対象チケットのレコードが在るかを読む）
const workSubjectsOf = (catalog: CoreCatalog): string[] =>
  [...catalog.subjects.entries()].flatMap(([id, s]) => (s.completesWork ? [id] : []))

// 断ったときに AI に続けて言う、空にならない会話での動き方（AI に見せる英語）
const GO_ON =
  "Your conversation is not cleared: tell the user, and go on with the rest of what you were asked without waiting for it to be cleared."

// ワークルームのレコード record から引継ぎ対象チケットを外した物
const withoutHandoff = <T extends { handoffTarget?: unknown }>({ handoffTarget: _, ...kept }: T) => kept

export const REFRESH_REQUEST = kit.defineAction({
  id: "refresh-request",
  aiDescription: `Write the handoff page and have your conversation cleared at the end of this turn. The page (the same arguments as worker-page-add, without workroom; a markdown page fits) is added at the end of the worker book of your handoff target (handoffTarget in your workroom's record: the work your workroom had before its current work), or of your worker book (the one read_folder with folder ${MY_WORKDESK} shows: of your current work, or your workroom's own while you have none) when there is no handoff target: write the state so far (what you were asked, what you found, what is left). After the conversation is cleared, the new conversation is told to read that page and your workdesk; when the page went to your handoff target, it is also told to ask the user to give again any instructions given together with the change of work. While your workroom has a handoff target, you are asked for this at the end of each turn. When the page goes to your handoff target, your workroom's handoff target is cleared, so it is written once. Returns what worker-page-add returns. Refused when the record of your handoff target is gone, and when your AI program cannot have its conversation cleared from matomezu; then your conversation is not cleared: tell the user, and go on with the rest of what you were asked without waiting for it to be cleared.`,
  title: "Write the handoff page and refresh the conversation",
  target: "library",
  permissionScope: "unknown",
  writes: [WORKROOM.id],
  readsSubjects: (catalog: CoreCatalog) => [...new Set([...workerBookReadsOf(catalog), ...workSubjectsOf(catalog)])],
  args: PAGE_ARGS,
  describeArgs: catalog => PAGE_ARGS.extend(describeNewPage(catalog).omit({ index: true }).shape),
  run: (library, page, ctx) => {
    const room = workroomOfActor(ctx.actor)
    if (room === NO_WORKROOM) return null
    const read = readerIn(ctx)
    const parsed = WORKROOM.record.safeParse(read.record(WORKROOM.id, room))
    const record = parsed.success ? parsed.data : undefined
    const target = record?.handoffTarget
    if (target && read.record(target.subject, target.id) === "none")
      return {
        declined: `the record of your handoff target is gone, so its worker book cannot have a handoff page. ${GO_ON}`,
      }
    const own = workerBookOf(ctx.catalog, read, room)
    const workKey = target ?? own.workKey
    const done = withWorkerPage(
      library,
      workKey,
      target ? (workRecordNameOf(ctx.catalog, read, target)?.label ?? target.id) : own.title,
      page,
      ctx,
    )
    if (!done) return null
    const title =
      !target && workKey.subject === WORKROOM.id
        ? `your workroom ${own.title}`
        : workTitleOf(ctx.catalog, read, workKey)
    const readIt = `Your conversation was refreshed. The handoff page of ${title} is page "${done.result.page}" in book "${done.result.book}": read it with read_page. Then read your workdesk (read_folder with folder "${MY_WORKDESK}") for your current work.`
    const text = target
      ? `${readIt} Then tell the user that your conversation was cleared because you left ${title}, and that any instructions given together with the change of work should be given again; wait for them, and do not start your current work before that.`
      : readIt
    return {
      ...done,
      ...(target && record ? { others: [{ subject: WORKROOM.id, id: room, record: withoutHandoff(record) }] } : {}),
      refreshRequest: { text },
    }
  },
})

// ワークルーム room の AI が、ターンを終える前に書く引継ぎページの頼み（refresh-request を行えと AI に渡す英語の文）。
// 引継ぎ対象チケットが無い・そのレコードが無い（書けない）なら空。常駐が、ターンの終わりのフックに、会話を空にできる AI のプログラムにだけ渡す
export function handoffDueIn(catalog: CoreCatalog, source: RecordSource, room: string): string {
  const read = readerOf(catalog, source, [WORKROOM.id, ...workSubjectsOf(catalog), ...workRecordNameReadsOf(catalog)])
  const record = WORKROOM.record.safeParse(read.record(WORKROOM.id, room))
  const target = record.success ? record.data.handoffTarget : undefined
  if (!target || read.record(target.subject, target.id) === "none") return ""
  const title = workTitleOf(catalog, read, target)
  return `You left ${title}. Before you stop, perform ${REFRESH_REQUEST_ID} with the handoff page of ${title} (its state: what you were asked, what you found, what is left); your conversation is cleared at the end of this turn. Do not start other work now.`
}
