// 作例を写して開く: スクリーンから呼ぶコマンド。作例を写し（example-copy）、できたページを、書庫から開くのと同じに開く（ブックスクリーンのステージに出し、書庫を離れる）。
// 常駐へ送ったなら、常駐が写したあとで開く。写せない作例（そのタイプのページを足せない）には出さない
import { inspect } from "../../../core/inspect"
import type { OpenTo } from "../../../store/actions"
import { kit } from "../kit"
import { openFromLibrary } from "../library/open-from"
import { PAGE_ADD } from "../pages/page-add"
import { whenAnswered } from "../utils/performed"
import { refusalMessage } from "../utils/refusal"
import { EXAMPLE_COPY } from "./example-copy"
import { examplesOf } from "./examples"

export const EXAMPLE_COPY_OPEN = kit.defineScreenCommand({
  id: "example-copy-open",
  title: "Copy to documents",
  performs: [EXAMPLE_COPY.id],
  // 押せるかは、写す作例で問う（認可ステップは、作例のタイプのページを作ってよいかを答える）
  performsWith: (_ctx, args: { example: string } | undefined) =>
    args === undefined ? [] : [{ action: EXAMPLE_COPY.id, args: { example: args.example } }],
  run: (ctx, a, { example }: { example: string }) =>
    whenAnswered(a.perform(EXAMPLE_COPY.id, { example }), done => {
      if (!done.ok)
        return a.showToast({
          kind: "warn",
          message: refusalMessage(ctx.catalog, done, kit.message("Could not copy the sample")),
        })
      const made = done.result
      const to: OpenTo = made.binder
        ? { to: "binder", binder: made.binder, page: made.page }
        : { to: "page", page: made.page }
      openFromLibrary(ctx, a, to)
    }),
  when: () => true,
  // 写せる作例だけ（在って、そのタイプのページを足せる）
  accepts: (ctx, args: { example: string } | undefined) => {
    const example = examplesOf(ctx.catalog).find(e => e.def.id === args?.example)
    return (
      example !== undefined &&
      inspect(ctx.catalog, { kind: "type", action: PAGE_ADD.id, type: example.type }).value === true
    )
  },
})
