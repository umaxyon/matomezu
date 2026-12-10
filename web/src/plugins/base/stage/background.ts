// 背景編集モードのコマンド: 背景（ページの slide。背景を持つタイプだけ）か、バインダ背景（バインダ背景を持つタイプのバインダの 1 枚）を直すモードに入る・出る、
// 中身を隠す、背景の印刷の設定を変える、バインダ背景を敷くかの設定を変える。
// モードはステージが持つ（core/stage.ts の edits）。中身を隠しているかは base が持つステージのプラグイン状態（states.ts。モードを出ると戻る）

import { pageType } from "../../../core/core-catalog"
import { hasBinderBackground, slideIsBackground } from "../../../core/def/page-type"
import { binderBackgroundIdOf } from "../../../core/folders-tree"
import { editingBackground as isEditing } from "../../../core/stage"
import { type CommandActions, type CommandContext, NO_BOOK } from "../../../store/commands/def"
import { kit } from "../kit"
import { PAGE_UPDATE } from "../pages/page-update"
import { BACKGROUND_PRINT, type BackgroundPrint } from "../print-preview/settings"
import { hasOpenedPage } from "../utils/opened-page"
import { type BinderBackgroundLaid, binderBackgroundSettingOf } from "./binder-background"
import { CONTENT_HIDDEN } from "./states"

const editingBackground = (ctx: CommandContext): boolean => isEditing(ctx.stage)

// 開いているページが、背景を持つタイプのページか、バインダ背景を持つバインダの中のページか
const hasBackground = (ctx: CommandContext): boolean => {
  if (!hasOpenedPage(ctx)) return false
  const type = pageType(ctx.catalog, ctx.page.type)
  return (
    slideIsBackground(type) ||
    (hasBinderBackground(type) && binderBackgroundIdOf(ctx.folders, ctx.page.id) !== undefined)
  )
}

// バインダ背景を直している間か
const editingBinderBackground = (ctx: CommandContext): boolean => ctx.stage.edits === "binder-background"

// 背景編集モードに入ったとき、前に隠していた中身は見せる
const showContent = (a: CommandActions) => a.resetPluginState(CONTENT_HIDDEN)

// 背景編集モードに入る・出る（フッタのボタン。もう一度押すと出る）
export const BACKGROUND_TOGGLE = kit.defineCommand({
  id: "background-toggle",
  title: "Edit background",
  run: (ctx, a) => {
    if (editingBackground(ctx)) {
      a.endBackground()
      return
    }
    showContent(a)
    a.startBackground()
  },
  when: hasBackground,
  active: editingBackground,
})

// ページ page の背景を直す（ページの右クリックのメニュー。開いていないページなら、先にそのページを開く）
export const BACKGROUND_EDIT = kit.defineCommand({
  id: "background-edit",
  title: "Edit background",
  run: (ctx, a, { page }: { page: string }) => {
    if (!hasOpenedPage(ctx) || ctx.page.id !== page) a.openPage(page)
    showContent(a)
    a.startBackground()
  },
  when: ctx => !editingBackground(ctx) && hasBackground(ctx),
})

// 背景編集モードを出る（帯の「終了」。Escape は、何も置こうとしていなければ stage-cancel が同じことをする）
export const BACKGROUND_END = kit.defineCommand({
  id: "background-end",
  title: "End background editing",
  run: (_ctx, a) => a.endBackground(),
  when: editingBackground,
})

// 中身を隠す・見せる（押している間は、ページの普通のアイテムを描かない。データは変えない）
export const BACKGROUND_HIDE_CONTENT = kit.defineCommand({
  id: "background-hide-content",
  title: "Hide content",
  run: (_ctx, a) => a.updatePluginState(CONTENT_HIDDEN, now => !now),
  when: editingBackground,
  active: ctx => ctx.pluginState(CONTENT_HIDDEN),
})

// 開いているページの背景の印刷の設定を変える（フッタの「印刷対象」）
export const BACKGROUND_PRINT_SET = kit.defineCommand({
  id: "background-print-set",
  performs: [PAGE_UPDATE.id],
  permissionScope: "opened-page",
  title: "Print background",
  run: (ctx, a, { mode }: { mode: BackgroundPrint }) => {
    if (!hasOpenedPage(ctx)) return
    a.perform(PAGE_UPDATE.id, { settings: { [BACKGROUND_PRINT.id]: mode } }, { page: ctx.page.id })
  },
  // ブックの外のページには印刷が無いので、出さない。バインダ背景は、敷いたページと一緒に刷る（背景の印刷の設定は無い）
  when: ctx => ctx.stage.edits === "slide" && ctx.book !== NO_BOOK,
})

// 開いているページにバインダ背景を敷くかの設定を変える（バインダ背景を直している間の、フッタの「敷く・敷かない」）
export const BINDER_BACKGROUND_LAY_SET = kit.defineCommand({
  id: "binder-background-lay-set",
  performs: [PAGE_UPDATE.id],
  permissionScope: "opened-page",
  title: "Lay binder background",
  run: (ctx, a, { laid }: { laid: BinderBackgroundLaid }) => {
    if (!hasOpenedPage(ctx)) return
    const setting = binderBackgroundSettingOf(ctx.catalog, ctx.page)
    if (setting !== undefined) a.perform(PAGE_UPDATE.id, { settings: { [setting]: laid } }, { page: ctx.page.id })
  },
  when: editingBinderBackground,
})
