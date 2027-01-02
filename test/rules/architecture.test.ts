// 「構造とクレート」の決まりを見張る: クレートと Go のパッケージが読んでよいもの、状態を変える所、ホストとブラウザに触る所、error
import { describe, expect, test } from "bun:test"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { importsIn, localName } from "../../scripts/import-graph"
import { SUBJECT_ROLE_FIELDS, type SubjectRole } from "../../web/src/core/def/subject"
import { MEDIATED, MEDIATED_CATALOG_KEYS, MEDIATED_FIELDS, MEDIATED_KEYS } from "../../web/src/core/mediator/assemble"
import { BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import {
  ALLOWED,
  added,
  apiAllowed,
  baseAllowed,
  bundled,
  CRATES,
  crateOf,
  filesEnding,
  importsOf,
  inOwnCrate,
  isView,
  LIBRARY_READERS,
  pluginIdsIn,
  pluginRoot,
  ROOT,
  ROOT_FILES,
  readsOf,
  relative,
  SRC,
  sources,
  topOf,
} from "./sources"

test("外のライブラリを読むファイルは、そのライブラリの型を書き出す物に出さない（matomezu の形に移して出す）", () => {
  const bad = Object.keys(LIBRARY_READERS).flatMap(rel => {
    const text = sources.find(f => f.rel === rel)!.text
    // そのライブラリから読み込んだ名前（import type * as X・import { a, b as c }・既定の名前）
    const names = importsIn(text)
      .filter(i => i.kind === "import" && LIBRARY_READERS[rel]!.includes(i.to))
      .flatMap(i => [...i.whole.map(w => w.replace(/^\* as /, "")), ...i.names.map(localName)])
    // 一番外の文（行の頭で始まる所ごと）のうち、書き出す物。関数は中身を除いた形（引数と返す型）だけを見る
    const exported = text
      .split(/\n(?=\S)/)
      .filter(st => st.startsWith("export"))
      .map(st => (st.startsWith("export function") ? st.slice(0, st.indexOf("{\n")) : st))
    return exported
      .filter(st => /\bimport\(/.test(st) || names.some(n => new RegExp(`\\b${n}\\b`).test(st)))
      .map(st => `${rel}: ${st.split("\n")[0]}`)
  })
  expect(bad).toEqual([])
})

test("web/src の直下は、決めたクレートとファイルだけ", () => {
  expect(readdirSync(SRC).sort()).toEqual([...CRATES, ...ROOT_FILES].sort())
})

// 規則はファイルの rel を / 区切りで照合する。rel が OS の区切りのままだと、絞り込みが 0 件になって黙って通る
test("規則が照合するファイルの rel は / 区切りで、web/src のファイルはどれもクレートかの直下のファイルに当たる", () => {
  expect([...sources, ...added, ...bundled].filter(f => f.rel.includes("\\")).map(f => f.rel)).toEqual([])
  expect(sources.filter(f => ![...CRATES, ...ROOT_FILES].includes(crateOf(f.rel))).map(f => f.rel)).toEqual([])
})

// 見た目から読む CSS は同じプラグインの中、土台なら同じクレートの中だけ。
function ownStyle(rel: string, target: string) {
  return isView(rel) && (crateOf(rel) === "plugins" ? pluginRoot(target) === pluginRoot(rel) : inOwnCrate(rel, target))
}

test("CSS は別のプラグインやクレートの見た目から直接読めない", () => {
  const css = "plugins/items/card/detail/Card.module.css"
  expect(ownStyle("plugins/items/card/ui.ts", css)).toBe(true)
  expect(ownStyle("plugins/items/card/data.ts", css)).toBe(false)
  expect(ownStyle("plugins/items/label/Label.tsx", css)).toBe(false)
  expect(ownStyle("plugins/base/View.tsx", "ui/View.module.css")).toBe(false)
  expect(ownStyle("ui/View.tsx", css)).toBe(false)
})

describe("依存の向き", () => {
  for (const file of sources) {
    const crate = crateOf(file.rel)
    const targets = importsOf(file)
    const local = (t: string) =>
      ["core", "store", "ui", "plugins", "host-client", "engine"].includes(topOf(t)) && !t.endsWith(".css")
    if (crate === "plugins") {
      const own = pluginRoot(file.rel)
      const pluginAllowed = own === "plugins/base" ? baseAllowed : apiAllowed
      test(file.rel, () => {
        const bad = targets.filter(t => {
          if (t.endsWith(".css")) return !ownStyle(file.rel, t)
          if (!local(t)) return !pluginAllowed(file.rel)(t)
          if (topOf(t) !== "plugins") return !pluginAllowed(file.rel)(topOf(t))
          // 同じプラグインの中（下のフォルダも含む）か、base の入口（index・ui）だけ。見た目でないファイルは見た目を読まない
          const root = pluginRoot(t)
          const isEntry = t === root || t === `${root}/index` || t === `${root}/ui`
          // ビルトインプラグインの一覧（plugins/index.ts・plugins/ui.ts）は、どのプラグインの入口も読む
          const assembly = file.rel === "plugins/index.ts" || file.rel === "plugins/ui.ts"
          const entry = isEntry && (root === "plugins/base" || assembly)
          if (t !== own && !t.startsWith(`${own}/`) && !entry) return true
          const targetIsView = basename(t) === "ui" || sources.some(f => f.rel === `${t}.tsx`)
          return !isView(file.rel) && targetIsView
        })
        expect(bad).toEqual([])
      })
      continue
    }
    const allowed = ALLOWED[crate]
    if (!allowed) continue
    test(file.rel, () => {
      // 土台（core・store・ui）は、プラグインを読まない
      const bad = targets.filter(t => {
        if (t.endsWith(".css")) return !ownStyle(file.rel, t)
        return !inOwnCrate(file.rel, t) && (local(t) ? !allowed(topOf(t)) : !allowed(t))
      })
      expect(bad).toEqual([])
    })
  }
})

// プラグインの外（ホストのエンジン・testing・画面の入口）
const PLUGIN_OUTSIDERS = (rel: string) => ["engine", "testing"].includes(crateOf(rel)) || rel === "main.tsx"
test("プラグインの外が読むプラグインは、ビルトインの一覧と各プラグインの入口だけ（中のファイルは、そのプラグインが組み直してよい所）", () => {
  const entry = (t: string) =>
    t === "plugins" ||
    t === "plugins/ui" ||
    [pluginRoot(t), `${pluginRoot(t)}/index`, `${pluginRoot(t)}/ui`].includes(t)
  const bad = sources
    .filter(f => PLUGIN_OUTSIDERS(f.rel))
    .flatMap(f =>
      importsOf(f)
        .filter(t => topOf(t) === "plugins" && !entry(t))
        .map(t => `${f.rel} → ${t}`),
    )
  expect(bad).toEqual([])
})

test("画面の入口（main.tsx）が読むのは、土台・host-client・ビルトインの一覧・plugin-modules の画面用・React だけ", () => {
  const ok = (t: string) =>
    ["core", "store", "ui", "host-client"].includes(topOf(t)) ||
    ["plugins", "plugins/ui", "plugin-modules/ui", "react", "react-dom/client"].includes(t)
  const main = sources.find(f => f.rel === "main.tsx")!
  expect(importsOf(main).filter(t => !ok(t))).toEqual([])
})

test("状態を変えるのは store の中だけ（画面は setState を使わない）", () => {
  const offenders = sources.filter(f => crateOf(f.rel) !== "store" && /\bsetState\b/.test(f.text)).map(f => f.rel)
  expect(offenders).toEqual([])
})

test("土台（core・store・ui）は、プラグインの物を id で名指さない", () => {
  const offenders = sources
    .filter(f => ["core", "store", "ui"].includes(crateOf(f.rel)))
    .flatMap(f => pluginIdsIn(f.text).map(id => `${f.rel}: ${id}`))
  expect(offenders).toEqual([])
})

test("プラグインの id は文の途中でも拾い、行末のコメントは除く", () => {
  expect(
    pluginIdsIn('const text = "先に @matomezu/example:open と @matomezu/other を確認" // @matomezu/comment'),
  ).toEqual(["@matomezu/example:open", "@matomezu/other"])
})

test("server が役のレコードから読むフィールドは core の取り決めにある", () => {
  // 役ごとに、レコードを読む構造体の宣言を引く。recorded-calls だけは関数の中の無名の構造体
  const records: Record<SubjectRole, [string, RegExp]> = {
    participants: ["participants.go", /^type participantRecord struct \{([^}]+)\}/m],
    workrooms: ["participants.go", /^type workroomRecord struct \{([^}]+)\}/m],
    "paired-hosts": ["pairing.go", /^type pairedHostRecord struct \{([^}]+)\}/m],
    "pairing-requests": ["pairing.go", /^type pairingRequestRecord struct \{([^}]+)\}/m],
    "recorded-calls": ["recorded_calls.go", /h\.roles\["recorded-calls"\]\] \{\s+var r struct \{([^}]+)\}/],
  }
  const bad: string[] = []
  for (const role of Object.keys(SUBJECT_ROLE_FIELDS) as SubjectRole[]) {
    const [file, declaration] = records[role]
    const text = readFileSync(join(ROOT, "internal/server", file), "utf8").replace(/\/\/.*$/gm, "")
    const body = declaration.exec(text)?.[1]?.trim()
    if (!body) throw new Error(`${file}: ${role} の構造体を読めない`)
    const allowed = new Set<string>(SUBJECT_ROLE_FIELDS[role])
    for (const line of body.split("\n")) {
      if (!line.trim()) continue
      const field = /\bjson:"([^",]+)(?:,[^"]*)?"/.exec(line)?.[1]
      if (!field || !allowed.has(field)) bad.push(`${file}: ${role}: ${line.trim()}`)
    }
  }
  expect(bad).toEqual([])
})

