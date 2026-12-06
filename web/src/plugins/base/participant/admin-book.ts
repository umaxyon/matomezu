// 管理者のブック: バックヤード admin-book に 1 冊だけ在る、管理者の印を workKey にするブック。中は、タイプが backyardPages で名乗ったページだけ（管理者ノートなど）。
// 管理者の印に結ぶので、王冠を付け替えてもブックは動かない（書庫の画面と read_folder が、管理者のワークルームの作業机の下に映す）。
// 作るのは base のフォローステップ（印が書かれたとき、無ければ作る）。変えられるのは利用者と管理者のワークルームの AI で、名乗ったページのほかは置けない（認可ステップ admin-book）

import { isUser, workroomOfActor } from "../../../core/actor"
import { pagesOf } from "../../../core/book"
import type { FollowStepDef } from "../../../core/def/follow-step"
import type { PermissionInput } from "../../../core/def/permission"
import { translate } from "../../../core/i18n/i18n"
import { kit } from "../kit"
import { ADMIN_MARK, adminWorkroomIn } from "./admin-mark"
import { WORKROOM } from "./workroom"
import { isWorkroomPage, withBackyardPages } from "./workroom-pages"

export const ADMIN_BOOK = kit.defineBackyard({
  id: "admin-book",
  shownToVisitors: true,
})

// 管理者のブックの workKey（管理者の印は全体に 1 件で、id は admin）
export const ADMIN_BOOK_KEY = { subject: ADMIN_MARK.id, id: "admin" } as const

// 管理者の印が書かれたら（受け入れのアクションが書いたときも）、管理者のブックを、タイプが名乗ったページを入れて作る（在れば変えない。名乗ったタイプが無ければ作らない）
export const FOLLOW_ADMIN_BOOK: FollowStepDef<typeof ADMIN_MARK.id> = {
  watches: ADMIN_MARK.id,
  writes: [],
  backyards: [ADMIN_BOOK.id],
  follow: (change, ctx) => {
    const key = { subject: ADMIN_MARK.id, id: change.id }
    if (change.after === "removed") return { backyard: [{ backyard: ADMIN_BOOK.id, key, does: "purge" }] }
    const title = translate(ctx.catalog.messages, ctx.naming.lang, kit.message("Administrator"))
    const book = withBackyardPages({ id: ctx.newId(), title, lineup: [] }, ADMIN_BOOK.id, ctx)
    if ("declined" in book || book.lineup.length === 0) return {}
    return { backyard: [{ backyard: ADMIN_BOOK.id, key, does: "make", book }] }
  },
}

type Actor = Parameters<typeof isUser>[0]

const writer = (actor: Actor, input: PermissionInput): boolean =>
  isUser(actor) || workroomOfActor(actor) === adminWorkroomIn(input.read)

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
