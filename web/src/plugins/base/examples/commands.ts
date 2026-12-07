// 作例を写して開く: スクリーンから呼ぶコマンド。作例を写し（example-copy）、できたページを、書庫から開くのと同じに開く（ブックスクリーンのステージに出し、書庫を離れる）。
// 常駐へ送ったなら、常駐が写したあとで開く。写せない作例（そのタイプのページを足せない）には出さない
import type { OpenTo } from "../../../store/actions"
import { kit } from "../kit"
import { openFromLibrary } from "../library/open-from"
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
  // 在る作例だけ（page-add を外したタイプは作例を名乗れない。E151）
  accepts: (ctx, args: { example: string } | undefined) =>
    examplesOf(ctx.catalog).some(e => e.def.id === args?.example),
})
