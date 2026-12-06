// スクラップのレコードのスクラップルックを開くコマンド（サムネイルを押したとき・書庫のツリーと書庫の検索の行を開いたときの、開く道 1 つ）:
// 呼んだ書庫のスクリーンと上下に並んだブックスクリーンのカレントのステージに置けるなら、そのステージの見え方を覚え、書庫を引っ込めて（上の行を窓いっぱいに広げる）そのステージに置く形で開く。
// 置けなければ、書庫のスクリーンに見るだけで開く
import { z } from "zod"
import { NO_STAGE } from "../../../core/stage"
import { screenOfStage, stageIn } from "../../../core/window"
import {
  calledScreenIdOf,
  storeActionsOf,
  updatePluginStateAtOf,
  windowDefsOf,
  windowNowOf,
} from "../../../store/commands/def"
import { kit } from "../kit"
import { placesHere } from "../toolbox/toolbox"
import { stageAboveLower } from "../window/lower-row"
import { SPLIT_ROWS, withWide } from "../window/split"
import { scrapFrameOfStage } from "./frame-of"
import { LOOK_OPEN_ID, REMOVE_ASK_ID, SCRAP_LOOK, SCRAP_LOOK_DIALOG, SCRAP_REMOVE_DIALOG } from "./look"
import { SCRAP_REMOVE } from "./scrap"

const lookArgs = z.strictObject({ record: z.string().min(1) })

export const SCRAP_LOOK_OPEN = kit.defineScreenCommand({
  id: LOOK_OPEN_ID,
  shownToVisitors: true,
  title: "Look at the scrap",
  run: (ctx, a, args: z.infer<typeof lookArgs>) => {
    const parsed = lookArgs.safeParse(args)
    if (!parsed.success) return
    const { record } = parsed.data
    const store = storeActionsOf(a)
    const here = calledScreenIdOf(ctx)
    const win = windowNowOf(a)()
    const stage = stageAboveLower(
      win.screens.map(sc => ({ id: sc.id, currentStage: sc.stages?.current ?? NO_STAGE })),
      win.arrangementValue,
      here,
    )
    const now = stageIn(win, stage)
    const upper = screenOfStage(win, stage)?.id
    if (!now || upper === undefined || scrapFrameOfStage(ctx.catalog, now) === null || !placesHere(windowDefsOf(a))) {
      store.openDialog(here, SCRAP_LOOK_DIALOG.id, { record, places: false })
      return
    }
    updatePluginStateAtOf(a)(stage, SCRAP_LOOK, () => ({
      record,
      library: here,
      back: { zoom: now.zoom, pan: now.pan },
    }))
    store.setScreenArrangement(SPLIT_ROWS.id, withWide(win.arrangementValue, upper))
    store.makeScreenCurrent(upper)
    store.openDialog(stage, SCRAP_LOOK_DIALOG.id, { record, places: true })
  },
  when: () => true,
  accepts: (_, args) => lookArgs.safeParse(args).success,
})

// スクラップのレコード record をスクラップトレイから消す確かめを、呼んだスクリーンに開く（書庫のツリー・書庫の検索の行の Delete。消せない人には出さない）
export const SCRAP_REMOVE_ASK = kit.defineScreenCommand({
  id: REMOVE_ASK_ID,
  title: "Remove a scrap",
  performs: [SCRAP_REMOVE.id],
  run: (ctx, a, args: z.infer<typeof lookArgs>) => {
    const parsed = lookArgs.safeParse(args)
    if (parsed.success)
      storeActionsOf(a).openDialog(calledScreenIdOf(ctx), SCRAP_REMOVE_DIALOG.id, { record: parsed.data.record })
  },
  when: () => true,
  accepts: (_, args) => lookArgs.safeParse(args).success,
})
