// 認可ステップ release-notes-stay: リリースノートのページは、入っているブックから消せず、ほかへ動かせない（無くすと、そのブックを開いても行が出ない）。
// ブックごと消すのは止めない（バックヤードのブックは、持ち主のフォローステップが消す）
import { type PermissionDef, pagesOf } from "../../../plugin-api"
import { kit } from "./kit"
import { RELEASE_NOTES } from "./release-notes"

type Check = Parameters<NonNullable<PermissionDef["keeps"]>>[0]

const hasNotes = (book: Parameters<typeof pagesOf>[0]): boolean => pagesOf(book).some(p => p.type === RELEASE_NOTES.id)

export const RELEASE_NOTES_STAY = kit.definePermission({
  id: "release-notes-stay",
  title: "Release notes stay",
  aiDescription: "a release notes page cannot be removed or moved out of its book",
  denies: () => false,
  keeps: (c: Check) =>
    c.kind !== "folder" || c.before === undefined || c.after === undefined || !hasNotes(c.before) || hasNotes(c.after),
})
