// 設定の「プラグイン」: 足した追加プラグインがスイッチ付きで並び（ビルトインプラグインは並べない）、入れると有効の設定に残り、切ると外れる
import { afterEach, expect, jest, test } from "bun:test"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { defineMessages } from "../../../web/src/core/i18n/messages"
import { type MovedIfOff, PURGED } from "../../../web/src/core/library-settle"
import { userSetting } from "../../../web/src/core/settings"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { ENABLED_PLUGINS } from "../../../web/src/plugins/base/settings/enabled-plugins"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import type { InstalledStaged, PluginSource, Staged, Uninstalled } from "../../../web/src/store/host-state"
import { pluginKit } from "../../../web/src/store/kit"
import type { StoreOptions } from "../../../web/src/store/options"
import { placeAdded } from "../../../web/src/ui/layout"
import { definePluginUi } from "../../../web/src/ui/plugin"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"

afterEach(cleanup)

// プラグインの行のスイッチ（同じ設定カテゴリの、実行ログのスイッチは除く）
const pluginSwitches = (panel: HTMLElement) =>
  (within(panel).getAllByRole("switch") as HTMLElement[]).filter(b => b.getAttribute("aria-label") !== "実行ログ")

const kit = pluginKit("@ex/frame", defineMessages({}))
const EX = definePluginUi(kit.plugin({}), {})

// 追加プラグインのスイッチを入れ、確かめのダイアログで有効にする
function enable(box: HTMLElement) {
  fireEvent.click(box)
  fireEvent.click(screen.getByRole("button", { name: "有効にする", hidden: true }))
}

