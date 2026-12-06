// 作例を写して開く: スクリーンから呼ぶコマンド。作例を写し（example-copy）、できたページを、書庫から開くのと同じに開く（ブックスクリーンのステージに出し、書庫を離れる）
import type { OpenTo } from "../../../store/actions"
import { kit } from "../kit"
import { openFromLibrary } from "../library/open-from"
import { refusalMessage } from "../utils/refusal"
import { EXAMPLE_COPY } from "./example-copy"

export const EXAMPLE_COPY_OPEN = kit.defineScreenCommand({
  id: "example-copy-open",
  title: "Copy to documents",
  performs: [EXAMPLE_COPY.id],
  run: (ctx, a, { example }: { example: string }) => {
    const done = a.perform(EXAMPLE_COPY.id, { example })
    if (!done.ok)
      return a.showToast({
        kind: "warn",
        message: refusalMessage(ctx.catalog, done, kit.message("Could not copy the sample")),
      })
    const made = done.result as { page: string; binder?: string }
    const to: OpenTo = made.binder
      ? { to: "binder", binder: made.binder, page: made.page }
      : { to: "page", page: made.page }
    openFromLibrary(ctx, a, to)
  },
  when: () => true,
})