describe("プラグインをまたぐ決まり（メディエーター）", () => {
  const MEDIATOR = "core/mediator/"
  const outside = sources.filter(f => !f.rel.startsWith(MEDIATOR))

  test("メディエーターの外が読むのは、メディエーターの入口（index と、台帳アセンブルの assemble）だけ", () => {
    const entrances = ["core/mediator/index", "core/mediator/assemble"]
    const offenders = outside.flatMap(f =>
      importsOf(f)
        .filter(t => t.startsWith(MEDIATOR) && !entrances.includes(t))
        .map(t => `${f.rel} -> ${t}`),
    )
    expect(offenders).toEqual([])
  })

  test("土台・ホストクライアント・ホストのエンジンでは、メディエーター・定義の型（core/def）・error の表の外に、またぐ決まりの並び（プラグインが書く名前と台帳の名前）とフィールドの名前を書かない（分割代入や [] で読むのも見つける。認可ステップは定義の種類の名前なので .permissions で読むのだけを見つけ、分割代入は見つけない）", () => {
    const names = [...new Set([...MEDIATED_KEYS, ...MEDIATED_CATALOG_KEYS, ...MEDIATED_FIELDS.map(d => d.field)])]
    const word = new RegExp(`\\b(${names.join("|")})\\b|\\.(${MEDIATED.parts.join("|")})\\b`)
    const offenders = outside
      .filter(f => !f.rel.startsWith("core/def/") && f.rel !== "core/errors.ts")
      .filter(f => ["core", "store", "ui", "engine", "host-client"].includes(crateOf(f.rel)))
      .flatMap(f =>
        f.text
          .split("\n")
          .map((line, i) => ({ line: line.replace(/\/\/.*$/, ""), at: i + 1 }))
          .filter(l => word.test(l.line))
          .map(l => `${f.rel}:${l.at}: ${l.line.trim()}`),
      )
    expect(offenders).toEqual([])
  })
})

