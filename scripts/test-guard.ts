// Claude Code の PreToolUse フック（matcher Bash）。全部のテストを手で流すのと、メモリの枠を手で選んで流すのを断る（規約の「作業の進め方」の「テスト」）
//   .claude/settings.json の hooks から bun scripts/test-guard.ts で呼ばれ、標準入力のフックの入力（JSON）を読む
//   ヒアドキュメントの中身と引用（'…'・"…"）の中は見ない（書き込む文やコミットのメッセージに出る名前で断らないため）。
//   残りを && ; || | と改行で分けた部分ごとに見る。頭の環境変数（KEY=VAL）と、前に付く time・timeout <秒>・env は飛ばす
//   全部のテスト: 流す物を名指ししない（- で始まる引数だけの）bun test・bun run test・bun run test:go・bun run e2e・go test ./...・playwright test
//     （-run や -g で絞った物、ファイルやパッケージを名指しした物は通す）
//   枠を手で選ぶ: systemd-run に matomezu の枠（--slice=matomezu…）を渡す物
//   入力の JSON が読めないときは通す

type Verdict = string | undefined

const SKIPPED_HEADS = new Set(["time", "env", "nice"])

// 値を空白で分けて取るオプション（値を名指しに数えない）。-c（playwright の設定）は別の組のテストを選ぶので、名指しに数える
const VALUED = new Set([
  "--timeout",
  "-timeout",
  "-count",
  "-p",
  "-parallel",
  "--workers",
  "-j",
  "--retries",
  "--repeat-each",
  "--reporter",
  "--preload",
])

// 部分の語から、頭の環境変数と前に付く物を外す
function body(words: string[]): string[] {
  let i = 0
  for (;;) {
    const w = words[i]
    if (w === undefined) return []
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w) || SKIPPED_HEADS.has(w)) i++
    else if (w === "timeout") i += 2
    else return words.slice(i)
  }
}

// 名指しの無い（- で始まる物だけの）引数か。-run・-g・--grep のように絞る物は名指しに数える。リダイレクト（2>&1 など）は見ない
function namesNothing(args: string[]): boolean {
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? ""
    if (/^\d*[<>]/.test(a)) continue
    if (!a.startsWith("-")) return false
    if (/^(-run|--run|-g|--grep)(=|$)/.test(a)) return false
    if (VALUED.has(a)) i++
  }
  return true
}

const WHOLE =
  "全部のテストは手で流さない。直した物に関係するテストだけを、ファイルやテストの名前で絞って流す（規約の「作業の進め方」の「テスト」）。全部はテスターが流す"
const SLICE =
  "メモリの枠や上限を手で選んで流さない。枠は scripts のスクリプトが選ぶ（規約の「作業の進め方」の「テスト」）"

export function judgePart(words: string[]): Verdict {
  const w = body(words)
  const [a, b, c, ...rest] = w
  if (a === "systemd-run" && w.some(x => /^--slice=?matomezu/.test(x) || /^matomezu[-.].*slice$/.test(x))) return SLICE
  if (a === "bun" && b === "test" && namesNothing(w.slice(2))) return WHOLE
  if (a === "bun" && b === "run" && (c === "test" || c === "test:go" || c === "e2e") && namesNothing(rest)) return WHOLE
  if (a === "go" && b === "test" && w.includes("./...") && namesNothing(w.slice(2).filter(x => x !== "./...")))
    return WHOLE
  const pw = w.indexOf("playwright")
  if (
    pw >= 0 &&
    w[pw + 1] === "test" &&
    (a === "bunx" || a === "npx" || a === "playwright" || (a === "bun" && b === "x"))
  )
    if (namesNothing(w.slice(pw + 2))) return WHOLE
  return undefined
}

// ヒアドキュメントの中身（<<EOF・<<'EOF'・<<-"EOF" から、その語だけの行まで）と、引用の中を消す
export function withoutQuoted(command: string): string {
  const lines = command.split("\n")
  const kept: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ""
    kept.push(line)
    const m = /<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1/.exec(line)
    if (!m) continue
    const end = m[2]
    while (i + 1 < lines.length && (lines[i + 1] ?? "").trim() !== end) i++
    i++
  }
  return kept.join("\n").replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, "''")
}

export function judge(command: string): Verdict {
  for (const part of withoutQuoted(command).split(/&&|\|\||[;|\n]/)) {
    const v = judgePart(part.trim().split(/\s+/).filter(Boolean))
    if (v) return v
  }
  return undefined
}

export function hookOutput(input: string): string | undefined {
  let command: unknown
  try {
    command = JSON.parse(input)?.tool_input?.command
  } catch {
    return undefined
  }
  if (typeof command !== "string") return undefined
  const reason = judge(command)
  if (!reason) return undefined
  return JSON.stringify({
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason },
  })
}

if (import.meta.main) {
  const out = hookOutput(await Bun.stdin.text())
  if (out !== undefined) process.stdout.write(out)
}
