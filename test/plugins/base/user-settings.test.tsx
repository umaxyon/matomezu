// 設定画面の「全体」: 利用者の設定の項目を、項目のビューか値の形から作った入力Form で並べる（base の UserSettings）。設定画面はコントロールセンターの「全体設定」で開く
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { z } from "zod"
import { defineMessages } from "../../../web/src/core/i18n/messages"
import { userSetting } from "../../../web/src/core/settings"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { LISTED_WORKROOMS_SETTING } from "../../../web/src/plugins/base/participant"
import { AVATAR, SETTINGS_SET, USER_NAME } from "../../../web/src/plugins/base/settings"
import { defineSettingsCategory } from "../../../web/src/plugins/base/ui"
import { CONTROL_CENTER } from "../../../web/src/plugins/control-center"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import { pluginKit } from "../../../web/src/store/kit"
import { placeAdded } from "../../../web/src/ui/layout"
import { type AnyPluginUi, definePluginUi } from "../../../web/src/ui/plugin"
import { MatomezuProvider } from "../../../web/src/ui/store-context"
import { WindowRoot } from "../../../web/src/ui/WindowRoot"
import { SAMPLE_BOOKS } from "../../sample-books"

afterEach(cleanup)

// 真偽・選択肢・数・文字と、入力Form を作れない形の項目を持つ追加プラグイン
const kit = pluginKit(
  "@ex/s",
  defineMessages({
    on: { en: "On", ja: "入り" },
    mode: { en: "Mode", ja: "モード" },
    fast: { en: "Fast", ja: "速い" },
    size: { en: "Size", ja: "大きさ" },
    nick: { en: "Nick", ja: "呼び名" },
    list: { en: "List", ja: "一覧" },
  }),
)
const EX_PLUGIN = kit.plugin({
  userSettings: [
    kit.defineSetting({ id: "on", title: "on", schema: z.boolean(), default: false }),
    kit.defineSetting({
      id: "mode",
      title: "mode",
      schema: z.enum(["fast", "slow"]),
      default: "slow",
      optionTitles: { fast: kit.message("fast") },
    }),
    kit.defineSetting({ id: "size", title: "size", schema: z.number().min(1).max(50), default: 3 }),
    kit.defineSetting({ id: "nick", title: "nick", schema: z.string().min(1), default: "a" }),
    kit.defineSetting({ id: "list", title: "list", schema: z.array(z.string()), default: [] }),
  ],
})
const EX = definePluginUi(EX_PLUGIN, {})

// book のブックを開いた（無ければブックを開いていない）ステージで、設定画面を開いて「全体」の中身（tabpanel）を返す（コントロールセンターの「全体設定」で）
function renderGeneral(
  added: readonly AnyPluginUi[] = [EX],
  book?: string,
  assets = true,
  builtin: readonly AnyPluginUi[] = BUILTIN_UI,
) {
  const store = createMatomezu({
    controlCenter: BUILTIN_CONTROL_CENTER,
    books: book === undefined ? [] : SAMPLE_BOOKS,
    lang: "ja",
    plugins: builtin,
    added,
    ...(assets
      ? { assetsHost: { url: (id: string) => `api/assets/${id}`, put: () => Promise.reject(new Error("no host")) } }
      : {}),
  })
  if (book !== undefined) store.actions.openBook("s1", book)
  render(
    <MatomezuProvider instance={store} layout={placeAdded(DEFAULT_LAYOUT, store.plugins)}>
      <WindowRoot />
    </MatomezuProvider>,
  )
  fireEvent.click(screen.getByRole("button", { name: "全体設定", hidden: true }))
  const value = (id: string) => userSetting(store.catalog.core, store.state.getState().settings, `@ex/s:${id}`)
  return { store, value, general: screen.getByRole("tabpanel", { name: "全体" }) }
}

