// マージ用ブランチ integration を、worktree を checkout せずに読み書きする所と、そのマージのコミットに書く宛先（trailer）。
// integration は main から生やし、頼み（merge-request.ts）ごとに、第 1 の親が integration・第 2 の親が頼んだブランチのマージのコミットを積む。
// integration の first-parent の並びが頼みの並びになり、テスター（tester.ts）は全部のテストが通った地点まで main を fast-forward する
import { spawnSync } from "node:child_process"
import { git, type Pushed, short } from "./git-main"

export const INTEGRATION = "integration"
export const INTEGRATION_REF = `refs/heads/${INTEGRATION}`

// 頼みの宛先。ticket は M-xxxx の形か、チケットの無い頼みの none。host は、ほかのホストのブランチを入れたときだけ。
// done はそのチケットの最後の頼み（テスターは done の頼みだけチケットをテスト中・完了へ移す）
export type Addressee = { ticket: string; workroom: string; host?: string; branch: string; done?: true }

export const NO_TICKET = "none"

// 指摘改善事例のファイル。main に入ったら、main_manager が判断の基準を直す（AGENT.md「指摘改善事例」）
export const CASES = ".claude/shiteki-kaizen.md"
// 用語集の md。プロジェクト用語集から書き出す物で（glossary-export.ts）、取り込みの頼みでは変えない
export const GLOSSARY = "conventions/glossary.md"
const TICKET = /^M-\d{4}$/

// 宛先を書けない理由。書けるなら undefined
export function addresseeRefusal(a: Partial<Addressee>): string | undefined {
  if (!a.ticket) return `--ticket が無い（M-xxxx の形。チケットの無い頼みは --ticket ${NO_TICKET}）`
  if (a.ticket !== NO_TICKET && !TICKET.test(a.ticket))
    return `--ticket ${a.ticket} は M-xxxx の形でも ${NO_TICKET} でもない`
  if (!a.workroom) return "ワークルームが分からない（--workroom で渡す）"
  if (/\s/.test(a.workroom) || (a.host !== undefined && /\s/.test(a.host)))
    return "ワークルームとホストに空白は使えない"
  if (!a.branch) return "ブランチが分からない"
  if (a.done && a.ticket === NO_TICKET) return `--done は --ticket ${NO_TICKET} と一緒に使えない`
  return undefined
}

const KEYS = [
  ["ticket", "Ticket"],
  ["workroom", "Workroom"],
  ["host", "Host"],
  ["branch", "Branch"],
] as const
// revert のコミットが、どのマージを戻したか
const REVERTS = "Reverts"

// 用語集の書き出しのコミットが、どの md を書き出したか
const EXPORTS = "Exports"

const DONE = "Done"

const trailers = (a: Addressee) => [
  ...KEYS.flatMap(([k, name]) => (a[k] === undefined ? [] : [`${name}: ${a[k]}`])),
  ...(a.done ? [`${DONE}: true`] : []),
]

// 頼みのマージのコミットのメッセージ
export const integrateMessage = (a: Addressee, sha: string) =>
  [`Integrate ${a.branch} (${short(sha)})`, "", ...trailers(a)].join("\n")

// 落としたマージを戻すコミットのメッセージ。戻したマージの宛先もそのまま書く
export const revertMessage = (merge: string, a: Addressee | undefined) =>
  [
    `Revert ${a ? `${a.branch} (${a.ticket})` : short(merge)}`,
    "",
    `${REVERTS}: ${merge}`,
    ...(a ? trailers(a) : []),
  ].join("\n")

// 用語集の書き出しのコミットのメッセージ
export const glossaryMessage = ["Export the project glossary", "", `${EXPORTS}: ${GLOSSARY}`].join("\n")

// メッセージの trailer（最後の段落の「名前: 値」の行）
function trailerOf(message: string): Map<string, string> {
  const last =
    message
      .trim()
      .split(/\n\s*\n/)
      .at(-1) ?? ""
  const out = new Map<string, string>()
  for (const line of last.split("\n")) {
    const m = /^([A-Za-z-]+): (.+)$/.exec(line.trim())
    if (m?.[1] && m[2]) out.set(m[1], m[2])
  }
  return out
}

// メッセージの宛先。ticket・workroom・branch のどれかが無ければ undefined
export function addresseeOf(message: string): Addressee | undefined {
  const t = trailerOf(message)
  const ticket = t.get("Ticket")
  const workroom = t.get("Workroom")
  const branch = t.get("Branch")
  if (!ticket || !workroom || !branch) return undefined
  const host = t.get("Host")
  return { ticket, workroom, branch, ...(host ? { host } : {}), ...(t.get(DONE) === "true" ? { done: true } : {}) }
}

export const revertedBy = (message: string) => trailerOf(message).get(REVERTS)

const gitRaw = (repo: string, args: string[], input?: string) =>
  spawnSync("git", args, { cwd: repo, encoding: "utf8", ...(input === undefined ? {} : { input }) })

export const refOf = (repo: string, ref: string): string | undefined => {
  const r = gitRaw(repo, ["rev-parse", "-q", "--verify", `${ref}^{commit}`])
  return r.status === 0 ? r.stdout.trim() : undefined
}

export const isAncestor = (repo: string, a: string, b: string) =>
  gitRaw(repo, ["merge-base", "--is-ancestor", a, b]).status === 0

