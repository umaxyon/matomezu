// 書庫のコピーと貼り付け: library-entry-copy は、ページ・バインダ・ブックを matomezuクリップ置き場（と OS のクリップボード）に写す（中身でなく、どの物かだけ）。
// 貼り付けは、そのとき在る物を entry-duplicate で写す先へ写す。右クリックした行か今いる行が、物を入れられる行（書庫ホーム・フォルダ・ブック・バインダ）ならその末尾へ、
// ページの行と、写す物を中へ入れられない行（ブックの行にブックなど）ならその行のすぐ後ろへ。右クリックのメニューの貼り付けは matomezuクリップ置き場の物を、キーは OS のクリップボードの物を貼る。
// バックヤードの中の物（ワーカーブックとその中の物）もコピーでき、ワーカーブックの中へも貼れる。断られたらトーストで知らせる

import { z } from "zod"
import { NO_CLIP_EVENT, OTHER_HOST, OTHER_VERSION } from "../../../core/clipboard"
import { canHold, isWithin, placeOf } from "../../../core/entries"
import { NO_NAME } from "../../../core/entry-titles"
import type { Folder } from "../../../core/folders"
import { inTrash, systemFolderOf } from "../../../core/folders-tree"
import type { CommandActions, ScreenCommandContext } from "../../../store/commands/def"
import { kit } from "../kit"
import { duplicateRefusal } from "../pages/commands"
import { placedOutsideTrash } from "./entries"
import { typeDuplicates } from "./entry-commands"
import { ENTRY_DUPLICATE } from "./entry-duplicate"
import { entryOf, findsNamed, type Named, openedIn, shownIn } from "./screen-reads"
import { libraryShownReadsOf } from "./shown-rows"
import { holdsNothing } from "./system-folders"
import { realOf } from "./workdesk-rows"

// matomezuクリップ置き場に置く物の種類と、その中身（コピーした物の id）
const CLIP_KIND = "library-entry"
const ENTRY_CLIP = z.strictObject({ entry: z.string().min(1) })
type EntryClip = z.infer<typeof ENTRY_CLIP>

// 受け取った行（無ければ今いる行）の実の id。作業机の下に映したワーカーブックとその中の物は、実の物の id
function realRowOf(ctx: ScreenCommandContext, named?: Named): string | undefined {
  const entry = named && "folder" in named ? undefined : entryOf(ctx, named)
  return entry === undefined ? undefined : realOf(shownIn(ctx).desks, ctx.folders, entry)
}

// コピーする物: ゴミ箱の外に在るページ・バインダ・ブック（フォルダは写さない）。ページ・バインダは、そのタイプが複製を名乗るとき（複製と同じ）
function copiedOf(ctx: ScreenCommandContext, named?: Named): string | undefined {
  const real = realRowOf(ctx, named)
  if (real === undefined) return undefined
  const kind = placedOutsideTrash(ctx.folders, real)?.ref.kind
  return (kind === "page" || kind === "binder" || kind === "book") && typeDuplicates(ctx, real) ? real : undefined
}

// 写しを入れられるフォルダか: 書庫ホーム・フォルダ・ブック・バインダで、ゴミ箱の中でなく、物を置かせないシステムフォルダでない物
// （バックヤードの中のブック・バインダも入れられる。バックヤードそのものには入れない）
function takesPaste(ctx: ScreenCommandContext, id: string): boolean {
  const f = ctx.folders[id]
  if (!f || inTrash(ctx.folders, id)) return false
  if (f.folderRole === "book" || f.folderRole === "binder") return true
  return (f.folderRole === "home" || f.folderRole === "folder") && !holdsNothing(ctx.catalog, systemFolderOf(f))
}

// 貼り付ける先: 何も無い所のメニューならそのフォルダの末尾。物を入れられる行なら、その末尾。
// ほかの行と、写す物 clip を中へ入れられない行（ブックの行にブック、バインダの行にバインダ、写す物そのものかその中の行）なら、その行のすぐ後ろ。
// 行を受け取らず、今いる行も無ければ、開いているフォルダの末尾。写しを入れられない所なら undefined
function pastedInto(
  ctx: ScreenCommandContext,
  named: Named | undefined,
  clip?: EntryClip,
): { into: string; index?: number } | undefined {
  const into = (id: string) => (takesPaste(ctx, id) ? { into: id } : undefined)
  if (named && "folder" in named) return into(realOf(shownIn(ctx).desks, ctx.folders, named.folder))
  const real = realRowOf(ctx, named)
  if (real === undefined) return into(openedIn(ctx))
  const row = ctx.folders[real]
  if (row && holdsClip(ctx, row, real, clip)) return into(real)
  const place = placeOf(ctx.folders, real)
  if (!place || !takesPaste(ctx, place.holder.id)) return undefined
  return { into: place.holder.id, index: place.holder.lineup.findIndex(r => r.id === real) + 1 }
}