// moved を移る物、stops を止まる物と答えるホストの口（アンインストールの口は uninstallHost、インストールの口は installHost）を持つ窓で、設定の「プラグイン」のタブを開く
function openPlugins(
  moved: readonly MovedIfOff[] = [],
  stops: readonly string[] = [],
  uninstallHost?: StoreOptions["uninstallHost"],
  installHost?: StoreOptions["installHost"],
) {
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
    plugins: BUILTIN_UI,
    added: [EX],
    unreadableHost: { purge: async () => PURGED, movedIfOff: async () => ({ moved, stops }) },
    ...(uninstallHost ? { uninstallHost } : {}),
    ...(installHost ? { installHost } : {}),
  })
  render(
    <MatomezuProvider instance={store} layout={placeAdded(DEFAULT_LAYOUT, store.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  fireEvent.click(screen.getByRole("button", { name: "全体設定", hidden: true }))
  fireEvent.click(screen.getByRole("tab", { name: "プラグイン" }))
  const panel = screen.getByRole("tabpanel", { name: "プラグイン" })
  const boxes = pluginSwitches(panel)
  const enabled = () => userSetting(store.catalog.core, store.state.getState().settings, ENABLED_PLUGINS.id)
  return { store, boxes, enabled }
}

test("設定の「プラグイン」に、足した追加プラグインがスイッチ付きで並び、入れると確かめてから有効の設定に残る", async () => {
  const { boxes, enabled } = openPlugins()
  expect(boxes.map(b => b.parentElement?.textContent)).toEqual(["@ex/frame"])
  expect(boxes[0]?.getAttribute("aria-checked")).toBe("false") // 足したときは無効
  expect(enabled()).toEqual([])
  // 有効にする前に、信頼できる物だけ入れる注意を出して確かめる。やめれば無効のまま
  fireEvent.click(boxes[0] as HTMLElement)
  const ask = screen.getByText("@ex/frame を有効にしますか").closest("dialog") as HTMLElement
  expect(ask.textContent).toContain(
    "注意：プラグインは信頼できる物だけ入れて下さい（追加プラグインにもブックの書き換え・削除などが可能です）",
  )
  fireEvent.click(within(ask).getByRole("button", { name: "やめる", hidden: true }))
  expect(enabled()).toEqual([])
  enable(boxes[0] as HTMLElement)
  expect(enabled()).toEqual(["@ex/frame"])
  // 変えたあとは、画面が読み直されるまで待つモーダルで待たせる
  const wait = screen.getByText("@ex/frame を有効にしています…").closest("dialog") as HTMLElement
  expect(within(wait).getByRole("status", { hidden: true })).toBeTruthy()
  expect(within(wait).queryByRole("button", { hidden: true })).toBeNull() // 閉じさせない
  // 移る物も止まる物も無くても、無効にするときは確かめる
  fireEvent.click(boxes[0] as HTMLElement)
  const off = (await screen.findByText("@ex/frame を無効にしますか？")).closest("dialog") as HTMLElement
  expect(within(off).getByText("無効にすると画面を読み直します")).toBeTruthy()
  fireEvent.click(within(off).getByRole("button", { name: "無効にする", hidden: true }))
  expect(enabled()).toEqual([])
  expect(screen.getByText("@ex/frame を無効にしています…")).toBeTruthy()
})

test("変えてから長く画面が読み直されなければ、待つモーダルに閉じるボタンを出し、押すと戻れる", () => {
  jest.useFakeTimers()
  try {
    const { boxes } = openPlugins()
    enable(boxes[0] as HTMLElement)
    const wait = () => screen.queryByText("@ex/frame を有効にしています…")?.closest("dialog") ?? null
    act(() => jest.advanceTimersByTime(19_000))
    expect(within(wait() as HTMLElement).queryByRole("button", { hidden: true })).toBeNull()
    act(() => jest.advanceTimersByTime(1_000))
    expect(within(wait() as HTMLElement).getByText("いつもより時間がかかっています")).toBeTruthy()
    expect(within(wait() as HTMLElement).getByText("閉じて、プラグインの行を確かめてください")).toBeTruthy()
    fireEvent.click(within(wait() as HTMLElement).getByRole("button", { name: "閉じる", hidden: true }))
    expect(wait()).toBeNull()
  } finally {
    jest.useRealTimers()
  }
})

test("常駐が知らせた版を、id のあとに v を付けて出す（知らせる前は出さない。知らせた物はどれも入れた物なので［アンインストール］も出す）", () => {
  const { store, boxes } = openPlugins()
  const row = () => boxes[0]?.parentElement?.textContent
  expect(row()).toEqual("@ex/frame")
  act(() => store.setHostPlugins({ enabled: [], versions: { "@ex/frame": "1.2.0" }, names: {} }))
  expect(row()).toEqual("@ex/frame v1.2.0アンインストール")
})

test("記録のあるインストール元は版の右の (?) で、押すとどこから入れたかを吹き出しに出す", () => {
  const { store, boxes } = openPlugins()
  const row = () => boxes[0]?.parentElement as HTMLElement
  act(() =>
    store.setHostPlugins({
      enabled: [],
      versions: { "@ex/frame": "1.2.0" },
      names: {},
      origins: { "@ex/frame": { kind: "npm", registry: "https://npm.example.com/", name: "@ex/frame" } },
    }),
  )
  const note = () => [...document.querySelectorAll('[role="note"]')].map(n => n.textContent)
  expect(note()).toEqual([])
  fireEvent.click(within(row()).getByRole("button", { name: "インストール元", hidden: true }))
  expect(note()).toEqual(["npm の @ex/frame（https://npm.example.com/） から入れました"])
  expect(boxes[0]?.getAttribute("aria-checked")).toBe("false") // (?) はスイッチを切り替えない
})

test("無効にすると読めなくなる物が在れば、件数と在る所を出して確かめ、やめれば有効のまま、無効にするを押すと無効になる", async () => {
  const moved: MovedIfOff[] = [
    { id: "p1", kind: "page", holder: "b1", code: "W027", type: "@ex/frame:flow" },
    { id: "p2", kind: "page", holder: "b1", code: "W027", type: "@ex/frame:flow" },
  ]
  const { boxes, enabled } = openPlugins(moved)
  enable(boxes[0] as HTMLElement)
  fireEvent.click(boxes[0] as HTMLElement)
  const ask = (await screen.findByText("@ex/frame を無効にしますか？")).closest("dialog") as HTMLElement
  expect(
    within(ask).getByText("@ex/frame を無効にすると、次の物が読めなくなり、読めない物のフォルダへ移ります"),
  ).toBeTruthy()
  expect(within(ask).getByText("ページ 2 枚")).toBeTruthy()
  expect(within(ask).getByText(/^・フォルダ「.+」のページ 2 枚$/)).toBeTruthy() // 書庫に無い所は、ブックでない所として出る
  fireEvent.click(within(ask).getByRole("button", { name: "キャンセル", hidden: true }))
  expect(enabled()).toEqual(["@ex/frame"])
  fireEvent.click(boxes[0] as HTMLElement)
  await screen.findByText("@ex/frame を無効にしますか？")
  fireEvent.click(screen.getByRole("button", { name: "無効にする", hidden: true }))
  expect(enabled()).toEqual([])
})

test("常駐が数えた問題を行の下に出し（無効の行には出さない）、立つときに外した物は押せないスイッチの行にする", () => {
  const { store } = openPlugins()
  const panel = () => screen.getByRole("tabpanel", { name: "プラグイン" })
  const rows = () => pluginSwitches(panel()).map(b => b.parentElement?.textContent)
  const problems = {
    dropped: [{ id: "@ex/frame", folder: "frame-old" }, { folder: "broken" }],
    owners: {},
    warned: ["@ex/frame"],
  }
  act(() => store.setHostPlugins({ enabled: [], versions: {}, names: {}, problems }))
  const removed =
    "⚠ 起動のときに読めなかったので外しました。ほかの版にして起動し直すか、作り手に知らせてください。理由は AI に聞くと分かります"
  expect(rows()).toEqual(["@ex/frame", `@ex/frame（frame-old）${removed}`, `broken${removed}`])
  const boxes = pluginSwitches(panel()) as HTMLElement[]
  expect(boxes.map(b => (b as HTMLButtonElement).disabled)).toEqual([false, true, true])
  enable(boxes[0] as HTMLElement)
  expect(rows()[0]).toEqual("@ex/frame⚠ 定義の一部が効いていません。詳しくは AI に聞いてください")
})

test("無効にすると止まる依存元が在れば、移る物が無くても確かめ、止まる物を並べる", async () => {
  const { boxes, enabled } = openPlugins([], ["@ex/lane"])
  enable(boxes[0] as HTMLElement)
  fireEvent.click(boxes[0] as HTMLElement)
  const ask = (await screen.findByText("@ex/frame を無効にしますか？")).closest("dialog") as HTMLElement
  expect(within(ask).getByText("@ex/frame を使う次のプラグインも動かなくなります: @ex/lane")).toBeTruthy()
  expect(within(ask).queryByText(/読めない物のフォルダへ移ります/)).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "無効にする", hidden: true }))
  expect(enabled()).toEqual([])
})

