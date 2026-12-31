// コントロールセンターの「ほかのホスト」の節・詳しい所、ホストをつなぐのダイアログ（頼む側）、届いた頼みのしおりとダイアログ（受ける側）。
// 常駐どうしの移り変わり（受け入れ・断り・やめる・解く・not-paired）は Go のテストが確かめる。ここは窓の見え方だけ
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { SETTINGS_SET, USER_NAME } from "../../../web/src/plugins/base/settings"
import { CONTROL_CENTER } from "../../../web/src/plugins/control-center"
import { PAIRED_HOST, PAIRING_REQUEST } from "../../../web/src/plugins/network"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import type { HostPairing, HostRequest, PeerLive } from "../../../web/src/store/host-state"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"

afterEach(cleanup)

const B = "b".repeat(64)

function open() {
  const asked: HostRequest[] = []
  const store = createMatomezu({
    controlCenter: CONTROL_CENTER.id,
    books: [],
    lang: "ja",
    plugins: BUILTIN_UI,
    hostsHost: {
      ask: async r => {
        asked.push(r)
      },
    },
  })
  store.actions.perform(SETTINGS_SET.id, { values: { [USER_NAME.id]: "alice" } })
  render(
    <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  const connect = () => {
    fireEvent.click(screen.getByRole("button", { name: "全体設定", hidden: true }))
    fireEvent.click(screen.getByRole("tab", { name: "ネットワーク" }))
    fireEvent.click(
      within(screen.getByRole("tabpanel", { name: "ネットワーク" })).getByRole("switch", { name: "ホストとつなぐ" }),
    )
    fireEvent.click(screen.getByRole("button", { name: "閉じる" }))
  }
  const peers = (paired: PeerLive[], pairing?: HostPairing) =>
    act(() => store.setHostPeers({ paired, found: [], requests: [], ...(pairing ? { pairing } : {}) }))
  return { store, asked, connect, peers }
}

test("「ほかのホスト」の節は、つなぐが入のときだけ出し、出したときと［↻］を押したときにつながりを確かめてもらう。行を選ぶと右下に詳しい所、ペアリングを解く（確かめてから）と選んでいないのと同じ", async () => {
  const { store, asked, connect, peers } = open()
  expect(screen.queryByText("ほかのホスト")).toBeNull()
  connect()
  expect(screen.getByText("ペアリングしたホストはありません")).toBeTruthy()
  expect(asked).toContainEqual({ kind: "check" })
  const checks = () => asked.filter(r => (r as { kind: string }).kind === "check").length
  const before = checks()
  fireEvent.click(screen.getByRole("button", { name: "つながりを確かめ直す", hidden: true }))
  expect(checks()).toBe(before + 1)
  act(() => {
    store.actions.perform("@matomezu/network:paired-host-add", {
      hostId: B,
      name: "win-lan",
      userName: "taro",
      addr: "",
    })
  })
  // 常駐は、ペアリングしたホストをつながる前から様子に載せる
  peers([{ hostId: B, label: "taro@win-lan BBBB", userLabel: "taro", state: "unreachable" }])
  const row = () => screen.getByRole("button", { name: /^つながっていない ?taro$/ })
  expect(within(row()).getByRole("img", { name: "つながっていない" })).toBeTruthy()
  peers([{ hostId: B, label: "taro@win-lan2 BBBB", userLabel: "taro", state: "connected", name: "win-lan2" }])
  expect(
    within(screen.getByRole("button", { name: /^つながっている ?taro$/ })).getByRole("img", {
      name: "つながっている",
    }),
  ).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: /^つながっている ?taro$/ }))
  const panel = () => document.querySelector("[data-workroom-panel]") as HTMLElement
  expect(within(panel()).getByText("taro@win-lan2 BBBB")).toBeTruthy()
  // 待ち受けアドレス・鍵の印は歯車のダイアログに
  fireEvent.click(within(panel()).getByRole("button", { name: "このホストの様子" }))
  const info = screen.getByRole("dialog", { name: "このホストの様子" })
  expect(within(info).getByText("BBBB BBBB BBBB BBBB …")).toBeTruthy()
  fireEvent.click(within(info).getByRole("button", { name: "閉じる" }))
  fireEvent.click(within(panel()).getByRole("button", { name: "ペアリングを解く" }))
  const confirm = screen.getByRole("dialog", { name: "ペアリングを解く" })
  expect(
    within(confirm).getByText(
      "相手のホストにも知らせます。このホストから届いて、AI がまだ受け取っていないメッセージは消えます。またつなぐには、もう一度ペアリングします",
    ),
  ).toBeTruthy()
  fireEvent.click(within(confirm).getByRole("button", { name: "解く" }))
  expect(screen.queryByRole("dialog")).toBeNull()
  expect(Object.keys(store.state.getState().records[PAIRED_HOST.id] ?? {})).toEqual([])
  expect(within(panel()).queryByText("taro@win-lan2 BBBB")).toBeNull()
})

