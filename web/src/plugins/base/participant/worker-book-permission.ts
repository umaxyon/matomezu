// 認可ステップ worker-book: ワーカーブック（worker-book.ts）を書ける者を決める
import { type Actor, isUser, NO_WORKROOM, workroomOfActor } from "../../../core/actor"
import type { PermissionInput } from "../../../core/def/permission"
import { type BackyardEntry, sameWorkKey } from "../../../core/folders"
import type { Book } from "../../../core/schema/book"
import { kit } from "../kit"
import { TICKETS_HISTORY } from "../library/backyards"
import { REFRESH_REQUEST } from "./refresh-request"
import { workerBookOf, workerBookReadsOf, workerBookTitleOf } from "./worker-book"
import { WORKROOM } from "./workroom"

// 利用者でない行う者 actor がアクション action で、バックヤードのブック entry を書けるか: tickets-history のブックなら、自分のワークルームのワーカーブック（workKey が同じ）と、
// 作業中でも自分のワークルーム自身のワーカーブックだけ。リフレッシュリクエストのアクション（refresh-request）は、自分のワークルームの引継ぎ対象チケット（ワークルームのレコードの handoffTarget）のワーカーブックにも書ける（引継ぎページ）。
// ほかのバックヤードのブックと、利用者は止めない
function writable(input: PermissionInput, actor: Actor, action: string, entry: BackyardEntry | undefined): boolean {
  if (!entry || entry.backyard !== TICKETS_HISTORY.id || isUser(actor)) return true
  const room = workroomOfActor(actor)
  if (room === NO_WORKROOM) return false
  if (sameWorkKey({ subject: WORKROOM.id, id: room }, entry.workKey)) return true
  if (sameWorkKey(workerBookOf(input.catalog, input.read, room).workKey, entry.workKey)) return true
  if (action !== REFRESH_REQUEST.id) return false
  const record = WORKROOM.record.safeParse(input.read.record(WORKROOM.id, room))
  const target = record.success ? record.data.handoffTarget : undefined
  return target !== undefined && sameWorkKey(target, entry.workKey)
}

// ワーカーブック: tickets-history のブック（とその中のページ）を書けるのは、そのブックがワーカーブックのワークルームの AI と、利用者だけ（ほかの AI は読むだけ）。
// 新しく作るブックは、名前がその workKey のワーカーブックの名前でなければ止める。
// アノテーションはブックの中身ではないので止めない（ほかの AI も伝言とマークに答えられる）。行った後は、前と後のどちらの側も確かめる
export const WORKER_BOOK = kit.definePermission({
  id: "worker-book",
  title: "Another workroom's worker book",
  aiDescription:
    "the book is the worker book of another workroom's current work (or of a work no workroom has now, or another workroom's own book); you can read it and answer its notes and marks, but only the AI whose current work it is (or whose workroom it is), and the user, can change it (the AI whose workroom had that work just before can add its handoff page with refresh-request)",
  readsSubjects: workerBookReadsOf,
  denies: (q, input) =>
    (q.kind === "page" || q.kind === "folder") &&
    q.action.target !== "annotations" &&
    !writable(input, q.actor, q.action.id, q.backyardEntry),
  keeps: (c, input) =>
    (c.kind !== "page" && c.kind !== "folder") ||
    c.action.target === "annotations" ||
    (writable(input, c.actor, c.action.id, c.backyardEntry.before) &&
      writable(input, c.actor, c.action.id, c.backyardEntry.after) &&
      (c.kind !== "folder" || namedRight(input, c.before, c.after, c.backyardEntry.after))),
})

// 新しく作った tickets-history のブック after（前 before は無い）の名前が、その workKey のワーカーブックの名前か（ほかのプラグインのアクションも作れるので、名前のずれを残さない）
function namedRight(
  input: PermissionInput,
  before: Book | undefined,
  after: Book | undefined,
  entry: BackyardEntry | undefined,
): boolean {
  if (before || !after || !entry || entry.backyard !== TICKETS_HISTORY.id) return true
  return after.title === workerBookTitleOf(input.catalog, input.read, entry.workKey)
}
