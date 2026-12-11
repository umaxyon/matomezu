// 管理者のブック: バックヤード admin-book に 1 冊だけ在る、管理者の印を workKey にするブック。中は、タイプが backyardPages で名乗ったページだけ（管理者ノートなど）。
// 管理者の印に結ぶので、王冠を付け替えてもブックは動かない（書庫の画面と read_folder が、管理者のワークルームの作業机の下に映す）。
// 作るのは base のフォローステップ（印が書かれたとき、無ければ作る）。変えられるのは利用者と管理者のワークルームの AI で、名乗ったページのほかは置けない（認可ステップ admin-book）

import { isUser } from "../../../core/actor"
import { pagesOf } from "../../../core/book"
import type { FollowStepDef, HostMessage } from "../../../core/def/follow-step"
import type { PermissionInput } from "../../../core/def/permission"
import { backyardBookOf } from "../../../core/entries"
import type { Folders } from "../../../core/folders"
import { translate } from "../../../core/i18n/i18n"
import { REMOVED } from "../../../core/records"
import { kit } from "../kit"
import { MY_WORKDESK } from "../library/system-folders"
import { ADMIN_MARK, ADMIN_MARK_ID, isAdminActorIn } from "./admin-mark"
import { WORKROOM } from "./workroom"
import { isWorkroomPage, withBackyardPages } from "./workroom-pages"

export const ADMIN_BOOK = kit.defineBackyard({
  id: "admin-book",
  shownToVisitors: true,
  aiJoinedAdmin: "whole",
})

// 管理者のブックの workKey（管理者の印は全体に 1 件で、id は admin）
const ADMIN_BOOK_KEY = { subject: ADMIN_MARK.id, id: ADMIN_MARK_ID } as const

// 管理者のブックがまだ無いこと
export const NO_ADMIN_BOOK = "no-admin-book"

// 書庫の表 folders の管理者のブックの id（まだ無ければ undefined）
export const adminBookIn = (folders: Folders): string | undefined =>
  backyardBookOf({ folders }, ADMIN_BOOK.id, ADMIN_BOOK_KEY)

// 管理者の印が書かれたら（受け入れのアクションが書いたときも）、管理者のブックを、タイプが名乗ったページを入れて作る（在れば変えない。名乗ったタイプが無ければ作らない）
export const FOLLOW_ADMIN_BOOK: FollowStepDef<typeof ADMIN_MARK.id> = {
  watches: ADMIN_MARK.id,
  writes: [],
  backyards: [ADMIN_BOOK.id],
  follow: (change, ctx) => {
    const key = ADMIN_BOOK_KEY
    if (change.after === REMOVED) return { backyard: [{ backyard: ADMIN_BOOK.id, key, does: "purge" }] }
    const title = translate(ctx.catalog.messages, ctx.naming.lang, kit.message("Administrator"))
    const book = withBackyardPages({ id: ctx.newId(), title, lineup: [] }, ADMIN_BOOK.id, ctx)
    if ("declined" in book || pagesOf(book).length === 0) return {}
    return { backyard: [{ backyard: ADMIN_BOOK.id, key, does: "make", book }] }
  },
}

// 利用者が王冠で管理者を付け替えたら（by user。受け入れで自動に付いたときは、参加の文が渡すので知らせない）、新しい管理者のワークルームに管理者に渡す物（常駐が参加の文の役の部分を続ける。briefing）を、
// 前の管理者のワークルームに管理者でなくなった事を知らせる（管理者を置かない none なら前だけ）
export const NOTIFY_ADMIN_CHANGE: FollowStepDef<typeof ADMIN_MARK.id> = {
  watches: ADMIN_MARK.id,
  writes: [],
  follow: change => {
    if (change.after === REMOVED || change.after.by !== "user") return {}
    const before = change.before === "none" ? "none" : change.before.workroom
    const after = change.after.workroom
    if (before === after) return {}
    const messages: HostMessage[] = []
    if (after !== "none")
      messages.push({
        workroom: after,
        text: `The user made your workroom the administrator. What is kept for whoever is the administrator follows (the administrator's book is also on your workdesk: read_folder with folder "${MY_WORKDESK}").`,
        briefing: "role",
      })
    if (before !== "none")
      messages.push({
        workroom: before,
        text: "The user made your workroom no longer the administrator: leave the administrator's work and its notes to the new administrator.",
      })
    return { hostMessages: messages }
  },
}

type Actor = Parameters<typeof isUser>[0]

const writer = (actor: Actor, input: PermissionInput): boolean => isUser(actor) || isAdminActorIn(actor, input.read)

const inAdminBook = (entry: { backyard: string } | undefined) => entry?.backyard === ADMIN_BOOK.id

// ブックの中のページ pages が、どれも、タイプが管理者のブックに名乗ったページか
function onlyNamedPages(pages: readonly Readonly<Record<string, unknown>>[], input: PermissionInput): boolean {
  const named = [...input.catalog.pageTypes.values()].flatMap(t =>
    (t.backyardPages ?? []).filter(p => p.backyard === ADMIN_BOOK.id).map(p => ({ type: t.id, fields: p.fields })),
  )
  return pages.every(page => named.some(n => isWorkroomPage(page, n.type, n.fields)))
}

export const ADMIN_BOOK_PERMISSION = kit.definePermission({
  id: "admin-book",
  title: "Administrator's book",
  aiDescription:
    "only the user and the administrator's workroom change the administrator's book, and it holds only the pages made for it (you can read it)",
  readsSubjects: () => [ADMIN_MARK.id, WORKROOM.id],
  followed: true,
  denies: (q, input) =>
    (q.kind === "page" || q.kind === "folder") &&
    q.action.target !== "annotations" &&
    inAdminBook(q.backyardEntry) &&
    !writer(q.actor, input),
  keeps: (c, input) => {
    if (c.kind !== "folder" && c.kind !== "page") return true
    if (c.action.target === "annotations") return true
    if (!(inAdminBook(c.backyardEntry.before) || inAdminBook(c.backyardEntry.after))) return true
    if (!writer(c.actor, input)) return false
    if (c.kind === "folder" && c.after !== undefined && inAdminBook(c.backyardEntry.after))
      return onlyNamedPages(pagesOf(c.after) as readonly Readonly<Record<string, unknown>>[], input)
    return true
  },
})
