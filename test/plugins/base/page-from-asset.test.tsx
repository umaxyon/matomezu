// 置いた画像からページを作る口: 途中で投げられても、待ったままにせず NO_PAGE を返す（呼ぶ側が押せない状態を戻し、失敗を知らせられる）
import { afterEach, expect, test } from "bun:test"
import { cleanup, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { NO_PAGE } from "../../../web/src/core/stage"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import type { PageFromFileDef } from "../../../web/src/plugins/base/assets/page-from-file"
import { usePageFromAsset } from "../../../web/src/plugins/base/library/file-asset"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { SAMPLE_BOOKS } from "../../sample-books"

afterEach(cleanup)

const put = { ok: true as const, asset: "a".repeat(64), mime: "image/png", width: 2, height: 1 }

test("比べる途中・作る途中で投げられても NO_PAGE を返し、記録に残す", async () => {
  const logged: string[] = []
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    plugins: BUILTIN_UI,
    books: SAMPLE_BOOKS,
    log: text => void logged.push(text),
    assetsHost: { url: id => id, put: async () => put, pages: async () => ["p1"] },
  })
  const { type } = store.state.getState().pages.p1 as { type: string }
  const maker: PageFromFileDef = {
    type,
    into: "@matomezu/image:images",
    accepts: () => true,
    refusal: () => "x" as never,
    same: () => {
      throw new Error("same")
    },
    page: title => ({ title, orientation: "portrait", fields: {} }),
  }
  const { result } = renderHook(() => usePageFromAsset(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
        {children}
      </MatomezuProvider>
    ),
  })
  expect(await result.current(put, maker, maker.page("a", put, String))).toBe(NO_PAGE)
  expect(logged).toHaveLength(1)
})