test("「全体」は base の項目を見出しなしで先に、どの設定カテゴリも並べていないプラグインの項目をプラグインの名前（名乗っていなければ id）の見出しの下に並べる（マークダウンの項目は「マークダウン」に並べるので出さない）。ショートカットキーの行は出さない（設定画面のショートカットキーで変える）", () => {
  const { general } = renderGeneral()
  expect(within(general).getByLabelText("言語")).toBeTruthy()
  expect(within(general).getByLabelText("スキン")).toBeTruthy()
  expect(within(general).queryByText("ショートカットキー")).toBeNull()
  expect(
    within(general)
      .getAllByRole("heading", { level: 4 })
      .map(h => h.textContent),
  ).toEqual(["絵文字", "@ex/s"])
  expect(within(general).queryByText("Tabキー")).toBeNull()
  // 入力Form を作れない形の項目は出さない
  expect(within(general).queryByText("一覧")).toBeNull()
})

test("ワークルームの AI にかかわる項目は「ワークルーム」に、ノートの字数の上限は「ワークルームのノート」に並び（数のあとに単位の「字」）、「全体」には出さない", () => {
  const { general } = renderGeneral()
  const moved = [
    "伝言期限",
    "参加の有効時間",
    "コンテキストバー上限",
    "セッション名を作業名に",
    "AI に見せるワークルーム",
  ]
  const limits = ["ワークルームノート", "運用ノート", "管理者ノート", "プロジェクトの管理者ノート"]
  for (const name of [...moved, ...limits]) expect(within(general).queryAllByText(name)).toEqual([])
  fireEvent.click(screen.getByRole("tab", { name: "ワークルーム" }))
  const workroom = screen.getByRole("tabpanel", { name: "ワークルーム" })
  for (const name of moved) expect(within(workroom).getAllByText(name).length).toBeGreaterThan(0)
  fireEvent.click(screen.getByRole("tab", { name: "ワークルームのノート" }))
  const notes = screen.getByRole("tabpanel", { name: "ワークルームのノート" })
  for (const name of limits) expect(within(notes).getAllByLabelText(name).length).toBeGreaterThan(0)
  expect(within(notes).getAllByText("字")).toHaveLength(limits.length)
})

test("ブックを開いたステージで開いた設定画面でも、「全体」の項目を変えられる（許すかはコントロールセンターが決める）", () => {
  const { general, value } = renderGeneral(undefined, SAMPLE_BOOKS[0]!.id)
  fireEvent.click(within(general).getByRole("switch", { name: "入り" }))
  expect(value("on")).toBe(true)
})

test("値の形から入力Form を作る: 真偽はスイッチ、選択肢はセレクトForm（名前があれば名前）、数と文字はテキストForm で離れたときに変え、空にすれば既定に戻す", () => {
  const { general, value } = renderGeneral()
  fireEvent.click(within(general).getByRole("switch", { name: "入り" }))
  expect(value("on")).toBe(true)
  const mode = within(general).getByLabelText("モード") as HTMLSelectElement
  expect([...mode.options].map(o => o.textContent)).toEqual(["速い", "slow"])
  fireEvent.change(mode, { target: { value: "fast" } })
  expect(value("mode")).toBe("fast")
  const size = within(general).getByLabelText("大きさ") as HTMLInputElement
  fireEvent.change(size, { target: { value: "5" } })
  expect(value("size")).toBe(3)
  fireEvent.blur(size)
  expect(value("size")).toBe(5)
  // 形に合わない値は断られ、今の値に戻る
  fireEvent.change(size, { target: { value: "0" } })
  fireEvent.keyDown(size, { key: "Enter" })
  expect(value("size")).toBe(5)
  expect(size.value).toBe("5")
  const nick = within(general).getByLabelText("呼び名") as HTMLInputElement
  fireEvent.change(nick, { target: { value: "b" } })
  fireEvent.blur(nick)
  expect(value("nick")).toBe("b")
  fireEvent.change(nick, { target: { value: "" } })
  fireEvent.blur(nick)
  expect(value("nick")).toBe("a")
})

// 設定画面を Escape で閉じる（入力から焦点は外れない）
const closeByEscape = () => fireEvent.keyDown(screen.getByRole("dialog", { name: "設定" }), { key: "Escape" })

