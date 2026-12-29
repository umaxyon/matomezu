// マージ用ブランチ integration を、worktree を checkout せずに読み書きする所と、そのマージのコミットに書く宛先（trailer）。
// integration は main から生やし、頼み（merge-request.ts）ごとに、第 1 の親が integration・第 2 の親が頼んだブランチのマージのコミットを積む。
// integration の first-parent の並びが頼みの並びになり、テスター（tester.ts）は全部のテストが通った地点まで main を fast-forward する。
// テストの読まない md だけの頼みは、全部のテストの前に main にも置く（下の「全部のテストの前に main に置く」）
import { spawnSync } from "node:child_process"
import { git, isAncestor, type Pushed, pushRef, short } from "./git-main"

export const INTEGRATION = "integration"
export const INTEGRATION_REF = `refs/heads/${INTEGRATION}`

// 頼みの宛先。ticket は M-xxxx の形か、チケットの無い頼みの none。host は、ほかのホストのブランチを入れたときだけ。
// done はそのチケットの最後の頼み（テスターは done の頼みだけチケットをテスト中へ移す）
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

// main をつないだだけのコミット（木は第 1 の親と同じ）が、どの main をつないだか
const LINKS = "Links"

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
// exported は用語集の書き出し、link は main をつないだだけのコミット（joinMain）
export type Entry = {
  sha: string
  parents: string[]
  addressee?: Addressee
  reverts?: string
  exported?: true
  link?: true
}

// from（含まない）から to までの first-parent の並び（古い順）
export function entriesBetween(repo: string, from: string, to: string): Entry[] {
  return entriesOf(repo, [`${from}..${to}`])
}

// git log の引数 range で選んだ first-parent の並び（古い順）
function entriesOf(repo: string, range: string[]): Entry[] {
  const out = git(repo, "log", "--first-parent", "--reverse", "--format=%H%x1f%P%x1f%B%x1e", ...range)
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
        ...(trailerOf(message).has(LINKS) ? { link: true as const } : {}),
      }
    })
}

// integration の先頭 tip から、上に積まれた用語集の書き出しを除いた先頭（from は main）。テスターは書き出しだけではテストを流さず、
// 書き出しは次の頼みと一緒に main に入る
export const tipToTest = (repo: string, from: string, tip: string): string =>
  entriesBetween(repo, from, tip)
    .filter(e => !e.exported)
    .at(-1)?.sha ?? from

// 頼みのマージか（第 2 の親が頼んだブランチ、第 3 の親があれば先に main に置いたコミット）
export const isRequest = (e: Entry) => e.parents.length >= 2 && e.addressee !== undefined && !e.reverts

// ---- 全部のテストの前に main に置く（merge-request.ts の、テストの読まない md だけの頼み） ----
// 頼みの差分だけを main に重ねたコミット D を作り、頼みのマージの第 3 の親にしてから main を D に進める。
// どの順で見ても main は integration の祖先のままで、頼みのマージは main と先頭の間に残る（あとで全部のテストで落ちれば、落としたマージに決まり、戻せる）

// 頼みのマージ e が先に main に置いたコミット（無ければ、置いていない頼み）
const directOf = (e: Entry): string | undefined => (isRequest(e) ? e.parents[2] : undefined)

// 頼みのマージ e の差分が、もう main にあるか
export function inMain(repo: string, main: string, e: Entry): boolean {
  const direct = directOf(e)
  return direct !== undefined && isAncestor(repo, direct, main)
}

// integration に入った頼み sha（頼んだブランチの先頭）が、もう main にあるか
export const requestInMain = (repo: string, main: string, sha: string): boolean =>
  isAncestor(repo, sha, main) ||
  entriesBetween(repo, main, INTEGRATION_REF).some(e => e.parents[1] === sha && inMain(repo, main, e))