test("ホストをつなぐ: 頼んでいる様子ごとに、待つ所（接続確認コード）か、うまくいかなかった理由を出す。× はやめると同じ", () => {
  const { asked, connect, peers } = open()
  connect()
  const base = { addr: "192.168.11.20:7240", name: "win-lan", hostId: B, label: "win-lan BBBB" }
  const cases: [HostPairing, string][] = [
    [{ ...base, phase: "waiting", code: "482913" }, "win-lan BBBB が受け入れるのを待っています"],
    [{ ...base, phase: "declined" }, "win-lan BBBB が断りました"],
    [{ ...base, phase: "timed-out" }, "受け入れられないまま時間が切れました"],
    [{ ...base, phase: "unreachable" }, "つながりません"],
    [{ ...base, phase: "refused", reason: "self" }, "このホスト自身です"],
    [
      { ...base, phase: "refused", reason: "busy" },
      "win-lan BBBB はほかの頼みに答えている所です。少し待ってやり直して下さい",
    ],
    [{ ...base, phase: "key-mismatch" }, "途中で win-lan BBBB の鍵が変わりました。やり直して下さい"],
  ]
  fireEvent.click(screen.getByRole("button", { name: "ホストをつなぐ" }))
  const dialog = () => screen.getByRole("dialog", { name: "ホストをつなぐ" })
  expect(within(dialog()).getByText("見つかったホスト")).toBeTruthy()
  expect(asked).toContainEqual({ kind: "discover" })
  for (const [pairing, text] of cases) {
    peers([], pairing)
    expect(within(dialog()).getByText(text)).toBeTruthy()
  }
  peers([], cases[0]?.[0])
  expect(within(dialog()).getByText("482 913")).toBeTruthy()
  fireEvent.keyDown(dialog(), { key: "Escape" })
  expect(screen.queryByRole("dialog")).toBeNull()
  expect(asked.at(-1)).toEqual({ kind: "end-pairing" })
})

test("WSL で動いていれば（WSLプロキシが稼働中のときを除く）、ホストをつなぐに一覧に出ないことを言い、待ち受けアドレスを入れる所を開いて出す。そのほかは畳んだまま", () => {
  const { store, connect } = open()
  connect()
  const status = (wsl: boolean, wslProxy?: "running") =>
    act(() =>
      store.setHostStatus({ hostId: B, name: "desk", osHostName: "desk", open: true, port: 41234, wsl, wslProxy }),
    )
  const dialog = () => screen.getByRole("dialog", { name: "ホストをつなぐ" })
  status(false)
  fireEvent.click(screen.getByRole("button", { name: "ホストをつなぐ" }))
  expect(within(dialog()).queryByText("WSL では、ほかのマシンは一覧に出ません")).toBeNull()
  expect(dialog().querySelector("details")?.open).toBe(false)
  fireEvent.keyDown(dialog(), { key: "Escape" })
  status(true)
  fireEvent.click(screen.getByRole("button", { name: "ホストをつなぐ" }))
  expect(within(dialog()).getByText("WSL では、ほかのマシンは一覧に出ません")).toBeTruthy()
  expect(dialog().querySelector("details")?.open).toBe(true)
  fireEvent.keyDown(dialog(), { key: "Escape" })
  status(true, "running")
  fireEvent.click(screen.getByRole("button", { name: "ホストをつなぐ" }))
  expect(within(dialog()).queryByText("WSL では、ほかのマシンは一覧に出ません")).toBeNull()
  expect(dialog().querySelector("details")?.open).toBe(false)
})

