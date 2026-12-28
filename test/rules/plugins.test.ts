// 「プラグイン」の決まりを見張る: プラグインの中のファイルの役割、base の utils、core/catalog.ts への書き足し、見本、ステージ・スクリーンを id で名指すファイル、隠しページ入りの状態を読む口、名指してよい id の一覧
import { expect, test } from "bun:test"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { basename, dirname, join, posix, resolve } from "node:path"
import { importsIn } from "../../scripts/import-graph"
import { goneIds, messageKeys, PUBLIC_IDS_DOC, publicIds, publicIdsDoc, publicIdsIn } from "../../scripts/public-ids"
import { WEB_ENTRIES } from "../../scripts/web-build"
import {
  ADDED,
  added,
  BUNDLED,
  bundled,
  bundledFolders,
  crateOf,
  filesEnding,
  filesUnder,
  folders,
  isView,
  named,
  pluginIdsIn,
  pluginRoot,
  plugins,
  ROOT,
  readsOf,
  relative,
  SRC,
  sources,
  specOwner,
  specs,
  withoutDeclareModule,
} from "./sources"

test("画面のビルドが別に組む Web Worker のファイルは base の中にあり、base がその出力の名前で引く。ほかのファイルは型だけ読む", () => {
  const workers = WEB_ENTRIES.filter(e => e.endsWith(".ts")).map(e => relative(SRC, join(ROOT, e)))
  for (const rel of workers) {
    expect(existsSync(join(SRC, rel))).toBe(true)
    expect(rel.startsWith("plugins/base/")).toBe(true)
    const out = `${basename(rel, ".ts")}.js`
    expect(sources.some(f => f.rel !== rel && f.text.includes(`"${out}"`))).toBe(true)
    const name = `./${basename(rel, ".ts")}`
    const readers = sources.filter(f => f.rel !== rel && f.text.includes(`"${name}"`))
    expect(readers.filter(f => !new RegExp(`import type [^;]*"${name}"`).test(f.text)).map(f => f.rel)).toEqual([])
  }
})

test("型の書き足し（declare module）は core/catalog.ts そのもの（見本は matomezu/catalog）に向ける", () => {
  const CATALOG = join(SRC, "core/catalog")
  const bad = [...sources, ...added, ...bundled].flatMap(f =>
    [...f.text.matchAll(/declare module\s+["']([^"']+)["']/g)]
      .map(m => m[1]!)
      .filter(target => {
        if (target.startsWith("*.")) return !f.path.endsWith("css.d.ts")
        if (target === "matomezu/catalog") return false
        return !target.startsWith(".") || resolve(dirname(f.path), target) !== CATALOG
      })
      .map(target => `${relative(ROOT, f.path)} → ${target}`),
  )
  expect(bad).toEqual([])
})

test("base は、ほかのプラグインも、その物も、id で名指さない（AI に見せる文でも。使い方のツアーの値が名指すアクションは除く）", () => {
  const ALLOWED = new Set(["plugins/base/mail/tour.ts: @matomezu/question:tour-question-make"])
  const found = sources
    .filter(f => f.rel.startsWith("plugins/base/"))
    .flatMap(f =>
      pluginIdsIn(f.text)
        .filter(id => id.split(":")[0] !== "@matomezu/base")
        .map(id => `${f.rel}: ${id}`),
    )
  expect(found.filter(n => !ALLOWED.has(n))).toEqual([])
  expect([...ALLOWED].filter(n => !found.includes(n))).toEqual([]) // 無くなった物を許したままにしない
})

