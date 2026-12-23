// 星の段階評価のコマンドとキー: 項目を変える（星を押す・星の数のつまみ・バー。どれも紙の item-update）と、字（キャプション）のその場の編集。
// 書いている字はステージごとのプラグイン状態 RATING_DRAFT に置き（ビューの入力Formが書く）、入力Formが名乗るキーの範囲 RATING_WRITE_KEY_SCOPE の
// Enter で確定し、Escape で取り消す（焦点が外れたときは base の useInPlaceInput が確定のコマンドを行う）。
// 書き始めは、字のダブルクリックと、星の段階評価を 1 つだけ選んで焦点がある間の Enter（キーの範囲 RATING_KEY_SCOPE）。書き換えが断られたら、トーストで知らせる
import type { ActionId, CommandContext, ItemPage } from "../../../plugin-api"
import { findShape, NO_ITEM } from "../../../plugin-api"
import { endInPlace, hasOpenedPage, type InPlaceDraft, inPlaceText, NO_DRAFT, refusalMessage } from "../../base"
import { kit } from "./kit"
import { RATING, type RatingProps } from "./rating"

// 星の段階評価の項目の変え方（書く項目だけ。色の null は消してテーマの色に戻す）
export type RatingChange = Partial<Omit<RatingProps, "color">> & { color?: string | null }

const ITEM_UPDATE = "@matomezu/paper:item-update" satisfies ActionId

// 書いている字（どの星の段階評価のものか）
export const RATING_DRAFT = kit.definePluginStateOf<InPlaceDraft>()({ id: "in-place-draft", scope: "stage" })

// 字の入力Formが名乗るキーの範囲
export const RATING_WRITE_KEY_SCOPE = kit.defineKeyScope({
  id: "in-place",
  title: "Star rating caption writing",
  commandsFrom: "stage",
})

// 星の段階評価の要素が名乗るキーの範囲（焦点がある間、Enter で字を書き始める）
export const RATING_KEY_SCOPE = kit.defineKeyScope({
  id: "rating",
  title: "Star rating",
  commandsFrom: "stage",
})

// 字を書いている間の、その場の編集の名前
export const CAPTION_WRITE = kit.name("caption-write")

// ページ page で、選んでいる 1 つが星の段階評価なら、その id（そうでなければ null）
function selectedRating(page: ItemPage, selection: readonly string[]): string | null {
  const [only] = selection
  if (selection.length !== 1 || only === undefined) return null
  const found = findShape(page, only)
  return found !== NO_ITEM && found.shape.item === RATING.id ? only : null
}

// 書き換えが断られたときのトースト
const fitRefusal = (catalog: CommandContext["catalog"], done: Parameters<typeof refusalMessage>[1]) =>
  ({ kind: "warn", message: refusalMessage(catalog, done, kit.message("Does not fit on the paper")) }) as const
const selectedIn = (ctx: CommandContext): string | null =>
  hasOpenedPage(ctx) ? selectedRating(ctx.page, ctx.stage.selection) : null

// 星の段階評価 item の項目を props に変える（星を押す・星の数のつまみ・バー）。断られたら、トーストで知らせる
export const RATING_SET = kit.defineCommand({
  id: "rating-set",
  performs: [ITEM_UPDATE],
  permissionScope: "opened-page",
  title: "Star rating",
  run: (ctx, a, { item, props }: { item: string; props: RatingChange }) => {
    if (!hasOpenedPage(ctx)) return
    const done = a.perform(ITEM_UPDATE, { item, props: { ...props } }, { page: ctx.page.id })
    if (!done.ok) a.showToast(fitRefusal(ctx.catalog, done))
  },
  when: hasOpenedPage,
})

// 選んでいる星の段階評価の字を書き始める
export const RATING_WRITE_START = kit.defineCommand({
  id: "rating-write-start",
  performs: [ITEM_UPDATE],
  permissionScope: "opened-page",
  title: "Write caption",
  run: (ctx, a) => {
    if (selectedIn(ctx) !== null) a.setEditing(CAPTION_WRITE)
  },
  when: ctx => selectedIn(ctx) !== null,
})

type Actions = Parameters<typeof RATING_WRITE_COMMIT.run>[1]

// 書いている字を、commit なら書き、そうでなければ捨てて、その場の編集をやめる
function endWrite(ctx: CommandContext, a: Actions, commit: boolean): void {
  const item = selectedIn(ctx)
  if (item === null || !hasOpenedPage(ctx)) return
  const draft = commit ? inPlaceText(ctx, RATING_DRAFT, item) : NO_DRAFT
  const page = ctx.page.id
  endInPlace(ctx, a, RATING_DRAFT, false, () => {
    if (draft === NO_DRAFT) return
    const done = a.perform(ITEM_UPDATE, { item, props: { caption: draft } }, { page })
    if (!done.ok) a.showToast(fitRefusal(ctx.catalog, done))
  })
}

const writing = (ctx: CommandContext) => ctx.stage.editing === CAPTION_WRITE && selectedIn(ctx) !== null

// 書いている字を書く
export const RATING_WRITE_COMMIT = kit.defineCommand({
  id: "rating-write-commit",
  performs: [ITEM_UPDATE],
  permissionScope: "opened-page",
  title: "OK",
  run: (ctx, a) => endWrite(ctx, a, true),
  when: writing,
})

// 書いている字を捨てる
export const RATING_WRITE_CANCEL = kit.defineCommand({
  id: "rating-write-cancel",
  performs: [],
  permissionScope: "opened-page",
  title: "Cancel",
  run: (ctx, a) => endWrite(ctx, a, false),
  when: writing,
})

export const RATING_KEYS = [
  kit.defineKey({
    id: "rating-write-start-enter",
    key: "Enter",
    command: RATING_WRITE_START.id,
    scope: RATING_KEY_SCOPE.id,
  }),
  kit.defineKey({
    id: "rating-write-commit-enter",
    key: "Enter",
    command: RATING_WRITE_COMMIT.id,
    scope: RATING_WRITE_KEY_SCOPE.id,
  }),
  kit.defineKey({
    id: "rating-write-cancel-escape",
    key: "Escape",
    command: RATING_WRITE_CANCEL.id,
    scope: RATING_WRITE_KEY_SCOPE.id,
  }),
]