test("届いた頼みはしおりとダイアログに出し、断ると消える", () => {
  const { store } = open()
  act(() => {
    store.actions.perform("@matomezu/network:pairing-request-add", {
      hostId: B,
      name: "masa-wsl",
      userName: "masa",
      addr: "192.168.11.11:7240",
      code: "482913",
    })
  })
  fireEvent.click(screen.getByRole("button", { name: "ほかのホストからつなぐ頼みが届きました" }))
  const dialog = screen.getByRole("dialog", { name: "ほかのホストからつなぐ頼みが届きました" })
  // 出す名前は常駐が組んで渡す（届くまではホスト名）
  expect(within(dialog).getByText("masa-wsl")).toBeTruthy()
  const [request] = Object.keys(store.state.getState().records[PAIRING_REQUEST.id] ?? {})
  act(() =>
    store.setHostPeers({ paired: [], found: [], requests: [{ request: request ?? "", label: "masa@masa-wsl BBBB" }] }),
  )
  expect(within(dialog).getByText("masa@masa-wsl BBBB")).toBeTruthy()
  expect(within(dialog).getByText("482 913")).toBeTruthy()
  fireEvent.click(within(dialog).getByRole("button", { name: "断る" }))
  expect(Object.keys(store.state.getState().records[PAIRING_REQUEST.id] ?? {})).toEqual([])
  expect(screen.queryByRole("button", { name: "ほかのホストからつなぐ頼みが届きました" })).toBeNull()
})

test("受け入れられても、ペアリングしたホストが届くまでは開いたまま。届いたら閉じ、その行を選び、終わった様子を消してもらう", () => {
  const { store, asked, connect, peers } = open()
  connect()
  fireEvent.click(screen.getByRole("button", { name: "ホストをつなぐ" }))
  peers([], { addr: "192.168.11.20:7240", name: "win-lan", hostId: B, phase: "accepted", code: "482913" })
  expect(screen.getByRole("dialog", { name: "ホストをつなぐ" })).toBeTruthy()
  asked.length = 0
  act(() => {
    store.actions.perform("@matomezu/network:paired-host-add", {
      hostId: B,
      name: "win-lan",
      userName: "taro",
      addr: "",
    })
  })
  expect(screen.queryByRole("dialog", { name: "ホストをつなぐ" })).toBeNull()
  expect(asked).toEqual([{ kind: "end-pairing" }])
  const panel = document.querySelector("[data-workroom-panel]") as HTMLElement
  expect(within(panel).getByRole("button", { name: "ペアリングを解く" })).toBeTruthy()
})

test("ホストの行の ▸ で開くと、相手のワークルームの写しを名前と作業中・空きで出し、AI が生きていない行は薄くして「応答なし」を添え、つながっていなければ「つながっていません」だけ", () => {
  const { store, connect, peers } = open()
  connect()
  act(() => {
    store.actions.perform("@matomezu/network:paired-host-add", {
      hostId: B,
      name: "win-lan",
      userName: "taro",
      addr: "",
    })
  })
  // 常駐は、ペアリングしたホストをつながる前から様子に載せる
  peers([{ hostId: B, label: "taro@win-lan BBBB", userLabel: "taro", state: "unreachable" }])
  const caret = () => screen.getByRole("button", { name: "taro@win-lan BBBB のワークルーム" })
  fireEvent.click(caret())
  expect(caret().getAttribute("aria-expanded")).toBe("true")
  expect(screen.getByText("つながっていません")).toBeTruthy()
  peers([
    {
      hostId: B,
      label: "taro@win-lan BBBB",
      userLabel: "taro",
      state: "connected",
      workrooms: [
        { name: "win_claude_cli", activity: "idle", alive: "alive" },
        { name: "win_haiku", activity: "working", alive: "alive" },
        { name: "win_sleepy", activity: "idle", alive: "lapsed" },
        { name: "win_old", activity: "unknown", alive: "unknown" },
      ],
    },
  ])
  const list = screen.getByRole("list", { name: "taro@win-lan BBBB のワークルーム" })
  const items = within(list).getAllByRole("listitem")
  expect(items.map(li => li.textContent)).toEqual([
    "win_claude_cli空き",
    "win_haiku作業中",
    "win_sleepy空き · 応答なし",
    "win_old不明",
  ])
  expect(items.map(li => li.getAttribute("data-lapsed"))).toEqual(["false", "false", "true", "false"])
  fireEvent.click(caret())
  expect(screen.queryByRole("list", { name: "taro@win-lan BBBB のワークルーム" })).toBeNull()
})

