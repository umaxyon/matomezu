// ほかのマシンのブラウザから使う所: 設定の行（画面のアドレス・コードを出す・使っているブラウザ）、コードのダイアログ、使っているブラウザの一覧、
// ファイアウォールの行を、ほかのホストとつなぐが切でも出すこと
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { userSetting } from "../../../web/src/core/settings"
import { SETTINGS_SET, USER_NAME } from "../../../web/src/plugins/base/settings"
import { CONTROL_CENTER } from "../../../web/src/plugins/control-center"
import { LAN_SCREEN } from "../../../web/src/plugins/network"
import { minutesSeconds, screenUrl, shownCode } from "../../../web/src/plugins/network/entrance/LanEntrance"
import { worstFirewall } from "../../../web/src/plugins/network/entrance/NetworkCategory"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import type { BrowserListed, HostRequest, HostStatus } from "../../../web/src/store/host-state"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"

afterEach(cleanup)

const HOST_ID = "7f3a91c20b5ed4a8".padEnd(64, "0")

function openNetwork(browsers: BrowserListed[] = []) {
  const asked: HostRequest[] = []
  const revoked: string[] = []
  let codes = 0
  let list = browsers
  const store = createMatomezu({
    controlCenter: CONTROL_CENTER.id,
    books: [],
    lang: "ja",
    plugins: BUILTIN_UI,
    hostsHost: { ask: async r => void asked.push(r) },
    browsersHost: {
      code: async () => {
        codes++
        return { code: codes === 1 ? "482913" : "105377", expiry: new Date(Date.now() + 292_000).toISOString() }
      },
      list: async () => list,
      revoke: async id => {
        revoked.push(id)
        list = list.filter(b => b.id !== id)
        return true
      },
    },
  })
  store.actions.perform(SETTINGS_SET.id, { values: { [USER_NAME.id]: "alice" } })
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  const setStatus = (s: Partial<HostStatus>) =>
    act(() => store.setHostStatus({ hostId: HOST_ID, name: "desk", osHostName: "desk", open: false, ...s }))
  fireEvent.click(screen.getByRole("button", { name: "全体設定", hidden: true }))
  fireEvent.click(screen.getByRole("tab", { name: "ネットワーク" }))
  const value = (id: string) => userSetting(store.catalog.core, store.state.getState().settings, id)
  const panel = () => screen.getByRole("tabpanel", { name: "ネットワーク" })
  return { setStatus, value, panel, asked, revoked, codes: () => codes }
}

test("画面の URL は https で、IPv6 の番地は [] で囲む。コードは 3 桁ずつ空け、残りは分:秒", () => {
  expect(screenUrl("192.168.11.20", 43120)).toBe("https://192.168.11.20:43120")
  expect(screenUrl("fe80::1", 43120)).toBe("https://[fe80::1]:43120")
  expect(shownCode("482913")).toBe("482 913")
  expect(minutesSeconds(292_000)).toBe("4:52")
  expect(minutesSeconds(5_500)).toBe("0:05")
})

test("規則の様子は、入にした入口のうち一番悪い物", () => {
  expect(worstFirewall(["allowed", "absent"])).toBe("absent")
  expect(worstFirewall(["absent", "ineffective"])).toBe("ineffective")
  expect(worstFirewall([])).toBe("allowed")
})

test("入にして入口が開くと、画面のアドレス（番地ごとにコピー）・［コードを出す］・使っているブラウザの数と［一覧］を出す。切なら出さない。開けなければ理由の 1 行", async () => {
  const { panel, setStatus, value } = openNetwork([
    { id: "a", browser: "Chrome", os: "Windows", used: new Date().toISOString(), current: true },
    { id: "b", browser: "Safari", os: "Mac", from: "192.168.11.30", used: new Date().toISOString(), current: false },
  ])
  setStatus({})
  expect(within(panel()).queryByText("画面のアドレス")).toBeNull()
  fireEvent.click(within(panel()).getByRole("switch", { name: "ほかのマシンのブラウザから使う" }))
  expect(value(LAN_SCREEN.id)).toBe(true)
  await act(async () => setStatus({ screen: { open: true, port: 43120, addrs: ["192.168.11.20"] } }))
  expect(within(panel()).getByText("https://192.168.11.20:43120")).toBeTruthy()
  expect(within(panel()).getByRole("button", { name: "コードを出す" })).toBeTruthy()
  expect(within(panel()).getByText("2 つ")).toBeTruthy()
  expect(within(panel()).getByRole("button", { name: "一覧" })).toBeTruthy()
  setStatus({ screen: { open: false, port: 43120, failed: "port-in-use" } })
  expect(within(panel()).getByText("ポート 43120 がほかのプログラムに使われていて開けません")).toBeTruthy()
  setStatus({ screen: { open: false, failed: "listen" } })
  expect(within(panel()).getByText("ほかのマシンのブラウザを待つ入口を開けませんでした")).toBeTruthy()
})