test("ホストとブラウザ（通信・保存・URL・クリップボード・印刷）に触るのはホストクライアントだけ", () => {
  const host =
    /\bfetch\(|\blocalStorage\b|\bsessionStorage\b|\blocation\.|\bhistory\.(?=\w)|navigator\.clipboard|\bEventSource\b|\bWebSocket\b|\bwindow\.print\b/
  const offenders = sources.filter(f => crateOf(f.rel) !== "host-client" && host.test(f.text)).map(f => f.rel)
  expect(offenders).toEqual([])
})

test("error は error の表（core/errors.ts）の番号で投げる（ほかで Error を作らない）", () => {
  const offenders = sources.filter(f => f.rel !== "core/errors.ts" && /\bnew Error\(/.test(f.text)).map(f => f.rel)
  expect(offenders).toEqual([])
})

test("error の表の番号は E と 3 桁で、どの番号もソースのどこかで使う", async () => {
  const { ERRORS } = await import("../../web/src/core/errors")
  const text = sources
    .filter(f => f.rel !== "core/errors.ts")
    .map(f => f.text)
    .join("\n")
  const bad = Object.keys(ERRORS).filter(code => !/^E\d{3}$/.test(code) || !text.includes(`"${code}"`))
  expect(bad).toEqual([])
})

test("プラグイン状態の宣言（kit.definePluginState・definePluginStateOf）は、書いたものがすべて、ビルトインプラグインの pluginStates に載っている", async () => {
  const { BUILTIN } = await import("../../web/src/plugins")
  const { createMatomezu } = await import("../../web/src/store/create")
  const written = sources
    .filter(f => crateOf(f.rel) === "plugins")
    .map(f => f.text.match(/\bkit\.definePluginState(?:Of\b<[^()]*>\(\))?\(/g)?.length ?? 0)
    .reduce((a, b) => a + b, 0)
  const instance = createMatomezu({ plugins: BUILTIN, controlCenter: BUILTIN_CONTROL_CENTER })
  expect(instance.catalog.store.pluginStates.size).toBe(written)
})

// 外に見せる入口: プラグイン API の入口（plugin-entry/。matomezu は React なしの定義の口、matomezu/ui は見た目を結ぶ口）と、
// テストで組む入口（testing/。matomezu/testing）。中のコードは入口を読まない（入口が中を読む向きだけ）
const ENTRY_CRATES = ["plugin-entry", "testing"]
const ENTRY_ALLOWED: Record<string, (target: string) => boolean> = {
  // zod と base の置く計算・文字、base の公開する共通の処理（utils）も出し直す。plugins と plugins/ui は、ビルトインの型の書き足しを含めるための型だけの読み込み
  "plugin-entry/index.ts": t =>
    t === "plugin-api" || t === "zod" || t === "plugins/base" || t === "plugins/base/utils" || t === "plugins",
  "plugin-entry/ui.ts": t =>
    t === "plugin-api/ui" || t === "plugins/base/ui" || t === "plugins/base/utils/ui" || t === "plugins/ui",
  // 止めた所を取り出す takeStoppedViews は、中のファイル stopped-views から出し直す
  "testing/index.ts": t =>
    ["core", "store", "ui"].includes(topOf(t)) ||
    t === "plugins" ||
    t === "plugins/ui" ||
    t === "testing/builtin-ui" ||
    t === "testing/opened-in" ||
    t === "testing/settle" ||
    t === "testing/stopped-views",
  "testing/builtin-ui.ts": t => t === "plugins" || t === "plugins/ui",
  "testing/opened-in.ts": t => ["core", "store"].includes(topOf(t)),
  "testing/settle.ts": t => ["core", "store"].includes(topOf(t)),
  // bun test の preload（matomezu/testing/preload）: DOM の登録と、止めた所の見張り
  "testing/preload.ts": t => t === "bun:test" || t === "@happy-dom/global-registrator" || t === "testing/stopped-views",
  "testing/stopped-views.ts": t => topOf(t) === "ui",
}

test("プラグイン API の入口は、ビルトインの一覧（plugins・plugins/ui）を型だけ読む（値で読むと、ビルトインの全部が入口に入る）", () => {
  const entries = sources.filter(f => f.rel.startsWith("plugin-entry/"))
  expect(entries.length).toBeGreaterThan(0)
  const bad = entries.flatMap(f =>
    readsOf(f.text)
      .filter(r => !r.typeOnly && ["plugins", "plugins/ui"].includes(relative(SRC, resolve(dirname(f.path), r.spec))))
      .map(r => `${f.rel} → ${r.spec}`),
  )
  expect(bad).toEqual([])
})

test("外に見せる入口は、決めたクレートだけを読み、中のコードは入口を読まない", () => {
  const entries = sources.filter(f => ENTRY_CRATES.includes(crateOf(f.rel)))
  expect(entries.map(f => f.rel).sort()).toEqual(Object.keys(ENTRY_ALLOWED).sort())
  const bad = entries.flatMap(f =>
    importsOf(f)
      .filter(t => !ENTRY_ALLOWED[f.rel]!(t))
      .map(t => `${f.rel} → ${t}`),
  )
  const inward = sources
    .filter(f => !ENTRY_CRATES.includes(crateOf(f.rel)) && crateOf(f.rel) !== "plugin-modules")
    .flatMap(f =>
      importsOf(f)
        .filter(t => ENTRY_CRATES.includes(topOf(t)))
        .map(t => `${f.rel} → ${t}`),
    )
  expect([...bad, ...inward]).toEqual([])
})

// プラグイン API のクレート（plugin-api/）: index は core・store だけ、ui は ui だけを読み、名前を出し直すだけ（ほかのことを書かない）
test("プラグイン API のクレートは、index と builtin が core と store、ui が ui だけから名前を出し直す", () => {
  const api = sources.filter(f => crateOf(f.rel) === "plugin-api")
  expect(api.map(f => f.rel).sort()).toEqual(["plugin-api/builtin.ts", "plugin-api/index.ts", "plugin-api/ui.ts"])
  const bad = api.flatMap(f => {
    const ok = f.rel === "plugin-api/ui.ts" ? ["ui"] : ["core", "store"]
    const code = f.text
      .replace(/\/\/.*$/gm, "")
      .replace(/export\s+(type\s+)?\{[^}]*\}\s+from\s+"[^"]+"/g, "")
      .trim()
    return [
      ...importsOf(f)
        .filter(t => !ok.includes(topOf(t)))
        .map(t => `${f.rel} → ${t}`),
      ...(code ? [`${f.rel}: ${code.slice(0, 40)}`] : []),
    ]
  })
  expect(bad).toEqual([])
})

// 追加プラグインが借りる、名前から実物を引く表（plugin-modules/）: プラグイン API の入口を読んでよいのはここだけで、ここを読んでよいのはホストのエンジンと画面の入口だけ
const MODULES_ALLOWED = ["plugin-entry", "plugin-entry/ui", "plugin-modules", "react", "react/jsx-runtime", "react-dom"]
const MODULES_READERS = ["engine/engine.ts", "main.tsx"]

test("plugin-modules は入口と React だけを読み、ホストのエンジンと画面の入口だけが読む", () => {
  const own = sources.filter(f => crateOf(f.rel) === "plugin-modules")
  const bad = own.flatMap(f =>
    importsOf(f)
      .filter(t => !t.startsWith("plugin-modules/"))
      .filter(t => !MODULES_ALLOWED.includes(t === "plugin-entry/index" ? "plugin-entry" : t))
      .map(t => `${f.rel} → ${t}`),
  )
  const readers = sources
    .filter(f => crateOf(f.rel) !== "plugin-modules" && !MODULES_READERS.includes(f.rel))
    .flatMap(f =>
      importsOf(f)
        .filter(t => topOf(t) === "plugin-modules")
        .map(t => `${f.rel} → ${t}`),
    )
  expect(own.length).toBeGreaterThan(0)
  expect([...bad, ...readers]).toEqual([])
})

// 画面の表（React を読む）の名前の一覧は、ホストのエンジンを作るときにマクロで埋め込む。普通に読むと、エンジンに React が入る
test("ホストのエンジンは plugin-modules/exports をマクロとしてだけ読む", () => {
  const bad = sources
    .filter(f => importsOf(f).includes("plugin-modules/exports"))
    .filter(
      f =>
        !/import\s*\{[^}]*\}\s*from\s*["'][./]*plugin-modules\/exports["']\s*with\s*\{\s*type:\s*["']macro["']\s*\}/.test(
          f.text,
        ),
    )
    .map(f => f.rel)
  expect(bad).toEqual([])
})

// core と store が出す名前（型だけの物と、定義の型を当てて返すだけの define〜 の関数は除く）のうち、プラグイン（base を含む）が読み、土台・ホストクライアント・ホストのエンジン・testing のどれも読まない物は、隠した値の口に限る。
// 隠した値の口は、土台が形を隠している値（store の状態・コマンドに渡した操作の中・枠の言葉の型の中など）を、隠したまま読ませる・行わせる関数。
// 読むのは、定義したモジュールの中で使うこと・ほかのモジュールが import で名指すこと。plugin-api・plugin-entry などの出し直すだけの読みは数えない。ui はプラグインが使う画面の口なので除く
const HIDDEN_MOUTHS: Readonly<Record<string, string>> = {
  // 名前（モジュール:名前）→ 何を隠しているか
  "store/commands/def:narrowForStages":
    "コマンドの文脈の中の、窓の幅が左右の分割に足りないか（base のステージのコマンドが読む）",
  "store/commands/def:tryPerformOf":
    "コマンドに渡した操作の中の、行わずに確かめる操作（base の元に戻す・やり直すだけに渡す）",
  "store/commands/def:windowNowOf": "コマンドに渡した操作の中の、窓の今の状態を読む口",
  "store/commands/def:windowDefsOf": "コマンドに渡した操作の中の、窓の機能台帳と行う人",
  "store/commands/def:enabledHereOf": "コマンドに渡した文脈の中の、同じ場所でほかのコマンドを今押せるかの決め方",
  "store/commands/def:pickerOpenableOf": "コマンドに渡した文脈の中の、その所で右プレスメニューを開けるかの決め方",
  "store/commands/def:contextDefsOf":
    "コマンドに渡した文脈の中の、窓の機能台帳（base の書庫でページを選ぶコマンドが accepts で読む）",
  "store/commands/def:inVisitorWindow":
    "コマンドに渡した文脈の中の、行う人がビジターか（base の書庫が、ビジターの窓に出さないシステムフォルダを決めるのに読む）",
  "store/commands/def:unreadableItemsIn":
    "コマンドに渡した文脈の中の、読めない物のフォルダの直下の物（base の書庫のコマンドが読む）",
  "store/commands/def:catalogHiddenIn":
    "コマンドに渡した文脈の中の、配布元の登録が無いので書庫の表に入れなかった物の id（base の書庫のコマンドが読む）",
  "store/commands:isPerformable": "store の中の、コマンドの呼び方（called）と押せるかの決め方（performable）",
  "store/commands:isPermitted": "store の中の、コマンドの呼び方（called）と許可スコープの所での決め方（allowed）",
}
const FOUNDATION_READERS = ["core", "store", "ui", "host-client", "engine", "testing"]
const REEXPORTERS = ["plugin-api", "plugin-entry", "plugin-modules"]
// モジュール（web/src から見たパス。拡張子なし）が出す、型でない名前
function valueExportsOf(text: string): string[] {
  const declared = [
    ...text.matchAll(/^export\s+(?:declare\s+)?(?:async\s+)?(?:const|let|function\*?|class|enum)\s+([A-Za-z0-9_$]+)/gm),
  ].map(m => m[1]!)
  const listed = [...text.matchAll(/^export\s*\{([^}]*)\}\s*(?:from\s*["'][^"']+["'])?/gm)].flatMap(m =>
    m[1]!
      .split(",")
      .map(n => n.trim())
      .filter(n => n !== "" && !n.startsWith("type "))
      .map(n => n.split(/\s+as\s+/).pop()!),
  )
  return [...new Set([...declared, ...listed])]
}
// file が名前で読む物: [行き先のモジュール, 名前]（import { a, b as c } と export { a } from。型だけの物は除く）
// withTypes なら、型として読む名前（import type・type 付きの名前。typeof で値の型を読む物など）も数える
function namedReadsOf(file: { path: string; text: string }, withTypes = false): [string, string][] {
  return importsIn(file.text)
    .filter(i => (i.kind === "import" || i.kind === "export") && i.to.startsWith(".") && (withTypes || !i.typeOnly))
    .flatMap(i => {
      const target = relative(SRC, resolve(dirname(file.path), i.to)).replace(/\/index$/, "")
      return i.names
        .filter(n => withTypes || !n.startsWith("type "))
        .map(n => [target, n.replace(/^type /, "").split(" as ")[0]!] as [string, string])
    })
}
const moduleOf = (rel: string) => rel.replace(/\.tsx?$/, "").replace(/\/index$/, "")
// モジュールごとの、出し直す名前 → [読む先のモジュール, そこでの名前]（export { a as b } from）。名前を辿るたびにファイルを探して読み直すと重いので、1 回だけ作る
const reexportsByModule = (): Map<string, Map<string, [string, string]>> => {
  const modules = new Map<string, Map<string, [string, string]>>()
  for (const f of sources) {
    const module = moduleOf(f.rel)
    if (modules.has(module)) continue
    const names = new Map<string, [string, string]>()
    for (const m of f.text.matchAll(/^export\s*\{([^}]*)\}\s*from\s*["'](\.[^"']+)["']/gm)) {
      const from = relative(SRC, resolve(dirname(f.path), m[2]!)).replace(/\/index$/, "")
      for (const p of m[1]!.split(",").map(n => n.trim().split(/\s+as\s+/))) {
        const name = (p[1] ?? p[0])!.trim()
        if (!names.has(name)) names.set(name, [from, p[0]!.trim()])
      }
    }
    modules.set(module, names)
  }
  return modules
}
// 出し直しをたどって、元のモジュールの名前に戻す
function originOf(
  reexports: ReturnType<typeof reexportsByModule>,
  target: string,
  name: string,
  seen = new Set<string>(),
): [string, string] {
  const key = `${target}:${name}`
  if (seen.has(key)) return [target, name]
  seen.add(key)
  const from = reexports.get(target)?.get(name)
  return from ? originOf(reexports, from[0], from[1], seen) : [target, name]
}
function foundationUnread(): string[] {
  const reexports = reexportsByModule()
  const read = new Set<string>()
  const byPlugins = new Set<string>()
  for (const f of sources) {
    const crate = crateOf(f.rel)
    if (REEXPORTERS.includes(crate)) continue
    const into = FOUNDATION_READERS.includes(crate) ? read : crate === "plugins" ? byPlugins : undefined
    if (!into) continue
    // 土台が値でも型でも読めば、土台の言葉（NOT_SET を型の typeof で読むなど）
    for (const [t, n] of namedReadsOf(f, into === read)) {
      const [ot, on] = originOf(reexports, t, n)
      into.add(`${ot}:${on}`)
    }
  }
  return sources
    .filter(f => crateOf(f.rel) === "core" || crateOf(f.rel) === "store")
    .flatMap(f => {
      const m = moduleOf(f.rel)
      return valueExportsOf(f.text)
        .filter(n => !/^define[A-Z]/.test(n) && byPlugins.has(`${m}:${n}`) && !read.has(`${m}:${n}`))
        .filter(
          // 名前の前が、名前の続きか、メンバーを読む . なら数えない（スプレッドの ... の後ろは数える）
          n =>
            (f.text.match(new RegExp(`(?<![\\w$])(?<!(?<!\\.\\.)\\.)${n.replace(/\$/g, "\\$")}(?![\\w$])`, "g")) ?? [])
              .length < 2,
        )
        .map(n => `${m}:${n}`)
    })
}
test("core と store が出す名前で、土台が読まない物は、隠した値の口に限る（一覧に古い行も無い）", () => {
  const unread = foundationUnread()
  expect(unread.filter(n => !(n in HIDDEN_MOUTHS))).toEqual([])
  expect(Object.keys(HIDDEN_MOUTHS).filter(n => !unread.includes(n))).toEqual([])
})

