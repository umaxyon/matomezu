// シーケンス図のその場の編集（名前と字）の、書いている字と、確定・取り消し: 書いている字はステージごとのプラグイン状態 SEQUENCE_DRAFT に置き（ビューの入力Formが書く）、
// 入力Formが名乗るキーの範囲 SEQUENCE_EDIT_KEY_SCOPE の Enter で確定し、Escape で取り消す（焦点が外れたときは base の useInPlaceInput の onBlur が確定のコマンドを行う）。
// 字の無い矢印も消さない。書き換えが紙に入らず断られたら、トーストで知らせる
import type { CommandContext } from "../../../plugin-api"
import { endInPlace, type InPlaceDraft, inPlaceText, NO_DRAFT, refusalMessage } from "../../base"
import { LIFELINE_UPDATE, STEP_UPDATE } from "./actions"
import { sequenceAt } from "./commands"
import { kit } from "./kit"
import { ADDED_EDIT, CAPTION_EDIT, selectedIn } from "./select"
import { captionOf, captionWrite } from "./texts"
import { EDIT_TOOL } from "./tools"

export const SEQUENCE_DRAFT = kit.definePluginStateOf<InPlaceDraft>()({ id: "in-place-draft", scope: "stage" })

export const SEQUENCE_EDIT_KEY_SCOPE = kit.defineKeyScope({
  id: "in-place",
  title: "Sequence diagram editing in place",
  commandsFrom: "stage",
})

// 編集の道具で、字を書いている間か
export const writingCaption = (ctx: Pick<CommandContext, "stage">) =>
  ctx.stage.tool === EDIT_TOOL.id && (ctx.stage.editing === CAPTION_EDIT || ctx.stage.editing === ADDED_EDIT)

type Actions = Parameters<typeof SEQUENCE_EDIT_COMMIT.run>[1]

function endEdit(ctx: CommandContext, a: Actions, commit: boolean): void {
  const open = sequenceAt(ctx)
  const selected = open && selectedIn(open.data, ctx.stage.selection)
  if (!open || !selected) return
  const draft = commit ? inPlaceText(ctx, SEQUENCE_DRAFT, selected.id) : NO_DRAFT
  endInPlace(ctx, a, SEQUENCE_DRAFT, ctx.stage.editing === ADDED_EDIT, () => {
    if (draft === NO_DRAFT || draft === captionOf(open.data, selected.id)) return
    const w = captionWrite(open.data, selected.id, draft)
    const done = a.perform(w.action, w.args, { page: open.page.id })
    if (!done.ok)
      a.showToast({
        kind: "warn",
        message: refusalMessage(ctx.catalog, done, kit.message("Does not fit on the paper")),
      })
  })
}

const editing = (ctx: CommandContext) => writingCaption(ctx) && sequenceAt(ctx) !== null

export const SEQUENCE_EDIT_COMMIT = kit.defineCommand({
  id: "edit-commit",
  performs: [STEP_UPDATE.id, LIFELINE_UPDATE.id],
  permissionScope: "opened-page",
  title: "OK",
  run: (ctx, a) => endEdit(ctx, a, true),
  when: editing,
})

export const SEQUENCE_EDIT_CANCEL = kit.defineCommand({
  id: "edit-cancel",
  title: "Cancel",
  run: (ctx, a) => endEdit(ctx, a, false),
  when: editing,
})

export const SEQUENCE_EDIT_KEYS = [
  kit.defineKey({
    id: "edit-commit-enter",
    key: "Enter",
    command: SEQUENCE_EDIT_COMMIT.id,
    scope: SEQUENCE_EDIT_KEY_SCOPE.id,
  }),
  kit.defineKey({
    id: "edit-cancel-escape",
    key: "Escape",
    command: SEQUENCE_EDIT_CANCEL.id,
    scope: SEQUENCE_EDIT_KEY_SCOPE.id,
  }),
]