test("未配達のメッセージがあるホストの行には封筒と数を出し、押すとダイアログに送った順の一覧と［捨てる］を出す。捨てると常駐に頼み、無くなれば一言", () => {
  const { store, asked, connect, peers } = open()
  connect()
  act(() => {
    store.actions.perform("@matomezu/network:paired-host-add", { hostId: B, name: "mac", userName: "taro", addr: "" })
  })
  peers([{ hostId: B, label: "taro@mac BBBB", userLabel: "taro", state: "unreachable" }])
  expect(screen.queryByRole("button", { name: /未配達のメッセージ/, hidden: true })).toBeNull()
  const now = new Date().toISOString()
  const held = [
    { id: "e1", from: "main_manager", to: "mac_work", gist: "SG-0003 の取り込みの結果", sentAt: now },
    { id: "e2", from: "main_manager", to: "mac_work", gist: "もう 1 つ", sentAt: now },
  ]
  peers([{ hostId: B, label: "taro@mac BBBB", userLabel: "taro", state: "unreachable", heldMessages: held }])
  const envelope = screen.getByRole("button", { name: "未配達のメッセージ 2 通", hidden: true })
  expect(envelope.textContent).toBe("2")
  fireEvent.click(envelope)
  const dialog = screen.getByRole("dialog", { name: "未配達のメッセージ" })
  const items = within(dialog).getAllByRole("listitem")
  expect(items.map(li => li.querySelector("span")?.textContent)).toEqual([
    "main_manager → mac_workSG-0003 の取り込みの結果",
    "main_manager → mac_workもう 1 つ",
  ])
  // まだ送っていなければ、届かなかった理由は出さない。理由が届けば上に出し、相手に画面が無ければ確かめる画面の URL も
  expect(within(dialog).queryByRole("status")).toBeNull()
  peers([
    {
      hostId: B,
      label: "taro@mac BBBB",
      userLabel: "taro",
      state: "connected",
      heldMessages: held,
      heldWhy: { reason: "no-window", screen: "http://127.0.0.1:5300/" },
    },
  ])
  expect(within(dialog).getByRole("status").textContent).toBe(
    "相手のホストで matomezu の画面が開いていなかったので、届いていません" +
      "送信先にて http://127.0.0.1:5300/ がブラウザで開いているか確認してください。それでも届かない場合は AI に相談してください",
  )
  peers([
    {
      hostId: B,
      label: "taro@mac BBBB",
      userLabel: "taro",
      state: "unreachable",
      heldMessages: held,
      heldWhy: { reason: "x" },
    },
  ])
  expect(within(dialog).getByRole("status").textContent).toBe("相手のホストにつながらなかったので、届いていません")
  fireEvent.click(within(items[0] as HTMLElement).getByRole("button", { name: "捨てる" }))
  expect(asked).toContainEqual({ kind: "drop-held", host: B, id: "e1" })
  peers([{ hostId: B, label: "taro@mac BBBB", userLabel: "taro", state: "unreachable" }])
  expect(
    within(screen.getByRole("dialog", { name: "未配達のメッセージ" })).getByText("未配達のメッセージはありません"),
  ).toBeTruthy()
  expect(screen.queryByRole("button", { name: /未配達のメッセージ \d+ 通/, hidden: true })).toBeNull()
})