test("足りない依存先の訳を、オンの行だけに出す", () => {
  const { store, boxes } = openPlugins()
  const row = () => boxes[0]?.parentElement?.textContent
  const problems = {
    dropped: [],
    owners: {},
    warned: [],
    unmet: {
      "@ex/frame": [
        { kind: "missing" as const, dependency: "@ex/glue" },
        { kind: "version" as const, dependency: "@ex/parts", range: "^2.0.0", version: "1.2.0" },
      ],
    },
  }
  act(() => store.setHostPlugins({ enabled: [], versions: {}, names: {}, problems }))
  expect(row()).toEqual("@ex/frame")
  enable(boxes[0] as HTMLElement)
  expect(row()).toEqual(
    "@ex/frame⚠ 動いていません: 依存先の @ex/glue が入っていません⚠ 動いていません: 依存先の @ex/parts の版 v1.2.0 が ^2.0.0 に合いません",
  )
})

test("入れた物の行には状態に関わらず［アンインストール］を出し、止まる物・移る物・消える印・画面を読み直すことを出して確かめ、断られたらトーストで知らせる", async () => {
  const asked: string[] = []
  let answer: Uninstalled = { state: "uninstalled" }
  const { store, boxes } = openPlugins([], [], {
    uninstall: async id => {
      asked.push(id)
      return answer
    },
    ifUninstalled: async () => ({
      moved: [{ id: "p1", kind: "page", holder: "b1", code: "W027", type: "@ex/frame:flow" }],
      stops: ["@ex/lane"],
      annotations: 3,
    }),
  })
  const panel = () => screen.getByRole("tabpanel", { name: "プラグイン" })
  // ホストの追加プラグインを読む前は出さない
  expect(within(panel()).queryByRole("button", { name: "アンインストール", hidden: true })).toBeNull()
  const problems = {
    dropped: [{ folder: "broken", uninstall: "broken" }, { folder: "flagged" }],
    owners: {},
    warned: [],
  }
  act(() =>
    store.setHostPlugins({
      enabled: [],
      versions: { "@ex/frame": "1.2.0" },
      names: {},
      problems,
    }),
  )
  // 無効の入れた物と、立つときに外した入れた物に出す（--plugin の物で、変換できずに写さなかった物には出さない）
  expect(within(panel()).getAllByRole("button", { name: "アンインストール", hidden: true })).toHaveLength(2)
  enable(boxes[0] as HTMLElement)
  fireEvent.click(within(panel()).getAllByRole("button", { name: "アンインストール", hidden: true })[0] as HTMLElement)
  const ask = (await screen.findByText("@ex/frame をアンインストールしますか")).closest("dialog") as HTMLElement
  for (const line of [
    "@ex/frame v1.2.0",
    "@ex/frame を使う次のプラグインも動かなくなります: @ex/lane",
    "ページ 1 枚が読めない物のフォルダへ移ります",
    "入れ直して有効にすると、元の場所へ戻ります",
    "このプラグインの印 3 件は消え、入れ直しても戻りません",
    "画面を読み直します",
  ])
    expect(within(ask).getByText(line)).toBeTruthy()
  expect(boxes[0]?.getAttribute("aria-checked")).toBe("true") // ボタンは label の外なので、押してもスイッチは変わらない
  fireEvent.click(within(ask).getByRole("button", { name: "やめる", hidden: true }))
  expect(asked).toEqual([])
  // 立つときに外した入れた物は、アンインストールに渡す id で頼む。断られたらトースト
  answer = { state: "refused", reason: "busy" }
  fireEvent.click(within(panel()).getAllByRole("button", { name: "アンインストール", hidden: true })[1] as HTMLElement)
  // 有効でない物も、外すと画面を読み直す
  expect(await screen.findByText("broken をアンインストールしますか")).toBeTruthy()
  expect(screen.getByText("画面を読み直します")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "アンインストールする", hidden: true }))
  await waitFor(() => expect(asked).toEqual(["broken"]))
  expect(await screen.findByText("アンインストールできませんでした。理由は AI に聞いてください")).toBeTruthy()
  expect(screen.queryByText("broken をアンインストールしています…")).toBeNull() // 断られたら待たせない
})