test("ほかのホストとつなぐが切でも、入なら Windows のファイアウォールの行を出す。画面のポートが許可されていなければ「許可しない」の側に置き、押すと両方を許可する頼み", async () => {
  const { panel, setStatus, asked } = openNetwork()
  setStatus({ firewall: "allowed" })
  expect(within(panel()).queryByText("ファイアウォール設定")).toBeNull()
  fireEvent.click(within(panel()).getByRole("switch", { name: "ほかのマシンのブラウザから使う" }))
  setStatus({ firewall: "allowed", screen: { open: false, firewall: "absent" } })
  expect(within(panel()).getByText("ファイアウォール設定")).toBeTruthy()
  expect((within(panel()).getByRole("radio", { name: "matomezu を許可しない" }) as HTMLInputElement).checked).toBe(true)
  await act(async () => {
    fireEvent.click(within(panel()).getByRole("radio", { name: "matomezu を許可する" }))
  })
  expect(asked).toEqual([{ kind: "firewall", allow: true }])
})

test("コードのダイアログは、開くアドレス・手順・コードと残りを出す。コードは開くたびに出す", async () => {
  const { panel, setStatus, codes } = openNetwork()
  fireEvent.click(within(panel()).getByRole("switch", { name: "ほかのマシンのブラウザから使う" }))
  await act(async () => setStatus({ screen: { open: true, port: 43120, addrs: ["192.168.11.20"] } }))
  await act(async () => {
    fireEvent.click(within(panel()).getByRole("button", { name: "コードを出す" }))
  })
  const dialog = screen.getByRole("dialog", { name: "ほかのマシンで開く" })
  expect(within(dialog).getByText("https://192.168.11.20:43120")).toBeTruthy()
  expect(within(dialog).getByText("「安全でない」と出たら、詳細から進む")).toBeTruthy()
  expect(within(dialog).getByText(/^(482 913|105 377)$/)).toBeTruthy()
  expect(within(dialog).getByText(/^あと \d:\d\d で切れます$/)).toBeTruthy()
  expect(codes()).toBeGreaterThan(0)
})

test("使っているブラウザの一覧は、名前・開いた所（このマシン・番地）・最後に使った時刻と［取り消す］。取り消すと頼んで読み直す", async () => {
  const { panel, setStatus, revoked } = openNetwork([
    { id: "a", browser: "Chrome", os: "Windows", used: new Date().toISOString(), current: true },
    { id: "b", browser: "Safari", os: "Mac", from: "192.168.11.30", used: new Date().toISOString(), current: false },
    { id: "c", used: new Date().toISOString(), current: false },
  ])
  fireEvent.click(within(panel()).getByRole("switch", { name: "ほかのマシンのブラウザから使う" }))
  await act(async () => setStatus({ screen: { open: true, port: 43120, addrs: ["192.168.11.20"] } }))
  await act(async () => {
    fireEvent.click(within(panel()).getByRole("button", { name: "一覧" }))
  })
  const dialog = () => screen.getByRole("dialog", { name: "使っているブラウザ" })
  expect(within(dialog()).getByText("Chrome（Windows）")).toBeTruthy()
  expect(within(dialog()).getByText("このブラウザ")).toBeTruthy()
  expect(within(dialog()).getAllByText("このマシン")).toHaveLength(2)
  expect(within(dialog()).getByText("Safari（Mac）")).toBeTruthy()
  expect(within(dialog()).getByText("192.168.11.30")).toBeTruthy()
  expect(within(dialog()).getByText("不明なブラウザ")).toBeTruthy()
  await act(async () => {
    fireEvent.click(within(dialog()).getAllByRole("button", { name: "取り消す" })[1] as HTMLElement)
  })
  expect(revoked).toEqual(["b"])
  expect(within(dialog()).queryByText("Safari（Mac）")).toBeNull()
})

test("画面のポートが使われていれば［別のポートにする］を出し、確かめのダイアログで画面の入口の取り直しを頼む。Windows で使われているときも同じ", async () => {
  const { panel, setStatus, asked } = openNetwork()
  fireEvent.click(within(panel()).getByRole("switch", { name: "ほかのマシンのブラウザから使う" }))
  for (const screenStatus of [
    { open: false, port: 43120, failed: "port-in-use" as const },
    { open: true, port: 43120, addrs: [], wslProxy: "port-in-use" as const },
  ]) {
    setStatus({ screen: screenStatus })
    fireEvent.click(within(panel()).getByRole("button", { name: "別のポートにする" }))
    const dialog = screen.getByRole("dialog", { name: "別のポートにする" })
    expect(within(dialog).getByText("ポート 43120 がほかのプログラムに使われていて開けません")).toBeTruthy()
    expect(within(dialog).getByText(/ほかのマシンのブラウザで開いていた画面のアドレス/)).toBeTruthy()
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "別のポートにする" }))
    })
  }
  expect(asked.filter(r => r.kind === "repick-screen-port")).toEqual([
    { kind: "repick-screen-port" },
    { kind: "repick-screen-port" },
  ])
  expect(asked.some(r => r.kind === "repick-port")).toBe(false)
})