// 値で読む先（web/src のファイル）。型だけの読み込み（scripts/import-graph.ts の typeOnly）は数えず、
// export * from・export { x } from・副作用だけの import は値に数える
function valueReadsOf(file: { path: string; text: string }): string[] {
  const reads = importsIn(file.text).flatMap(i =>
    i.kind === "dynamic" || i.typeOnly || !i.to.startsWith(".") || i.to.endsWith(".css")
      ? []
      : [resolve(dirname(file.path), i.to)],
  )
  return reads.flatMap(p => {
    const found = [`${p}.ts`, `${p}.tsx`, join(p, "index.ts"), join(p, "index.tsx")].find(f => existsSync(f))
    return found ? [relative(SRC, found)] : []
  })
}

test("web/src のファイルどうしは、値で読む輪を作らない（型だけ読むのは除く）", () => {
  const graph = new Map(sources.map(f => [f.rel, valueReadsOf(f)]))
  // 強連結成分（Tarjan）で、2 つ以上のファイルの輪と、自分を読むファイルを探す
  const index = new Map<string, number>()
  const low = new Map<string, number>()
  const stack: string[] = []
  const onStack = new Set<string>()
  const rings: string[][] = []
  const visit = (v: string) => {
    index.set(v, index.size)
    low.set(v, index.get(v)!)
    stack.push(v)
    onStack.add(v)
    for (const w of graph.get(v) ?? []) {
      if (!index.has(w)) {
        visit(w)
        low.set(v, Math.min(low.get(v)!, low.get(w)!))
      } else if (onStack.has(w)) low.set(v, Math.min(low.get(v)!, index.get(w)!))
    }
    if (low.get(v) !== index.get(v)) return
    const ring: string[] = []
    for (let w = stack.pop()!; ; w = stack.pop()!) {
      onStack.delete(w)
      ring.push(w)
      if (w === v) break
    }
    if (ring.length > 1 || graph.get(v)?.includes(v)) rings.push(ring.sort())
  }
  for (const v of graph.keys()) if (!index.has(v)) visit(v)
  expect(rings).toEqual([])
})

// Go のパッケージ（conventions/architecture.md の「Go のパッケージ」）: internal/ のパッケージは、決めたパッケージだけを読む（テストのファイルは除く）
const GO_ALLOWED: Record<string, readonly string[]> = {
  storage: ["privatefile"],
  plugin: [],
  imageasset: [],
  engine: ["plugin"],
  server: ["aiwire", "engine", "firewall", "imageasset", "npmreg", "peer", "plugin", "process", "storage"],
  mcp: ["aiwire"],
  home: ["privatefile"],
  browser: [],
  aiwire: [],
  process: [],
  peer: ["privatefile"],
  firewall: [],
  npmreg: [],
  ptyrun: ["privatefile"],
  privatefile: [],
  bundled: [],
}

test("Go のパッケージは internal の下と、実行ファイルの入口（cmd/matomezu）とビルドの時だけ使うプログラムの入口（cmd/<プログラムの名前>）と埋め込みの画面（web）と、AI のプログラムと ADE ごとの部品（clients/<AI の名前>・clients/ade/<ADE の名前>）とそれらが共に使う物（clients/agentio・clients/agenthook）と、外のモジュールの写し（third_party/<名前>）だけ。そのプログラム・web・third_party は matomezu のほかのパッケージを読まず、clients は決めたパッケージだけを読み（AI のプログラムごとの部品は、ほかの AI の部品を読まない）、clients の外で clients を読むのは cmd/matomezu だけ", () => {
  const tops = readdirSync(ROOT, { withFileTypes: true })
    .filter(e => e.isDirectory() && !e.name.startsWith(".") && !["node_modules", "internal"].includes(e.name))
    .map(e => e.name)
  const outside = [
    ...new Set(tops.flatMap(d => filesEnding(join(ROOT, d), ".go")).map(f => relative(ROOT, dirname(f)))),
  ].sort()
  const tools = outside.filter(d => d.startsWith("cmd/") && d !== "cmd/matomezu")
  expect(tools.every(d => d.split("/").length === 2)).toBe(true)
  expect(outside.filter(d => !d.startsWith("clients/") && !d.startsWith("third_party/") && !tools.includes(d))).toEqual(
    ["cmd/matomezu", "web"],
  )
  const own = /"github\.com\/umaxyon\/matomezu\/([^"]+)"/g
  const reads = (f: string) => [...readFileSync(f, "utf8").matchAll(own)].map(m => m[1]!)
  const allowed = (f: string) => {
    const dir = relative(ROOT, dirname(f))
    const [top, name] = dir.split("/")
    if (top !== "clients" || name === "agentio") return () => false
    if (name === "ade") return (r: string) => r === "clients/agentio"
    if (name === "agenthook")
      return (r: string) => ["clients/agentio", "internal/aiwire", "internal/process"].includes(r)
    return (r: string) =>
      ["clients/agentio", "clients/agenthook", "internal/aiwire"].includes(r) || r.startsWith(`clients/${name}/`)
  }
  const bad = [...tools, "web", "clients", "third_party"]
    .flatMap(d => filesEnding(join(ROOT, d), ".go"))
    .flatMap(f =>
      reads(f)
        .filter(r => !allowed(f)(r))
        .map(r => `${relative(ROOT, f)}: ${r}`),
    )
  expect(bad).toEqual([])
  const readsClients = filesEnding(join(ROOT, "internal"), ".go").filter(f =>
    /"github\.com\/umaxyon\/matomezu\/clients\//.test(readFileSync(f, "utf8")),
  )
  expect(readsClients).toEqual([])
})

// ほかのコマンドが server と共に使う物は、役割の合う、server が読めるパッケージに置く（AI の側のコマンドなら aiwire・process）
test("cmd/matomezu で internal/server を読むのは、常駐を立てる所（serve.go・hosts.go）だけ", () => {
  const dir = join(ROOT, "cmd/matomezu")
  const readsServer = readdirSync(dir)
    .filter(f => f.endsWith(".go") && !f.endsWith("_test.go"))
    .filter(f => /"github\.com\/umaxyon\/matomezu\/internal\/server"/.test(readFileSync(join(dir, f), "utf8")))
  expect(readsServer.sort()).toEqual(["hosts.go", "serve.go"])
})

