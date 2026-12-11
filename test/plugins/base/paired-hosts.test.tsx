// usePairedHosts: ペアリングしたホストの一覧（ペイロードの送り先に書く id とホストエイリアスと、相手のプラグインの様子）。常駐がまだ知らせていなければ空。
// useEnabledPlugins: このホストの有効のプラグインの id と版（相手の物と見比べる）。常駐がまだ知らせていなければ空
import { expect, test } from "bun:test"
import { act, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { useEnabledPlugins, usePairedHosts } from "../../../web/src/plugins/base/host/hooks"
import { NO_AVATAR } from "../../../web/src/plugins/base/settings"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { MatomezuProvider } from "../../../web/src/ui/store-context"

const setup = () => {
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      {children}
    </MatomezuProvider>
  )
  return { store, wrapper }
}

const REVERSI = [
  { id: "@matomezu/base", version: "1.4.0" },
  { id: "@umaxyon/reversi", version: "0.2.0" },
]

test("常駐が知らせたペアリングしたホストを、id とホストエイリアスと相手のプラグインの様子で返す（写しが無ければ unknown）", () => {
  const { store, wrapper } = setup()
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
          enabledPlugins: REVERSI,
          avatar: "c".repeat(64),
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
      avatar: "c".repeat(64),
      acceptsPluginMessages: true,
      enabledPlugins: REVERSI,
    },
    { hostId: "h2", alias: "mac", avatar: NO_AVATAR, acceptsPluginMessages: "unknown", enabledPlugins: "unknown" },
  ])
})

test("常駐が知らせた、このホストの有効のプラグインの id と版を返す", () => {
  const { store, wrapper } = setup()
  const enabled = renderHook(() => useEnabledPlugins(), { wrapper })
  expect(enabled.result.current).toEqual([])
  act(() =>
    store.setHostPlugins({ enabled: REVERSI, versions: { "@umaxyon/reversi": "0.2.0" }, names: {}, installed: [] }),
  )
  expect(enabled.result.current).toEqual(REVERSI)
})
