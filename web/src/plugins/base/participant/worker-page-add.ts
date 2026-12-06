// ワーカーブックにページを足す: ワークルームのワーカーブック（tickets-history の 1 冊。引数 owner が省かれれば workerBookOf が引く今の作業のブック、workroom ならワークルーム自身のブック）の最後に、ページを 1 枚足す。
// ブックがまだ無ければ、同じ書き込みで作る（名前はワーカーブックの名前、並びのエントリに workKey）。空のブックは作らない。
// どのワークルームかは、AI なら自分のワークルーム（workroom を省ける）、利用者なら workroom で渡す。書けるかは認可ステップ worker-book が決める
import { z } from "zod"
import { NO_WORKROOM, workroomOfActor } from "../../../core/actor"
import type { ActionContext, RunContext } from "../../../core/def/action"
import type { Library, WorkKey } from "../../../core/folders"
import { idInText } from "../../../core/id-in-text"
import { idRef } from "../../../core/id-ref"
import { kit } from "../kit"
import { type BackyardBookEdit, withBackyardBook } from "../library/backyard-book"
import { TICKETS_HISTORY } from "../library/backyards"
import { MY_WORKDESK } from "../library/system-folders"
import {
  CANNOT_WRITE,
  describeNewPage,
  NEW_PAGE_ARGS,
  type NewPageResult,
  type NotWritten,
  PAGE_ADD,
} from "../pages/page-add"
import { delegatedDeclined } from "../utils/refusal"
import { readerIn } from "./activity"
import { workerBookOf, workerBookReadsOf, workerBookTitleOf } from "./worker-book"
import { WORKROOM } from "./workroom"
import { withWorkroomPages } from "./workroom-pages"

const PAGE_ARGS = NEW_PAGE_ARGS.omit({ index: true })

// ワーカーブックに書くアクションの、どのワーカーブックに書くかの引数（省くと今の作業のブック。workroom はワークルーム自身のブック）
export const WORKER_BOOK_OWNER = z
  .enum(["work", "workroom"])
  .optional()
  .describe(
    "Which worker book: work (the default), the book of your current work, for anything about that work; workroom, your workroom's own book, for what is not about one work (such as managing the workrooms). With no current work, both are your workroom's own book",
  )
type WorkerBookOwner = z.output<typeof WORKER_BOOK_OWNER>

const ARGS = PAGE_ARGS.extend({ workroom: idRef(z.string().min(1)).optional(), owner: WORKER_BOOK_OWNER })

// 今の作業について利用者に書く（相談）ならワーカーブックへ、と AI に伝える文（問うときの事は question-ask の aiJoinedHint が言う）
export const WRITE_IN_WORKER_BOOK =
  "To write to the user about your current work (to consult), add a page to your worker book with worker-page-add instead of making a book with book-create."

export const WORKER_PAGE_ADD = kit.defineAction({
  id: "worker-page-add",
  aiDescription: `Add a page at the end of your worker book (read_folder with folder "${MY_WORKDESK}" shows it; owner chooses which). The same arguments as page-add (without index). The book of a work is made with the page when it does not exist yet. A page whose name starts with the book's name is refused (worker-page-title), and so is a page type that leaves page-add out. Returns the book's id and what page-add returns. Write down the page's id to find it again. Refused (worker-book) when workroom names another workroom.`,
  title: "Add a page to the worker book",
  target: "library",
  permissionScope: "unknown",
  readsSubjects: workerBookReadsOf,
  args: ARGS,
  describeArgs: catalog => ARGS.extend(describeNewPage(catalog).omit({ index: true }).shape),
  run: (library, args, ctx) => {
    const { workroom, owner, ...page } = args
    const room = workroom ?? workroomOfActor(ctx.actor)
    if (room === NO_WORKROOM) return { declined: "you are not in a workroom: choose the workroom with workroom" }
    const { workKey, title } = ownersBookOf(ctx, room, owner)
    const done = withWorkerPage(library, workKey, title, page, ctx)
    return done === CANNOT_WRITE
      ? {
          declined: `the worker book of the workroom ${idInText(room)} could not be read, or made in the backyard ${TICKETS_HISTORY.id}`,
        }
      : done
  },
})

