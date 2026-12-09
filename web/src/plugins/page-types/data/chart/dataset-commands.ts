// チャートの編集のダイアログから呼ぶ、指すデータセットのコマンド（受け取るのは、開いているページのチャートの id item）。
// 開く: 指すデータセットのページを、このステージで開く（指していないか、読めなければ何もしない）。
// 新しく作る: データセットのフォルダに空のデータセットを作り、チャートがそれを指すようにして、作ったページを開く
import { type CommandContext, findShape, NO_ITEM } from "../../../../plugin-api"
import { hasOpenedPage, refusalMessage, systemFolderIdOf } from "../../../base"
import { DATASET, DATASETS } from "../dataset"
import { kit } from "../kit"
import { DATA, type DataProps } from "./data"

const PAGE_CREATE = "@matomezu/base:page-create"
const ITEM_UPDATE = "@matomezu/paper:item-update"

type On = { page: string; item: string }

// 開いているページ page のチャート item の項目（開いていないか、チャートでなければ null）
function chartOf(ctx: CommandContext, { page, item }: On): DataProps | null {
  if (!hasOpenedPage(ctx) || ctx.page.id !== page) return null
  const placed = findShape(ctx.page, item)
  return placed === NO_ITEM || placed.shape.item !== DATA.id ? null : (placed.shape.props as DataProps)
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

export const CHART_DATASET_NEW = kit.defineCommand({
  id: "chart-dataset-new",
  title: "New dataset",
  performs: [PAGE_CREATE, ITEM_UPDATE],
  permissionScope: "opened-page",
  run: (ctx, a, on: On) => {
    const folder = systemFolderIdOf(ctx.folders, DATASETS.id)
    if (chartOf(ctx, on) === null || folder === undefined) return
    const made = a.perform(PAGE_CREATE, { type: DATASET.id, folder })
    if (!made.ok) {
      a.showToast({ kind: "warn", message: refusalMessage(ctx.catalog, made, kit.message("New dataset")) })
      return
    }
    const page = (made.result as { page: string }).page
    const done = a.perform(ITEM_UPDATE, { item: on.item, props: { dataset: page } }, { page: on.page })
    if (!done.ok) {
      a.showToast({ kind: "warn", message: refusalMessage(ctx.catalog, done, kit.message("New dataset")) })
      return
    }
    a.openPageById(page)
  },
  when: () => true,
  accepts: (ctx, on: On) => chartOf(ctx, on) !== null && systemFolderIdOf(ctx.folders, DATASETS.id) !== undefined,
})

export const CHART_DATASET_COMMANDS = [CHART_DATASET_OPEN, CHART_DATASET_NEW]