test("［追加プラグインをインストール…］は、入れる元を常駐に読んでもらい、名乗り・入れ替える物・移る物を出して確かめてから、確かめた id で入れる", async () => {
  const read: PluginSource[] = []
  const installed: [string, string][] = []
  const unstaged: string[] = []
  let staged: Staged = { state: "not-found" }
  let answer: InstalledStaged = { state: "installed" }
  const { store } = openPlugins([], [], undefined, {
    stage: async source => {
      read.push(source)
      return staged
    },
    install: async (token, id) => {
      installed.push([token, id])
      return answer
    },
    unstage: async token => {
      unstaged.push(token)
    },
  })
  const open = () => {
    fireEvent.click(screen.getByRole("button", { name: "追加プラグインをインストール…", hidden: true }))
    return screen.getByText("追加プラグインをインストール").closest("dialog") as HTMLElement
  }
  let dialog = open()
  const path = within(dialog).getByLabelText("このマシンの場所・npm の名前・URL")
  const readButton = within(dialog).getByRole("button", { name: "読む", hidden: true })
  expect(readButton.hasAttribute("disabled")).toBe(true) // 打つまで読めない
  // 書いた字は窓の読み直しに運ぶが、鍵を含みうる URL は運ばない
  for (const [text, held] of [
    ["https://x.example/a.zip", 1],
    ["https://x.example/a.zip?sig=k", 0],
    ["https://me:k@x.example/a.zip", 0],
    ["@ex/tetris", 1],
  ] as const) {
    fireEvent.change(path, { target: { value: text } })
    expect(store.unfinishedToCarry()).toHaveLength(held)
  }
  fireEvent.change(path, { target: { value: "C:\\work\\tetris" } })
  fireEvent.click(readButton)
  expect(await within(dialog).findByText("⚠ 見つかりません")).toBeTruthy()
  expect(read).toEqual([{ text: "C:\\work\\tetris" }])
  // 入っている物の入れ直し: 入れ替える版・止まる物・移る物を出す
  staged = {
    state: "staged",
    plugin: {
      staged: "s1",
      id: "@ex/tetris",
      title: "テトリス",
      version: "0.4.0",
      description: "落ち物",
      installed: "0.3.0",
      change: "newer",
      origin: { kind: "path", path: "C:\\work\\tetris" }, // 入っている物にインストール元の記録が無い（記録より前に入れた物）
      sameOrigin: false,
      keepsOn: false,
      unmet: [],
      moved: [{ id: "p1", kind: "page", holder: "b1", code: "W027", type: "@ex/tetris:board" }],
      stops: ["@ex/lane"],
    },
  }
  fireEvent.keyDown(path, { key: "Enter" })
  const ask = (await screen.findByText("「テトリス 0.4.0」をインストールしますか")).closest("dialog") as HTMLElement
  for (const line of [
    "落ち物",
    "⚠ どこから来たか確かめられません",
    "入っている 0.3.0 と入れ替えます。入れ替えると無効に戻ります",
    "注意：プラグインは信頼できる物だけ入れて下さい（追加プラグインにもブックの書き換え・削除などが可能です）",
    "インストール元: C:\\work\\tetris",
    "テトリス を使う次のプラグインも動かなくなります: @ex/lane",
    "ページ 1 枚が読めない物のフォルダへ移ります",
    "画面を読み直します",
  ])
    expect(within(ask).getByText(line)).toBeTruthy()
  expect(screen.queryByText("追加プラグインをインストール")).toBeNull() // 読めたら入れる元のダイアログは閉じる
  fireEvent.click(within(ask).getByRole("button", { name: "やめる", hidden: true }))
  await waitFor(() => expect(unstaged).toEqual(["s1"])) // やめたら読んだ物を捨ててもらう
  expect(installed).toEqual([])
  // 初めて入れる物: 有効にするまで動かないことを出し、確かめた id で入れる。断られたらトースト
  staged = {
    state: "staged",
    plugin: {
      staged: "s2",
      id: "@ex/new",
      title: "新",
      version: "1.0.0",
      change: "first",
      origin: { kind: "npm", registry: "https://registry.npmjs.org/", name: "@ex/new" },
      sameOrigin: false,
      keepsOn: false,
      unmet: [
        { kind: "missing", dependency: "@ex/base" },
        {
          kind: "off",
          dependency: "@ex/lane",
          causes: [
            { plugin: "@ex/lane", kind: "missing", dependency: "@ex/glue" },
            { plugin: "@ex/lane", kind: "version", dependency: "@ex/parts", range: "^2.0.0", version: "1.2.0" },
          ],
        },
        {
          kind: "off",
          dependency: "@ex/board",
          causes: [{ plugin: "@ex/lane", kind: "missing", dependency: "@ex/glue" }],
        },
        { kind: "off", dependency: "@ex/ring", causes: [{ plugin: "@ex/ring", kind: "cycle" }] },
      ],
      moved: [],
      stops: [],
    },
  }
  answer = { state: "refused", reason: "changed" }
  dialog = open()
  fireEvent.change(within(dialog).getByLabelText("このマシンの場所・npm の名前・URL"), { target: { value: "@ex/new" } })
  fireEvent.click(within(dialog).getByRole("button", { name: "読む", hidden: true }))
  expect(await screen.findByText("インストールしても、有効にするまで動きません")).toBeTruthy()
  expect(screen.getByText("⚠ 依存先の @ex/base が入っていません。それもインストールしてください")).toBeTruthy()
  // 依存先は入っていて、その依存先が足りないとき: 足りない元を出す（同じ元は 1 度だけ）
  for (const line of [
    "⚠ 依存先の @ex/lane は入っていますが、@ex/lane に必要な @ex/glue が入っていません。それもインストールしてください",
    "⚠ 依存先の @ex/lane は入っていますが、@ex/lane に必要な @ex/parts は v1.2.0 で、^2.0.0 に合いません",
    "⚠ 依存先の @ex/ring は入っていますが、@ex/ring の依存先が輪になっています",
  ])
    expect(screen.getByText(line)).toBeTruthy()
  expect(screen.queryByText(/@ex\/(lane|board|ring) が入っていません/)).toBeNull()
  expect(screen.getByText("インストール元: npm の @ex/new")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "インストール", hidden: true }))
  await waitFor(() => expect(installed).toEqual([["s2", "@ex/new"]]))
  expect(await screen.findByText("インストールできませんでした。理由は AI に聞いてください")).toBeTruthy()
  expect(screen.queryByText("新 をインストールしています…")).toBeNull() // 断られたら待たせない
})