test("数と文字は、打って離れずに設定画面を閉じても変わる。Enter のあとに閉じても、もう書かない。範囲の外の数と読めない字は変えない", () => {
  const open = (label: string) => {
    fireEvent.click(screen.getByRole("button", { name: "全体設定", hidden: true }))
    return within(screen.getByRole("tabpanel", { name: "全体" })).getByLabelText(label) as HTMLInputElement
  }
  const { general, store, value } = renderGeneral()
  fireEvent.change(within(general).getByLabelText("大きさ"), { target: { value: "5" } })
  closeByEscape()
  expect(screen.queryByRole("dialog", { name: "設定" })).toBeNull()
  expect(value("size")).toBe(5)
  fireEvent.change(open("呼び名"), { target: { value: "b" } })
  closeByEscape()
  expect(value("nick")).toBe("b")

  const size = open("大きさ")
  fireEvent.change(size, { target: { value: "7" } })
  fireEvent.keyDown(size, { key: "Enter" })
  const settings = store.state.getState().settings
  closeByEscape()
  expect(store.state.getState().settings).toBe(settings)
  expect(value("size")).toBe(7)

  fireEvent.change(open("大きさ"), { target: { value: "0" } })
  closeByEscape()
  expect(value("size")).toBe(7)
  const unreadable = open("大きさ")
  Object.defineProperty(unreadable, "validity", { value: { badInput: true } })
  fireEvent.change(unreadable, { target: { value: "" } })
  closeByEscape()
  expect(value("size")).toBe(7)
})

test("数の上限を超える数を打つと、その場で上限の数になる", () => {
  const { general, value } = renderGeneral()
  const size = within(general).getByLabelText("大きさ") as HTMLInputElement
  fireEvent.change(size, { target: { value: "60" } })
  expect(size.value).toBe("50")
  fireEvent.blur(size)
  expect(value("size")).toBe(50)
})

test("コントロールセンターが変えさせない項目は、灰色で押せない", () => {
  const fixed = { ...CONTROL_CENTER, fixedUserSettings: ["@matomezu/base:skin", "@ex/s:on"] }
  const [base, center, ...rest] = BUILTIN_UI
  const { general: view } = renderGeneral([EX], undefined, true, [
    base,
    { ...center, controlCenters: [fixed] } as AnyPluginUi,
    ...rest,
  ])
  expect((within(view).getByLabelText("スキン") as HTMLSelectElement).closest("fieldset")?.disabled).toBe(true)
  expect((within(view).getByRole("switch", { name: "入り" }) as HTMLButtonElement).closest("fieldset")?.disabled).toBe(
    true,
  )
  expect((within(view).getByLabelText("言語") as HTMLSelectElement).closest("fieldset")?.disabled).toBe(false)
})

test("「全体」の頭の行は、アバターとユーザー名と［変える］（見せるだけ）。ユーザー名とアバターの行は下に並べない。どれを押しても、ユーザー名とアバターのダイアログを開き、キャンセルは何も変えない", () => {
  const { general, store } = renderGeneral()
  expect(within(general).queryByLabelText("ユーザー名")).toBeNull()
  expect(within(general).queryByLabelText("アバター")).toBeTruthy()
  expect(within(general).getByText("あなた")).toBeTruthy()
  const dialog = () => screen.queryByRole("dialog", { name: "ユーザー名とアバター" })
  for (const name of ["アバター", "あなた", "変える"]) {
    fireEvent.click(within(general).getByRole("button", { name }))
    // アバターが無ければ、画像を落とす枠
    expect(within(dialog() as HTMLElement).getByRole("button", { name: "ここに画像をドロップ" })).toBeTruthy()
    fireEvent.change(within(dialog() as HTMLElement).getByLabelText("ユーザー名"), { target: { value: "bob" } })
    fireEvent.click(within(dialog() as HTMLElement).getByRole("button", { name: "キャンセル" }))
    expect(dialog()).toBeNull()
  }
  expect(store.state.getState().settings).not.toHaveProperty(USER_NAME.id)
})

test("アバターが在れば、ダイアログは今の絵と［削除］。削除して確定すると、アバターを外す（ユーザー名と一緒に 1 回で変える）", () => {
  const { general, store } = renderGeneral()
  store.actions.perform(SETTINGS_SET.id, { values: { [AVATAR.id]: "c".repeat(64) } })
  fireEvent.click(within(general).getByRole("button", { name: "変える" }))
  const dialog = screen.getByRole("dialog", { name: "ユーザー名とアバター" })
  expect(within(dialog).getByRole("img", { name: "アバター" })).toBeTruthy()
  expect(within(dialog).queryByRole("button", { name: "ここに画像をドロップ" })).toBeNull()
  fireEvent.click(within(dialog).getByRole("button", { name: "削除" }))
  expect(within(dialog).getByRole("button", { name: "ここに画像をドロップ" })).toBeTruthy()
  fireEvent.change(within(dialog).getByLabelText("ユーザー名"), { target: { value: "bob" } })
  fireEvent.click(within(dialog).getByRole("button", { name: "確定" }))
  const settings = store.state.getState().settings
  expect(settings).not.toHaveProperty(AVATAR.id)
  expect(settings[USER_NAME.id]).toBe("bob")
  expect(within(general).getByText("bob")).toBeTruthy()
})

