// 鳥レンジ表示対象（鳥ツールで囲んだときに画面が見せていた物）を、書庫の物の id やページを作る先から引く。ダイアログとスクリーンの content が使う
import { NO_CONTENT, SHOWN_KINDS, type Shown, ShownSchema } from "../../../core/annotation"
import { placeOf } from "../../../core/entries"
import { fail } from "../../../core/errors"
import type { Folders } from "../../../core/folders"
import { NOTHING_OPENED, type Stage } from "../../../core/stage"
import type { NewPageDialogArgs } from "../../../store/dialogs"

// ダイアログ・スクリーンの content に渡す、読むだけの文脈: 書庫の表 folders と、開いたステージが開いている物 stage
// （ブック・ブックの外のページかバインダ。ステージを持たずに開いたか、何も開いていなければ NO_CONTENT）
export interface ShownContext {
  folders: Folders
  stage: Shown | typeof NO_CONTENT
}

// 書庫の物 id の鳥レンジ表示対象: ブック・バインダはその種類、ほかのフォルダ（書庫ホームなどのシステムフォルダも）は folder、
// 書庫に置かれたページは page（書庫に無ければ NO_CONTENT）
export function libraryShownOf(folders: Folders, id: string): Shown | typeof NO_CONTENT {
  const role = folders[id]?.folderRole
  if (role === "book") return { kind: SHOWN_KINDS.book, id }
  if (role === "binder") return { kind: SHOWN_KINDS.binder, id }
  if (role !== undefined) return { kind: SHOWN_KINDS.folder, id }
  const at = placeOf(folders, id)
  return at ? { kind: at.ref.kind, id } : NO_CONTENT
}

// ページ作成ダイアログの鳥レンジ表示対象: 作る先（バインダ・書庫のフォルダか、書かなければ開いたステージが開いている物）
export function newPageShownOf(args: NewPageDialogArgs, ctx: ShownContext): Shown | typeof NO_CONTENT {
  if (args.binder !== undefined) return { kind: SHOWN_KINDS.binder, id: args.binder }
  if (args.folder !== undefined) return libraryShownOf(ctx.folders, args.folder)
  return ctx.stage
}

// ステージ stage が開いている物の鳥レンジ表示対象（ステージが無いか、何も開いていなければ NO_CONTENT）
export const stageShownOf = (stage: Stage | undefined): Shown | typeof NO_CONTENT =>
  stage === undefined || stage.opened === NOTHING_OPENED
    ? NO_CONTENT
    : { kind: SHOWN_KINDS[stage.opened.outermost.kind], id: stage.opened.outermost.id }

// 定義（kind は dialog・screen・widget、id はその id）の content が返した鳥レンジ表示対象 content を確かめた物（item だけが page を持つ。合わなければプラグインの誤り）
export function checkedShown(kind: string, id: string, content: Shown | typeof NO_CONTENT): Shown | typeof NO_CONTENT {
  if (content === NO_CONTENT || ShownSchema.safeParse(content).success) return content
  return fail("E340", { kind, id, content: JSON.stringify(content) })
}
