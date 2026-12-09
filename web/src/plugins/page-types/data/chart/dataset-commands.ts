// チャートの編集のダイアログから呼ぶ、指すデータセットのコマンド（受け取るのは、開いているページのチャートの id item）。
// 開く: 指すデータセットのページを、このステージで開く（指していないか、読めなければ何もしない）。
// 新しく作る: データセットのフォルダに空のデータセットを作り、チャートがそれを指すようにして、作ったページを開く（チャートに書けなければ、作ったデータセットはゴミ箱へ入れる）。
// 選んだ物を指す: 書庫で選んだデータセット（chosen）をチャートが指すようにする（choosesPage を名乗り、base の library-page-choose が書庫で選ばせて呼ぶ）
import { type CommandContext, findShape, freeTitle, NO_ITEM, NO_NAME, NO_PAGE } from "../../../../plugin-api"
import { hasOpenedPage, refusalMessage, whenAnswered } from "../../../base"
import { DATASET, DATASETS } from "../dataset"
import { kit } from "../kit"
import { DATA, type DataProps } from "./data"

const PAGE_CREATE = "@matomezu/base:page-create"
const ITEM_UPDATE = "@matomezu/paper:item-update"
const ENTRY_TRASH = "@matomezu/base:entry-trash"

type On = { page: string; item: string }

// 開いているページ page のチャート item の項目（開いていないか、チャートでなければ null）
function chartOf(ctx: CommandContext, { page, item }: On): DataProps | null {
  if (!hasOpenedPage(ctx) || ctx.page.id !== page) return null
  const placed = findShape(ctx.page, item)
  return placed === NO_ITEM || placed.shape.item !== DATA.id ? null : (placed.shape.props as DataProps)
}

// 書庫のデータセットのフォルダの id（無ければ undefined）
const datasetsFolderIn = (ctx: CommandContext): string | undefined =>
  Object.values(ctx.folders).find(f => f.folderRole === "folder" && f.systemFolder === DATASETS.id)?.id

export const CHART_DATASET_OPEN = kit.defineCommand({
  id: "chart-dataset-open",
  title: "Open dataset",
  run: (ctx, a, on: On) => {
    const dataset = chartOf(ctx, on)?.dataset
    if (dataset !== undefined) a.openPageById(dataset)
  },
  when: () => true,
  accepts: (ctx, on: On) => chartOf(ctx, on)?.dataset !== undefined,
})

// データセットのフォルダ folder の直下のページで、名前 name と重ならない名前（重なれば「名前 2」から。常駐の移しと同じ番号の付け方）
function freeNameIn(ctx: CommandContext, folder: string, name: string): string {
  const taken = (ctx.folders[folder]?.lineup ?? []).flatMap(r => {
    const title = r.kind === "page" ? ctx.pageTitle(r.id) : NO_NAME
    return title === NO_NAME ? [] : [title]
  })
  return freeTitle(name, taken)
}

// 新しく作るときに受け取る物: チャートの所と、作るデータセットの名前のもと name（画面の言語の「データセット」。重なれば番号を付ける）
type NewOn = On & { name: string }

export const CHART_DATASET_NEW = kit.defineCommand({
  id: "chart-dataset-new",
  title: "New dataset",
  performs: [PAGE_CREATE, ITEM_UPDATE, ENTRY_TRASH],
  permissionScope: "opened-page",
  run: (ctx, a, on: NewOn) => {
    const folder = datasetsFolderIn(ctx)
    if (chartOf(ctx, on) === null || folder === undefined) return
    const title = freeNameIn(ctx, folder, on.name)
    // 書庫のフォルダに作るアクションは常駐へ送ることがあるので、作ったページの id は答えが決まってから使う
    const made = a.perform(PAGE_CREATE, { type: DATASET.id, folder, title })
    whenAnswered(made, done => {
      if (!done.ok) {
        a.showToast({ kind: "warn", message: refusalMessage(ctx.catalog, done, kit.message("New dataset")) })
        return
      }
      const page = done.result.page
      const set = a.perform(ITEM_UPDATE, { item: on.item, props: { dataset: page } }, { page: on.page })
      if (!set.ok) {
        // チャートに書けなければ、どこからも指されない空のデータセットを残さない（ゴミ箱へ入れる）
        a.perform(ENTRY_TRASH, { entry: page })
        a.showToast({ kind: "warn", message: refusalMessage(ctx.catalog, set, kit.message("New dataset")) })
        return
      }
      a.openPageById(page)
    })
  },
  when: () => true,
  accepts: (ctx, on: NewOn) =>
    typeof on.name === "string" && on.name !== "" && chartOf(ctx, on) !== null && datasetsFolderIn(ctx) !== undefined,
})

// 選んだ物を指すときに受け取る物: チャートの所と、書庫で選んだページの id chosen
type SetOn = On & { chosen: string }

// 選んだページ chosen がデータセットか（読めないページは違うと見る）
const isDataset = (ctx: CommandContext, chosen: unknown): chosen is string => {
  if (typeof chosen !== "string") return false
  const meta = ctx.pageMeta(chosen)
  return meta !== NO_PAGE && meta.type === DATASET.id
}

export const CHART_DATASET_SET = kit.defineCommand({
  id: "chart-dataset-set",
  title: "Point to dataset",
  performs: [ITEM_UPDATE],
  permissionScope: "opened-page",
  choosesPage: { pageType: DATASET.id, systemFolder: DATASETS.id },
  run: (ctx, a, on: SetOn) => {
    if (chartOf(ctx, on) === null || !isDataset(ctx, on.chosen)) return
    const done = a.perform(ITEM_UPDATE, { item: on.item, props: { dataset: on.chosen } }, { page: on.page })
    if (!done.ok)
      a.showToast({
        kind: "warn",
        message: refusalMessage(ctx.catalog, done, kit.message("Point to dataset")),
      })
  },
  when: () => true,
  accepts: (ctx, on: SetOn) => chartOf(ctx, on) !== null && isDataset(ctx, on.chosen),
})

export const CHART_DATASET_COMMANDS = [CHART_DATASET_OPEN, CHART_DATASET_NEW, CHART_DATASET_SET]