test("アバターの画像を読めなければ（読む URL の無い窓・読み込みの失敗）、人の絵を描く", () => {
  const face = (general: HTMLElement) => within(general).getByRole("button", { name: "アバター" })
  const avatar = { values: { [AVATAR.id]: "c".repeat(64) } }
  const hostless = renderGeneral(undefined, undefined, false)
  hostless.store.actions.perform(SETTINGS_SET.id, avatar)
  expect(face(hostless.general).querySelector("img")).toBeNull()
  expect(face(hostless.general).querySelector("svg")).toBeTruthy()
  cleanup()
  const hosted = renderGeneral()
  hosted.store.actions.perform(SETTINGS_SET.id, avatar)
  const img = face(hosted.general).querySelector("img")
  if (img) fireEvent.error(img) // 読み込みの失敗（テストの窓がもう失敗を起こしていれば、img はもう無い）
  expect(face(hosted.general).querySelector("img")).toBeNull()
  expect(face(hosted.general).querySelector("svg")).toBeTruthy()
})

test("ダイアログを開くとユーザー名の入力Formに焦点があり、Enter で確定する", () => {
  const { general, store } = renderGeneral()
  fireEvent.click(within(general).getByRole("button", { name: "変える" }))
  const dialog = screen.getByRole("dialog", { name: "ユーザー名とアバター" })
  const name = within(dialog).getByLabelText("ユーザー名")
  expect(document.activeElement).toBe(name)
  fireEvent.change(name, { target: { value: "carol" } })
  fireEvent.keyDown(name, { key: "Enter" })
  expect(store.state.getState().settings[USER_NAME.id]).toBe("carol")
  expect(screen.queryByRole("dialog", { name: "ユーザー名とアバター" })).toBeNull()
})