test("インストールの確かめは、同じ所から来た物なら有効のまま入れ替わると出し、古い版なら目立たせて「古い版に戻す」で入れる", async () => {
  const installed: [string, string][] = []
  const base = {
    id: "@ex/tetris",
    title: "テトリス",
    installed: "0.3.0",
    origin: { kind: "npm", registry: "https://registry.npmjs.org/", name: "@ex/tetris" },
    installedOrigin: { kind: "npm", registry: "https://registry.npmjs.org/", name: "@ex/tetris" },
    sameOrigin: true,
    unmet: [],
    moved: [],
    stops: [],
  } as const
  let staged: Staged = {
    state: "staged",
    plugin: { ...base, staged: "s1", version: "0.4.0", change: "newer", keepsOn: true },
  }
  openPlugins([], [], undefined, {
    stage: async () => staged,
    install: async (token, id) => {
      installed.push([token, id])
      return { state: "refused", reason: "x" }
    },
    unstage: async () => {},
  })
  const read = async (text: string) => {
    fireEvent.click(screen.getByRole("button", { name: "追加プラグインをインストール…", hidden: true }))
    const dialog = screen.getByText("追加プラグインをインストール").closest("dialog") as HTMLElement
    fireEvent.change(within(dialog).getByLabelText("このマシンの場所・npm の名前・URL"), { target: { value: text } })
    fireEvent.click(within(dialog).getByRole("button", { name: "読む", hidden: true }))
  }
  await read("@ex/tetris")
  let ask = (await screen.findByText("「テトリス 0.4.0」をインストールしますか")).closest("dialog") as HTMLElement
  expect(within(ask).getByText("入っている 0.3.0 と入れ替えます。有効のまま入れ替わります")).toBeTruthy()
  expect(within(ask).getByText("インストール元: npm の @ex/tetris（入っている物と同じ）")).toBeTruthy()
  fireEvent.click(within(ask).getByRole("button", { name: "入れ替える", hidden: true }))
  await waitFor(() => expect(installed).toEqual([["s1", "@ex/tetris"]]))
  expect(
    screen.queryByText("新しい版で書いたページは読めない物のフォルダへ移ります（新しい版を入れると戻ります）"),
  ).toBeNull()

  staged = {
    state: "staged",
    plugin: { ...base, staged: "s2", version: "0.2.0", change: "older", keepsOn: false, sameOrigin: false },
  }
  await read("@ex/tetris@0.2.0")
  ask = (await screen.findByText("「テトリス 0.2.0」をインストールしますか")).closest("dialog") as HTMLElement
  expect(within(ask).getByText("⚠ 入っている 0.3.0 より古い版です")).toBeTruthy()
  expect(within(ask).getByText("⚠ 入っている物と別の所から来た物です")).toBeTruthy()
  expect(within(ask).getByText("同じ id の別の人の物かもしれません")).toBeTruthy()
  const older = within(ask).getByRole("button", { name: "古い版に戻す", hidden: true })
  expect(older.hasAttribute("data-danger")).toBe(true)
  fireEvent.click(older)
  await waitFor(() =>
    expect(installed).toEqual([
      ["s1", "@ex/tetris"],
      ["s2", "@ex/tetris"],
    ]),
  )

  // 有効のまま古い版にするときは、新しい版で書いたページが移る事を出す（数は入れたあとの知らせで）
  staged = { state: "staged", plugin: { ...base, staged: "s3", version: "0.2.0", change: "older", keepsOn: true } }
  await read("@ex/tetris@0.2.0")
  ask = (await screen.findByText("「テトリス 0.2.0」をインストールしますか")).closest("dialog") as HTMLElement
  expect(within(ask).getByText("⚠ 入っている 0.3.0 より古い版です")).toBeTruthy()
  expect(
    within(ask).getByText("新しい版で書いたページは読めない物のフォルダへ移ります（新しい版を入れると戻ります）"),
  ).toBeTruthy()
})

