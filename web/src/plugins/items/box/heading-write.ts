// 見出しの字をその場で書くコマンドとキー: 書いている字はステージごとのプラグイン状態 HEADING_DRAFT に置き（ビューの入力Formが書く）、
// 入力Formが名乗るキーの範囲 HEADING_WRITE_KEY_SCOPE の Escape で書いた字のまま終える（Enter は改行。焦点が外れたとき・ほかの物を押したときも、
// 書いた字のまま終える: base の useInPlaceInput とビュー）。書き始めは、見出しのダブルクリックと、見出しを 1 つだけ選んで焦点がある間の Enter
// （キーの範囲 HEADING_KEY_SCOPE）と、見出しを置いたとき（紙が "@matomezu/paper:in-place" の added の HEADING_PLACED_WRITE を始める。
// 書いた字は置いた操作と同じ画面の履歴の段に入る）。書き換えが断られたら、トーストで知らせる
import type { ActionId, CommandContext, ItemPage } from "../../../plugin-api"
import { findShape, NO_ITEM } from "../../../plugin-api"
import { endInPlace, hasOpenedPage, type InPlaceDraft, inPlaceText, NO_DRAFT, refusalMessage } from "../../base"
import { HEADING, HEADING_PLACED_WRITE, HEADING_WRITE } from "./heading"
import { kit } from "./kit"

const ITEM_UPDATE = "@matomezu/paper:item-update" satisfies ActionId

// 書いている字（どの見出しのものか）
export const HEADING_DRAFT = kit.definePluginStateOf<InPlaceDraft>()({ id: "heading-draft", scope: "stage" })

// 字の入力Formが名乗るキーの範囲
export const HEADING_WRITE_KEY_SCOPE = kit.defineKeyScope({
  id: "heading-write",
  title: "Heading writing",
  commandsFrom: "stage",
})

// 見出しの要素が名乗るキーの範囲（焦点がある間、Enter で字を書き始める）
export const HEADING_KEY_SCOPE = kit.defineKeyScope({ id: "heading", title: "Heading", commandsFrom: "stage" })

// ステージで見出しの字を書いている間か
export const headingWriting = (editing: string): boolean =>
  editing === HEADING_WRITE || editing === HEADING_PLACED_WRITE

// ページ page で、選んでいる 1 つが見出しなら、その id（そうでなければ null）
function selectedHeading(page: ItemPage, selection: readonly string[]): string | null {
  const [only] = selection
  if (selection.length !== 1 || only === undefined) return null
  const found = findShape(page, only)
  return found !== NO_ITEM && found.shape.item === HEADING.id ? only : null
}

const selectedIn = (ctx: CommandContext): string | null =>
  hasOpenedPage(ctx) ? selectedHeading(ctx.page, ctx.stage.selection) : null

// 選んでいる見出しの字を書き始める
export const HEADING_WRITE_START = kit.defineCommand({
  id: "heading-write-start",
  performs: [ITEM_UPDATE],
  permissionScope: "opened-page",
  title: "Write heading",
  run: (ctx, a) => {
    if (selectedIn(ctx) !== null) a.setEditing(HEADING_WRITE)
  },
  when: ctx => selectedIn(ctx) !== null,
})

const writing = (ctx: CommandContext) => headingWriting(ctx.stage.editing) && selectedIn(ctx) !== null

// 書いている字のまま書き終える
export const HEADING_WRITE_END = kit.defineCommand({
  id: "heading-write-end",
  performs: [ITEM_UPDATE],
  permissionScope: "opened-page",
  title: "OK",
  run: (ctx, a) => {
    const item = selectedIn(ctx)
    if (item === null || !hasOpenedPage(ctx)) return
    const draft = inPlaceText(ctx, HEADING_DRAFT, item)
    const page = ctx.page.id
    endInPlace(ctx, a, HEADING_DRAFT, ctx.stage.editing === HEADING_PLACED_WRITE, () => {
      if (draft === NO_DRAFT) return
      const done = a.perform(ITEM_UPDATE, { item, props: { text: draft } }, { page })
      if (!done.ok)
        a.showToast({
          kind: "warn",
          message: refusalMessage(ctx.catalog, done, kit.message("Does not fit on the paper")),
        })
    })
  },
  when: writing,
})

export const HEADING_KEYS = [
  kit.defineKey({
    id: "heading-write-start-enter",
    key: "Enter",
    command: HEADING_WRITE_START.id,
    scope: HEADING_KEY_SCOPE.id,
  }),
  kit.defineKey({
    id: "heading-write-end-escape",
    key: "Escape",
    command: HEADING_WRITE_END.id,
    scope: HEADING_WRITE_KEY_SCOPE.id,
  }),
]