test("Go の internal のパッケージは、決めたパッケージだけを読む（下のフォルダのパッケージも表に載せる。画面の web と third_party も読まない）", () => {
  const internal = join(ROOT, "internal")
  const files = filesEnding(internal, ".go")
  const packageOf = (f: string) => relative(internal, dirname(f)).replaceAll("\\", "/")
  expect([...new Set(files.map(packageOf))].sort()).toEqual(Object.keys(GO_ALLOWED).sort())
  const bad = files
    .filter(f => !f.endsWith("_test.go"))
    .flatMap(f =>
      [...readFileSync(f, "utf8").matchAll(/"github\.com\/umaxyon\/matomezu\/([^"]+)"/g)]
        .map(m => m[1]!)
        .filter(dep => !GO_ALLOWED[packageOf(f)]!.some(p => dep === `internal/${p}`))
        .map(dep => `${relative(ROOT, f)} → ${dep}`),
    )
  expect(bad).toEqual([])
})

// MCP とホストのエンドポイント(MCP)のヘッダの名前は aiwire にだけ書く（テストのファイルは、送る・返る値として直に書いてよい）
test("Go のヘッダの名前（X-Matomezu-）の文字は、aiwire の外に書かない", () => {
  const bad = [
    ...filesEnding(join(ROOT, "internal"), ".go"),
    ...filesEnding(join(ROOT, "cmd"), ".go"),
    ...filesEnding(join(ROOT, "clients"), ".go"),
  ]
    .filter(f => !f.endsWith("_test.go") && !relative(ROOT, f).startsWith("internal/aiwire/"))
    .filter(f => /"X-Matomezu-/.test(readFileSync(f, "utf8")))
    .map(f => relative(ROOT, f))
  expect(bad).toEqual([])
})

// 画面 cookie を持たない相手にも開く入口は、パスと処理の組で限定する。
const publicRoutes = new Map([
  // 未登録の API は画面のファイルに回さず 404 を返すだけ。
  ["/api/", { method: "Handle", handler: "http.NotFoundHandler()" }],
  // 画面を開く前に必要な静的ファイルだけを配る。
  ["/", { method: "HandleLAN", handler: "o.webFiles()" }],
  // 画面コードから初めて cookie を得る入口。発行済みのコードを照合する。
  ["POST /cookie/code", { method: "HandleLAN", handler: "sameOrigin(o.giveCookieByBrowserCode)" }],
])

// e2e タグの実行ファイルだけに組み込むテスト準備用の入口。通常の実行ファイルには無い。
const testRoutes = new Set([
  "PUT /api/books-for-test/{id}",
  "GET /api/books-for-test",
  "POST /api/reset-for-test",
  "POST /api/enable-plugins-for-test",
  "POST /api/joined-ai-for-test",
  "POST /api/cookie-code-for-test",
  "GET /api/visitor-cookie-for-test",
  "POST /api/received-for-test",
])

// パスは文字列か、HTTP メソッドの文字列に aiwire・peer の定数を足したもの。
function protectedRoute(file: string, method: string, args: string, e2e: boolean) {
  // lanRoutes の二つの登録メソッドが受け取った引数をそのまま転送する。呼び出し元を検査する。
  if (file === "lan_screen.go" && method === "Handle" && args === "pattern, h)") return true
  const match = /^"([^"]*)"\s*(?:\+\s*((?:aiwire|peer)\.\w+))?\s*,\s*(.*)/.exec(args)
  if (!match) return false
  const path = match[1]! + (match[2] ?? "")
  const handler = match[3]!
  // ホストどうしの入口はペアリング済みの相手だけ。ペアリングを申し込むときだけは相手の鍵をまだ知らない。
  if (file === "hosts_routes.go") {
    if (method === "HandleLAN" || !match[2]?.startsWith("peer.")) return false
    return handler.startsWith(path === "POST peer.PairingPath" ? "peer.Unpinned(" : "peer.Pinned(")
  }
  const open = publicRoutes.get(path)
  if (open) return method === open.method && handler === `${open.handler})`
  if (method === "HandleLAN") return false
  if (file === "books_for_test_e2e.go" && e2e && testRoutes.has(path)) return handler.startsWith("sameOrigin(")
  // cookie を渡す前に、つないできた OS 利用者を確かめる。
  if (path === "GET /cookie" || path === "GET /draw" || path === "GET /pane")
    return handler.startsWith("o.fromSameOSUser(")
  return /^o\.(auth|ai|screen|screenByWindow|screenNotInPane|screenForVisitors|screenForDrawing|drawOnly|paneOnly)\(/.test(
    handler,
  )
}

// 登録を先にすべて拾う。引数の書き方を解釈できない所も見逃さず、ファイルと該当箇所を出す。
function serverRoutes(file: string, text: string) {
  const e2e = /^\/\/go:build e2e\r?\n/.test(text)
  return [...text.matchAll(/\.\s*(HandleLAN|HandleFunc|Handle)\s*\(\s*([^\r\n]*)/g)].map(m => ({
    file,
    method: m[1]!,
    args: m[2]!.trim(),
    e2e,
  }))
}

test("Go の常駐とホストどうしの入口は、Handle・HandleLAN・HandleFunc のどれでも決めた処理で包む", () => {
  const dir = join(ROOT, "internal/server")
  const routes = filesEnding(dir, ".go")
    .filter(path => !path.endsWith("_test.go"))
    .flatMap(path => serverRoutes(relative(dir, path), readFileSync(path, "utf8")))
  expect(routes.filter(r => r.file === "server.go").length).toBeGreaterThan(10)
  expect(routes.filter(r => r.file === "hosts_routes.go" && r.args.includes("peer.Unpinned("))).toHaveLength(1)
  expect(routes.filter(r => !protectedRoute(r.file, r.method, r.args, r.e2e))).toEqual([])
})

test("別ファイルの登録・LAN の入口・定数を足したパスでも包み忘れを検出する", () => {
  const routes = serverRoutes(
    "example.go",
    [
      'mux.Handle("GET /example", f)',
      'mux.HandleLAN("POST /cookie/code", f)',
      'mux.Handle("POST /"+aiwire.ModelPath, f)',
      "mux.HandleFunc(path, f)",
    ].join("\n"),
  )
  expect(routes).toHaveLength(4)
  for (const r of routes) expect(protectedRoute(r.file, r.method, r.args, r.e2e)).toBe(false)
})

// 行えるかの問いと行う所は、窓のアクター（インスタンスの actor。ビジターの窓ならビジター）で問う。利用者と決め打つ USER は、アクターを決める所と、利用者だけが行う所に限る
test("アクターを利用者と決め打つ USER を読むのは、アクターを決める所と利用者だけが行う所だけ", () => {
  const allowed = [
    "core/actor.ts", // 定義
    "core/workspace.ts", // その場の編集を終えるか（その場の編集は利用者の窓だけが始める）
    "main.tsx", // 窓のアクターを、画面 cookie の役から決める
    "store/store.ts", // インスタンスを作るときに、アクターを渡されなければ利用者にする
    "plugins/base/mail/proposal.ts", // 変更提案郵便を受ける利用者のアクションの中で、提案を当てる
  ]
  const readers = sources
    .filter(s => /\bUSER\b/.test(s.text) && /from "[./]*(core\/)?actor"/.test(s.text))
    .map(s => s.rel)
    .filter(rel => !allowed.includes(rel))
  expect(readers).toEqual([])
})

// 古い版の matomezu のプロセスは、更新のあとも動き続けて新しい常駐を使い、新しい matomezu を起こす（「常駐の入口とホストどうしのやり取り」）。
// 頼る名前と形をコードから拾い、下の一覧 OLD_VERSION_PROMISES と照らす。消す・名前や型を変えると、リリースした matomezu が壊れる。
// 足すときも、古い側が知らなくても今のまま動くかを確かめてから一覧に足す
const goText = (dir: string, only = /./) =>
  readdirSync(join(ROOT, dir))
    .filter(f => f.endsWith(".go") && !f.endsWith("_test.go") && only.test(f))
    .sort()
    .map(f => readFileSync(join(ROOT, dir, f), "utf8").replaceAll("\r\n", "\n"))
    .join("\n")

// 構造体の名前 → 中の行
const goStructs = (text: string) =>
  new Map([...text.matchAll(/^type (\w+) struct ?\{(?:\}|\n([\s\S]*?)^\})/gm)].map(m => [m[1]!, m[2] ?? ""]))