test("詳しい所の「〈ホスト〉から届いた指示」: ユーザーの指示に替えるのは確かめのダイアログを通してから替わり（キャンセルなら替わらない）、聞くへはすぐ戻る", () => {
  const { store, connect, peers } = open()
  connect()
  act(() => {
    store.actions.perform("@matomezu/network:paired-host-add", {
      hostId: B,
      name: "win-lan",
      userName: "taro",
      addr: "",
    })
  })
  // 常駐は、ペアリングしたホストをつながる前から様子に載せる
  peers([{ hostId: B, label: "taro@win-lan BBBB", userLabel: "taro", state: "unreachable" }])
  fireEvent.click(screen.getByRole("button", { name: /^つながっていない ?taro$/ }))
  const requests = () =>
    (Object.values(store.state.getState().records[PAIRED_HOST.id] ?? {})[0] as { requests?: string } | undefined)
      ?.requests
  const ask = () =>
    screen.getByRole("radio", { name: "AI の指示: あなたが承認するまで、あなたの AI に届かない" }) as HTMLInputElement
  const asUser = () =>
    screen.getByRole("radio", { name: "ユーザーの指示: あなたの指示と同じに扱う" }) as HTMLInputElement
  expect(screen.getByText("taro@win-lan BBBBから届いた指示:")).toBeTruthy()
  expect(screen.getByText("の指示として扱う")).toBeTruthy()
  expect(ask().checked).toBe(true)
  fireEvent.click(asUser())
  const confirm = () => screen.getByRole("dialog", { name: "このホストから届いた指示をユーザーの指示として扱う" })
  expect(
    within(confirm()).getByText(
      "あなたのホストの AI が、taro@win-lan BBBB の AI から届いた指示を、あなたに聞かずに行います",
    ),
  ).toBeTruthy()
  fireEvent.click(within(confirm()).getByRole("button", { name: "キャンセル" }))
  expect(requests()).toBe("ask-user")
  expect(ask().checked).toBe(true)
  fireEvent.click(asUser())
  fireEvent.click(within(confirm()).getByRole("button", { name: "ユーザーの指示として扱う" }))
  expect(screen.queryByRole("dialog")).toBeNull()
  expect(requests()).toBe("as-user")
  expect(asUser().checked).toBe(true)
  fireEvent.click(ask())
  expect(screen.queryByRole("dialog")).toBeNull()
  expect(requests()).toBe("ask-user")
})

test("詳しい所の「プラグインメッセージを許可する」: はいに替えるのは確かめのダイアログを通してから替わり（キャンセルなら替わらない）、いいえへはすぐ戻る", () => {
  const { store, connect, peers } = open()
  connect()
  act(() => {
    store.actions.perform("@matomezu/network:paired-host-add", {
      hostId: B,
      name: "win-lan",
      userName: "taro",
      addr: "",
    })
  })
  // 常駐は、ペアリングしたホストをつながる前から様子に載せる
  peers([{ hostId: B, label: "taro@win-lan BBBB", userLabel: "taro", state: "unreachable" }])
  fireEvent.click(screen.getByRole("button", { name: /^つながっていない ?taro$/ }))
  const taken = () =>
    (Object.values(store.state.getState().records[PAIRED_HOST.id] ?? {})[0] as { receiverPayloads?: string })
      ?.receiverPayloads
  const refuse = () => screen.getByRole("radio", { name: "許可しない" }) as HTMLInputElement
  const accept = () => screen.getByRole("radio", { name: "許可する" }) as HTMLInputElement
  expect(screen.getByText("プラグインメッセージを許可する:")).toBeTruthy()
  expect(refuse().checked).toBe(true)
  fireEvent.click(accept())
  const confirm = () => screen.getByRole("dialog", { name: "このホストのプラグインメッセージを許可する" })
  expect(within(confirm()).getByText(/^taro@win-lan BBBBが、こちらのプラグインのレシーバーを動かし/)).toBeTruthy()
  fireEvent.click(within(confirm()).getByRole("button", { name: "キャンセル" }))
  expect(taken()).toBe("not-accepted")
  fireEvent.click(accept())
  fireEvent.click(within(confirm()).getByRole("button", { name: "許可する" }))
  expect(screen.queryByRole("dialog")).toBeNull()
  expect(taken()).toBe("accepted")
  expect(accept().checked).toBe(true)
  fireEvent.click(refuse())
  expect(screen.queryByRole("dialog")).toBeNull()
  expect(taken()).toBe("not-accepted")
})

test("詳しい所の目: 押すと AI 用ホストリストから隠し（行に薄い斜線の入った目）、もう一度押すと載せる", () => {
  const { store, connect, peers } = open()
  connect()
  act(() => {
    store.actions.perform("@matomezu/network:paired-host-add", {
      hostId: B,
      name: "win-lan",
      userName: "taro",
      addr: "",
    })
  })
  // 常駐は、ペアリングしたホストをつながる前から様子に載せる
  peers([{ hostId: B, label: "taro@win-lan BBBB", userLabel: "taro", state: "unreachable" }])
  fireEvent.click(screen.getByRole("button", { name: /^つながっていない ?taro$/ }))
  const listed = () =>
    (Object.values(store.state.getState().records[PAIRED_HOST.id] ?? {})[0] as { listed?: string } | undefined)?.listed
  expect(listed()).toBe("listed")
  expect(screen.queryByRole("img", { name: "AI 用ホストリストから隠しています" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "AI 用ホストリストから隠す" }))
  expect(listed()).toBe("hidden")
  expect(screen.getByRole("img", { name: "AI 用ホストリストから隠しています" })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "AI 用ホストリストに載せる" }))
  expect(listed()).toBe("listed")
})