test("入れていない同梱プラグインは小見出し「同梱プラグイン」の下に並び、［インストール…］で常駐に読んでもらって、いつもの確かめから入れる", async () => {
  const read: PluginSource[] = []
  const installed: [string, string][] = []
  const { store } = openPlugins([], [], undefined, {
    stage: async source => {
      read.push(source)
      return {
        state: "staged",
        plugin: {
          staged: "s1",
          id: "@umaxyon/minigames",
          title: "ミニゲームパック",
          version: "0.1.0",
          change: "first",
          origin: { kind: "bundled" },
          sameOrigin: false,
          keepsOn: false,
          unmet: [],
          moved: [],
          stops: [],
        },
      }
    },
    install: async (token, id) => {
      installed.push([token, id])
      return { state: "installed" }
    },
    unstage: async () => {},
  })
  const bundled = { id: "@umaxyon/minigames", title: "ミニゲームパック", version: "0.1.0", description: "遊ぶ" }
  act(() => store.setHostPlugins({ enabled: [], versions: {}, names: {}, bundled: [{ ...bundled, state: "absent" }] }))
  const panel = screen.getByRole("tabpanel", { name: "プラグイン" })
  expect(within(panel).getByText("同梱プラグイン")).toBeTruthy()
  fireEvent.click(within(panel).getByRole("button", { name: "同梱プラグインとは", hidden: true }))
  expect(screen.getByText("matomezu本体に同梱で配布されているプラグイン")).toBeTruthy()
  expect(within(panel).getByText("@umaxyon/minigames v0.1.0")).toBeTruthy()
  fireEvent.click(within(panel).getByRole("button", { name: "インストール…", hidden: true }))
  await waitFor(() => expect(read).toEqual([{ bundled: "@umaxyon/minigames" }]))
  const ask = (await screen.findByText("「ミニゲームパック 0.1.0」をインストールしますか")).closest(
    "dialog",
  ) as HTMLElement
  expect(within(ask).getByText("インストール元: matomezu本体に同梱で配布されているプラグイン")).toBeTruthy()
  fireEvent.click(within(ask).getByRole("button", { name: "インストール", hidden: true }))
  await waitFor(() => expect(installed).toEqual([["s1", "@umaxyon/minigames"]]))
  // 入れた物（同じか新しい版・ほかの所から入れた物）は小見出しに並べない
  act(() =>
    store.setHostPlugins({ enabled: [], versions: {}, names: {}, bundled: [{ ...bundled, state: "installed" }] }),
  )
  expect(within(panel).queryByText("同梱プラグイン")).toBeNull()
})