// JSON の項目を「名前 型」で並べる（? は、値が無ければ書かない物。型だけの行は、その型の項目を全部持つ）
const jsonFields = (body: string) =>
  [...body.matchAll(/^[ \t]+(?:(\*?(?:\w+\.)?\w+)|\w+[ \t]+(\S.*?)[ \t]+`json:"([^",]+)(,[^"]*)?"`.*)$/gm)]
    .filter(m => m[3] !== "-")
    .map(m => m[1] ?? `${m[3]}${/omit/.test(m[4] ?? "") ? "?" : ""} ${m[2]}`)
    .join(", ")

const jsonStructs = (text: string, names?: readonly string[]) =>
  Object.fromEntries(
    [...goStructs(text)]
      .filter(([name]) => !names || names.includes(name))
      .map(([name, body]) => [name, jsonFields(body)] as const)
      .filter(([, fields]) => fields !== ""),
  )

// 関数とメソッドの名前 → 中の行
const goFuncs = (text: string) =>
  new Map([...text.matchAll(/^func (?:\([^)]*\) )?(\w+)\(.*\{\n([\s\S]*?)^\}/gm)].map(m => [m[1]!, m[2]!]))

// 文字列の定数と変数（名前 → 値）
const goStrings = (text: string) =>
  Object.fromEntries([...text.matchAll(/^(?:const )?\t?(\w+)\s+(?:\w+ )?= "([^"]*)"/gm)].map(m => [m[1]!, m[2]!]))

// コマンド name（構造体 type）と、その下のコマンドの行（名前・引数・値の型。! は必ず要る引数、| は選べる値、= は既定の値）
function commandLines(structs: Map<string, string>, name: string, type: string): string[] {
  const tagOf = (tag: string, key: string) => new RegExp(`(?:^| )${key}:"((?:[^"\\\\]|\\\\.)*)"`).exec(tag)?.[1]
  const kebab = (field: string) =>
    field
      .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
      .replace(/([A-Z])([A-Z][a-z])/g, "$1-$2")
      .toLowerCase()
  const args: string[] = []
  const below: string[] = []
  const read = (body: string) => {
    for (const line of body.split("\n")) {
      const embedded = /^\s+(\w+)$/.exec(line)
      if (embedded) read(structs.get(embedded[1]!) ?? "")
      const field = /^\s+(\w+)\s+(\S.*?)\s+`(.*?)`/.exec(line)
      if (!field || field[3] === 'kong:"-"') continue
      const [, go, value, tag] = field as unknown as [string, string, string, string]
      const called = tagOf(tag, "name") ?? kebab(go)
      if (tagOf(tag, "cmd") !== undefined) below.push(...commandLines(structs, `${name} ${called}`, value))
      else {
        const choices = tagOf(tag, "enum")?.replaceAll(",", "|")
        const required = tagOf(tag, "required") !== undefined ? "!" : ""
        const usual = tagOf(tag, "default")
        args.push(
          `${tagOf(tag, "arg") === undefined ? "--" : ""}${called}${required} ${choices ?? value}${usual ? ` = ${usual}` : ""}`,
        )
      }
    }
  }
  read(structs.get(type) ?? "")
  return below.length > 0 ? below : [[name, args.join(", ")].filter(Boolean).join(": ")]
}

function oldVersionPromises() {
  const aiwire = goText("internal/aiwire")
  const wire = goStrings(aiwire)
  const home = goText("internal/home")
  const ptyrun = goText("internal/ptyrun")
  const cmd = goText("cmd/matomezu")
  const server = goText("internal/server")
  const root = goStructs(cmd).get("cli")!
  const commands = goStructs(cmd)
  const strings = goStrings(cmd)
  // 部品の行の組（part の印）と、前の版の matomezu が自分で起こすコマンド
  const called = [...root.matchAll(/^\s+(\w+)\s+(\w+)\s+`cmd:""(.*)`$/gm)]
    .map(m => ({
      type: m[2]!,
      name: / name:"([^"]+)"/.exec(m[3]!)?.[1] ?? m[1]!.toLowerCase(),
      part: / part:""/.test(m[3]!),
    }))
    .filter(c => c.part || ["serve", "start", "use", "watch", "wsl-proxy"].includes(c.name))
  const pick = (all: Record<string, string>, test: (name: string) => boolean) =>
    Object.fromEntries(Object.entries(all).filter(([name]) => test(name)))
  // エンドポイント(MCP)の口を受ける関数ごとの、読むクエリの名前（終わりが . の物は、後ろに名前が続く）
  const queries = (text: string) =>
    Object.fromEntries(
      [...goFuncs(text)]
        .map(([name, body]) => {
          const read = body.matchAll(
            /(?:Query\(\)|\bq)(?:\.Get\("(\w+)"\)|\["(\w+)"\])|\bnumber\("(\w+)"\)|"(\w+)": +&query\.|CutPrefix\(k, "(\w+\.)"\)/g,
          )
          return [name, [...new Set([...read].map(m => m.slice(1).find(Boolean)!))].sort()] as const
        })
        .filter(([, names]) => names.length > 0),
    )
  return {
    files: {
      ...pick(
        goStrings(home),
        n =>
          ["EnvHome", "lockName", "serverName", "counterpartFile", "InstalledName"].includes(n) ||
          /^Counterpart/.test(n),
      ),
      ...pick(goStrings(ptyrun), n => n === "socketExt"),
      folders: [...home.matchAll(/filepath\.Join\(h, ("\.matomezu"(?:, "\w+")?)\)/g)]
        .map(m => m[1]!.replaceAll('"', "").replace(", ", "/"))
        .sort(),
      ...jsonStructs(home, ["Server", "Counterpart", "Installed"]),
    },
    run: {
      ...jsonStructs(ptyrun, ["request", "reply"]),
      values: [...ptyrun.matchAll(/^\s*(?:Event|Can|Result)?\w* +(Event|Can|Result) += "([^"]*)"/gm)]
        .map(m => `${m[1]} ${m[2]}`)
        .sort(),
    },
    commands: called
      .flatMap(c => commandLines(commands, c.name, c.type))
      .filter(c => !/^use (?!here)/.test(c))
      .sort(),
    commandAnswers: {
      ...jsonStructs(cmd, ["hereInfo", "readerWake", "openChoiceLine"]),
      ...pick(strings, n => n === "watchChildEnv"),
      // 知らせごとに起動する渡すコマンドが受ける環境変数
      deliverEnvs: [...cmd.matchAll(/"(MATOMEZU_\w+)="\+w\./g)].map(m => m[1]!).sort(),
      // 立てたままの渡すコマンドとやり取りする行
      residentAsk: [.../map\[string\]string\{(.*w\.Text)\}/.exec(cmd)![1]!.matchAll(/"(\w+)": w\./g)].map(m => m[1]!),
      residentAnswer: /var got struct\{ (.*) \}/.exec(
        goFuncs(cmd.slice(cmd.indexOf("type residentDeliverer"))).get("deliver")!,
      )![1]!,
      // opencode のプラグインが標準入力に書く行と、その result の値
      opencodeRow: jsonFields(
        /var row struct \{\n([\s\S]*?)^\t\t\}/m.exec(goFuncs(cmd).get("readOpencodeRefresh")!)![1]!,
      ),
      opencodeResults: [
        ...goFuncs(cmd)
          .get("readOpencodeRefresh")!
          .matchAll(/case (.*):$/gm),
      ].map(m => m[1]!),
      exits: [...`${cmd}\n${goText("clients/claude-code/program")}`.matchAll(/^const (\w+Exit) = (\d+)/gm)]
        .map(m => `${m[1]} ${m[2]}`)
        .sort(),
    },
    routes: [...server.matchAll(/mux\.Handle\("(GET|POST) (\/[^"]*)"(?:\+aiwire\.(\w+))?/g)]
      .map(m => `${m[1]} ${m[2]}${m[3] ? wire[m[3]] : ""}`)
      .filter(r => /^\w+ \/api\/(ai\/|ping$|stop$)/.test(r))
      .sort(),
    queries: {
      ...queries(goText("internal/server", /^(ai_.*|watch|search)\.go$/)),
      AICatalog: [...server.matchAll(/AICatalog\(r\.URL\.Query\(\)\["(\w+)"\]\)/g)].map(m => m[1]!),
    },
    // 起こす知らせの流れ（SSE）の event の名前
    events: [...goText("internal/server", /^watch\.go$/).matchAll(/out\.send\("(\w+)"/g)].map(m => m[1]!).sort(),
    // MCP が答えから読む項目
    answers: [
      ...new Set(
        [...goText("internal/mcp", /^(tools.*|import_image|read_image)\.go$/).matchAll(/`json:"(\w+)/g)].map(
          m => m[1]!,
        ),
      ),
    ].sort(),
    // 合言葉の渡し方
    token: /CutPrefix\(r\.Header\.Get\("(\w+)"\), "(\w+ )"\)/.exec(server)?.slice(1),
    headers: Object.values(pick(wire, n => n.endsWith("Header"))).sort(),
    // AI に読ませる文と、その印は、変えてよい
    values: pick(wire, n => !/(Header|Path|Text)$/.test(n) && !["AsUserMark", "NoHeadMark", "NoticeHead"].includes(n)),
    bodies: {
      ...jsonStructs(aiwire),
      ...jsonStructs(server, ["Performed", "Show", "JoinRequest", "Joined", "MessageRequest", "MessageSent"]),
      ...jsonStructs(goText("internal/engine"), ["On", "BulkAction", "Fill"]),
      // perform の頼みは、口の中の名前の無い構造体で受ける
      aiPerform: jsonFields(/var p struct \{\n([\s\S]*?)^\t\}/m.exec(goFuncs(server).get("aiPerform")!)![1]!),
    },
  }
}

const OLD_VERSION_PROMISES: Record<keyof ReturnType<typeof oldVersionPromises>, unknown> = {
  files: {
    InstalledName: "installed.json",
    counterpartFile: "counterpart.json",
    CounterpartWSL: "wsl",
    CounterpartWindows: "windows",
    EnvHome: "MATOMEZU_HOME",
    lockName: "server.lock",
    serverName: "server.json",
    socketExt: ".sock",
    folders: [".matomezu", ".matomezu/app", ".matomezu/bin", ".matomezu/run"],
    Installed: "version string, exe string",
    Counterpart: "os string, distro? string, vault string, dir? string",
    Server: "url string, token string, pid int, version string, engine? string",
  },
  run: {
    request:
      "event? Event, host? string, turn? string, text? string, session? string, clear? string, clearMs? int, clearRefused? string, after? int, compact? bool, compactMs? int, hello? bool",
    reply: "result? Result, can? []Can, clearing? bool, away? bool, replaced? bool, session? string, missed? bool",
    values: [
      "Can clear",
      "Can compact",
      "Can watch",
      "Event ask",
      "Event compacted",
      "Event idle",
      "Event other",
      "Event session",
      "Event tool",
      "Event turn",
      "Result absent",
      "Result accepted",
      "Result delivered",
      "Result held",
      "Result unstarted",
    ],
  },
  commands: [
    "antigravity deliver",
    "antigravity hook context-use",
    "antigravity hook model",
    "antigravity hook prompt",
    "antigravity hook stop",
    "antigravity mcp",
    "antigravity sidecar",
    "antigravity watch: --host! string",
    "claude-code hook context-use",
    "claude-code hook denied",
    "claude-code hook edit",
    "claude-code hook model",
    "claude-code hook pane: --before bool",
    "claude-code hook permission",
    "claude-code hook prompt: --refreshable bool, --refresh []string, --reloadable bool, --reload-stamp string, --restart-stamp string",
    "claude-code hook stop",
    "claude-code mcp: --reload-stamp string",
    "claude-code open-choice: --session! string, --start bool, --done bool, --tools int, --usual bool",
    "claude-code refresh-due: --session! string, --json bool",
    "claude-code refresh-failed: --session! string",
    "claude-code reload-due: --session! string",
    "claude-code watch-ack: --line! int64, --id! string, --result! delivered|failed|held",
    "claude-code watch: --via monitor|mod = monitor, --ack watch|mod = watch",
    "codex deliver: --host string",
    "codex hook context-use",
    "codex hook model",
    "codex hook pane",
    "codex hook prompt",
    "codex hook stop",
    "codex mcp",
    "codex trust-hooks",
    "codex watch: --host! string, --opened string",
    "grok deliver",
    "grok desktop hook post-tool",
    "grok desktop hook pre-compact",
    "grok desktop hook pre-tool",
    "grok desktop hook prompt",
    "grok desktop hook session-start",
    "grok desktop hook stop",
    "grok desktop mcp",
    "grok desktop watch: --host string",
    "grok hook call",
    "grok hook context-use",
    "grok hook edit",
    "grok hook model",
    "grok hook prompt",
    "grok hook stop",
    "grok hook subagent",
    "grok mcp",
    "grok watch: --host! string",
    "muse deliver",
    "muse hook",
    "muse mcp",
    "muse watch: --session string, --opened string, --host! string",
    "opencode deliver",
    "opencode executable",
    "opencode hook compacted",
    "opencode hook context-use",
    "opencode hook edit",
    "opencode hook model",
    "opencode hook offscreen: --host! string",
    "opencode hook prompt: --woken bool, --replaces string, --joined string, --watch-failed string",
    "opencode hook tool-used",
    "opencode hook turn-ended",
    "opencode mcp: --port *int, --web string, --plugin []string",
    "opencode watch: --host! string",
    "serve: --port *int, --web string, --plugin []string",
    "start: --port *int, --web string, --plugin []string, --open bool",
    "use here",
    "watch: --host string, --session string, --max-line int, --max-notice int, --gap time.Duration, --escaped bool, --resident bool, deliver []string",
    "wsl-proxy",
  ],
  commandAnswers: {
    hereInfo: "vault string, version string, distro? string, uses? bool",
    readerWake: "line int64, id string, text string, with? []string",
    openChoiceLine: "running bool, url? string, *aiwire.OpenChoice",
    watchChildEnv: "MATOMEZU_WATCH_CHILD",
    residentAsk: ["id", "session", "text"],
    residentAnswer: "ID, Result string",
    opencodeRow: "session string, result string, clearable *[]string",
    opencodeResults: ['"ready"', "aiwire.WakeFailed"],
    deliverEnvs: ["MATOMEZU_SESSION", "MATOMEZU_WAKE_ID"],
    exits: ["ModUnneededExit 4", "deliverAbsentExit 3", "deliverWokenExit 4", "watchReplacedExit 75"],
  },
  routes: [
    "GET /api/ai/assets/{asset}/image",
    "GET /api/ai/awaiting",
    "GET /api/ai/binders/{binder}/background",
    "GET /api/ai/books",
    "GET /api/ai/books/{id}",
    "GET /api/ai/catalog",
    "GET /api/ai/folder",
    "GET /api/ai/join-rules",
    "GET /api/ai/pages/{page}",
    "GET /api/ai/pages/{page}/background",
    "GET /api/ai/pages/{page}/image",
    "GET /api/ai/records",
    "GET /api/ai/search",
    "GET /api/ai/settings",
    "GET /api/ai/view",
    "GET /api/ai/watch",
    "GET /api/ai/workrooms",
    "GET /api/ping",
    "POST /api/ai/assets",
    "POST /api/ai/clearable",
    "POST /api/ai/compacted",
    "POST /api/ai/context-use",
    "POST /api/ai/handoff-due",
    "POST /api/ai/join",
    "POST /api/ai/message",
    "POST /api/ai/model",
    "POST /api/ai/offscreen",
    "POST /api/ai/open-choice",
    "POST /api/ai/opened",
    "POST /api/ai/pane",
    "POST /api/ai/panel",
    "POST /api/ai/perform",
    "POST /api/ai/permission-wait",
    "POST /api/ai/refresh-due",
    "POST /api/ai/refresh-ready",
    "POST /api/ai/refused",
    "POST /api/ai/reload-due",
    "POST /api/ai/replied-notices",
    "POST /api/ai/replied-notices/heard",
    "POST /api/ai/show",
    "POST /api/ai/subagent-call",
    "POST /api/ai/talked",
    "POST /api/ai/tool-denied",
    "POST /api/ai/watch-due",
    "POST /api/ai/watch/ack",
    "POST /api/ai/watch/refresh-ack",
    "POST /api/ai/work-title",
    "POST /api/ai/worktree-edit",
    "POST /api/stop",
  ],
  queries: {
    AICatalog: ["ids"],
    aiAwaiting: ["session"],
    aiBook: ["outline"],
    aiFolder: ["folder"],
    aiRecords: ["before", "id", "ids", "is.", "kind", "limit", "unlisted", "where."],
    aiWatch: [
      "ahead",
      "breaks",
      "clearIn",
      "clearListed",
      "gap",
      "host",
      "hostSpace",
      "maxLine",
      "maxNotice",
      "refresh",
      "session",
      "sessions",
    ],
    aiWorkrooms: ["host", "name", "offset"],
    answerAIPage: ["item", "outline"],
    drawArgsOf: ["area", "scale"],
    searchWith: ["kinds", "limit", "offset", "term", "unlisted"],
  },
  events: ["refresh", "sessions", "wake"],
  answers: [
    "alive",
    "asset",
    "at",
    "brief",
    "data",
    "delivers",
    "detail",
    "height",
    "hits",
    "id",
    "kind",
    "mime",
    "more",
    "next",
    "notice",
    "of",
    "ok",
    "opened",
    "part",
    "participant",
    "queued",
    "reason",
    "refused",
    "result",
    "results",
    "sentHeight",
    "sentWidth",
    "snippet",
    "svg",
    "total",
    "unlisted",
    "url",
    "versions",
    "width",
  ],
  token: ["Authorization", "Bearer "],
  headers: [
    "X-Matomezu-Branch",
    "X-Matomezu-Call-Session",
    "X-Matomezu-Call-Subagent",
    "X-Matomezu-Call-Tool-Use",
    "X-Matomezu-Exe-Replaced",
    "X-Matomezu-Host",
    "X-Matomezu-Host-Session",
    "X-Matomezu-Host-Space",
    "X-Matomezu-Joined-Max",
    "X-Matomezu-Model",
    "X-Matomezu-Notice",
    "X-Matomezu-Participant",
    "X-Matomezu-Session-Pid",
    "X-Matomezu-Session-Pid-Space",
    "X-Matomezu-Tool",
    "X-Matomezu-Version",
    "X-Matomezu-Work-Title",
  ],
  values: {
    RefreshClear: "clear",
    RefreshCompact: "compact",
    ClearInSame: "same",
    DeliversNow: "now",
    DeliversNextCall: "next-call",
    DeliversUnknown: "unknown",
    DeliversHostReturns: "host-returns",
    DeliversUserApproval: "user-approval",
    AssetTooLarge: "too-large",
    AssetNotImage: "not-image",
    ImageMissing: "no-asset",
    ImageTooLarge: "too-large",
    ImageUnread: "cannot-read",
    ImageNoBrowser: "no-browser",
    ImageCannotDraw: "cannot-draw",
    ImageNotDrawn: "not-drawn",
    ContextUnknown: "unknown",
    EventToolUsed: "tool-used",
    EventTurnEnded: "turn-ended",
    EventPermissionAsked: "permission-asked",
    EventPermissionAnswered: "permission-answered",
    RefreshShortened: "shortened",
    RefreshOvertaken: "overtaken",
    CompactStarting: "starting",
    WakeDelivered: "delivered",
    WakeAbsent: "absent",
    WakeFailed: "failed",
    WakeHeld: "held",
    WakeWoken: "woken",
    JoinedApart: "apart",
    JoinedHeld: "held",
    JoinedNone: "none",
    PaneToolStart: "start",
    PaneToolEnd: "end",
    PaneTurnEnd: "turn",
    PaneInterrupt: "interrupt",
    PaneToolHeard: "heard",
    PaneForget: "forget",
    PermissionCommand: "command",
    PermissionEdit: "edit",
    PermissionTool: "tool",
    PermissionAllow: "allow",
    PermissionDeny: "deny",
    RepositoryFound: "found",
    RepositoryNone: "none",
  },
  bodies: {
    SubagentCall: "toolUse string, subagent string",
    WakeOut: "line int64, id string, session string, text string, with? []string",
    WatchSessions: "sessions []string",
    WatchRefresh: "session string, mode string, text? string, title? string",
    RefreshAck: "session string, mode string, result string",
    WakeAck: "line int64, id string, result string",
    Refused: "tool string, text string",
    Opened: "host string, hostSpace string, sessions []string, endWithHost bool",
    Welcome: "participant string, workroom string, message string, forAi string",
    SessionTalk:
      "welcomes []Welcome, unbound bool, forAi? string, sessionTitle? *string, workTitle? string, leftTitle? string, partMismatchSeen? bool, carried? string, joined? string",
    ContextUse: "used int64, aiScale int64",
    RepliedNotices: "since? time.Time, notices []RepliedNotice",
    RepliedNotice: "id string, text string",
    HeardReplies: "sessionId string, heard []string, unheard []string",
    TurnBranch: "branch string, head string, only int",
    Worktree: "local string, cross? string",
    Awaiting: "awaiting []AwaitingItem, undone []UndoneTicket, failed []FailedTicket, removed []RemovedTicket",
    Entry: "kind string, id string",
    AwaitingItem: "entry? *Entry, record? *Entry, title string, annotation json.RawMessage, brief? string",
    UndoneTicket: "entry string, title string, at string, lost json.RawMessage",
    FailedTicket: "book string, title string, key string, changed []string",
    RemovedTicket: "book string, title string, key string, cause string",
    ToolDenied: "sessionId string, id string, call PermissionCall, reason? string",
    SessionRequest: "sessionId string",
    TalkedCandidates: "sessionId string, candidates? []string, moved? bool, joinedMax? int, joined? string",
    TalkedSession: "TalkedCandidates, host string, hostSpace string, chatThread? string",
    TalkedRequest:
      "TalkedSession, woken bool, prompt string, replaces? string, refreshModes? []string, refreshable? *bool, pendingUpdate? string, installed? *string, partMismatch? *PartMismatch, hooks? *HooksOf",
    HooksOf: "program string, space string",
    HooksState: "HooksOf, stopped bool",
    ContextReport:
      "branch? *TurnBranch, checksReplies? bool, contextUse? json.RawMessage, effort? *string, event? string, host string, hostSpace string, lastTools? []string, sessionId string, subagent? bool, tool? string, worktree? *Worktree",
    ModelReport: "effort? *string, host string, hostSpace string, model string, sessionId string",
    CompactedRequest: "joinedMax int, phase? string, sessionId string",
    Offscreen: "host string, hostSpace string, sessions []string",
    Clearable: "host string, hostSpace string, sessions []string",
    WorktreeEdit: "at? *Worktree, edit Worktree, host string, hostSpace string, sessionId string, subagent? string",
    WatchDueRequest: "sessionId string, talked bool",
    WorkTitle: "sessionTitle? *string, workTitle string",
    RefreshDue: "mode string, text string",
    ReloadDue: "reload bool",
    OpenChoiceAsk: "sessionId string, press? bool, done? bool, tools? int",
    OpenChoice: "show bool, usualOpen bool, busy bool, words map[string]string",
    HookText: "text string",
    WorktreeNotice: "notice? string",
    PaneCall:
      "step PaneStep, session string, host? string, hostSpace? string, call? string, panel? bool, touches? bool, opens? int, types? bool, seconds? int",
    PaneMarks: "marks []string, wait? int",
    PaneHeard: "heard bool",
    PanelCall:
      "session string, step string, ticket? string, key? string, serial? uint64, mode? string, method? string, path? string, input? string, body? string",
    PanelEvent: "name string, data string",
    PanelResult: "state string, ticket? string, status? int, body? string, events? []PanelEvent",
    PartMismatch:
      "program string, partVersion? string, exe string, version string, dev? bool, remove string, failed? string",
    PermissionCall: "kind string, name? string, reason? string, text string, extra? string, subagent? bool",
    PermissionWait: "sessionId string, tool string, call PermissionCall",
    PermissionAnswer: "decision? string, message? string",
    WatchDue: "due bool, reaches bool",
    JoinRequest:
      "ai string, model string, env string, sessionName string, link string, sessionId string, workroom string, adeWorkspace string, aiUi string, repository string",
    Joined: "ok bool, participant? string, reason? string, detail? string",
    MessageRequest: "to string, host string, text string, replyTo? string, args? json.RawMessage",
    MessageSent:
      "ok bool, queued? bool, delivers? string, awaitsUser? bool, alive? string, reason? string, detail? string, screen? string, result? json.RawMessage",
    Performed:
      "ok bool, reason? string, permission? string, detail? string, kind? string, systemFolder? string, result? json.RawMessage, notice? string, versions? map[string]int64",
    Show: "binder? string, book? string, page? string, stage? string, split? bool, mode? string",
    BulkAction:
      "action string, args json.RawMessage, on? *On, fill? []Fill, lang? string, ids? []string, now? string, today? string",
    Fill: "into string, result int, path? string",
    On: "book? string, page? string, record? string, subject? string",
    aiPerform:
      "action string, args json.RawMessage, on? *engine.On, actions? []engine.BulkAction, timeoutSec? int, versions? map[string]int64",
  },
}

test("古い版の matomezu が頼る名前と形は、消さず・変えず、足したら一覧に書く", () => {
  expect<Record<string, unknown>>(oldVersionPromises()).toEqual(OLD_VERSION_PROMISES)
})
