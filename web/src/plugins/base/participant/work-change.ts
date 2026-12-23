// 今の作業が替わったとき: ワークルームの作業を答える種類（workroomWork を持つ種類。カレントワークなど）が変わったら、同じ書き込みで、
// 作業が替わったワークルームのレコードに今の作業（work）と引継ぎ対象チケット（handoffTarget。その前の作業のレコード）を写し、その AI に知らせる常駐メッセージを 1 通送るフォローステップ。
// 引継ぎ対象チケットは、レコードが在る作業だけを指す（消えた作業は写さず、指していた物も外す。FOLLOW_HANDOFF_GONE）。
// 誰が替えても（その AI 自身・利用者・ほかの AI）ここが動く。行った AI には、常駐がアクションの答えの notice で渡す。
// 管理者のワークルームの AI にも、替わったワークルーム（管理者のでない物）の全部を 1 通にまとめて知らせる（管理者が自分で替えたとき・管理者がいないときは常駐が送らない）。
// 作業の種類が知らせの対象にしないと答えた作業（workUnannounced）は、管理者には無い物として知らせ、引継ぎ対象チケットにも写さない。
// 引継ぎ対象チケットができたら、会話のクリアを名乗った AI には、常駐がこの常駐メッセージのすぐ後ろで、その作業の事とノートを書いて会話を空にする（refresh-request）よう頼む。
// 頼むまでは、ターンの終わりに AI のプログラムの部品も止めて頼ませる（どちらも handoffDueIn）
import type { CoreCatalog } from "../../../core/core-catalog"
import type { AnyRecordRead, RecordRead } from "../../../core/def/action"
import type { FollowStepDef, HostMessage } from "../../../core/def/follow-step"
import { sameWorkKey, type WorkKey } from "../../../core/folders"
import { parsedRecord, readerOf, sourceOf } from "../../../core/record-source"
import { NO_RECORD, REMOVED } from "../../../core/records"
import { MY_WORKDESK } from "../library/system-folders"
import {
  type AfterSwitch,
  aiFormerWorkIn,
  aiFormerWorkReadsOf,
  aiWorkroomIdleIn,
  readWorkRecordText,
  type WorkroomWork,
  workRecordNameReadsOf,
  workroomWorkIn,
  workroomWorkReadsOf,
  workTitleOf,
  workUnannouncedIn,
  workUnannouncedReadsOf,
} from "./activity"
import { ADMIN_MARK } from "./admin-mark"
import { REFRESH_REQUEST } from "./refresh-request"
import { adminRoomOf } from "./rows"
import { WORKROOM } from "./workroom"

// 作業を答えるのに読む種類と、作業の名前と、作業でなくなった作業のレコードの今を言う句と、空きのワークルームの AI に添える文が読む種類（どれも全部。ワークルームごとに答えを決めるため）
const readsOf = (catalog: CoreCatalog): string[] => [
  ...new Set([
    ...workroomWorkReadsOf(catalog),
    ...workRecordNameReadsOf(catalog),
    ...aiFormerWorkReadsOf(catalog),
    ...workUnannouncedReadsOf(catalog),
    ...[...catalog.subjects.values()].flatMap(s => s.aiWorkroomIdleReads ?? []),
  ]),
]

