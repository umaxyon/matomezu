// リフレッシュリクエストのアクション（refresh-request）: AI が、ワークルームのレコードの引継ぎ対象チケット handoffTarget のワーカーブック
// （無ければ、ワークルームが今使うワーカーブック。作業のレコードの物か、ワークルーム自身の物）の最後に引継ぎページを足し、
// このターンの終わりに会話を空にするよう頼む（リフレッシュリクエストを返す）。
// 書けたら、ワークルームの引継ぎ対象チケットを外す（無ければ、ワークルームのレコードを変えない）。
// 引継ぎページを足すのと頼むのが 1 つのアクションなので、書かずに空にすることは無い。空にできると名乗っていない参加者の頼みは、常駐が断る。
// 引継ぎ対象チケットがある間は、ターンの終わりに AI のプログラムの部品が止めて書かせる（handoffDueIn の文を常駐が渡す）。
// 引継ぎ対象チケットに書いて空にしたあとの会話は、今の作業の afterSwitch（ワークルームのレコードが写して持つ）が start なら、待たずに今の作業を読んで始める。
// wait か、今の作業が無ければ、利用者に、作業を替えるときに一緒に出した指示をもう一度出してもらい、待つ
import { NO_WORKROOM, workroomOfActor } from "../../../core/actor"
import type { CoreCatalog } from "../../../core/core-catalog"
import { type RecordSource, readerOf } from "../../../core/record-source"
import { kit } from "../kit"
import { MY_WORKDESK } from "../library/system-folders"
import { CANNOT_WRITE, describeNewPage } from "../pages/page-add"
import { readerIn, workRecordNameOf, workRecordNameReadsOf, workTitleOf } from "./activity"
import { workerBookOf, workerBookReadsOf } from "./worker-book"
import { PAGE_ARGS, withWorkerPage } from "./worker-page-add"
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

declare module "../../../core/catalog" {
  interface PageTypeExtras {
    // 引継ぎページとして足すときに書いたフィールド fields の、空にしたあとの会話にそのまま渡す本文（マークダウンの原文など。渡せなければ undefined）。
    // 書かないタイプの引継ぎページは、read_page で読ませる
    aiHandoffBody?(fields: Readonly<Record<string, unknown>>): string | undefined
  }
}

// 空にしたあとの会話に、引継ぎページの本文をそのまま渡す字数の上限（超えれば read_page で読ませる）
const HANDOFF_SHOWN_MAX = 4000

// タイプ type の引継ぎページに書いたフィールド fields の、そのまま渡す本文（タイプが答えない・空・上限を超えれば undefined）
function handoffBodyOf(
  catalog: CoreCatalog,
  type: string,
  fields: Readonly<Record<string, unknown>> | undefined,
): string | undefined {
  const body = catalog.pageTypes.get(type)?.aiHandoffBody?.(fields ?? {})
  return body !== undefined && body.trim() !== "" && [...body].length <= HANDOFF_SHOWN_MAX ? body : undefined
}

export const REFRESH_REQUEST = kit.defineAction({
  id: "refresh-request",
  aiDescription: `Write the handoff page and have your conversation cleared at the end of this turn. The page (the same arguments as worker-page-add, without workroom; a markdown page fits) is added at the end of the worker book of your handoff target (handoffTarget in your workroom's record: the work your workroom had before its current work), or of your worker book (the one read_folder with folder ${MY_WORKDESK} shows: of your current work, or your workroom's own while you have none) when there is no handoff target: write the state so far (what you were asked, what you found, what is left). After the conversation is cleared, the new conversation is given what you wrote on that page (or told to read it, when it is long or its page type does not give it as text: a markdown page gives it) and told to read your workdesk; when the page went to your handoff target, it is also told to start your current work, or, when your current work is to wait for the user's instructions (or you have none), to ask the user to give again any instructions given together with the change of work. While your workroom has a handoff target, you are asked for this at the end of each turn. When the page goes to your handoff target, your workroom's handoff target is cleared, so it is written once. Returns what worker-page-add returns. Refused when your AI program cannot have its conversation cleared from matomezu; then your conversation is not cleared: tell the user, and go on with the rest of what you were asked without waiting for it to be cleared.`,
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
    const record = workroomIn(read, room)
    // レコードが無い引継ぎ対象チケット（作業のプラグインを止めた間など）は、無いのと同じに扱い、書けたら外す
    const kept = record?.handoffTarget
    const target = kept && read.record(kept.subject, kept.id) !== "none" ? kept : undefined
    const own = workerBookOf(ctx.catalog, read, room)
    const workKey = target ?? own.workKey
    const done = withWorkerPage(
      library,
      workKey,
      target ? (workRecordNameOf(ctx.catalog, read, target)?.label ?? target.id) : own.title,
      page,
      ctx,
    )
    if (done === CANNOT_WRITE) return null
    if ("declined" in done) return done
    const title =
      !target && workKey.subject === WORKROOM.id
        ? `your workroom ${own.title}`
        : workTitleOf(ctx.catalog, read, workKey)
    const body = handoffBodyOf(ctx.catalog, page.type, page.fields)
    const where = `The handoff page of ${title} is page "${done.result.page}" in book "${done.result.book}"`
    const readIt = body
      ? `Your conversation was refreshed. ${where}; what you wrote on it follows, so do not read it again:\n${body}\nThen read your workdesk (read_folder with folder "${MY_WORKDESK}") for your current work.`
      : `Your conversation was refreshed. ${where}: read it with read_page. Then read your workdesk (read_folder with folder "${MY_WORKDESK}") for your current work.`
    const text = !target
      ? readIt
      : record?.afterSwitch === "start"
        ? `${readIt} Then tell the user that your conversation was cleared because you left ${title}, and start your current work: what you are asked is in it.`
        : `${readIt} Then tell the user that your conversation was cleared because you left ${title}, and that any instructions given together with the change of work should be given again; wait for them, and do not start your current work before that.`
    return {
      ...done,
      ...(kept && record ? { others: [{ subject: WORKROOM.id, id: room, record: withoutHandoff(record) }] } : {}),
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
  return `You left ${title}. Before you stop, perform ${REFRESH_REQUEST.id} with the handoff page of ${title} (its state: what you were asked, what you found, what is left); your conversation is cleared at the end of this turn. Do not start other work now.`
}
