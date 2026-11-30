// usePairedHosts: ペアリングしたホストの一覧（ペイロードの送り先に書く id とホストエイリアスと、相手のプラグインの様子）。常駐がまだ知らせていなければ空
import { expect, test } from "bun:test"
import { act, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { usePairedHosts } from "../../../web/src/plugins/base/host/ui"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"

test("常駐が知らせたペアリングしたホストを、id とホストエイリアスと相手のプラグインの様子で返す（写しが無ければ unknown）", () => {
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      {children}
    </MatomezuProvider>
  )
  const hosts = renderHook(() => usePairedHosts(), { wrapper })
  expect(hosts.result.current).toEqual([])
  act(() =>
    store.setHostPeers({
      paired: [
        {
          hostId: "h1",
          label: "win-lan",
          userLabel: "win-lan",
          state: "connected",
          acceptsPluginMessages: true,
          enabledPlugins: ["@matomezu/base", "@umaxyon/reversi"],
        },
        { hostId: "h2", label: "mac", userLabel: "mac", state: "unreachable" },
      ],
      found: [],
      requests: [],
    }),
  )
  expect(hosts.result.current).toEqual([
    {
      hostId: "h1",
      alias: "win-lan",
      acceptsPluginMessages: true,
      enabledPlugins: ["@matomezu/base", "@umaxyon/reversi"],
    },
    { hostId: "h2", alias: "mac", acceptsPluginMessages: "unknown", enabledPlugins: "unknown" },
  ])
})