test("同梱プラグインから入れた物の行には、同梱の版が新しいときだけ新しい版と［更新…］を出し、「更新」の設定カテゴリにも出して、押すとその行に絞る", async () => {
  const read: PluginSource[] = []
  const { store } = openPlugins([], [], undefined, {
    stage: async source => {
      read.push(source)
      return { state: "refused" }
    },
    install: async () => ({ state: "installed" }),
    unstage: async () => {},
  })
  const frame = { id: "@ex/frame", title: "枠", version: "1.1.0" }
  const show = (state: "newer" | "installed" | "elsewhere") =>
    act(() =>
      store.setHostPlugins({
        enabled: [],
        versions: { "@ex/frame": "1.0.0" },
        names: {},
        bundled: [{ ...frame, state }],
      }),
    )
  const panel = screen.getByRole("tabpanel", { name: "プラグイン" })
  for (const state of ["installed", "elsewhere"] as const) {
    show(state)
    expect(within(panel).queryByText("新しい版 v1.1.0 が matomezu に入っています")).toBeNull()
  }
  show("newer")
  expect(within(panel).getByText("新しい版 v1.1.0 が matomezu に入っています")).toBeTruthy()
  expect(within(panel).queryByText("同梱プラグイン")).toBeNull()
  fireEvent.click(within(panel).getByRole("button", { name: "更新…", hidden: true }))
  await waitFor(() => expect(read).toEqual([{ bundled: "@ex/frame" }]))
  expect(await screen.findByText("インストールできませんでした。理由は AI に聞いてください")).toBeTruthy()
  fireEvent.click(screen.getByRole("tab", { name: "更新" }))
  const updates = screen.getByRole("tabpanel", { name: "更新" })
  expect(within(updates).getByText("新しい版があります")).toBeTruthy()
  expect(within(updates).getByText("v1.0.0 → v1.1.0")).toBeTruthy()
  fireEvent.click(within(updates).getByRole("button", { name: "プラグインの行で見る", hidden: true }))
  expect(screen.getByRole("tabpanel", { name: "プラグイン" })).toBeTruthy()
  expect(screen.getByText(/だけを出しています/)).toBeTruthy()
})