test("コントロールセンターがアバターかユーザー名を変えさせないなら、頭の行は灰色で押せない", () => {
  const fixed = { ...CONTROL_CENTER, fixedUserSettings: [AVATAR.id] }
  const [base, center, ...rest] = BUILTIN_UI
  const { general } = renderGeneral([EX], undefined, true, [
    base,
    { ...center, controlCenters: [fixed] } as AnyPluginUi,
    ...rest,
  ])
  for (const name of ["アバター", "あなた", "変える"])
    expect((within(general).getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true)
})

test("設定画面の左の一覧は、UI マッピングが置いた設定カテゴリを並べる（全体・ワークルーム・ワークルームのノート・マークダウン・ショートカットキー・パーツポジション・プラグイン・ネットワーク・更新・バックアップ）。「マークダウン」は Tab キーとソースのペインの見た目と段落の中の改行の項目を並べ、行番号と空白は既定で入り、段落の中の改行は既定で改行にする", () => {
  renderGeneral()
  expect(screen.getAllByRole("tab").map(t => t.textContent)).toEqual([
    "全体",
    "ワークルーム",
    "ワークルームのノート",
    "マークダウン",
    "ショートカットキー",
    "パーツポジション",
    "プラグイン",
    "ネットワーク",
    "更新",
    "データベース",
  ])
  fireEvent.click(screen.getByRole("tab", { name: "マークダウン" }))
  const markdown = screen.getByRole("tabpanel", { name: "マークダウン" })
  expect(within(markdown).queryAllByRole("heading", { level: 4 })).toEqual([])
  expect(within(markdown).getByText("Tabキー")).toBeTruthy()
  expect(within(markdown).getByRole("switch", { name: "行番号を出す" }).getAttribute("aria-checked")).toBe("true")
  expect(within(markdown).getByRole("switch", { name: "カーソル行に下線" }).getAttribute("aria-checked")).toBe("false")
  expect(within(markdown).getByRole("switch", { name: "空白と Tab を見せる" }).getAttribute("aria-checked")).toBe(
    "true",
  )
  const softBreak = within(markdown).getByRole("combobox", { name: "段落の中の改行" }) as HTMLSelectElement
  expect(softBreak.value).toBe("line-break")
  expect([...softBreak.options].map(o => o.textContent)).toEqual(["改行にする", "空白にする（GFM方式）"])
})

test("追加プラグインは設定カテゴリを足せる（置いてほしい所の後ろに並び、名指した項目は「全体」から外れる）", () => {
  const category = defineSettingsCategory({
    id: "@ex/s:settings",
    title: kit.message("mode") as never, // 試しのプラグインは文言の表に書き足していない
    settings: ["@ex/s:mode", "@ex/s:on"],
    place: { after: "@matomezu/base:settings-general" },
  })
  const { general } = renderGeneral([definePluginUi(EX_PLUGIN, { widgets: [category] })])
  expect(screen.getAllByRole("tab").map(t => t.textContent)).toEqual([
    "全体",
    "モード",
    "ワークルーム",
    "ワークルームのノート",
    "マークダウン",
    "ショートカットキー",
    "パーツポジション",
    "プラグイン",
    "ネットワーク",
    "更新",
    "データベース",
  ])
  expect(within(general).queryByLabelText("モード")).toBeNull()
  expect(within(general).getByLabelText("大きさ")).toBeTruthy()
  fireEvent.click(screen.getByRole("tab", { name: "モード" }))
  const own = screen.getByRole("tabpanel", { name: "モード" })
  // 名指した順に並べる（セレクトForm のモードが先、スイッチの入りが後）
  const mode = within(own).getByLabelText("モード")
  const on = within(own).getByRole("switch", { name: "入り" })
  expect(mode.compareDocumentPosition(on) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test("「ワークルーム」の AI に見せるワークルームは［全部｜5 件］で選べ、全部に戻すと値を消す", () => {
  const { store } = renderGeneral()
  fireEvent.click(screen.getByRole("tab", { name: "ワークルーム" }))
  const panel = screen.getByRole("tabpanel", { name: "ワークルーム" })
  const value = () => userSetting(store.catalog.core, store.state.getState().settings, LISTED_WORKROOMS_SETTING.id)
  const all = () => within(panel).getByRole("radio", { name: "全部のワークルーム" }) as HTMLInputElement
  const recent = () =>
    within(panel).getByRole("radio", { name: "様子が最近変わった 5 件のワークルーム" }) as HTMLInputElement
  expect(all().checked).toBe(true)
  fireEvent.click(recent())
  expect(value()).toBe("recent")
  expect(recent().checked).toBe(true)
  fireEvent.click(all())
  expect(value()).toBe("all")
  expect(LISTED_WORKROOMS_SETTING.id in store.state.getState().settings).toBe(false)
  expect(all().checked).toBe(true)
})

test("「文字の色」は名前の右の「？」を押すと説明の吹き出しを出し、もう一度押すか、Esc か、外を押すと閉じる（Esc で設定画面は閉じない）", () => {
  const { general } = renderGeneral()
  const help = within(general).getByRole("button", { name: "文字の色" })
  const text = "文字の一部に付ける、成功・情報・注意・エラーの色を変える。本文やキャプションの文字の装飾で使う"
  expect(help.getAttribute("aria-expanded")).toBe("false")
  fireEvent.click(help)
  expect(screen.getByRole("note").textContent).toBe(text)
  expect(help.getAttribute("aria-expanded")).toBe("true")
  fireEvent.pointerDown(help)
  fireEvent.click(help)
  expect(screen.queryByRole("note")).toBeNull()
  fireEvent.click(help)
  fireEvent.keyDown(help, { key: "Escape" })
  expect(screen.queryByRole("note")).toBeNull()
  expect(screen.getByRole("tabpanel", { name: "全体" })).toBeTruthy()
  fireEvent.click(help)
  fireEvent.pointerDown(document.body)
  expect(screen.queryByRole("note")).toBeNull()
  // 色の丸は横に並び、名前を押しても丸と同じ所を指す
  expect(within(general).getByLabelText("注意").getAttribute("aria-haspopup")).toBe("dialog")
})
