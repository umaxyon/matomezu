// 呼んだ AI の作業机（ホストのエンジンが読む。AI の read_folder と参加の文に出す）と、ワークルームのワーカーブックの実のブックを引く所（書庫の画面の作業机 workdesks.ts と同じ引き方）
import type { CoreCatalog } from "../../../core/core-catalog"
import type { Folders } from "../../../core/folders"
import { systemFolderOf } from "../../../core/folders-tree"
import { type RecordReader, type RecordSource, readerOf } from "../../../core/record-source"
import { MY_WORKDESK, WORKROOMS } from "../library/system-folders"
import { aiWorkroomIdleIn, aiWorkroomIdleReadsOf, readWorkRecordText, workroomWorkIn, workTitleOf } from "./activity"
import { aiJoinedHintsIn } from "./ai-joined-hint"
import { type FoundWorkerBook, foundWorkerBookOf, NO_WORKER_BOOK, workerBookOf, workerBookReadsOf } from "./worker-book"
import { WORKER_PAGE_ADD, WRITE_IN_WORKER_BOOK } from "./worker-page-add"

// ワークルーム room のワーカーブックの名前 title と、在るワーカーブック found（まだ無ければ NO_WORKER_BOOK）。read は workerBookReadsOf の種類を読める読み口
export function workerBookIn(
  catalog: CoreCatalog,
  read: RecordReader,
  folders: Folders,
  room: string,
): { title: string; found: FoundWorkerBook | typeof NO_WORKER_BOOK } {
  const { workKey, title } = workerBookOf(catalog, read, room)
  return { title, found: foundWorkerBookOf(folders, workKey) }
}

// 呼んだ AI のワークルーム room の作業机（ホストのエンジンが読む。AI の read_folder と参加の文に出す）:
// ワークルームのフォルダの id（無ければ undefined）、ワーカーブックの id（まだ無ければ undefined）とそのページの数、
// 作業中なら取り組んでいる作業のレコード work（空きか、作業を答える種類が無ければ undefined）、
// 参加の文に足す英語の文 forAi（作業中なら、頭にその作業の名前と読み方。空きのワークルームなら、aiWorkroomIdle の文も。アクションの aiJoinedHint の文も）
export interface MyWorkdesk {
  workrooms: string | undefined
  book: string | undefined
  pages: number
  work: MyWork | undefined
  forAi: string
}

// 作業机が答える、取り組んでいる作業のレコード: 種類 kind（read_records の kind）と id と、AI に呼ぶ名前 title
export interface MyWork {
  kind: string
  id: string
  title: string
}

// 常駐の読み口 source と書庫の表 folders から、ワークルーム room の MyWorkdesk
export function myWorkdeskIn(catalog: CoreCatalog, source: RecordSource, folders: Folders, room: string): MyWorkdesk {
  const read = readerOf(catalog, source, [...workerBookReadsOf(catalog), ...aiWorkroomIdleReadsOf(catalog)])
  const { found } = workerBookIn(catalog, read, folders, room)
  const workrooms = Object.values(folders).find(f => systemFolderOf(f) === WORKROOMS.id)?.id
  const book = found === NO_WORKER_BOOK ? undefined : found.book
  const pages = found === NO_WORKER_BOOK ? 0 : found.pages.length
  const where =
    book === undefined
      ? `Your worker book has no pages yet: add one with ${WORKER_PAGE_ADD.id}.`
      : `Your worker book (the book of your current work) is ${book}, with ${pages} page${pages === 1 ? "" : "s"}: read it with read_book.`
  const work = workroomWorkIn(catalog, read, room)
  const working = work !== "unknown" && work.kind === "working" ? work.key : undefined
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
    work: myWork,
    forAi: `${current}${where}${idle} It changes when your current work changes, so do not keep the book's id: write down the ids of pages. read_folder with folder "${MY_WORKDESK}" shows it. ${WRITE_IN_WORKER_BOOK}${hints}`,
  }
}