test("落としたフォルダを読めなければ知らせ、読んでいる間に落とした物は受けない", async () => {
  const read: unknown[] = []
  openPlugins([], [], undefined, {
    stage: async source => {
      read.push(source)
      return { state: "not-found" }
    },
    install: () => Promise.reject(new Error("not used")),
    unstage: async () => {},
  })
  fireEvent.click(screen.getByRole("button", { name: "追加プラグインをインストール…", hidden: true }))
  const dialog = screen.getByText("追加プラグインをインストール").closest("dialog") as HTMLElement
  const zone = within(dialog).getByText("プラグインのフォルダか zip をここに落とす").parentElement as HTMLElement
  let fail = () => {}
  const folder = {
    name: "tetris",
    isDirectory: true,
    createReader: () => ({ readEntries: (_: unknown, failed: () => void) => (fail = failed) }),
  }
  const zip = new File(["x"], "a.zip")
  const drop = (item: object) =>
    fireEvent.drop(zone, { dataTransfer: { types: ["Files"], items: [{ kind: "file", ...item }] } })
  drop({ webkitGetAsEntry: () => folder })
  drop({ webkitGetAsEntry: () => null, getAsFile: () => zip }) // 読んでいる間
  fail()
  expect(await within(dialog).findByText("⚠ フォルダを読めませんでした")).toBeTruthy()
  expect(read).toEqual([])
  drop({ webkitGetAsEntry: () => null, getAsFile: () => zip })
  expect(await within(dialog).findByText("⚠ 見つかりません")).toBeTruthy()
  expect(read).toHaveLength(1)
})
