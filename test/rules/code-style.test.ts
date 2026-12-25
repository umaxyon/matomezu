// 「コードの書き方」の決まりを見張る: コメントの言葉、データとビュー、文言、使う技術
import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { basename, join } from "node:path"
import { parseSync } from "oxc-parser"
import { CORE_MESSAGES, type LanguagePackDef, type MessageMap } from "../../web/src/core/i18n/messages"
import { BUILTIN } from "../../web/src/plugins"
import { crateOf, filesEnding, filesUnder, ROOT, relative, SRC, sources } from "./sources"

// コメントの言葉を見張るファイル（ソース・テスト・e2e・スクリプト・AI の側に置く物・CSS・Go。このファイルは除く）
const wordedFiles = () =>
  [
    ...sources,
    ...filesUnder(join(ROOT, "test")),
    ...filesUnder(join(ROOT, "e2e")),
    ...filesUnder(join(ROOT, "scripts")),
    ...filesUnder(join(ROOT, "clients")),
    ...filesEnding(SRC, ".css"),
    ...["cmd", "internal", "web", "clients"].flatMap(d => filesEnding(join(ROOT, d), ".go")),
  ]
    .map(f => (typeof f === "string" ? { rel: relative(ROOT, f), text: readFileSync(f, "utf8") } : f))
    .filter(f => f.rel !== "test/rules/code-style.test.ts")

test("ソースに、その時の状況でしか意味を持たない言葉を書かない", () => {
  const words = /新基盤|オーバーホール|仮の|とりあえず|暫定|旧版|前の作り|今まで通り|今までどおり/
  // 決まりはコメントのもの。画面に出す文言で、その言葉を使うと決めたものは見ない
  const shown: string[] = []
  const withoutShown = (text: string) => shown.reduce((t, s) => t.replaceAll(s, ""), text)
  expect(
    wordedFiles()
      .filter(f => words.test(withoutShown(f.text)))
      .map(f => f.rel),
  ).toEqual([])
})