// 作業を答える種類が変わったら、どのワークルームも作業を答え直し、写した今の作業から替わったワークルームのレコードを直して、その AI に知らせる
export const FOLLOW_WORK_CHANGED: FollowStepDef = {
  watches: { having: "workroomWork" },
  writes: [WORKROOM.id],
  reads: (_change, catalog) =>
    [
      { subject: WORKROOM.id, where: [] },
      { subject: ADMIN_MARK.id, where: [] },
      ...readsOf(catalog).map((subject): AnyRecordRead => ({ subject, where: [] })),
    ] as readonly RecordRead[],
  follow: (_change, ctx) => {
    const read = readerOf(ctx.catalog, sourceOf(ctx.records), [WORKROOM.id, ADMIN_MARK.id, ...readsOf(ctx.catalog)])
    const records = []
    const hostMessages: HostMessage[] = []
    const rooms: { id: string; name: string; line: string }[] = []
    for (const found of read.find(WORKROOM.id, [])) {
      const room = parsedRecord(WORKROOM, found)
      if (room === NO_RECORD) continue
      const now = workroomWorkIn(ctx.catalog, read, room.id)
      if (now === "unknown") continue
      const key = now.kind === "working" ? now.key : undefined
      const was = room.work
      if (sameWorkKey(was, key)) continue
      // 引継ぎ対象チケットには、レコードが在る作業だけを写す（消した作業の事は書く先が無い）
      const present = (k: WorkKey | undefined) => (k && read.record(k.subject, k.id) !== NO_RECORD ? k : undefined)
      const unannounced = (k: WorkKey) => workUnannouncedIn(ctx.catalog, read, k)
      const target = was ? (unannounced(was) ? undefined : present(was)) : present(room.handoffTarget)
      // 会話を空にしたあとに始めるか待つかは、引継ぎ対象チケットと同じ間だけ、直近の切り替えで決めた物を持つ
      const afterSwitch = target && now.kind === "working" ? now.afterSwitch : undefined
      const { work: _work, handoffTarget: _handoffTarget, afterSwitch: _then, waitAllowedAt: _allowed, ...rest } = room
      records.push({
        subject: WORKROOM.id,
        id: room.id,
        record: {
          ...rest,
          ...(key ? { work: key } : {}),
          ...(target ? { handoffTarget: target } : {}),
          ...(afterSwitch ? { afterSwitch } : {}),
        },
      })
      const title = (k: WorkKey) => workTitleOf(ctx.catalog, read, k)
      const idle = now.kind === "idle" ? aiWorkroomIdleIn(ctx.catalog, read, room.id) : ""
      const from = was ? title(was) : ""
      const to = key ? title(key) : ""
      // 前の作業の今を言う 1 文（前の作業が無い・言う種類が無ければ空）
      const former = (called: string) => {
        const said = was ? aiFormerWorkIn(ctx.catalog, read, was, room.id, called) : ""
        return said ? ` ${from} ${said}` : ""
      }
      hostMessages.push({
        workroom: room.id,
        text: workChangeText(now, from, to, idle, former("your workroom"), !!was && target === was),
        ifReplaced: {
          about: "work",
          text: replacedChangeText(from, to, former("your workroom"), !!was && target === was),
        },
        ...(now.kind === "working" ? { briefing: "work" as const, request: "actor" as const } : {}),
      })
      const toldFrom = was && !unannounced(was) ? from : ""
      const toldTo = key && !unannounced(key) ? to : ""
      if (toldFrom || toldTo)
        rooms.push({
          id: room.id,
          name: room.name,
          line: adminLine(room.name, toldFrom, toldTo, toldFrom ? former(room.name) : ""),
        })
    }
    const admin = adminRoomOf(
      read.find(ADMIN_MARK.id, []).flatMap(m => {
        const mark = ADMIN_MARK.record.safeParse(m)
        return mark.success ? [mark.data] : []
      })[0],
    )
    const told = rooms.filter(r => r.id !== admin)
    if (admin !== undefined && told.length > 0)
      hostMessages.push({
        workroom: admin,
        text: `The current work of workrooms changed: ${told.map(r => r.line).join(" ")}`,
      })
    return { records, hostMessages }
  },
}

// 管理者への知らせの、ワークルーム name の文（from は替わる前の作業の名前、to は今の作業の名前。空きなら空）。
// former は前の作業の今を言う文（頭に空白。無ければ空）。前の作業が終わったか残ったかは former だけが言う
function adminLine(name: string, from: string, to: string, former: string): string {
  if (!to) return `${name}: it has no current work now${from ? ` (it was ${from})` : ""}.${former}`
  return from
    ? `${name}: its current work changed from ${from} to ${to}.${former}`
    : `${name}: its current work is now ${to}.`
}

// 作業が替わった知らせを渡さないうちにまた替わったとき、後の知らせの前に置く文（引数は workChangeText の同じ名前の物と同じ）。渡さなかった知らせの作業を始めないよう添える。
// 後の知らせが書くよう頼むのは直前の作業の分だけなので、handoff なら、from の分も書くよう頼む
function replacedChangeText(from: string, to: string, former: string, handoff: boolean): string {
  const change = to
    ? from
      ? `Before this, your current work had changed from ${from} to ${to}.`
      : `Before this, your current work had become ${to}.`
    : `Before this, your workroom had no current work${from ? ` (it was ${from})` : ""}.`
  const write = handoff
    ? ` If you have not written yet what belongs to ${from} in its record, write it before your conversation is cleared.`
    : ""
  return `${change}${former} That change is past: go by what follows.${write}`
}