export type Merged = { kind: "clean"; tree: string } | { kind: "conflict"; files: string[] }

// ours と theirs を worktree なしで合わせた木。base を渡せば、それを共通の祖先とする（revert に使う）
export function mergeTree(repo: string, ours: string, theirs: string, base?: string): Merged {
  const r = gitRaw(repo, [
    "merge-tree",
    "--write-tree",
    "--name-only",
    "--no-messages",
    ...(base ? [`--merge-base=${base}`] : []),
    ours,
    theirs,
  ])
  const [tree = "", ...files] = r.stdout.trim().split("\n")
  if (r.status === 0) return { kind: "clean", tree }
  if (r.status === 1) return { kind: "conflict", files: files.filter(Boolean) }
  throw new Error(`git merge-tree が失敗した: ${r.stderr.trim()}`)
}

export function commitTree(repo: string, tree: string, parents: string[], message: string): string {
  const r = gitRaw(repo, ["commit-tree", tree, ...parents.flatMap(p => ["-p", p]), "-F", "-"], message)
  if (r.status !== 0) throw new Error(`git commit-tree が失敗した: ${r.stderr.trim()}`)
  return r.stdout.trim()
}

// integration を from から to へ動かす。その間に動いていれば動かさず false
export const advance = (repo: string, to: string, from: string) =>
  gitRaw(repo, ["update-ref", INTEGRATION_REF, to, from]).status === 0

// integration が無ければ main から作る（初めの 1 回だけ）。作ったか
export function ensureIntegration(repo: string): boolean {
  if (refOf(repo, INTEGRATION_REF)) return false
  const main = git(repo, "rev-parse", "refs/heads/main")
  // 古い値に空を渡すと、無いときだけ作る
  return gitRaw(repo, ["update-ref", INTEGRATION_REF, main, ""]).status === 0
}

// integration の first-parent の 1 つ。addressee は頼みのマージの宛先、reverts は戻したマージ（revert のコミットのとき）、
// exported は用語集の書き出し
export type Entry = { sha: string; parents: string[]; addressee?: Addressee; reverts?: string; exported?: true }

// from（含まない）から to までの first-parent の並び（古い順）
export function entriesBetween(repo: string, from: string, to: string): Entry[] {
  const out = git(repo, "log", "--first-parent", "--reverse", "--format=%H%x1f%P%x1f%B%x1e", `${from}..${to}`)
  return out
    .split("\x1e")
    .map(s => s.trim())
    .filter(Boolean)
    .map(rec => {
      const [sha = "", parents = "", message = ""] = rec.split("\x1f")
      const addressee = addresseeOf(message)
      const reverts = revertedBy(message)
      return {
        sha,
        parents: parents.split(" ").filter(Boolean),
        ...(addressee ? { addressee } : {}),
        ...(reverts ? { reverts } : {}),
        ...(trailerOf(message).has(EXPORTS) ? { exported: true as const } : {}),
      }
    })
}

// integration の先頭 tip から、上に積まれた用語集の書き出しを除いた先頭（from は main）。テスターは書き出しだけではテストを流さず、
// 書き出しは次の頼みと一緒に main に入る
export const tipToTest = (repo: string, from: string, tip: string): string =>
  entriesBetween(repo, from, tip)
    .filter(e => !e.exported)
    .at(-1)?.sha ?? from

// 頼みのマージか（第 2 の親が頼んだブランチ）
export const isRequest = (e: Entry) => e.parents.length === 2 && e.addressee !== undefined && !e.reverts

// tip の上に、merge（first-parent の頼みのマージ）を戻すコミットを作る。戻せなければ衝突したファイル
export function revertOnto(
  repo: string,
  tip: string,
  merge: Entry,
): { kind: "made"; sha: string } | { kind: "conflict"; files: string[] } {
  const [mainline] = merge.parents
  if (!mainline) throw new Error(`${short(merge.sha)} に親が無い`)
  const m = mergeTree(repo, tip, mainline, merge.sha)
  if (m.kind === "conflict") return m
  return { kind: "made", sha: commitTree(repo, m.tree, [tip], revertMessage(merge.sha, merge.addressee)) }
}

// head がまだ取り込んでいない integration の revert のうち、branch（同じ名前のブランチ）の頼みを戻した物（古い順）。
// --sync が integration を取り込んだあとに git revert で戻し直す（取り込むと、自分の直しが黙って消えるため）。
// 戻されたマージを持つほかのブランチ（そのあと integration から切った物）は、名前が違うので戻し直さない
export const revertsToRestore = (repo: string, head: string, integration: string, branch: string): Entry[] =>
  entriesBetween(repo, head, integration).filter(e => e.reverts !== undefined && e.addressee?.branch === branch)

// integration を origin へ push する（force はしない）。失敗は次に merge-request.ts か revert か用語集の書き出しが push するときに追いつく
export function pushIntegration(repo: string): Pushed {
  const r = spawnSync("git", ["push", "-q", "origin", INTEGRATION_REF], { cwd: repo, encoding: "utf8" })
  if (r.status === 0) return { ok: true }
  return { ok: false, why: (r.stderr || r.stdout || `終了コード ${r.status}`).trim().split("\n")[0] ?? "" }
}
