import { expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { decide, type FileView, hookOutput, type OpenFile, READ_OUTPUT_LIMIT_BYTES } from "../../scripts/read-guard"

const LIMIT = READ_OUTPUT_LIMIT_BYTES
const enc = new TextEncoder()
// 1 行 100 バイト（改行を含む）の行を n 行
const lines = (n: number) => "x".repeat(99).concat("\n").repeat(n)
const LIMIT_LINES = Math.floor(LIMIT / 100)
const text = (s: string): FileView => ({ size: enc.encode(s).length, bytes: enc.encode(s) })
const binary = (size: number): FileView => {
  const bytes = new Uint8Array(size)
  bytes[10] = 1
  return { size, bytes }
}
// decide はパスを resolve で解く（Windows では /w が C:\w になる）ので、偽のファイルの名前も resolve でそろえる
const files: Record<string, FileView> = byResolved({
  "/w/big.ts": text("x".repeat(LIMIT + 1)),
  "/w/small.ts": text("x".repeat(LIMIT)),
  "/w/half.ts": text("x".repeat(LIMIT / 2 + 1)),
  "/w/big.md": text("x".repeat(LIMIT + 1)),
  "/w/sub/big.go": text("x".repeat(LIMIT + 1)),
  "/w/lines.ts": text(lines(LIMIT_LINES * 3)),
  "/w/oneline.js": text("y".repeat(LIMIT * 3)),
  "/w/bin": binary(LIMIT * 3),
  "/w/noext": text(lines(LIMIT_LINES * 2)),
})
function byResolved(named: Record<string, FileView>): Record<string, FileView> {
  return Object.fromEntries(Object.entries(named).map(([p, f]) => [resolve(p), f]))
}
const open: OpenFile = p => files[resolve(p)]

test.each([
  ["上限を超える cat", "cat big.ts", true],
  ["上限ちょうどまでは通す", "cat small.ts", false],
  ["cd の行き先から読む", "cd /w/sub && cat big.go", true],
  ["絶対パスで読む", "cat /w/big.ts", true],
  ["bat・less・nl も同じ", "less big.ts", true],
  ["cat -n は行番号の分を足す", `cat -n half.ts small.ts`, true],
  ["拡張子の無いファイルも数える", "cat noext", true],
  ["md は数えない", "cat big.md", false],
  ["sed -n の範囲は選んだ行を数える", `sed -n '1,${LIMIT_LINES + 1}p' lines.ts`, true],
  ["sed -n の範囲が上限以内なら通す", `sed -n '1,${LIMIT_LINES}p' lines.ts`, false],
  [
    "sed -n の範囲を ; で並べたら足す",
    `sed -n '1,${LIMIT_LINES}p;${LIMIT_LINES + 10},${LIMIT_LINES + 10}p' lines.ts`,
    true,
  ],
  ["sed -n の -e を並べたら足す", `sed -n -e '1,${LIMIT_LINES}p' -e '$p' lines.ts`, true],
  ["sed -n の N,$p は終わりまで", `sed -n '${LIMIT_LINES * 2},$p' lines.ts`, true],
  ["&& でつないだ読み出しは足す", `sed -n '1,${Math.ceil(LIMIT_LINES / 2)}p' lines.ts && cat half.ts`, true],
  ["head -n は選んだ行を数える", `head -n ${LIMIT_LINES + 1} lines.ts`, true],
  ["head の既定の 10 行は通す", "head lines.ts", false],
  ["改行の無いファイルの head は 1 行で全部", "head -5 oneline.js", true],
  ["tail -n +N は N 行目から終わりまで", "tail -n +2 lines.ts", true],
  ["tail -c は N バイト", `tail -c ${LIMIT} oneline.js`, false],
  ["2>&1 は書き込みに数えない", "cat big.ts 2>&1", true],
  ["パイプの先があれば通す", "cat big.ts | head -20", false],
  ["バイナリはパイプの先があっても断る", "cat bin | head -20", true],
  ["~/ は home から読む", "cat ~/bin | head -20", true],
  ["バイナリを sed で読むのも断る", "sed -n '1p' bin", true],
  ["バイナリの先頭を head -c で少し読むのは通す", "head -c 64 bin | xxd", false],
  ["書き込みは通す", "cat > big.ts <<'E'\ncat big.ts\nE", false],
  ["範囲だけでない sed の式は通す", "sed -n '/func/,/^}/p' lines.ts", false],
  ["awk は通す", "awk 'NR<1000' lines.ts", false],
  ["知らないオプションは通す", "tail -f lines.ts", false],
  ["行き先の分からない cd のあとは通す", "cd $X && cat big.ts", false],
  ["グロブは通す", "cat *.ts", false],
  ["無いファイルは通す", "cat none.ts", false],
  ["引用符が閉じていなければ通す", "cat 'big.ts", false],
])("%s", (_, command, denied) => {
  expect(decide(command, "/w", open, "/w") !== undefined).toBe(denied)
})

test("断る理由に、数えたバイト数を書き、上限の値は書かない", () => {
  const reason = decide("cat big.ts", "/w", open) ?? ""
  expect(reason).toContain("9KB")
  expect(reason).not.toContain("8KB")
  expect(decide("cat bin", "/w", open)).toContain("xxd -l")
})

test("Bash でない道具と、読めない入力は通す", () => {
  expect(
    hookOutput(JSON.stringify({ tool_name: "Read", tool_input: { command: "cat big.ts" }, cwd: "/w" }), open),
  ).toBe(undefined)
  expect(hookOutput("{", open)).toBe(undefined)
})

test("フックとして走らせると、大きな読み出しに deny と理由を返す", () => {
  const dir = mkdtempSync(join(tmpdir(), "read-guard-"))
  try {
    writeFileSync(join(dir, "big.ts"), lines(LIMIT_LINES * 2))
    const run = Bun.spawnSync(["bun", join(import.meta.dir, "../../scripts/read-guard.ts")], {
      stdin: Buffer.from(
        JSON.stringify({ tool_name: "Bash", tool_input: { command: "sed -n '1,500p' big.ts" }, cwd: dir }),
      ),
    })
    expect(run.exitCode).toBe(0)
    const out = JSON.parse(run.stdout.toString())
    expect(out.hookSpecificOutput.permissionDecision).toBe("deny")
    expect(out.hookSpecificOutput.permissionDecisionReason).toContain("grep -n")
  } finally {
    rmSync(dir, { recursive: true })
  }
})