// フォルダの行 row（id は id）の中へ、写す物 clip を入れられるか（写す物が分からなければ、入れる）
function holdsClip(ctx: ScreenCommandContext, row: Folder, id: string, clip: EntryClip | undefined): boolean {
  if (clip === undefined) return true
  const kind = placeOf(ctx.folders, clip.entry)?.ref.kind
  if (kind === undefined) return true
  return canHold(row, kind) && !isWithin(ctx.folders, id, clip.entry)
}

// 写し clip を、受け取った行か今いる行に貼り付ける
function paste(ctx: ScreenCommandContext, a: CommandActions, clip: EntryClip, named?: Named): void {
  const to = pastedInto(ctx, named, clip)
  if (to === undefined) return
  const done = a.perform(ENTRY_DUPLICATE.id, { entry: clip.entry, ...to })
  if (!done.ok) a.showToast({ kind: "warn", message: duplicateRefusal(ctx.catalog, done) })
}

// matomezuクリップ置き場の、書庫のコピーの写し（無いか形が違えば undefined）
function windowClipOf(ctx: ScreenCommandContext): EntryClip | undefined {
  const parsed = ENTRY_CLIP.safeParse(ctx.windowClip(CLIP_KIND))
  return parsed.success ? parsed.data : undefined
}

// コピー: ページ・バインダ・ブックを、matomezuクリップ置き場と OS のクリップボード（名前を文字として）に写す
export const LIBRARY_ENTRY_COPY = kit.defineScreenCommand({
  id: "library-entry-copy",
  readsSubjects: libraryShownReadsOf,
  title: "Copy",
  clipboard: "copy",
  run: (ctx, a, named: Named | undefined) => {
    const entry = copiedOf(ctx, named)
    if (entry === undefined) return
    const row = ctx.folders[entry]
    const title = row ? ((row as { title?: string }).title ?? "") : ctx.pageTitle(entry)
    a.clipboard.write(CLIP_KIND, { entry } satisfies EntryClip, title === NO_NAME ? "" : title)
  },
  when: () => true,
  accepts: findsNamed(copiedOf),
})

// 貼り付け（右クリックのメニュー）: matomezuクリップ置き場の物を、右クリックした行に貼り付ける
export const LIBRARY_ENTRY_PASTE = kit.defineScreenCommand({
  id: "library-entry-paste",
  readsSubjects: libraryShownReadsOf,
  title: "Paste",
  keyLabelFrom: kit.name("library-entry-paste-clipboard"),
  performs: [ENTRY_DUPLICATE.id],
  run: (ctx, a, named: Named | undefined) => {
    const clip = windowClipOf(ctx)
    if (clip) paste(ctx, a, clip, named)
  },
  performsWith: (ctx, named) => {
    const clip = windowClipOf(ctx)
    const to = pastedInto(ctx, named, clip)
    return clip && to ? [{ action: ENTRY_DUPLICATE.id, args: { entry: clip.entry, ...to } }] : []
  },
  when: () => true,
  enabled: ctx => windowClipOf(ctx) !== undefined,
  accepts: findsNamed(pastedInto),
})

// 貼り付け（キー）: OS のクリップボードの書庫のコピーを、今いる行に貼り付ける（確かめて matomezuクリップ置き場にも置く）。
// ほかの常駐の写し・プラグインの版が違う写しはトーストで断る。クリップボードのイベントの外なら、matomezuクリップ置き場の物を貼る
export const LIBRARY_ENTRY_PASTE_CLIPBOARD = kit.defineScreenCommand({
  id: "library-entry-paste-clipboard",
  readsSubjects: libraryShownReadsOf,
  title: "Paste",
  clipboard: "paste",
  performs: [ENTRY_DUPLICATE.id],
  run: (ctx, a, named: Named | undefined) => {
    const data = a.clipboard.read(CLIP_KIND)
    if (data === OTHER_HOST)
      return a.showToast({ kind: "warn", message: kit.message("It was copied in another matomezu") })
    if (data === OTHER_VERSION)
      return a.showToast({
        kind: "warn",
        message: kit.message("The plugins were updated, so this copy cannot be pasted"),
      })
    if (data === NO_CLIP_EVENT) {
      const kept = windowClipOf(ctx)
      if (kept) paste(ctx, a, kept, named)
      return
    }
    const parsed = ENTRY_CLIP.safeParse(data)
    if (!parsed.success) return
    a.clipboard.keep(CLIP_KIND, parsed.data)
    paste(ctx, a, parsed.data, named)
  },
  performsWith: () => "unknown",
  when: () => true,
})
