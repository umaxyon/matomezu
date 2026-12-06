// 呼んだ AI の作業机（ホストのエンジンが読む。AI の read_folder と参加の文に出す）と、ワークルームのワーカーブックの実のブックを引く所（書庫の画面の作業机 workdesks.ts と同じ引き方）
import type { CoreCatalog } from "../../../core/core-catalog"
import { backyardBookOf } from "../../../core/entries"
import type { Folders } from "../../../core/folders"
import { systemFolderOf } from "../../../core/folders-tree"
import { idInText } from "../../../core/id-in-text"
import { type RecordReader, type RecordSource, readerOf } from "../../../core/record-source"
import { MY_WORKDESK, WORKROOMS } from "../library/system-folders"
import { aiWorkroomIdleIn, aiWorkroomIdleReadsOf, readWorkRecordText, workroomWorkIn, workTitleOf } from "./activity"
import { ADMIN_BOOK, ADMIN_BOOK_KEY } from "./admin-book"
import { ADMIN_MARK, adminWorkroomIn } from "./admin-mark"
import { aiJoinedHintsIn } from "./ai-joined-hint"
import { type FoundWorkerBook, foundWorkerBookOf, NO_WORKER_BOOK, workerBookOf, workerBookReadsOf } from "./worker-book"
import { WORKER_PAGE_ADD, WRITE_IN_WORKER_BOOK } from "./worker-page-add"
import { WORKROOM } from "./workroom"

// ワークルーム room のワーカーブックの名前 title と、在るワーカーブック found（まだ無ければ NO_WORKER_BOOK）と、
// ワーカーブックが作業のブックなら、在るワークルーム自身のブックの id own（ほかは undefined）。read は workerBookReadsOf の種類を読める読み口
export function workerBookIn(
  catalog: CoreCatalog,
  read: RecordReader,
  folders: Folders,
  room: string,
): { title: string; found: FoundWorkerBook | typeof NO_WORKER_BOOK; own: string | undefined } {
  const { workKey, title } = workerBookOf(catalog, read, room)
  const own =
    workKey.subject === WORKROOM.id ? NO_WORKER_BOOK : foundWorkerBookOf(folders, { subject: WORKROOM.id, id: room })
  return { title, found: foundWorkerBookOf(folders, workKey), own: own === NO_WORKER_BOOK ? undefined : own.book }
}

// 呼んだ AI のワークルーム room の作業机（ホストのエンジンが読む。AI の read_folder と参加の文に出す）:
// ワークルームのフォルダの id（無ければ undefined）、ワーカーブックの id（まだ無ければ undefined）とそのページの数、
// ワーカーブックが作業のブックなら、ワークルーム自身のブックの id own（作業中でないか、まだ無ければ undefined。作業机でワーカーブックの下に出す）、
// 管理者のワークルームなら、管理者のブックの id admin（ほかは undefined。作業机でワーカーブックの下に出す）、
// 作業中なら取り組んでいる作業のレコード work（空きか、作業を答える種類が無ければ undefined）、
// 参加の文に足す英語の文 forAi（作業中なら、頭にその作業の名前と読み方。空きのワークルームなら、aiWorkroomIdle の文も。アクションの aiJoinedHint の文も。
// ワークルーム自身のブックの事は、参加のときだけ組む joinedBriefingIn が続けて言う）
export interface MyWorkdesk {
  workrooms: string | undefined
  book: string | undefined
  pages: number
  own: string | undefined
  admin: string | undefined
  work: MyWork | undefined
  forAi: string
}

// 作業机が答える、取り組んでいる作業のレコード: 種類 kind（read_records の kind）と id と、AI に呼ぶ名前 title
interface MyWork {
  kind: string
  id: string
  title: string
}

// 常駐の読み口 source と書庫の表 folders から、ワークルーム room の MyWorkdesk
export function myWorkdeskIn(catalog: CoreCatalog, source: RecordSource, folders: Folders, room: string): MyWorkdesk {
  const read = readerOf(catalog, source, [
    ...workerBookReadsOf(catalog),
    ...aiWorkroomIdleReadsOf(catalog),
    ADMIN_MARK.id,
    WORKROOM.id,
  ])
  const admin = adminWorkroomIn(read) === room ? backyardBookOf({ folders }, ADMIN_BOOK.id, ADMIN_BOOK_KEY) : undefined
  const { found, own } = workerBookIn(catalog, read, folders, room)
  const workrooms = Object.values(folders).find(f => systemFolderOf(f) === WORKROOMS.id)?.id
  const book = found === NO_WORKER_BOOK ? undefined : found.book
  const pages = found === NO_WORKER_BOOK ? 0 : found.pages.length
  const work = workroomWorkIn(catalog, read, room)
  const working = work !== "unknown" && work.kind === "working" ? work.key : undefined
  const where =
    book === undefined
      ? `${working ? "The worker book of your current work" : "Your worker book"} has no pages yet: add one with ${WORKER_PAGE_ADD.id}.`
      : working
        ? `Your worker book (the book of your current work) is ${idInText(book)}, with ${pages} page${pages === 1 ? "" : "s"}: read it with read_book.`
        : // 作業が無い間は、ワーカーブックはワークルーム自身のブック（中身は joinedBriefingIn が続けて言う）
          `Your worker book (the book of your current work) is your workroom's own book ${idInText(book)}.`
  const myWork: MyWork | undefined = working && {
    kind: working.subject,
    id: working.id,
    title: workTitleOf(catalog, read, working),
  }
  const current = working && myWork ? `Your current work is ${myWork.title}. ${readWorkRecordText(working)} ` : ""
  const idleText = work !== "unknown" && work.kind === "idle" ? aiWorkroomIdleIn(catalog, read, room) : ""
  const idle = idleText ? ` ${idleText}` : ""
  const hintsText = aiJoinedHintsIn(catalog)
  const hints = hintsText ? ` ${hintsText}` : ""
  return {
    workrooms,
    book,
    pages,
    own,
    admin,
    work: myWork,
    forAi: `${current}${where}${idle} It changes when your current work changes, so do not keep the book's id: write down the ids of pages. read_folder with folder "${MY_WORKDESK}" shows it. ${WRITE_IN_WORKER_BOOK}${hints}`,
  }
}
