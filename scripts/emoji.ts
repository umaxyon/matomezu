// 絵文字のデータの表と、絵柄のセット「Noto」の画像を画面に配る。
//   bun scripts/emoji.ts copy <dir>  表 data.json と、Noto の画像（third_party/noto-emoji の svg と flags）を <dir>/noto に置く
//   bun scripts/emoji.ts table [<file>]  1 つの符号で絵文字になる字の表（無ければ web/src/plugins/base/text/emoji-singles.ts）を作り直す
// 表は emojibase-data（devDependencies）から作る。絵文字ごとに、文字・種類の番号・GitHub の流儀の名前・日本語と英語の名前と検索語・肌色の違い。
// 部品（肌色の字そのものなど。種類 2）と、種類の無い物（地域指標の 1 字など）と、Noto の画像の無い物は入れない（emojibase と Noto の版がずれても揃う）
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const DATA = "node_modules/emojibase-data"
const NOTO = "third_party/noto-emoji"
const COMPONENT = 2
const SINGLES = "web/src/plugins/base/text/emoji-singles.ts"

interface Compact {
  hexcode: string
  unicode: string
  label: string
  group?: number
  tags?: string[]
  skins?: Compact[]
}

const read = <T>(path: string): T => JSON.parse(readFileSync(join(DATA, path), "utf8")) as T

// 表の 1 行: [文字, 種類の番号, GitHub の名前, 日本語の名前, 日本語の検索語, 英語の名前, 英語の検索語, 肌色の違いの文字]
export type EmojiRow = [string, number, string[], string, string[], string, string[], string[]]

// Noto の画像があるか
const drawn = (text: string) => ["svg", "flags"].some(sub => existsSync(join(NOTO, sub, notoName(text))))

export function emojiRows(): EmojiRow[] {
  const ja = read<Compact[]>("ja/compact.json")
  const en = new Map(read<Compact[]>("en/compact.json").map(e => [e.hexcode, e]))
  const github = read<Record<string, string | string[]>>("en/shortcodes/github.json")
  return ja.flatMap((e): EmojiRow[] => {
    if (e.group === undefined || e.group === COMPONENT || !drawn(e.unicode)) return []
    const names = github[e.hexcode] ?? []
    const english = en.get(e.hexcode)
    return [
      [
        e.unicode,
        e.group,
        typeof names === "string" ? [names] : names,
        e.label,
        e.tags ?? [],
        english?.label ?? "",
        english?.tags ?? [],
        (e.skins ?? []).map(s => s.unicode).filter(drawn),
      ],
    ]
  })
}

// Noto の画像の名前: 符号を 16 進（4 桁以上の小文字）で _ でつなぐ。FE0F は入れない
export const notoName = (text: string) =>
  `emoji_u${[...text]
    .map(ch => ch.codePointAt(0) as number)
    .filter(cp => cp !== 0xfe0f)
    .map(cp => cp.toString(16).padStart(4, "0"))
    .join("_")}.svg`

function copy(dir: string) {
  const out = join(dir, "noto")
  mkdirSync(out, { recursive: true })
  const rows = emojiRows()
  writeFileSync(join(dir, "data.json"), JSON.stringify(rows))
  for (const sub of ["svg", "flags"]) {
    for (const f of readdirSync(join(NOTO, sub))) if (f.endsWith(".svg")) copyFileSync(join(NOTO, sub, f), join(out, f))
  }
}

// 符号の集まりを、続く符号の並び [最初の符号, 数] にして平たく並べる
function runsOf(cps: Iterable<number>): number[] {
  const runs: number[][] = []
  for (const cp of [...new Set(cps)].sort((a, b) => a - b)) {
    const last = runs.at(-1)
    if (last && (last[0] as number) + (last[1] as number) === cp) last[1] = (last[1] as number) + 1
    else runs.push([cp, 1])
  }
  return runs.flat()
}

// 絵文字の字の表（web/src/plugins/base/text/emoji-singles.ts）の中身。表の文字と肌色の違いから、
// 符号が 1 つの物（それだけで絵文字）と、2 つ以上の物の最初の符号（並びの頭になれる字）を分けて並べる
export function tableSource(): string {
  const texts = emojiRows().flatMap(r => [r[0], ...r[7]])
  const first = (t: string) => t.codePointAt(0) as number
  const singles = runsOf(texts.filter(t => [...t].length === 1).map(first))
  const bases = runsOf(texts.filter(t => [...t].length > 1).map(first))
  const version = JSON.parse(readFileSync(join(DATA, "package.json"), "utf8")).version
  return `// 作ったもの（bun scripts/emoji.ts table）。手で直さない。
// 絵文字の字（emojibase-data ${version} と third_party/noto-emoji の両方にある物）。どちらも続く符号の並び [最初の符号, 数] を並べる
// それだけで絵文字になる字
export const EMOJI_SINGLES: readonly number[] = [${singles.join(",")}]
// 2 つ以上の符号でできた絵文字の頭になる字
export const EMOJI_BASES: readonly number[] = [${bases.join(",")}]
`
}

if (import.meta.main) {
  const [cmd, dir] = process.argv.slice(2)
  if (cmd === "copy" && dir) copy(dir)
  else if (cmd === "table") writeFileSync(dir ?? SINGLES, tableSource())
  else {
    console.error("usage: bun scripts/emoji.ts copy <dir> | table [<file>]")
    process.exit(1)
  }
}