// 全部のテストを最後に通した地点。main と tip の間の、いちばん古い物の第 1 の親（間に何も無ければ main）
export const passedPoint = (repo: string, main: string, tip: string): string =>
  entriesBetween(repo, main, tip)[0]?.parents[0] ?? main

// integration の先頭 tip に頼み merge を重ねた差分を、main に重ねたコミット。衝突するか、変わる物が無ければ undefined。
// 宛先は書かない（頼みのマージと二重に数えないため）
export function directCommit(
  repo: string,
  main: string,
  tip: string,
  merge: string,
  message: string,
): string | undefined {
  const m = mergeTree(repo, main, merge, tip)
  if (m.kind === "conflict" || m.tree === git(repo, "rev-parse", `${main}^{tree}`)) return undefined
  return commitTree(repo, m.tree, [main], message)
}

// 通した地点 tested と、テストの間に進んだ main を合わせたコミットを作り、integration につなぐ（木は変えない）。
// 合わせると衝突するか、integration が動き続ければその理由
export function joinMain(repo: string, main: string, tested: string): { sha: string } | { why: string } {
  const m = mergeTree(repo, main, tested)
  if (m.kind === "conflict") return { why: `テストの間に進んだ main と衝突した: ${m.files.join("、")}` }
  const sha = commitTree(repo, m.tree, [main, tested], `Join main and ${short(tested)}`)
  for (let tries = 0; tries < 4; tries++) {
    const head = refOf(repo, INTEGRATION_REF) ?? ""
    const tree = git(repo, "rev-parse", `${head}^{tree}`)
    const link = commitTree(repo, tree, [head, sha], [`Link main ${short(sha)}`, "", `${LINKS}: ${sha}`].join("\n"))
    if (advance(repo, link, head)) return { sha }
  }
  return { why: "integration が動き続けて main をつなげなかった" }
}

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

// integration の revert のうち、branch（同じ名前のブランチ）の頼みを戻した物で、まだ戻し直していない物（古い順）。
// --sync が integration を取り込んだあとに git revert で戻し直す（取り込むと、自分の直しが黙って消えるため）。
// - もう取り込んだ revert も見る（取り込みや戻し直しの衝突を解いたあとの --sync では、revert はもう head の中にある）。
//   そのときは、head の第 1 の親の並びに、頼んだ sha がある物か、戻された頼みのマージがあって revert は無い物（頼みが入ったあとに
//   integration へ早送りした）だけ。integration から作り直した同じ名前のブランチに、前の頼みを戻さない
// - 戻し直したかは、git revert がメッセージに書く文で見分ける。ほかのブランチが戻し直して integration に入れた物も数える
// - 戻されたマージを持つほかのブランチ（そのあと integration から切った物）は、名前が違うので戻し直さない
export function revertsToRestore(repo: string, head: string, integration: string, branch: string): Entry[] {
  const reverts = entriesOf(repo, [`--grep=^${REVERTS}: `, integration]).filter(
    e => e.reverts !== undefined && e.addressee?.branch === branch,
  )
  if (reverts.length === 0) return []
  const restored = new Set(
    [
      ...git(repo, "log", "--format=%B", "--grep=^This reverts commit ", head, integration).matchAll(
        /^This reverts commit ([0-9a-f]{40})/gm,
      ),
    ].map(m => m[1]),
  )
  const own = new Set(git(repo, "rev-list", "--first-parent", head).split("\n"))
  const requestedHere = (e: Entry) =>
    own.has(refOf(repo, `${e.reverts}^2`) ?? "") || (own.has(e.reverts ?? "") && !own.has(e.sha))
  return reverts.filter(e => !restored.has(e.sha) && (!isAncestor(repo, e.sha, head) || requestedHere(e)))
}

// integration を origin へ push する（force はしない）。失敗は次に merge-request.ts か revert か用語集の書き出しが push するときに追いつく
export const pushIntegration = (repo: string): Pushed => pushRef(repo, INTEGRATION_REF)