// 作業が now に替わったときの AI への文。from は替わる前の作業の名前（空きから替わったなら空）、to は今の作業の名前（空きなら空）、
// idle は空きになったワークルームの AI に添える文（aiWorkroomIdle。無ければ空）、former は前の作業の今を言う文（頭に空白。無ければ空）。
// handoff は、前の作業が引継ぎ対象チケットになったか。なったなら、このターンでは次の作業を始めないよう添える
// （会話のクリアを名乗った AI には、常駐がこの文のすぐ後ろで、前の作業の事とノートを書いて空にするよう頼む。handoffDueIn）。
// 作業中なら、始めるか待つか（afterSwitch）を添える（空にしたあとは refresh-request の文が言う）。
// 始めるとき、空にしたあとの会話は指示の出し直しを待たないので、作業を替えるのと一緒に出された指示は、出し直してもらうよう今の会話が伝える
function workChangeText(
  now: WorkroomWork,
  from: string,
  to: string,
  idle: string,
  former: string,
  handoff: boolean,
): string {
  const desk = `read_folder with folder "${MY_WORKDESK}"`
  const head =
    now.kind === "idle"
      ? `Your workroom has no current work now${from ? ` (it was ${from})` : ""}.${former}${idle ? ` ${idle}` : ""} Your workdesk now shows your workroom's own worker book: read it (${desk}).`
      : `${from ? `Your current work changed from ${from} to ${to}.${former}` : `Your current work is now ${to}.`} ${readWorkRecordText(now.key)} Then read your worker book (the book of your current work): ${desk}. To write to the user about this work (to consult), add a page to that worker book with worker-page-add instead of making a book with book-create; to ask the user something, ask as you were told when you joined.`
  const afterSwitch = now.kind === "working" ? now.afterSwitch : undefined
  if (!handoff) return afterSwitch ? `${head} ${AFTER_SWITCH_TEXT[afterSwitch]}` : head
  const wait = `Do not start ${now.kind === "idle" ? "other" : "your new"} work in this turn: if your AI program can have its conversation cleared, matomezu asks you right after this to write what belongs to ${from} in its record, to bring your workroom's notes up to date and to perform ${REFRESH_REQUEST.id}, which clears your conversation: do it in this turn.`
  if (afterSwitch === "start")
    return `${head} ${wait} After it is cleared, your current work is started without waiting: if the user gave instructions for it together with the change of work, tell the user to give them again after your conversation is cleared. If it cannot be cleared, write what belongs to ${from} in its record and start your current work now.`
  return `${head} ${wait}`
}

// afterSwitch の、AI への文（何をするかは作業のレコードとワーカーブックが言う）
const AFTER_SWITCH_TEXT: Record<AfterSwitch, string> = {
  start: "Start it now: what you are asked is in it.",
  wait: "Do not start it yet: wait for the user's instructions.",
}

// 作業のレコード（workClosed を持つ種類）が消えたら、同じ書き込みで、それを引継ぎ対象チケットに持つワークルームから外す
// （書く先のワーカーブックも消える。FOLLOW_WORK_ENDED）
export const FOLLOW_HANDOFF_GONE: FollowStepDef = {
  watches: { having: "workClosed" },
  writes: [WORKROOM.id],
  reads: change => (change.after === REMOVED ? [{ subject: WORKROOM.id, where: [] }] : []),
  follow: (change, ctx) => {
    if (change.after !== REMOVED) return {}
    const gone: WorkKey = { subject: change.subject, id: change.id }
    const read = readerOf(ctx.catalog, sourceOf(ctx.records), [WORKROOM.id])
    const records = read.find(WORKROOM.id, []).flatMap(found => {
      const room = parsedRecord(WORKROOM, found)
      if (room === NO_RECORD || !sameWorkKey(room.handoffTarget, gone)) return []
      const { handoffTarget: _, afterSwitch: _then, ...kept } = room
      return [{ subject: WORKROOM.id, id: room.id, record: kept }]
    })
    return { records }
  },
}