test("相手が画面のポートを名乗れば、行（短く「ポート」）と詳しい所に出し、WSL で動いていれば · WSL を添える。名乗らなければ出さない", () => {
  const { store, connect, peers } = open()
  connect()
  act(() => {
    store.actions.perform("@matomezu/network:paired-host-add", {
      hostId: B,
      name: "win-lan",
      userName: "taro",
      addr: "",
    })
  })
  peers([{ hostId: B, label: "taro@win-lan BBBB", userLabel: "taro", state: "connected" }])
  expect(screen.queryByText(/画面のポート/)).toBeNull()
  peers([
    { hostId: B, label: "taro@win-lan BBBB", userLabel: "taro", state: "connected", screenPort: 5300, os: "darwin" },
  ])
  // 狭い行は短く書き、吹き出しに全部
  expect(screen.getByText("ポート 5300").getAttribute("title")).toBe("画面のポート 5300")
  expect(screen.queryByText("画面のポート 5300")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: /^つながっている ?taro/ }))
  expect(screen.getByText("画面のポート 5300")).toBeTruthy()
  peers([{ hostId: B, label: "taro@win-lan BBBB", userLabel: "taro", state: "connected", screenPort: 7230, os: "wsl" }])
  expect(screen.getByText("ポート 7230 · WSL")).toBeTruthy()
  expect(screen.getByText("画面のポート 7230 · WSL")).toBeTruthy()
})

test("常駐間通信プロトコルの版が合わないホストは、つながっていない点のまま、詳しい所にどちらを更新すれば合うかの一言を出す", () => {
  const { store, connect, peers } = open()
  connect()
  act(() => {
    store.actions.perform("@matomezu/network:paired-host-add", {
      hostId: B,
      name: "win-lan",
      userName: "taro",
      addr: "",
    })
  })
  peers([{ hostId: B, label: "taro@win-lan BBBB", userLabel: "taro", state: "update-this" }])
  fireEvent.click(screen.getByRole("button", { name: /^つながっていない ?taro$/ }))
  expect(screen.getByText("matomezu の版が合いません。このホストを更新してください")).toBeTruthy()
  peers([{ hostId: B, label: "taro@win-lan BBBB", userLabel: "taro", state: "update-that" }])
  expect(screen.getByText("matomezu の版が合いません。taro@win-lan BBBB で更新してください")).toBeTruthy()
  peers([{ hostId: B, label: "taro@win-lan BBBB", userLabel: "taro", state: "connected" }])
  expect(screen.queryByText(/matomezu の版が合いません/)).toBeNull()
})

test("このホストの様子の「待ち受けアドレス」: 相手が張ったリバース接続でだけつながっていれば「相手からつないでいる」、こちらから届けば番地", () => {
  const { store, connect, peers } = open()
  connect()
  act(() => {
    store.actions.perform("@matomezu/network:paired-host-add", {
      hostId: B,
      name: "wsl-nat",
      userName: "taro",
      addr: "",
    })
  })
  peers([
    {
      hostId: B,
      label: "wsl-nat",
      userLabel: "wsl-nat",
      state: "connected",
      addr: "192.168.11.11:7240",
      reverseOnly: true,
    },
  ])
  fireEvent.click(screen.getByRole("button", { name: /wsl-nat$/ }))
  fireEvent.click(screen.getByRole("button", { name: "このホストの様子" }))
  const dialog = () => screen.getByRole("dialog", { name: "このホストの様子" })
  expect(within(dialog()).getByText("相手からつないでいる")).toBeTruthy()
  expect(within(dialog()).queryByText("192.168.11.11:7240")).toBeNull()
  peers([
    {
      hostId: B,
      label: "wsl-nat",
      userLabel: "wsl-nat",
      state: "connected",
      addr: "192.168.11.11:7240",
      reverseOnly: false,
    },
  ])
  expect(within(dialog()).getByText("192.168.11.11:7240")).toBeTruthy()
})
