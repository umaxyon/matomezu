// 「作業の進め方」の決まりを見張る: 単体のテストの置き場、e2e、テストの用意の手段、作り直す物（engine.js・字の幅の表）が古くないか、error の番号の一覧
import { describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, posix } from "node:path"
import { e2eImports } from "../../scripts/e2e-imports"
import { importsIn, repoPathsIn } from "../../scripts/import-graph"
import { ERRORS } from "../../web/src/core/errors"
import { pageFonts } from "../../web/src/plugins/base/text/page-font"
import { STOPPED_VIEW_LOG } from "../../web/src/ui/plugin-view-boundary"
import { ADDED, CRATES, filesUnder, ROOT, relative, SRC, slashed, sources } from "./sources"

// 単体のテストの置き場: test の直下は全体を見張るテストだけ。test/<クレート> はそのクレート（かその置き場の手伝い）を、test/plugins/<置き場> はそのプラグインを、test/scripts は scripts のスクリプトを、test/clients/<AI の名前> はその AI ごとの部品を読む
test("単体のテストは、確かめる物の置き場（クレート・test/plugins/<プラグイン>・test/scripts・test/clients/<AI の名前>・test/eval）に置く", () => {
  const TEST = join(ROOT, "test")
  const tests = filesUnder(TEST)
    .filter(
      path =>
        /\.test\.tsx?$/.test(path) &&
        !slashed(path).includes("/added-plugins/") &&
        !slashed(path).includes("/type-checks/"),
    )
    .map(path => ({ rel: relative(TEST, path), text: readFileSync(path, "utf8") }))
  // 値で読む先（型だけの読み込みは数えない。scripts/import-graph.ts の typeOnly）
  const targetsOf = (rel: string, text: string) =>
    importsIn(text)
      .filter(i => i.kind === "import" && /^\.{1,2}\//.test(i.to) && !i.typeOnly)
      .map(i => posix.normalize(posix.join(posix.dirname(rel), i.to)))
  const CRATE_DIRS = [...CRATES, "plugins"]
  const ROOT_TESTS = ["plugin-api.test.ts"]
  const bad = tests.flatMap(({ rel, text }) => {
    const parts = rel.split("/")
    if (parts.length === 1) return ROOT_TESTS.includes(rel) ? [] : [`${rel}: test の直下`]
    const reads = targetsOf(rel, text)
    if (parts[0] === "rules")
      return parts.length === 2 &&
        existsSync(join(ROOT, "conventions", rel.slice("rules/".length).replace(/\.test\.tsx?$/, ".md")))
        ? []
        : [`${rel}: 規約の md の名前でない`]
    if (parts[0] === "scripts")
      // シェルのスクリプトは import できないので、リポジトリからのパスの文字列で見る
      return reads.some(t => t.startsWith("../scripts/")) ||
        repoPathsIn(text).some(p => /^scripts\/.+\.sh$/.test(p) && existsSync(join(ROOT, p)))
        ? []
        : [`${rel}: scripts のスクリプトを読まない`]
    if (parts[0] === "eval") return reads.some(t => t.startsWith("../eval/")) ? [] : [`${rel}: eval の道具を読まない`]
    if (parts[0] === "clients") {
      const ai = parts.slice(1, -1).join("/")
      if (ai === "") return [`${rel}: test/clients の直下`]
      return reads.some(t => t.startsWith(`../clients/${ai}/`)) ? [] : [`${rel}: clients/${ai} を読まない`]
    }
    if (!CRATE_DIRS.includes(parts[0]!)) return [`${rel}: クレートの名前でないフォルダ`]
    if (parts[0] === "plugins") {
      const place = parts.slice(1, -1).join("/")
      if (place === "") return [`${rel}: test/plugins の直下`]
      return reads.some(t => t.startsWith(`../web/src/plugins/${place}`)) ? [] : [`${rel}: plugins/${place} を読まない`]
    }
    const crate = parts[0]!
    const own = reads.some(t => t.startsWith(`../web/src/${crate}/`) || t.startsWith(`${crate}/`))
    const onlyPlugins = reads.filter(t => t.startsWith("../web/src/")).every(t => t.startsWith("../web/src/plugins/"))
    return !own && onlyPlugins && reads.some(t => t.startsWith("../web/src/plugins/"))
      ? [`${rel}: プラグインだけを読む`]
      : []
  })
  expect(bad).toEqual([])
})

// 単体のテストの手伝い（test の下の .test でないファイル。見本と型の確かめの置き場は除く）は、使うテストの置き場に置き、いくつもの置き場のテストが読む物は test の直下に置く
test("いくつもの置き場の単体のテストが読む手伝いのファイルは、test の直下に置く", () => {
  const TEST = join(ROOT, "test")
  const files = filesUnder(TEST)
    .map(path => relative(TEST, path))
    .filter(rel => !rel.startsWith("added-plugins/") && !rel.startsWith("type-checks/"))
  const helpers = new Set(files.filter(rel => !/\.test\.tsx?$/.test(rel)))
  // 拡張子を省いた読み込みの先を、手伝いのファイルに当てる
  const helperOf = (target: string) => [".ts", ".tsx"].map(ext => target + ext).find(p => helpers.has(p))
  const placesOf = new Map<string, Set<string>>() // 手伝いのファイル → 読むテストの置き場（test から見たフォルダ。直下は ""）
  for (const rel of files.filter(r => /\.test\.tsx?$/.test(r))) {
    const text = readFileSync(join(TEST, rel), "utf8")
    for (const i of importsIn(text).filter(i => /^\.{1,2}\//.test(i.to))) {
      const helper = helperOf(posix.normalize(posix.join(posix.dirname(rel), i.to)))
      if (!helper) continue
      const place = posix.dirname(rel) === "." ? "" : posix.dirname(rel)
      placesOf.set(helper, (placesOf.get(helper) ?? new Set()).add(place))
    }
  }
  // 見張りが空振りしていない（いくつもの置き場から読まれる手伝いがある）
  expect([...placesOf.values()].some(places => places.size > 1)).toBe(true)
  const bad = [...placesOf]
    .filter(([helper, places]) => places.size > 1 && helper.includes("/"))
    .map(([helper, places]) => `${helper}: ${[...places].sort().join(", ")}`)
  expect(bad).toEqual([])
})

// e2e は web/src の値を読まない（画面とホストの外から確かめる）。型は読んでよい（import type はビルドで消える）。
// e2e が相対で読む test/ のファイルも、その先まで同じに見る
test("e2e は web/src の値を読まない（型は読んでよい。e2e が読む test/ のファイルが読む物も見る）", () => {
  const imports = e2eImports(ROOT)
  const src = `${relative(ROOT, SRC)}/`
  // e2e/ から、test/ の中への値の import だけで辿れるファイル（型だけの import はビルドで消えるので辿らない）
  const reached = new Set(imports.filter(i => i.from.startsWith("e2e/")).map(i => i.from))
  for (let grew = true; grew; ) {
    grew = false
    for (const i of imports)
      if (reached.has(i.from) && !i.typeOnly && i.target.startsWith("test/") && !reached.has(i.target)) {
        reached.add(i.target)
        grew = true
      }
  }
  const intoSrc = imports.filter(i => reached.has(i.from) && i.target.startsWith(src))
  // 見張りが空振りしていない（test/lineup.ts を通した型の読み込みを見ている）
  expect(reached.has("test/lineup.ts")).toBe(true)
  expect(intoSrc.filter(i => i.typeOnly).length).toBeGreaterThan(0)
  expect(intoSrc.filter(i => !i.typeOnly).map(i => `${i.from}: ${i.to}`)).toEqual([])
})

// e2e は web/src の値を読まないので、画面と取り決めた値は e2e の側に写して持つ。写しが元とずれると、e2e の見張りが黙って空振りする
test("e2e が写して持つ web/src の値は、元と同じ", () => {
  const watch = readFileSync(join(ROOT, "e2e/helpers/watch.ts"), "utf8")
  expect(watch).toContain(`const STOPPED_VIEW_LOG = ${JSON.stringify(STOPPED_VIEW_LOG)}`)
})

// 決まった時間だけ待つ代わりに: 画面の様子が変わるのを待つ（expect・expect.poll）。起きないはずの事は、e2e/helpers/frames.ts の afterFrames の後で確かめる。
// 時間で決まる動き（長押しなど）は page.clock で進める
test("e2e は、決まった時間だけ待って先へ進まない（e2e/perf は除く）", () => {
  // 常駐が答えるまで繰り返し問う間の待ち（先へ進むのは答えが来てから）
  const retries: Record<string, number> = { "e2e/fixtures.ts": 1 }
  const waits = filesUnder(join(ROOT, "e2e"))
    .map(path => relative(ROOT, path))
    .filter(rel => !rel.startsWith("e2e/perf/"))
    .flatMap(rel => {
      const n = [...readFileSync(join(ROOT, rel), "utf8").matchAll(/\bwaitForTimeout\(|\bsetTimeout\(/g)].length
      return n > (retries[rel] ?? 0) ? [`${rel}: ${n}`] : []
    })
  expect(waits).toEqual([])
})

// WebKit の e2e（playwright.webkit.config.ts）は @chromium のテストを外す。Chromium にしか無い道具（CDP・PDF・クリップボードの許可）と、
// Chrome で撮った画像と比べるスクリーンショットを使うテストには、その tag が要る。e2e/helpers の中でそれらを使う関数を呼ぶテストも同じ。
// e2e/helpers/watch.ts の CPU を遅くする所は、自分で Chromium のときだけ掛け、e2e/fixtures.ts だけが呼ぶ（テストは呼ばない）
const CHROMIUM_ONLY = /\bnewCDPSession\(|\.pdf\(|\bgrantPermissions\(|\btoHaveScreenshot\(|\btoMatchSnapshot\(/
const TEST_CALL = /^\s*test(?:\.(?:only|fixme|fail))?\(/gm
test("Chromium にしか無い道具とスクリーンショットを使う e2e のテストには、tag @chromium を付ける", () => {
  const helpers = filesUnder(join(ROOT, "e2e/helpers")).filter(path => CHROMIUM_ONLY.test(readFileSync(path, "utf8")))
  const helperNames = helpers.flatMap(path =>
    [...readFileSync(path, "utf8").matchAll(/export (?:async )?function (\w+)/g)].map(m => m[1]!),
  )
  const uses = new RegExp(`${CHROMIUM_ONLY.source}|\\b(?:${helperNames.join("|")})\\(`)
  const tests = filesUnder(join(ROOT, "e2e"))
    .map(path => relative(ROOT, path))
    .filter(rel => rel.endsWith(".spec.ts") && !rel.startsWith("e2e/perf/"))
    .flatMap(rel => {
      const text = readFileSync(join(ROOT, rel), "utf8")
      const starts = [...text.matchAll(TEST_CALL)].map(m => m.index!)
      return starts.map((start, i) => {
        const block = text.slice(start, starts[i + 1] ?? text.length)
        const head = block.slice(0, block.search(/\basync\b/))
        return {
          name: `${rel}: ${head.match(/test[^(]*\(\s*"([^"]*)"/)?.[1]}`,
          uses: uses.test(block),
          tagged: head.includes('"@chromium"'),
        }
      })
    })
  expect(tests.filter(t => t.uses && !t.tagged).map(t => t.name)).toEqual([])
  // 見張りが空振りしていない（変換中の字を作る手伝いと、PDF とスクリーンショットを使うテストを拾う）
  expect(helperNames).toContain("imeCompose")
  expect(tests.filter(t => t.uses).length).toBeGreaterThanOrEqual(8)
})

// テストの用意の手段（名前が ForTest で終わる物と、Go のビルドタグ e2e）は、テスト（test/・e2e/・e2e の常駐を作るスクリプト）の外から使わない。
// ほかのパッケージの Go のテストに状態を読ませる ForTest の関数は、本番の Go のファイルに置いてよいが、本番のコードからは呼ばない
describe("テストの用意の手段", () => {
  const goUnder = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap(e =>
      e.isDirectory() ? goUnder(join(dir, e.name)) : e.name.endsWith(".go") ? [join(dir, e.name)] : [],
    )
  const goAll = ["cmd", "internal"]
    .flatMap(d => goUnder(join(ROOT, d)))
    .map(path => ({ rel: relative(ROOT, path), text: readFileSync(path, "utf8") }))
  const tagged = (text: string, tag: string) => new RegExp(`^//go:build ${tag}$`, "m").test(text)
  const goFiles = goAll.filter(f => !f.rel.endsWith("_test.go"))
  const e2eFiles = goFiles.filter(f => tagged(f.text, "e2e"))
  const offFiles = goFiles.filter(f => tagged(f.text, "!e2e"))
  const funcsOf = (text: string) =>
    new Map(
      [...text.matchAll(/^func (?:\([^)]*\) )?(\w+)\(.*\}$|^func (?:\([^)]*\) )?(\w+)\([\s\S]*?^}$/gm)].map(m => [
        m[1] ?? m[2]!,
        m[0],
      ]),
    )
  // 本番の実行ファイルで空になる関数（ビルドタグ !e2e のファイルに置き、同じ名前の中身を e2e のファイルに置く）は、本番のコードから呼んでよい
  const stubs = new Set(offFiles.flatMap(f => [...f.text.matchAll(/^func (\w+ForTest)\(/gm)].map(m => m[1]!)))

  test("本番のコード（web/src と、e2e のタグの付かない Go のファイル）に、ForTest で終わる名前と for-test のパスを書かない（!e2e の空の関数を呼ぶのと、ほかのパッケージの Go のテストに状態を読ませる ForTest の関数を置くのは除く）", () => {
    expect(goFiles.length).toBeGreaterThan(0)
    // ほかのパッケージの Go のテストに状態を読ませる関数は、本番の Go のファイルに置いてよいが、呼ぶのは _test.go だけ（置いた所とコメントのほかに名前を書かない）
    const placed = (text: string) =>
      text.replace(/^\s*\/\/.*$/gm, "").replace(/^func (?:\([^)]*\) )?\w+ForTest\(/gm, "func (")
    const named = (text: string) => [...placed(text).matchAll(/\w+ForTest\b|for-test/g)].some(m => !stubs.has(m[0]))
    const plain = goFiles.filter(f => !tagged(f.text, "e2e") && !tagged(f.text, "!e2e"))
    expect([
      ...sources.filter(f => /\w+ForTest\b|for-test/.test(f.text)).map(f => `web/src/${f.rel}`),
      ...plain.filter(f => named(f.text)).map(f => f.rel),
    ]).toEqual([])
  })

  test("ビルドタグ !e2e のファイルには、中身の無い ForTest の関数だけを置き、同じ名前の関数を e2e のファイルに置く", () => {
    const inE2e = new Set(e2eFiles.flatMap(f => [...funcsOf(f.text).keys()]))
    expect(
      offFiles.flatMap(f =>
        [...funcsOf(f.text)]
          .filter(([name, text]) => !name.endsWith("ForTest") || !text.endsWith("{}") || !inE2e.has(name))
          .map(([name]) => `${f.rel}: ${name}`),
      ),
    ).toEqual([])
    expect(offFiles.filter(f => /for-test/.test(f.text.replace(/^\/\/.*$/gm, ""))).map(f => f.rel)).toEqual([])
  })

  test("ビルドタグ e2e を付けて組むのは、e2e の常駐を作るスクリプトだけ", () => {
    const scripts = filesUnder(join(ROOT, "scripts")).map(p => relative(ROOT, p))
    const tests = filesUnder(join(ROOT, "e2e")).map(p => relative(ROOT, p))
    const places = [
      ...scripts,
      ...tests,
      "package.json",
      ...readdirSync(ROOT).filter(f => /^playwright.*\.ts$/.test(f)),
    ]
    expect(
      places
        .filter(p => {
          const text = readFileSync(join(ROOT, p), "utf8")
          // go build の引数（-tags e2e）と、scripts/go-build.ts に渡す形（tags: ["e2e"]）
          return /-tags[\s"',=]+[\w,\s"']*\be2e\b/.test(text) || /\btags:\s*\[[^\]]*["']e2e["']/.test(text)
        })
        .sort(),
    ).toEqual(["scripts/e2e-build.ts"])
  })

  // Mac の実行ファイルは、どのビルドでも署名の識別子を matomezu にする（規約「構造とクレート」の「常駐の入口とホストどうしのやり取り」）。
  // 付け直しは scripts/go-build.ts の中なので、本体を作る go build はそこだけに書く
  test("go build を流すのは scripts/go-build.ts だけ", () => {
    const places = [
      ...filesUnder(join(ROOT, "scripts")).map(p => relative(ROOT, p)),
      ...filesUnder(join(ROOT, "e2e")).map(p => relative(ROOT, p)),
      ...readdirSync(ROOT).filter(f => /^playwright.*\.ts$/.test(f)),
    ].filter(p => /\.(ts|js|mjs)$/.test(p))
    // コマンドの引数の並び（"go", "build" や "go", ["build"）
    const spawned = places.filter(p => /["']go["']\s*,\s*\[?\s*["']build["']/.test(readFileSync(join(ROOT, p), "utf8")))
    expect(spawned.sort()).toEqual(["scripts/go-build.ts"])
    const scripts: Record<string, string> = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).scripts ?? {}
    expect(Object.entries(scripts).filter(([, cmd]) => /\bgo\s+build\b/.test(cmd))).toEqual([])
  })

  // 配る実行ファイルはビルドタグ embed で組む。開発のときだけ使う物は !embed のファイルに置き、本番のコードが呼ぶ物は embed のファイルに同じ名前の中身の無い物を置く
  test("ビルドタグ embed のファイルの関数は、どれも同じフォルダのビルドタグ !embed のファイルにもある", () => {
    const all = [
      ...goAll,
      ...goUnder(join(ROOT, "web")).map(path => ({ rel: relative(ROOT, path), text: readFileSync(path, "utf8") })),
    ]
    const plain = all.filter(f => !f.rel.endsWith("_test.go"))
    const dev = plain.filter(f => tagged(f.text, "!embed"))
    const shipped = plain.filter(f => tagged(f.text, "embed"))
    expect(dev.length).toBeGreaterThan(0)
    const names = (text: string) => [...text.matchAll(/^func (?:\([^)]*\) )?(\w+)\(/gm)].map(m => m[1]!)
    const unpaired = dev.flatMap(f => {
      const pair = shipped.filter(s => dirname(s.rel) === dirname(f.rel))
      const mine = new Set(dev.filter(d => dirname(d.rel) === dirname(f.rel)).flatMap(d => names(d.text)))
      return pair.flatMap(s =>
        names(s.text)
          .filter(n => !mine.has(n))
          .map(n => `${s.rel}: ${n}`),
      )
    })
    // 落ちたら: !embed のファイルの物を本番のコードが呼ぶなら、同じフォルダのビルドタグ embed のファイルに同じ名前の中身の無い物を置く
    expect(unpaired).toEqual([])
  })

  test("e2e のファイルと、同じクレートの Go のテストのファイルの両方にある関数は、同じ中身にする（go test はタグを付けずに流す）", () => {
    const differ = e2eFiles.flatMap(e => {
      const mine = funcsOf(e.text)
      return goAll
        .filter(t => t.rel.endsWith("_test.go") && dirname(t.rel) === dirname(e.rel))
        .flatMap(t =>
          [...funcsOf(t.text)]
            .filter(([n, body]) => mine.has(n) && mine.get(n) !== body)
            .map(([n]) => `${t.rel}: ${n}`),
        )
    })
    expect(differ).toEqual([])
  })

  // テストを並べるパッケージ。並べないテストは serial(t, 訳) で印を付ける
  const PARALLEL = ["internal/server", "internal/engine"]
  const parallelTests = goAll.filter(f => f.rel.endsWith("_test.go") && PARALLEL.includes(dirname(f.rel)))

  test("テストを並べるパッケージ（internal/server・internal/engine）の Test 関数は、最初の文を t.Parallel() か serial(t, 並べない訳) にする", () => {
    const first = /^func (Test\w+)\(t \*testing\.T\) \{\n(?:\s*\/\/.*\n|\s*\n)*\s*(.*)$/gm
    const loose = parallelTests.flatMap(f =>
      [...f.text.matchAll(first)]
        .filter(([, , line]) => line !== "t.Parallel()" && !/^serial\(t, "[^"]+"\)$/.test(line!))
        .map(([, name]) => `${f.rel}: ${name}`),
    )
    // 落ちたら: 最初の文に t.Parallel() を足す。並べられない（time.Local・os.Stderr を書き換える、空けたポートを当てにするなど）なら serial(t, "訳") を足す
    expect(loose).toEqual([])
  })

  test("テストを並べるパッケージでは t.Cleanup を使わず、cleanup(t, f) を使う（testing が並べるテストの Cleanup の関数を全部済むまで放さず、常駐が残る）", () => {
    const used = parallelTests.flatMap(f =>
      f.text
        .replace(/^func cleanup\([\s\S]*?^}$/m, m => m.replace(/[^\n]/g, ""))
        .split("\n")
        .flatMap((line, i) => (/\.Cleanup\(/.test(line) ? [`${f.rel}:${i + 1}`] : [])),
    )
    // 落ちたら: t.Cleanup(g) を cleanup(t, g) に直す（パッケージに cleanup が無ければ internal/server/server_test.go から写す）
    expect(used).toEqual([])
  })
})

// 見本の tsconfig は plugins.test.ts が見る。ここではほかの、根の tsconfig が外すフォルダ（型の確かめ test/type-checks など）を見る
test("根の tsconfig が外すフォルダ（見本のほか）の tsconfig は、どれも package.json の typecheck で確かめる", () => {
  const typecheck = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { scripts: { typecheck: string } })
    .scripts.typecheck
  const projects = [...typecheck.matchAll(/-p (\S+)/g)].map(m => m[1]!.replace(/\/tsconfig\.json$/, ""))
  const excluded = (JSON.parse(readFileSync(join(ROOT, "tsconfig.json"), "utf8")) as { exclude: string[] }).exclude
  const others = excluded.filter(dir => dir !== relative(ROOT, ADDED))
  expect(others.length).toBeGreaterThan(0)
  const configs = others.flatMap(dir =>
    readdirSync(join(ROOT, dir))
      .filter(name => statSync(join(ROOT, dir, name)).isDirectory())
      .flatMap(name =>
        readdirSync(join(ROOT, dir, name))
          .filter(f => /^tsconfig.*\.json$/.test(f))
          .map(f => posix.join(dir, name, f).replace(/\/tsconfig\.json$/, "")),
      ),
  )
  expect(configs.length).toBeGreaterThan(0)
  expect(configs.filter(c => !projects.includes(c))).toEqual([])
})

// 型の確かめに掛からない TS のファイルを作らない。Claude Code のプラグインの mod は、Claude Code が実行のときに渡す型（"claude-code"）を読むので外す
const UNCHECKED = ["clients/claude-code/hooks/"]
test("git に入れた TS のファイルは、どれも根の tsconfig か package.json の typecheck の tsconfig が確かめる", () => {
  const root = JSON.parse(readFileSync(join(ROOT, "tsconfig.json"), "utf8")) as { include: string[]; exclude: string[] }
  const typecheck = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { scripts: { typecheck: string } })
    .scripts.typecheck
  const projects = [...typecheck.matchAll(/-p (\S+)/g)]
    .map(m => m[1]!.replace(/(^|\/)tsconfig[^/]*\.json$/, ""))
    .filter(p => p !== ".")
  const under = (file: string, dir: string) => file === dir || file.startsWith(`${dir}/`)
  const inRoot = (file: string) => root.include.some(d => under(file, d)) && !root.exclude.some(d => under(file, d))
  const files = Bun.spawnSync(["git", "ls-files", "*.ts", "*.tsx"], { cwd: ROOT })
    .stdout.toString()
    .split("\n")
    .filter(Boolean)
  expect(files.length).toBeGreaterThan(0)
  const unchecked = files.filter(
    f => !inRoot(f) && !projects.some(p => under(f, p)) && !UNCHECKED.some(d => f.startsWith(d)),
  )
  // 落ちたら: そのファイルのフォルダを根の tsconfig.json の include に足す（外すなら、自分の tsconfig を置いて typecheck に -p で足す）
  expect(unchecked).toEqual([])
})

// ビルドと常駐: 常駐が埋め込む engine.js が、今のソースから作ったものと同じか（ソースを変えたら bun run build:engine）。エンジンの入口の振る舞いは test/engine/
test("internal/engine/engine.js は web/src/engine/engine.ts から作り直したものと同じ", async () => {
  const out = join(mkdtempSync(join(tmpdir(), "engine-")), "engine.js")
  // package.json の build:engine と同じ組み方で、出す先だけ変える
  const scripts = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).scripts as Record<string, string>
  const args = scripts["build:engine"]!.split(" ")
  args[args.indexOf("--outfile") + 1] = out
  // bun test が入れる NODE_ENV=test を組み方に混ぜない（production で組む）
  const env = { ...process.env, NODE_ENV: "production" }
  const build = Bun.spawn(args, { cwd: ROOT, env, stdout: "ignore", stderr: "inherit" })
  expect(await build.exited).toBe(0)
  expect(readFileSync(join(ROOT, "internal/engine/engine.js"), "utf8")).toBe(readFileSync(out, "utf8"))
})

// ビルドと常駐: 字の幅の表が、配るフォントから作り直したものと同じか（フォントの版を変えたら bun scripts/fonts.ts widths）。画面が先に読む字の範囲が、範囲の分け方に合っているか
test("web/src/plugins/base/text/page-font-widths.ts は配るフォントから作り直したものと同じ", async () => {
  const out = join(mkdtempSync(join(tmpdir(), "fonts-")), "page-font-widths.ts")
  const run = Bun.spawn(["bun", "scripts/fonts.ts", "widths", out], { cwd: ROOT, stdout: "ignore", stderr: "inherit" })
  expect(await run.exited).toBe(0)
  expect(readFileSync(join(ROOT, "web/src/plugins/base/text/page-font-widths.ts"), "utf8")).toBe(
    readFileSync(out, "utf8"),
  )
})

test("配る @font-face のどれで描いても、字の幅は表と同じで、記号の幅が言語別の置き換えで変わらない", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fonts-"))
  const copy = Bun.spawn(["bun", "scripts/fonts.ts", "copy", dir], { cwd: ROOT, stdout: "ignore", stderr: "inherit" })
  expect(await copy.exited).toBe(0)
  const check = Bun.spawn(["bun", "scripts/fonts.ts", "check", dir], { cwd: ROOT, stdout: "ignore", stderr: "inherit" })
  expect(await check.exited).toBe(0)
}, 60_000)

test("先に読む字（first.json）は、配る字体ごとに、1 字ずつその字体の別の字の範囲に当たり、よく使う範囲（いちばん大きい番号と latin）を含む", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fonts-"))
  const run = Bun.spawn(["bun", "scripts/fonts.ts", "copy", dir], { cwd: ROOT, stdout: "ignore", stderr: "inherit" })
  expect(await run.exited).toBe(0)
  const css = readFileSync(join(dir, "page-fonts.css"), "utf8")
  const first = JSON.parse(readFileSync(join(dir, "first.json"), "utf8")) as Record<string, string>
  // first の字体は、ページの字の並べる字体を全部持つ
  expect(Object.keys(first).sort()).toEqual([...pageFonts("ja")].sort())
  for (const [family, text] of Object.entries(first)) {
    const slug = family.toLowerCase().replaceAll(" ", "-")
    const face = new RegExp(`${slug}-\\[?([0-9a-z]+)\\]?-400-normal \\*\\/[^}]*unicode-range:([^;]*);`, "g")
    const faces = [...css.matchAll(face)].map(m => ({
      name: m[1] ?? "",
      has: (p: number) =>
        (m[2] ?? "").split(",").some(part => {
          const [from, to] = part.trim().replace(/^U\+/i, "").split("-")
          const start = Number.parseInt(from ?? "", 16)
          return p >= start && p <= (to === undefined ? start : Number.parseInt(to, 16))
        }),
    }))
    expect(faces.length).toBeGreaterThan(0)
    const hit = [...text].map(c => {
      const p = c.codePointAt(0) ?? -1
      return faces.filter(f => f.has(p)).map(f => f.name)
    })
    expect(hit.every(names => names.length === 1)).toBe(true)
    const names = hit.map(n => n[0])
    expect(new Set(names).size).toBe(names.length)
    const top = Math.max(...faces.map(f => Number(f.name)).filter(n => Number.isInteger(n)))
    expect(names).toContain(`${top}`)
    expect(names).toContain("latin")
  }
})

// error の表（core/errors.ts）の番号を、どれも次の 3 つの一覧のどれか 1 つに書く。番号をどのファイルで使っても、書くまでここが落ちる。
// 見つけられない変更: 一覧に在る番号の条件を強めた変更と、一覧に在る番号を新しい所で使った変更
// 追加プラグインの定義が当たりうる、台帳アセンブルと追加プラグインの取り込みの error（「決めてから作る」）。足すとき・条件を強めるときはユーザーに聞き、消すときは一覧を直す
const ADDED_ERRORS = [
  "E001",
  "E004",
  "E005",
  "E008",
  "E010",
  "E011",
  "E012",
  "E014",
  "E016",
  "E017",
  "E018",
  "E020",
  "E021",
  "E022",
  "E024",
  "E026",
  "E028",
  "E029",
  "E030",
  "E031",
  "E032",
  "E033",
  "E034",
  "E036",
  "E038",
  "E039",
  "E040",
  "E042",
  "E044",
  "E045",
  "E046",
  "E048",
  "E049",
  "E050",
  "E051",
  "E052",
  "E053",
  "E054",
  "E055",
  "E056",
  "E057",
  "E058",
  "E060",
  "E062",
  "E063",
  "E064",
  "E065",
  "E066",
  "E067",
  "E068",
  "E069",
  "E070",
  "E071",
  "E072",
  "E073",
  "E074",
  "E075",
  "E076",
  "E077",
  "E078",
  "E079",
  "E080",
  "E081",
  "E082",
  "E083",
  "E084",
  "E090",
  "E091",
  "E092",
  "E093",
  "E094",
  "E095",
  "E096",
  "E097",
  "E098",
  "E099",
  "E127",
  "E129",
  "E130",
  "E132",
  "E133",
  "E134",
  "E135",
  "E138",
  "E139",
  "E141",
  "E142",
  "E143",
  "E144",
  "E145",
  "E146",
  "E147",
  "E148",
  "E149",
  "E150",
  "E151",
  "E152",
  "E154",
  "E155",
  "E156",
  "E157",
  "E158",
  "E159",
  "E160",
  "E161",
  "E162",
  "E163",
  "E164",
  "E166",
  "E167",
  "E168",
  "E171",
  "E203",
  "E204",
  "E205",
  "E206",
  "E207",
  "E208",
  "E209",
  "E210",
  "E211",
  "E212",
  "E213",
  "E301",
  "E302",
  "E303",
  "E304",
  "E305",
  "E306",
  "E307",
  "E308",
  "E309",
  "E310",
  "E311",
  "E312",
  "E313",
  "E314",
  "E315",
  "E316",
  "E317",
  "E318",
  "E319",
  "E320",
  "E321",
  "E322",
  "E323",
  "E324",
  "E325",
  "E326",
  "E327",
  "E328",
  "E329",
  "E330",
  "E332",
  "E333",
  "E334",
  "E336",
  "E337",
  "E339",
  "E341",
  "E342",
  "E343",
  "E344",
  "E345",
  "E346",
  "E468",
  "E470",
  "E425",
  "E433",
  "E434",
  "E435",
  "E436",
  "E437",
  "E438",
  "E439",
  "E452",
  "E453",
  "E454",
  "E455",
  "E456",
  "E457",
  "E458",
  "E462",
  "E463",
]

// 追加プラグインの定義では当たらない、台帳アセンブルの error（先にほかの error が止めるか、ビルトインプラグインの物かインスタンスに渡した値だけを見る）
const BUILTIN_ERRORS = [
  "E015",
  "E023",
  "E037",
  "E041",
  "E047",
  "E085",
  "E086",
  "E087",
  "E088",
  "E089",
  "E110",
  "E111",
  "E153",
  "E165",
  "E331",
  "E335",
]

// 台帳アセンブルでない error（実行中の操作・画面の組み立て・ホストとブラウザとのやり取り）
const RUNNING_ERRORS = [
  "E101",
  "E102",
  "E105",
  "E107",
  "E108",
  "E109",
  "E112",
  "E113",
  "E114",
  "E115",
  "E116",
  "E117",
  "E122",
  "E123",
  "E124",
  "E125",
  "E126",
  "E128",
  "E131",
  "E136",
  "E137",
  "E140",
  "E169",
  "E170",
  "E201",
  "E202",
  "E214",
  "E215",
  "E338",
  "E340",
  "E401",
  "E402",
  "E403",
  "E404",
  "E405",
  "E406",
  "E407",
  "E408",
  "E409",
  "E410",
  "E412",
  "E413",
  "E414",
  "E415",
  "E416",
  "E417",
  "E418",
  "E419",
  "E420",
  "E421",
  "E422",
  "E423",
  "E424",
  "E426",
  "E427",
  "E428",
  "E429",
  "E430",
  "E431",
  "E432",
  "E440",
  "E441",
  "E442",
  "E443",
  "E444",
  "E445",
  "E446",
  "E447",
  "E448",
  "E449",
  "E450",
  "E451",
  "E459",
  "E460",
  "E461",
  "E464",
  "E465",
  "E466",
  "E467",
  "E471",
  "E472",
]

test("error の番号は、追加プラグインに当たる物（足すときはユーザーに聞く）・追加プラグインに当たらない台帳アセンブルの物・実行中の物のどれか 1 つに書く", () => {
  const listed = [...ADDED_ERRORS, ...BUILTIN_ERRORS, ...RUNNING_ERRORS]
  expect(listed.filter((code, i) => listed.indexOf(code) !== i)).toEqual([])
  expect(listed.sort()).toEqual(Object.keys(ERRORS).sort())
})

// problem(...) のまま返す番号は、台帳アセンブルの物。fail で投げる番号は、台帳アセンブルの物も実行中の物もあるので、ここでは見分けられない
test("problem のまま返す error は、実行中の物の一覧に書かない", () => {
  const returned = sources.flatMap(({ rel, text }) =>
    [...text.matchAll(/(\w+\(\s*)?\bproblem\(\s*"(E\d{3})"/g)]
      .filter(m => !/^(?:matomezuError|problemText|causedText)\(/.test(m[1] ?? ""))
      .map(m => ({ rel, code: m[2] as string })),
  )
  expect(returned.length).toBeGreaterThan(0)
  expect(returned.filter(r => RUNNING_ERRORS.includes(r.code))).toEqual([])
})
