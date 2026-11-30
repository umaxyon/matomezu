// 箱のコマンドとキー: 選んだブロックを消す（ブロックの並びに焦点があるときの Delete・Backspace）
import type { CommandContext } from "../../../plugin-api"
import { hasOpenedPage } from "../../base"
import { BLOCK_REMOVE } from "./actions"
import { BOX_BLOCKS_SCOPE } from "./box"
import { kit } from "./kit"
import { selectedBlocks } from "./select"

const selected = (ctx: CommandContext) => (hasOpenedPage(ctx) ? selectedBlocks(ctx.page, ctx.stage.selection) : null)

export const BOX_DELETE_BLOCKS = kit.defineCommand({
  id: "box-delete-blocks",
  performs: [BLOCK_REMOVE.id],
  permissionScope: "opened-page",
  title: "Delete blocks",
  run: (ctx, a) => {
    const found = selected(ctx)
    if (!found || !hasOpenedPage(ctx)) return
    const done = a.perform(BLOCK_REMOVE.id, { box: found.box, blocks: [...found.blocks] }, { page: ctx.page.id })
    if (done.ok) a.select([found.box])
  },
  when: ctx => selected(ctx) !== null,
})

export const BOX_KEYS = [
  kit.defineKey({
    id: "box-delete-blocks-delete",
    key: "Delete",
    command: BOX_DELETE_BLOCKS.id,
    scope: BOX_BLOCKS_SCOPE,
  }),
  kit.defineKey({
    id: "box-delete-blocks-backspace",
    key: "Backspace",
    command: BOX_DELETE_BLOCKS.id,
    scope: BOX_BLOCKS_SCOPE,
  }),
]