// プラグインの中のファイルの役割: 機能台帳に足す定義（kit.define…）は見た目でないファイル、文言の表は messages.ts、見た目を結ぶのはプラグインの ui（plugins の「プラグインの中の形」）
// 同梱プラグイン（bundled-plugins）のテストのファイルは除く
const bundledSources = bundled.filter(f => f.rel.split("/")[1] !== "test").map(f => ({ ...f, rel: `bundled/${f.rel}` }))
test("プラグインが機能台帳に足す定義（kit.define…）は、見た目でないファイルにだけ書く", () => {
  const offenders = [...sources.filter(f => crateOf(f.rel) === "plugins"), ...bundledSources]
    .filter(f => f.rel.endsWith(".tsx") || f.rel.endsWith("/ui.ts"))
    .filter(f => /\bkit\.define[A-Z]/.test(f.text))
    .map(f => f.rel)
  expect(offenders).toEqual([])
})

test("プラグインの文言の表（defineMessages）は、messages.ts にだけ書く", () => {
  const offenders = [...sources.filter(f => crateOf(f.rel) === "plugins"), ...bundledSources]
    .filter(f => !f.rel.endsWith("/messages.ts"))
    .filter(f => /\bdefineMessages\(/.test(f.text))
    .map(f => f.rel)
  expect(offenders).toEqual([])
})

test("見た目を結ぶ（definePluginUi）のは、プラグインの ui だけ", () => {
  const offenders = [...sources.filter(f => crateOf(f.rel) === "plugins"), ...bundledSources]
    .filter(f => !/\/ui\.tsx?$/.test(f.rel))
    .filter(f => /\bdefinePluginUi\(/.test(f.text))
    .map(f => f.rel)
  expect(offenders).toEqual([])
})

// ui は JSX があるときだけ ui.tsx（plugins の「プラグインの中の形」。追加プラグインの見本と scaffold の雛形も）。ts として変換できる ui.tsx は、JSX が無い
const SCAFFOLD = join(ROOT, "internal/plugin/scaffold")
const AS_TS = new Bun.Transpiler({ loader: "ts" })
const parsesAsTs = (text: string) => {
  try {
    AS_TS.transformSync(text)
    return true
  } catch {
    return false
  }
}
test("プラグインの ui.tsx は JSX を持つ（JSX が無ければ ui.ts。追加プラグインの見本と scaffold の雛形も）", () => {
  const builtin = sources.filter(f => crateOf(f.rel) === "plugins" && f.rel.endsWith("/ui.tsx"))
  const samples = [
    ...added.filter(f => basename(f.rel) === "ui.tsx").map(f => ({ ...f, rel: `test/added-plugins/${f.rel}` })),
    ...bundled.filter(f => basename(f.rel) === "ui.tsx").map(f => ({ ...f, rel: `bundled-plugins/${f.rel}` })),
  ]
  const scaffold = filesEnding(SCAFFOLD, "ui.tsx.tmpl").map(path => ({
    rel: relative(ROOT, path),
    text: readFileSync(path, "utf8"),
  }))
  const offenders = [...builtin, ...samples, ...scaffold].filter(f => parsesAsTs(f.text)).map(f => f.rel)
  expect(offenders).toEqual([])
  // 雛形の入口は ui.tsx か ui.ts（テストが名前を見落とさないように）
  expect(readdirSync(SCAFFOLD).filter(n => /^ui\.tsx?\.tmpl$/.test(n))).toHaveLength(1)
})

// 描くコンポーネントになる物: 大文字で始まる名前の関数・クラス、memo などで包んだ物、ビューのフィールドに直に書いた関数（何も描かない () => null は除く）
const COMPONENT_FORMS = [
  /\b(function|class) [A-Z]/,
  /\bconst [A-Z]\w*\s*(:[^=]*)?=\s*(async\s*)?(\((?=\s*[){\w])|\w+\s*=>)/,
  /\b(memo|forwardRef|lazy)\s*(<[^(]*>)?\(/,
  /\b(view|control|\w+View)\s*:\s*(\(|function\b|\w+\s*=>)/,
]
const definesComponent = (text: string) => {
  const drawn = text.replace(/\(\) => null\b/g, "NOTHING")
  return COMPONENT_FORMS.some(form => form.test(drawn))
}
test("ビルトインプラグインの ui.tsx には描くコンポーネントを書かない（別の .tsx に置いて結ぶ。アイコンなどの JSX の値は書いてよい）", () => {
  for (const text of [
    "function A() {",
    "const A = ({ x = 1 }: P) => (x ? <b /> : null)",
    "const A: FC<P> = p => <b />",
    "const A = memo<P>(B)",
    "{ view: () => made && <b /> }",
  ])
    expect([text, definesComponent(text)]).toEqual([text, true])
  for (const text of [
    "const ICON = (\n  <svg />\n)",
    "const ICONS = { [ICON.id]: <Icon />, ids: LIMITS.map(s => s.id) }",
    "{ view: () => null }",
    "{ view: NoteView, onPick: () => { open() } }",
    "function iconsOf(ids: string[]) {",
  ])
    expect([text, definesComponent(text)]).toEqual([text, false])
  const offenders = sources
    .filter(f => crateOf(f.rel) === "plugins" && f.rel.endsWith("/ui.tsx"))
    .filter(f => definesComponent(f.text))
    .map(f => f.rel)
  expect(offenders).toEqual([])
})

// base の utils は、どの機能にも属さない共通の処理の置き場なので、base の utils の外のファイルを読まない。base の機能のフォルダも、直下のファイルも、kit も（kit は base の全部の文言を読むので、機能のフォルダにつながる）（plugins の「プラグインどうしの関係」）
test("base の utils は、base の utils の外のファイルを読まない", () => {
  const utils = sources.filter(f => f.rel.startsWith("plugins/base/utils/"))
  expect(utils.length).toBeGreaterThan(0)
  const offenders = utils.flatMap(f =>
    [...f.text.matchAll(/from\s*["'](\.\.\/[^"']+)["']/g)]
      .map(m => posix.normalize(posix.join(posix.dirname(f.rel), m[1]!)))
      .filter(t => t.startsWith("plugins/base/") && !t.startsWith("plugins/base/utils/"))
      .map(t => `${f.rel} → ${t}`),
  )
  expect(offenders).toEqual([])
})

// base の、多くの機能のフォルダが使う部品や計算を置くフォルダ。直すときに機能のコードまで読まなくてよいように、base の中では、この一覧のフォルダと utils・kit と、messages.ts の型だけを読む（型だけの読みも数える）。
// 画面やアクションを持つかは問わない。多くの機能のフォルダが使い、機能を読まない物を載せる
const SHARED_BY_FEATURES = [
  "assets",
  "birds",
  "book-look",
  "book-settings",
  "code-highlight",
  "corner-status",
  "dialog-host",
  "files", // 絵だけ
  "history",
  "image-attach",
  "item-parts",
  "label",
  "landmark",
  "markdown",
  "outline",
  "place",
  "screen-record",
  "stand",
  "text",
  "window-io",
]
// 一覧の外を読んでよい所（読むファイル → 読まれるファイル）。直したら除く
const SHARED_READS_FEATURE = [
  "dialog-host/index.ts → note", // 伝言のスタンドを開いている間は、文を書きながら決めるキーで後ろのダイアログを決めない
  "dialog-host/ui.ts → settings/settings-screen", // ダイアログの置き場が、設定カテゴリのスロットを開ける
]
test("base の、多くの機能のフォルダが使うフォルダは、機能のフォルダを読まない", () => {
  const BASE = "plugins/base/"
  const inBase = sources.filter(f => f.rel.startsWith(BASE)).map(f => ({ rel: f.rel.slice(BASE.length), text: f.text }))
  // 無くなったか名前の変わったフォルダが、一覧に残っていない
  expect(SHARED_BY_FEATURES.filter(folder => !existsSync(join(SRC, BASE, folder)))).toEqual([])
  const readable = [...SHARED_BY_FEATURES, "utils", "kit"]
  const reads = inBase
    .filter(f => SHARED_BY_FEATURES.includes(f.rel.split("/")[0]!))
    .flatMap(f =>
      importsIn(f.text)
        .filter(i => i.to.startsWith("."))
        .map(i => ({ typeOnly: i.typeOnly, to: posix.join(BASE, posix.dirname(f.rel), i.to) }))
        .filter(i => `${i.to}/`.startsWith(BASE))
        .map(i => ({ ...i, to: i.to.slice(BASE.length) }))
        .filter(i => !readable.includes(i.to.split("/")[0]!) && !(i.to === "messages" && i.typeOnly))
        .map(i => `${f.rel} → ${i.to}`),
    )
  expect(reads.sort()).toEqual(SHARED_READS_FEATURE)
})

// プラグインの index.ts・ui・messages.ts は、機能のフォルダの同じ役割のファイル（ui は、見た目を結ぶ定義の index も）だけを読み、フォルダの奥のファイルを直に読まない。
// フォルダの中は、そのフォルダが組み直してよい。base の utils は機能のフォルダでないので除く（plugins の「プラグインの中の形」）
const ENTRY_READS: Record<string, readonly string[]> = {
  "index.ts": ["index"],
  "ui.tsx": ["ui", "index"],
  "ui.ts": ["ui", "index"],
  "messages.ts": ["messages"],
}
test("プラグインの index・ui・messages は、機能のフォルダの同じ役割のファイルだけを読む", () => {
  const offenders = sources
    .filter(f => crateOf(f.rel) === "plugins" && dirname(f.rel) === pluginRoot(f.rel) && basename(f.rel) in ENTRY_READS)
    .flatMap(f =>
      importsIn(f.text)
        .filter(i => i.kind !== "dynamic" && i.to.startsWith("./"))
        .map(i => i.to.slice(2))
        .filter(spec => {
          const [folder, ...rest] = spec.split("/")
          const root = pluginRoot(f.rel)
          if (`${root}/${folder}` === "plugins/base/utils") return false
          const isFolder = statSync(join(SRC, root, folder!), { throwIfNoEntry: false })?.isDirectory() === true
          if (!isFolder) return false
          const role = rest.length === 0 ? "index" : rest.join("/")
          return !ENTRY_READS[basename(f.rel)]!.includes(role)
        })
        .map(spec => `${f.rel} → ./${spec}`),
    )
  expect(offenders).toEqual([])
})

// 追加プラグインの見本（test/added-plugins/exN。それぞれ開発者プロジェクトの形）: 中（web/src）を直に読まず、プラグイン API の名前だけを読む。
// 見本どうしは読まない。読んでよいのは連携ポイント（matomezu.json の無いフォルダ。例 ex6-spec）を、パッケージの名前で型だけ（import type）。
// 見た目でないファイルは matomezu/ui も React も読まない。テスト（test/）は matomezu/testing と、自分のプラグインのファイルも読み、
// ほかの見本と一緒に組むテストは、その見本のコードもパッケージの名前で読む（ex7 のテストが ex6/ui を読む）
// 見本が答える連携ポイントの持ち主（自分のテストだけが、一緒に組むためにコードを読んでよい。ex7 → ex6）
const answers = (own: string) =>
  added
    .filter(f => f.rel.split("/")[0] === own && f.rel.split("/")[1] !== "test")
    .flatMap(f => readsOf(f.text).map(r => r.spec))
    .filter(spec => specs.includes(spec))
    .map(specOwner)

test("見本の tsconfig は、どれも package.json の typecheck で確かめる", () => {
  const typecheck = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { scripts: { typecheck: string } })
    .scripts.typecheck
  const projects = [...typecheck.matchAll(/-p (\S+)/g)].map(m => m[1]!.replace(/\/tsconfig\.json$/, ""))
  const configs = folders.flatMap(name =>
    readdirSync(join(ADDED, name))
      .filter(f => /^tsconfig.*\.json$/.test(f))
      .map(f => relative(ROOT, join(ADDED, name, f)).replace(/\/tsconfig\.json$/, "")),
  )
  expect(configs.filter(c => !projects.includes(c))).toEqual([])
})

test("見本のフォルダは、見本（matomezu.json）か、対になる見本のある連携ポイント（<見本>-spec）", () => {
  expect(folders.filter(name => !plugins.includes(name) && !specs.includes(name))).toEqual([])
})

test("追加プラグインの見本はプラグイン API と連携ポイント（型だけ）を読み、見本どうしは読まない", () => {
  expect(added.length).toBeGreaterThan(0)
  expect(specs.length).toBeGreaterThan(0)
  const bad = added.flatMap(f => {
    const [own, ...rest] = f.rel.split("/")
    const isTest = rest[0] === "test"
    const view = isView(f.rel) && !isTest
    return readsOf(f.text)
      .filter(({ spec: s, typeOnly }) => {
        if (s.startsWith(".")) {
          const target = relative(ADDED, resolve(dirname(f.path), s))
          if (target.split("/")[0] !== own) return true
          // 見た目でないファイルは、自分の見た目（.tsx と ui.ts）も CSS も読まない（engine の入口が React を読まないように）
          const targetIsView = isView(target) || added.some(a => a.rel === `${target}.tsx`)
          return !view && !isTest && (s.endsWith(".css") || targetIsView)
        }
        const forViews = ["matomezu/ui", "react"]
        const forTests = ["matomezu/testing", "matomezu/ui", "bun:test", "@testing-library/react"]
        if (s === "matomezu") return false // zod も matomezu から読む
        if (s === "matomezu/catalog") return !typeOnly // 型の書き足しの先（ホストの実物の表に無いので、値では読めない）
        if (named(specs, s)) return !typeOnly // 連携ポイントは型だけ
        if (isTest) return !(forTests.includes(s) || named(answers(own!), s))
        return !(forViews.includes(s) && view)
      })
      .map(({ spec }) => `${f.rel} → ${spec}`)
  })
  expect(bad).toEqual([])
})

// 同梱プラグイン（bundled-plugins/<名前>）: 外の作り手と同じく、プラグイン API の名前だけを読み、ほかのフォルダを読まない。
// 見た目でないファイルは matomezu/ui も React も、自分の見た目も CSS も読まない。テスト（test/ の下）は matomezu/testing なども読む
test("同梱プラグインはプラグイン API だけを読み、自分のフォルダの外を読まない", () => {
  expect(bundledFolders.length).toBeGreaterThan(0)
  const bad = bundled.flatMap(f => {
    const own = f.rel.split("/")[0]!
    const isTest = f.rel.split("/").includes("test")
    const view = isView(f.rel) && !isTest
    return readsOf(f.text)
      .filter(({ spec: s, typeOnly }) => {
        if (s.startsWith(".")) {
          const target = relative(BUNDLED, resolve(dirname(f.path), s))
          if (target.split("/")[0] !== own) return true
          const targetIsView = isView(target) || bundled.some(a => a.rel === `${target}.tsx`)
          return !view && !isTest && (s.endsWith(".css") || targetIsView)
        }
        if (s === "matomezu") return false
        if (s === "matomezu/catalog") return !typeOnly
        if (isTest) return !["matomezu/testing", "matomezu/ui", "bun:test", "@testing-library/react"].includes(s)
        return !(["matomezu/ui", "react"].includes(s) && view)
      })
      .map(({ spec }) => `${f.rel} → ${spec}`)
  })
  expect(bad).toEqual([])
})

test("同梱プラグインは matomezu.json を持ち、tsconfig を package.json の typecheck で確かめる", () => {
  const typecheck = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { scripts: { typecheck: string } })
    .scripts.typecheck
  const projects = [...typecheck.matchAll(/-p (\S+)/g)].map(m => m[1]!.replace(/\/tsconfig\.json$/, ""))
  expect(bundledFolders.filter(name => !existsSync(join(BUNDLED, name, "matomezu.json")))).toEqual([])
  expect(bundledFolders.map(name => `bundled-plugins/${name}`).filter(p => !projects.includes(p))).toEqual([])
})

test("連携ポイントは型の宣言だけを持つ（最上位は declare module・import type・export type だけ）", () => {
  const files = added.filter(f => named(specs, f.rel.split("/")[0]!))
  expect(files.length).toBeGreaterThan(0)
  const bad = files.flatMap(f =>
    withoutDeclareModule(f.text)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .split("\n")
      .map(line => line.replace(/\/\/.*$/, "").trim())
      .filter(line => line !== "" && !/^(import|export) type\b/.test(line))
      .map(line => `${f.rel}: ${line}`),
  )
  expect(bad).toEqual([])
})

// 骨組み: ステージ・ダイアログ・パネル・スクリーンアレンジメントなど、描いている場所（ui/scope.tsx）を置く側のファイルと、場所を名指す操作を、描いている場所に向けたフックにして出すファイル、
// ほかのスクリーン・ステージを名指す base の物（コマンドの screensOf・storeActionsOf と、useShowControlCenter など）。ここに無いファイルは、場所を id で名指さない
// （プラグイン API で名指せるのは、スクリーンアレンジメントのウィジェットの中の useArrangedScreens・ScreenView だけで、外では E128）
const FRAMES = [
  "book-new/useCreateBook.tsx",
  "context-menu/ContextMenuHost.tsx",
  "dialog-host/DialogHost.tsx",
  "draw-page/DrawPageView.tsx",
  "left-side-panel/LeftSidePanel.tsx",
  "left-side-panel/hooks.tsx",
  "library/open-from.ts",
  "library/screen.ts",
  "mail/MailReader.tsx",
  "mail/MailWatch.tsx",
  "mail/bird-visit.tsx",
  "mail/hooks.tsx",
  "mail/screen.ts",
  "page-tabs/PageList.tsx",
  "pages/useAddPage.tsx",
  "print-preview/PrintPreviewView.tsx",
  "print-preview/SheetFrame.tsx",
  "print-preview/usePreviewFit.tsx",
  "print-preview/usePrintMeasuring.tsx",
  "references/ReferenceLayer.tsx",
  "right-side-panel/RightSidePanel.tsx",
  "right-side-panel/hooks.tsx",
  "right-side-panel/index.ts",
  "scrap/ScrapForm.tsx",
  "scrap/ScrapView.tsx",
  "scrap/look-open.ts",
  "scrap/look-screens.tsx",
  "search/SearchDialog.tsx",
  "stage/StageView.tsx",
  "stage/index.ts",
  "tool-picker/LongPress.tsx",
  "tool-picker/OpenedPicker.tsx",
  "tool-picker/PickerButton.tsx",
  "tool-picker/ToolPickerView.tsx",
  "tool-switch/ToolSwitchView.tsx",
  "utils/arrival-marquee.tsx",
  "utils/open-dialog-in-recent-stage.tsx",
  "stand/reveal-request.tsx",
  "stand/show-place.tsx",
  "tour-run/kept-window.tsx",
  "tour-run/tour-screen.tsx",
  "window/ScreensView.tsx",
  "window/WindowView.tsx",
  "window/lower-row.ts",
  "window/index.ts",
  "window/show-control-center.tsx",
  "window/useScreenSplit.tsx",
  "workspace/WorkspaceView.tsx",
].map(f => `plugins/base/${f}`)

test("場所（ステージ・スクリーン）を id で名指すのは土台と base の骨組みだけ（場所を置く物・id を取るフック・場所を引数に取る素の操作・向け先のステージの id・ほかのスクリーンの並びを、ほかは使わない）", () => {
  const names =
    /\b(StageScope|PageScope|ActsOnScope|ArrangedProvider|useStoreActions|useStageId|screensOf|arrangementValueIn|storeActionsOf|updatePluginStateAtOf|windowNowOf)\b|ui\/at-hooks"/
  const users = sources
    .filter(f => !["ui", "store"].includes(crateOf(f.rel)) && names.test(f.text))
    .map(f => f.rel)
    .sort()
  expect(users).toEqual([...FRAMES].sort())
})

// プラグインが受け取る状態は隠しページを除いた物。隠しページ入りの状態を読む口（ui の useStateWithHidden）は、土台の行えるかを問う所・コマンドの文脈を組む所だけが使い、
// プラグイン（base と見本と同梱プラグインも）は使わない
test("プラグインは、隠しページ入りの状態を読む口（useStateWithHidden）を使わない", () => {
  const reads = /\buseStateWithHidden\b/
  const files = [
    ...sources.filter(f => crateOf(f.rel) === "plugins"),
    ...added.map(f => ({ ...f, rel: `added/${f.rel}` })),
    ...bundled.map(f => ({ ...f, rel: `bundled/${f.rel}` })),
  ]
  expect(files.filter(f => reads.test(f.text)).map(f => f.rel)).toEqual([])
})

// 文字を打つ入力Form（type の無い・text・search の input と textarea）は、base の TextField・TextArea で描く（入力補助パネルと入力サジェストが付く）。
// 見本のプラグインも同じ。TextField・TextArea そのものは除く
test("文字を打つ入力Form は base の TextField・TextArea で描き、素の input・textarea を書かない", () => {
  const typed = /(?<![-\w])type=(?:"([^"]*)"|\{)/
  const raw = (text: string) =>
    [...text.matchAll(/<(input|textarea)\b([^>]*?)\/?>/gs)].filter(m => {
      if (m[1] === "textarea") return true
      const t = typed.exec(m[2] ?? "")
      return t === null || t[1] === "text" || t[1] === "search"
    }).length
  const files = [
    ...sources.filter(f => f.rel.endsWith(".tsx")),
    ...added.filter(f => f.rel.endsWith(".tsx")).map(f => ({ ...f, rel: `added/${f.rel}` })),
  ]
  expect(files.filter(f => f.rel !== "plugins/base/text/TextField.tsx" && raw(f.text) > 0).map(f => f.rel)).toEqual([])
})

// 画面の要素（DOM のノード）を読む処理: 要素の大きさ・位置を測る・ポインタの下の要素を探す・要素を辿る・文書の範囲を作るなど（window の知らせ・matchMedia・requestAnimationFrame は入らない）
const READS_ELEMENTS =
  /\.(getBoundingClientRect|getClientRects|elementFromPoint|elementsFromPoint|querySelector|querySelectorAll|closest|createTreeWalker|createRange|contentDocument|parentElement|offsetWidth|offsetHeight|activeElement)\b|\bgetComputedStyle\(|\binstanceof (HTML|SVG)\w*Element\b/
// 入力Form の名乗りと焦点を引くファイル（画面のコマンドの when・run が、焦点のある入力Form を問う）
const READS_ELEMENTS_EXCEPT = ["plugins/base/text/focus.ts"]

test("プラグインの、画面の要素を読むファイルは見た目のファイル（.tsx）", () => {
  const offenders = sources
    .filter(f => f.rel.startsWith("plugins/") && f.rel.endsWith(".ts") && !READS_ELEMENTS_EXCEPT.includes(f.rel))
    .filter(f => READS_ELEMENTS.test(f.text.replace(/\/\/.*$/gm, "")))
    .map(f => f.rel)
  expect(offenders).toEqual([])
})

// プラグインが直に使わないブラウザの口: 外を開く物（新しいタブ）と場所を読む物（画面の文書の URL・ブラウザの言語）。
// ホストクライアントがインスタンスに渡した口を、base のフック（useOpenInNewTab・useFontsCss）で使う（「構造とクレート」の「ホストとブラウザとのやり取り」）
const BROWSER_PLACES =
  /\bwindow\.open\(|\bnavigator\.languages?\b|\bdocument\.baseURI\b|\blocation\.(href|origin|pathname|search|hash|assign|replace|reload)\b/
// 書き出した HTML のファイルの中で動かす文（matomezu の窓では動かさない）
const BROWSER_PLACES_EXCEPT = ["plugins/base/print-preview/export-html-viewer.tsx"]

test("プラグインは、外を開く物と場所を読む物のブラウザの口を直に使わない", () => {
  const offenders = sources
    .filter(f => f.rel.startsWith("plugins/") && !BROWSER_PLACES_EXCEPT.includes(f.rel))
    .filter(f => BROWSER_PLACES.test(f.text.replace(/\/\/.*$/gm, "")))
    .map(f => f.rel)
  expect(offenders).toEqual([])
})

// 1 か所でも訳のファイルを静的に読むと、全部の言語が画面の JS に入る
test("画面の入口から静的に辿れるファイルに、言語ごとの訳は無い", () => {
  const fileOf = (from: string, to: string) =>
    ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]
      .map(x => resolve(dirname(from), to) + x)
      .find(f => /\.tsx?$/.test(f) && existsSync(f))
  const seen = new Set([join(SRC, "main.tsx")])
  for (const file of seen)
    for (const i of importsIn(readFileSync(file, "utf8"))) {
      if (i.kind === "dynamic" || i.typeOnly || !i.to.startsWith(".")) continue
      const to = fileOf(file, i.to)
      if (to) seen.add(to)
    }
  const language = [...seen].map(f => relative(SRC, f)).filter(f => /^plugins\/language-/.test(f))
  expect(language.length).toBeGreaterThan(0)
  expect(language.filter(f => !/\/(ui|plugin|kit|messages|folder-names)\.ts$/.test(f))).toEqual([])
})

// 追加プラグインが名指してよい id の一覧（API リファレンス）が、今の定義と合うか
const publicIdsNow = publicIds()
const publicIdsText = readFileSync(join(ROOT, PUBLIC_IDS_DOC), "utf8")

test("名指してよい id の一覧は、今の定義と同じ", () => {
  const listed = publicIdsIn(publicIdsText)
  expect(goneIds(listed, publicIdsNow), "消えた id。壊す変更なので、ユーザーに聞いてから一覧を作り直す").toEqual([])
  expect(goneIds(publicIdsNow, listed), "一覧に足りない id。bun scripts/plugin-reference.ts で作り直す").toEqual([])
  expect(publicIdsText, "bun scripts/plugin-reference.ts で作り直す").toBe(publicIdsDoc(publicIdsNow))
})

test("プラグイン状態は address を持つ宣言だけ、文言の鍵は一覧に入れない", () => {
  expect(publicIdsNow.get("pluginStates")).toContain("@matomezu/control-center:content-area")
  expect(publicIdsNow.get("pluginStates")).not.toContain("@matomezu/control-center:library-maximized")
  const listed = new Set([...publicIdsNow.values()].flat())
  expect(listed.has("@matomezu/base:Split screen")).toBe(false)
  expect(messageKeys()).toContain("@matomezu/base:Split screen")
})

test("同じ id が別の種類に残っていても、消えた種類の id を見つける", () => {
  const before = new Map([
    ["actions", ["@a/b:c"]],
    ["commands", ["@a/b:c"]],
  ])
  expect(goneIds(before, new Map([["actions", ["@a/b:c"]]]))).toEqual(["commands @a/b:c"])
})

test("同梱プラグインと見本が名指すビルトインの id は、どれも一覧に在る", () => {
  const listed = new Set([...publicIdsNow.values()].flat())
  const used = new Map<string, string>()
  for (const dir of [BUNDLED, ADDED])
    for (const path of filesUnder(dir))
      if (/\.tsx?$/.test(path))
        for (const [, id] of readFileSync(path, "utf8").matchAll(/["'`](@matomezu\/[a-z-]+:[a-z0-9-]+)["'`]/g))
          used.set(id as string, path)
  expect(used.size).toBeGreaterThan(0)
  expect([...used].filter(([id]) => !listed.has(id))).toEqual([])
})