// 書庫 library の、workKey が workKey のワーカーブック（無ければ名前 title で同じ書き込みで作る）の最後に、ページ page を足す（page-add をアクションデリゲートで行う。
// 足せなければ、page-add が断ったわけか CANNOT_WRITE）
function withWorkerPage(
  library: Library,
  workKey: WorkKey,
  title: string,
  page: z.output<typeof PAGE_ARGS>,
  ctx: RunContext,
): { next: Library; result: NewPageResult & { book: string } } | NotWritten | typeof CANNOT_WRITE {
  const done = editWorkerBook<NewPageResult>(library, workKey, title, ctx, book => {
    const added = ctx.delegate.perform(book, PAGE_ADD.id, page)
    if (added.ok) return { book: added.next, result: added.result as NewPageResult }
    return { declined: delegatedDeclined(added, PAGE_ADD.id).declined }
  })
  if (done === CANNOT_WRITE || "declined" in done) return done
  return { next: done.next, result: { book: done.book, ...done.result } }
}

// ワーカーブックを変える edit: ブック book を変えたブックと、アクションに返す結果（変えられなければ、わけか CANNOT_WRITE）
export type WorkerBookEdit<R> = BackyardBookEdit<R>

// 書庫 library の、ワークルーム room のワーカーブック（今の作業のブック。無ければ、そのブックの名前と workKey を付けて同じ書き込みで作る）を edit で変えた書庫と、
// そのブックの id と edit の結果（edit が断ればそのわけか CANNOT_WRITE。作るブックが空なら CANNOT_WRITE）。読む物はアクションの readsSubjects に workerBookReadsOf を書く
export function withWorkerBook<R>(
  library: Library,
  room: string,
  ctx: ActionContext,
  edit: WorkerBookEdit<R>,
): { next: Library; book: string; result: R } | NotWritten | typeof CANNOT_WRITE {
  return withOwnersBook(library, room, "work", ctx, edit)
}

// 書庫 library の、ワークルーム room 自身のワーカーブック（作業中でも、今の作業のブックでなくこちら。無ければ同じ書き込みで作る）を edit で変えた書庫と、
// そのブックの id と edit の結果。読む物はアクションの readsSubjects に workerBookReadsOf を書く
export function withWorkroomBook<R>(
  library: Library,
  room: string,
  ctx: ActionContext,
  edit: WorkerBookEdit<R>,
): { next: Library; book: string; result: R } | NotWritten | typeof CANNOT_WRITE {
  return withOwnersBook(library, room, "workroom", ctx, edit)
}

// 書庫 library の、ワークルーム room の owner が選んだワーカーブック（WORKER_BOOK_OWNER。省けば withWorkerBook、workroom なら withWorkroomBook）を edit で変えた書庫と、
// そのブックの id と edit の結果。読む物はアクションの readsSubjects に workerBookReadsOf を書く
function withOwnersBook<R>(
  library: Library,
  room: string,
  owner: WorkerBookOwner,
  ctx: ActionContext,
  edit: WorkerBookEdit<R>,
): { next: Library; book: string; result: R } | NotWritten | typeof CANNOT_WRITE {
  const { workKey, title } = ownersBookOf(ctx, room, owner)
  return editWorkerBook(library, workKey, title, ctx, edit)
}

// ワークルーム room の、owner が選んだワーカーブックの workKey と名前
function ownersBookOf(ctx: ActionContext, room: string, owner: WorkerBookOwner): { workKey: WorkKey; title: string } {
  if (owner !== "workroom") return workerBookOf(ctx.catalog, readerIn(ctx), room)
  const workKey = { subject: WORKROOM.id, id: room }
  return { workKey, title: workerBookTitleOf(ctx.catalog, readerIn(ctx), workKey) }
}

// ワーカーブック（tickets-history の workKey のブック）を edit で変える。ワークルーム自身のブックなら、タイプが名乗ったページ（workroomPages）の欠けた物を先に足す
const editWorkerBook = <R>(
  library: Library,
  workKey: WorkKey,
  title: string,
  ctx: ActionContext,
  edit: WorkerBookEdit<R>,
): { next: Library; book: string; result: R } | NotWritten | typeof CANNOT_WRITE =>
  withBackyardBook(
    library,
    TICKETS_HISTORY.id,
    workKey,
    title,
    ctx,
    workKey.subject !== WORKROOM.id
      ? edit
      : book => {
          const ensured = withWorkroomPages(book, ctx)
          return "declined" in ensured ? ensured : edit(ensured)
        },
  )