test("ソースのコメントに開発の課題番号を書かない", () => {
  const ticket = /M-\d{4}/
  const offenders = wordedFiles().filter(({ rel, text }) => {
    if (!ticket.test(text)) return false
    if (/\.tsx?$/.test(rel)) return parseSync(rel, text).comments.some(comment => ticket.test(comment.value))
    // Go と CSS の引用符で囲んだ文字を読み飛ばし、コメントの中だけを見る。Go では生の文字列と行コメントも読む
    const tokens = rel.endsWith(".go")
      ? /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`[^`]*`|(\/\/[^\n]*|\/\*[\s\S]*?\*\/)/g
      : /"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|(\/\*[\s\S]*?\*\/)/g
    return [...text.matchAll(tokens)].some(match => match[1] !== undefined && ticket.test(match[1]))
  })
  expect(offenders.map(f => f.rel)).toEqual([])
})

// 用語集の「使わない言葉」のうち、ふつうの文には出てこない物だけを見る。用語集は日本語の言葉なので、言語パックの訳す先ごとの表（繁体字の「欄」など、ほかの言語の訳）は見ない
const LANGUAGE_PACK_TABLE = /plugins\/language-[^/]+\/(?!(index|kit|messages|plugin|ui)\.ts$)[^/]+\.ts$/
test("ソースに、用語集で使わないと決めた言葉を書かない", () => {
  const words = /キーの割り当て|型の表|登録表|欄|目録|見る人/
  expect(
    wordedFiles()
      .filter(f => !LANGUAGE_PACK_TABLE.test(f.rel) && words.test(f.text))
      .map(f => f.rel),
  ).toEqual([])
})

// Chromium は、要素に scrollbar-width・scrollbar-color があると ::-webkit-scrollbar を使わないので、それを書くと全体の細いバー（base/scrollbar）が黙って外れる。
// 書いてよいのは全体の指定と、::-webkit-scrollbar の無いブラウザに向けた @supports の中で色だけを変える所
test("スクロールバーの太さと色の標準のプロパティは、全体の指定（base/scrollbar）と ::-webkit-scrollbar の無いブラウザ向けの @supports の中にだけ書く", () => {
  const outside = (text: string) => text.replace(/@supports not selector\(::-webkit-scrollbar\) \{[\s\S]*?\n\}/g, "")
  expect(
    filesEnding(SRC, ".css")
      .map(path => ({ rel: relative(SRC, path), text: readFileSync(path, "utf8") }))
      .filter(f => f.rel !== "plugins/base/scrollbar/scrollbar.module.css")
      .filter(f => /scrollbar-(width|color)\s*:/.test(outside(f.text)))
      .map(f => f.rel),
  ).toEqual([])
})

test("core のデータと同じ名前のコンポーネントは作らない（データ X のビューは XView）", () => {
  const dataNames = new Set(
    sources
      .filter(f => crateOf(f.rel) === "core")
      .map(f =>
        basename(f.rel)
          .replace(/\.tsx?$/, "")
          .toLowerCase(),
      ),
  )
  const views = sources.filter(f => (crateOf(f.rel) === "ui" || crateOf(f.rel) === "plugins") && f.rel.endsWith(".tsx"))
  const clashes = views.filter(f => dataNames.has(basename(f.rel, ".tsx").toLowerCase())).map(f => f.rel)
  expect(clashes).toEqual([])
})

// Def の title は文言の表の鍵（MessageKey の型が確かめる）なので除く
test("画面の文言は t() を通す（ui に日本語を直に書かない）", () => {
  const japanese = /[\u3040-\u30ff\u3400-\u9fff]/
  const offenders = sources
    .filter(f => crateOf(f.rel) === "ui" || (crateOf(f.rel) === "plugins" && f.rel.endsWith(".tsx")))
    .flatMap(f =>
      f.text
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .split("\n")
        .map((line, i) => ({
          line: line
            .replace(/\/\/.*$/, "")
            .replace(/\bt\("[^"]*"/g, "")
            .replace(/^\s*title: "[^"]*"/, ""),
          at: `${f.rel}:${i + 1}`,
        }))
        .filter(l => japanese.test(l.line))
        .map(l => l.at),
    )
  expect(offenders).toEqual([])
})

// Safari は HTML のドラッグのあとに :hover を残し、dragenter を断らない要素を離し先にしない。HTML のドラッグの知らせは、OS からファイルを受け取る dragover・dragleave・drop だけ受ける
test("ドラッグはポインタのイベントで作る（HTML のドラッグを始める・離し先を決める・終える知らせを使わない）", () => {
  // 要素の draggable（JSX の属性・props の物。false は外す）と、HTML のドラッグを始める・離し先を決める・終える知らせ
  const native =
    /(?<![-\w.])draggable(=(?!\{false\})|:\s*(?!false\b)|(?=\s*\/?>|\s+(?:[\w-]+=|\{\.\.\.)))|\bonDrag(Start|Enter|End)(Capture)?\b|"drag(start|enter|end)"/
  expect(sources.filter(f => /\.tsx?$/.test(f.rel) && native.test(f.text)).map(f => f.rel)).toEqual([])
})

test("ほかのファイルが読まない名前は export しない（knip。入口と見る範囲は knip.json）", async () => {
  const run = Bun.spawn(
    [process.execPath, join(ROOT, "node_modules/knip/bin/knip.js"), "--reporter", "json", "--no-progress"],
    {
      cwd: ROOT,
      stdout: "pipe",
      stderr: "inherit",
    },
  )
  const out = await new Response(run.stdout).text()
  // knip は、見つけた物が無ければ 0、あれば 1 で終わる。ほかは knip.json の誤りなどで見られなかったとき
  expect([0, 1]).toContain(await run.exited)
  type Found = { name: string }
  type Issue = { file: string; exports: Found[]; types: Found[]; nsExports: Found[]; nsTypes: Found[] }
  const issues: Issue[] = out.trim() === "" ? [] : JSON.parse(out).issues
  expect(
    issues.flatMap(i => [...i.exports, ...i.types, ...i.nsExports, ...i.nsTypes].map(f => `${i.file}: ${f.name}`)),
  ).toEqual([])
}, 60_000)

test("@typeCheckOnly（knip が見ない印）は、satisfies で型を確かめるだけの値に付ける", () => {
  const files = wordedFiles()
  const marked = files.flatMap(f =>
    [...f.text.matchAll(/\/\*\* @typeCheckOnly \*\/\n(export const \w+[\s\S]*?)(?:\n\n|\n*$)/g)].map(m => ({
      rel: f.rel,
      decl: m[1]!,
    })),
  )
  expect(marked.length).toBeGreaterThan(0)
  // 印は、export const の値の直前に置き、宣言のあとに空の行かファイルの終わりを置く（それ以外の所の印は、ここで確かめられない）
  expect(files.flatMap(f => [...f.text.matchAll(/\/\*\* @typeCheckOnly \*\//g)]).length).toBe(marked.length)
  expect(marked.filter(m => !/\bsatisfies\b/.test(m.decl)).map(m => m.rel)).toEqual([])
})

// データから来る文字を 1 行で … で切るのは base の OneLineText（中は EmojiText）。呼ぶ側の CSS に … で切る決まりを書かない。
// 書いてよいのは、中に字のほかの物（アイコン・いくつもの要素）を並べ、その並びの容器ごと切る所だけ
test("… で切る CSS は OneLineText と、並びの容器ごと切る所だけに書く", () => {
  const containers: Record<string, string> = {
    "plugins/base/text/OneLineText.module.css": "1 行で切る部品そのもの",
    "plugins/base/page-tabs/PageTabs.module.css": "タブ（アイコンと題を並べた箱）",
    "plugins/base/library/PagePlace.module.css": "パンくずの頭（いくつもの名前と区切りを並べた行）",
    "plugins/taskboard/board/LaneView.module.css": "カードの行（番号・題・印を並べた行）",
    "plugins/taskboard/ticket-screen/TicketHistoryTimeline.module.css": "履歴の行（変わった前と後を並べた行）",
    "plugins/base/utils/DragGhost.module.css": "引いている物の影（中身を写した要素）",
  }
  const cut = filesEnding(SRC, ".css")
    .map(f => ({ rel: relative(SRC, f), text: readFileSync(f, "utf8") }))
    .filter(f => /text-overflow:\s*ellipsis/.test(f.text))
    .map(f => f.rel)
  expect(cut.filter(rel => containers[rel] === undefined)).toEqual([])
})

// ページの字（幅を base の文字の幅で測る字）の字体と字の機能は、base が窓の全体に置く --page-font・--page-font-features を読み、定義し直さない。
// 字体の名前と、字詰めなどの字の機能を CSS に書くのは base の page-font.module.css だけ。字体を読む規則は、字の機能も読む（言語ごとの置き換えで幅が変わらないように）
test("ページの字の字体と字の機能は --page-font・--page-font-features を読む", () => {
  const own = "plugins/base/text/page-font.module.css"
  const css = filesEnding(SRC, ".css").map(f => ({ rel: relative(SRC, f), text: readFileSync(f, "utf8") }))
  expect(
    css
      .filter(f => f.rel !== own && /Noto Sans|"palt"|"locl"/.test(f.text.replace(/\/\*[\s\S]*?\*\//g, "")))
      .map(f => f.rel),
  ).toEqual([])
  const rules = css.flatMap(f =>
    [...f.text.matchAll(/([^{}]*)\{([^{}]*)\}/g)].map(m => ({
      rel: f.rel,
      sel: (m[1] ?? "").trim(),
      body: m[2] ?? "",
    })),
  )
  const lacking = rules.filter(
    r =>
      /font-family:\s*var\(--page-font\)/.test(r.body) &&
      !/font-feature-settings:\s*var\(--page-font-features\)/.test(r.body),
  )
  expect(lacking.map(r => `${r.rel} ${r.sel}`)).toEqual([])
  expect(css.filter(f => /var\(--page-font/.test(f.text)).length).toBeGreaterThan(10)
})

// html・body・:root に付けた :has() は、画面のどこに要素を足しても、ブラウザに全部の要素のスタイルを計算し直させる（CSS のファイルと、TS に書いた CSS の文字の両方を見る）
test("html・body・:root に :has() を付けない", () => {
  const onRoot =
    /(?::root|:global\((?:html|body)\)|(?<![\w.#-])(?:html|body))(?:\[[^\]]*\]|[.#][\w-]+|:[\w-]+(?:\([^)]*\))?)*:has\(/
  for (const found of ["html:has(> a)", ":global(body):has(.a)", ':root[data-x="1"]:not(.b):has(.a) .c'])
    expect(found).toMatch(onRoot)
  for (const other of ["dialog:has(.a)", ".body:has(.a)", "html .a:has(.b)", ":root > .a:has(.b)"])
    expect(other).not.toMatch(onRoot)
  const written = [...filesUnder(SRC), ...filesEnding(SRC, ".css")]
    .map(f => ({ rel: relative(SRC, f), text: readFileSync(f, "utf8") }))
    .filter(f => onRoot.test(f.text.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "")))
  expect(written.map(f => f.rel)).toEqual([])
})

// 画面に出す日時と数は利用者の言語の書き方で書くので、言語を省いて書かない（省くとブラウザの言語で出る。画面に出さない鍵は言語を決め打ちしてよい）
test("日時と数を、言語を渡さずに書かない（toLocale…String・Intl の書き方）", () => {
  const bare =
    /\.toLocale(?:Date|Time)?String\(\s*(?:\)|undefined\b|\[\s*\])|\bIntl\.(?:DateTimeFormat|NumberFormat)\(\s*(?:\)|undefined\b|\[\s*\])/
  const found = [...filesEnding(SRC, ".ts"), ...filesEnding(SRC, ".tsx")]
    .map(f => ({ rel: relative(SRC, f), text: readFileSync(f, "utf8") }))
    .filter(f => bare.test(f.text))
    .map(f => f.rel)
  expect(found).toEqual([])
})

// 土台とビルトインプラグインの文言（鍵 → 言語ごとの訳）
const builtinMessages: MessageMap = Object.assign(
  {},
  CORE_MESSAGES.messages,
  ...BUILTIN.map(p => p.messages?.messages ?? {}),
)
// 文言の英語の文（en が無ければ鍵。translate と同じ）
const englishOf = (key: string) => builtinMessages[key]?.en ?? key
const marksOf = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort()
// ビルトインプラグインが足す言語パック
const builtinPacks = (BUILTIN as readonly { languages?: readonly LanguagePackDef[] }[]).flatMap(p => p.languages ?? [])

test("ビルトインプラグインは、どの文言にも日本語の訳を持つ", () => {
  expect(Object.keys(builtinMessages).filter(k => !builtinMessages[k]?.ja)).toEqual([])
})

// 訳の無い文言は英語で出るが、日本語と同じく、文言を足した課題でビルトインの言語パックにも訳を足す
test("ビルトインプラグインが足す言語パックは、土台とビルトインプラグインの文言をすべて訳す", () => {
  const missing = builtinPacks.flatMap(pack =>
    Object.keys(builtinMessages)
      .filter(k => !(k in pack.messages))
      .map(k => `${pack.id}: ${k}`),
  )
  expect(missing).toEqual([])
})

test("言語パックの訳は、英語の文と同じ {name} の印を持つ", () => {
  expect(
    builtinPacks.flatMap(pack =>
      Object.entries(pack.messages)
        .filter(([k, text]) => marksOf(String(text)).join() !== marksOf(englishOf(k)).join())
        .map(([k]) => `${pack.id}: ${k}`),
    ),
  ).toEqual([])
})
