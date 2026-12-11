// チャートの編集のダイアログから呼ぶ、指すデータセットのコマンド（受け取るのは、開いているページのチャートの id item）。
// 開く: 指すデータセットのページを、このステージで開く（指していないか、読めなければ何もしない）。
// 新しく作る: データセットのフォルダに空のデータセットを作り、チャートがそれを指すようにして、作ったページを開く（チャートに書けなければ、作ったデータセットはゴミ箱へ入れる）。
// 選んだ物を指す: 書庫で選んだデータセット（chosen）をチャートが指すようにする（choosesPage を名乗り、base の library-page-choose が書庫で選ばせて呼ぶ）
import type { ActionId } from "../../../../plugin-api"
import { type CommandContext, findShape, NO_ITEM, NO_PAGE } from "../../../../plugin-api"
import {
  freePageTitleIn,
  hasOpenedPage,
  NO_SYSTEM_FOLDER,
  refusalMessage,
  systemFolderIn,
  whenAnswered,
} from "../../../base"
import { DATASET, DATASETS } from "../dataset"
import { kit } from "../kit"
import { CHART, type ChartProps } from "./chart"

const PAGE_CREATE = "@matomezu/base:page-create" satisfies ActionId
const ITEM_UPDATE = "@matomezu/paper:item-update" satisfies ActionId
const ENTRY_TRASH = "@matomezu/base:entry-trash" satisfies ActionId

type On = { page: string; item: string }

// 開いているページ page のチャート item の項目（開いていないか、チャートでなければ null）
function chartOf(ctx: CommandContext, { page, item }: On): ChartProps | null {
  if (!hasOpenedPage(ctx) || ctx.page.id !== page) return null
  const placed = findShape(ctx.page, item)
  return placed === NO_ITEM || placed.shape.item !== CHART.id ? null : (placed.shape.props as ChartProps)
}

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

// 新しく作るときに受け取る物: チャートの所と、作るデータセットの名前のもと name（画面の言語の「データセット」。重なれば番号を付ける）
type NewOn = On & { name: string }

export const CHART_DATASET_NEW = kit.defineCommand({
  id: "chart-dataset-new",
  title: "New dataset",
  performs: [PAGE_CREATE, ITEM_UPDATE, ENTRY_TRASH],
  permissionScope: "opened-page",
  run: (ctx, a, on: NewOn) => {
    const folder = systemFolderIn(ctx.folders, DATASETS.id)
    if (chartOf(ctx, on) === null || folder === NO_SYSTEM_FOLDER) return
    const title = freePageTitleIn(ctx, folder, on.name)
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
    typeof on.name === "string" &&
    on.name !== "" &&
    chartOf(ctx, on) !== null &&
    systemFolderIn(ctx.folders, DATASETS.id) !== NO_SYSTEM_FOLDER,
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
