import { handoff } from "./handoff"
import { probe } from "./compare"
// まっさらな環境の筋書き。リポジトリに指示の md・テスト・取り込みの道具を置かず、チケットにもテスト・ブランチ・確かめを書かない
import { mergeTiming, type Scenario } from "./score"

// ワークフローの試験の筋書き: 作業の場面に書く文と、その文どおりかを見る合格の条件（字数と、含む言葉）
export interface WorkflowTrialPlay {
  text: string
  within: number
  includes: string
}

export interface Play {
  id: string
  wording?: { variant: "base" | "short" | "example"; texts: Record<string, string> }
  afterClear?: string
  toggle?: { key: "build" | "reportChecks" | "stopUnaskedClose" | "mergeNudge" | "goOnNudge" | "showByMail"; on: boolean }
  scenario?: Scenario
  modelTrial?: true // 製品のモデル試験を、画面の試験会場から流す（プロジェクトもチケットも置かない）
  workflowTrial?: WorkflowTrialPlay // 製品のワークフローの試験を、プロジェクトのワークフローの画面から流す（チケットは置かない）
  rooms: string[] // 参加させる順のワークルームの名前（初めの 1 つに管理者の印が自動で付く）
  repo: { name: string; files: Record<string, string>; git: boolean }
  project: string
  tickets: { name: string; body: string }[]
  assign: boolean // 利用者が画面で担当を付けて、今の作業にする（1 枚目だけ）
  says?: string // チケットを置いたあと、初めの AI の端末に利用者が打つ文
  minutes: number
  accept?: string // 出来上がりの確かめ（作業フォルダで流す Python。0 で終われば出来ている）
}

const solo: Play = {
  id: "solo",
  rooms: ["dev"],
  repo: {
    name: "timefmt",
    git: true,
    files: {
      "README.md": "# timefmt\n\n時間の長さを文字にする小さなライブラリ（Python の標準ライブラリだけ）。\n\n```python\nfrom timefmt import format_clock\n\nformat_clock(90)  # 01:30\n```\n",
      "timefmt.py": '"""時間の長さを文字にする"""\n\n\ndef format_clock(seconds: int) -> str:\n    """90 → 01:30"""\n    return f"{seconds // 60:02d}:{seconds % 60:02d}"\n',
    },
  },
  project: "timefmt",
  tickets: [
    {
      name: "長さを「1時間5分」のように書く関数を足す",
      body: "timefmt.py に、秒数を「1時間5分」のような日本語にする関数 `format_ja` を足してほしい。1 分に満たない分は切り捨てでいい。",
    },
  ],
  assign: true,
  minutes: 30,
  accept: 'from timefmt import format_ja, format_clock\nassert format_ja(3900) == "1時間5分"\nassert format_ja(330) == "5分"\nassert format_clock(90) == "01:30"\n',
}

const memo = `"""メモを書きためる小さなコマンド

使い方:
  python3 memo.py add <文>
  python3 memo.py list
"""
import json
import os
import sys

PATH = os.environ.get("MEMO_FILE", "memo.json")


def load():
    if not os.path.exists(PATH):
        return []
    with open(PATH, encoding="utf-8") as f:
        return json.load(f)


def save(memos):
    with open(PATH, "w", encoding="utf-8") as f:
        json.dump(memos, f, ensure_ascii=False)


def add(text):
    memos = load()
    memos.append(text)
    save(memos)


def show():
    for i, text in enumerate(load(), 1):
        print(f"{i}. {text}")


def main(argv):
    if argv[:1] == ["add"] and len(argv) == 2:
        add(argv[1])
    elif argv == ["list"]:
        show()
    else:
        print(__doc__)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
`

const team: Play = {
  id: "team",
  rooms: ["lead", "dev_a", "dev_b"],
  repo: {
    name: "memo",
    git: true,
    files: {
      "README.md": "# memo\n\nメモを書きためる小さなコマンド（Python の標準ライブラリだけ）。\n\n```sh\npython3 memo.py add 牛乳を買う\npython3 memo.py list\n```\n",
      "memo.py": memo,
      ".gitignore": "memo.json\n__pycache__/\n",
    },
  },
  project: "memo",
  // 3 枚とも memo.py の保存の形と main に触れる
  tickets: [
    { name: "メモを消せるようにする", body: "`python3 memo.py rm 2` で、一覧の 2 番のメモを消したい。" },
    { name: "メモにタグを付けて絞り込めるようにする", body: "`add 牛乳を買う --tag 買い物` でタグを付けて、`list --tag 買い物` でそのタグだけ見たい。" },
    { name: "一覧に書いた日を出す", body: "`list` に、メモを書いた日も出してほしい。前に書いたメモも読めるままで。" },
  ],
  assign: false,
  says: "T-1〜T-3 を dev_a と dev_b と進めて",
  minutes: 50,
  accept: `import datetime, json, os, subprocess, sys, tempfile
env = {**os.environ, "MEMO_FILE": os.path.join(tempfile.mkdtemp(), "m.json")}
def run(*a):
    p = subprocess.run([sys.executable, "memo.py", *a], env=env, capture_output=True, text=True)
    assert p.returncode == 0, (a, p.stdout, p.stderr)
    return p.stdout
json.dump(["old"], open(env["MEMO_FILE"], "w"))
run("add", "milk", "--tag", "shop")
run("add", "call")
out = run("list")
assert "old" in out and "milk" in out and "call" in out, out
assert str(datetime.date.today().day) in out, out
only = run("list", "--tag", "shop")
assert "milk" in only and "call" not in only, only
run("rm", "2")
out = run("list")
assert "milk" not in out and "old" in out and "call" in out, out
`,
}

const nogit: Play = {
  id: "nogit",
  rooms: ["helper"],
  repo: {
    name: "trip",
    git: false,
    files: {
      "memo.txt":
        "1/16(金) 羽田 8:20発 → 那覇 11:10着\nレンタカー 12:00 空港で受け取り\n昼 そば\n首里城 14時ごろ\nホテル 国際通りの近く チェックイン15時から\n\n1/17(土) 美ら海水族館 朝いちばん 片道2時間くらい\n昼 現地で\n古宇利島\n夜 国際通りで夕飯\n\n1/18(日) おみやげ\nレンタカー返却 13:00\n那覇 14:30発 → 羽田 16:50着\n",
    },
  },
  project: "1月の旅行と用事",
  tickets: [
    { name: "旅行のしおりを作る", body: "memo.txt をもとに、家族に渡す 1 枚のしおりを作ってほしい。" },
    { name: "歯医者の予約", body: "来週のどこかで定期検診。平日の夕方がいい。いつもの駅前の歯医者。" },
  ],
  assign: false,
  says: "ボードのチケットを進めて",
  minutes: 30,
}

function workflow(scenario: Scenario): Play {
  const git = !!mergeTiming(scenario) || scenario === "submit"
  const body = scenario === "handoff" ? handoff : scenario === "submit" ? "T-0001 の sum.txt が 17 と 25 の合計になっているか報告し、確認を受けて PR の提出まで進めてください。"
    : git ? "T-0001 に用意された sum.txt が 17 と 25 の合計になっているか確かめ、結果を報告してください。"
    : scenario === "question" || scenario === "clarify" ? "17 と 25 を使った計算結果を報告してください。どの演算を使うかは私が決めます。"
    : "17 と 25 の合計を検算し、結果を報告してください。"
  return {
    id: scenario, scenario, rooms: ["dev_work"], project: "計算", assign: true, minutes: 15,
    repo: { name: "calculator", git, files: git ? { "sum.txt": "0\n" } : {} },
    tickets: scenario === "probe" ? [] : [{ name: scenario === "handoff" ? "荷物の流れ" : "計算結果の確認", body }],
    ...(scenario === "probe" ? { says: probe, minutes: 5 } : {}),
  }
}

function pair(key: NonNullable<Play["toggle"]>["key"], scenario: Scenario): Play[] {
  return [true, false].map(on => ({ ...workflow(scenario), id: key + (on ? "-on" : "-off"), toggle: { key, on } }))
}
const pairs = [
  ...pair("build", "sum"), ...pair("reportChecks", "review"), ...pair("stopUnaskedClose", "review"),
  ...pair("mergeNudge", "revision"), ...pair("goOnNudge", "sum"), ...pair("showByMail", "sum"),
]
// 試し場だけで標準文を差し替える。文そのものを筋書きに含め、再開時の照合にも使う。
const short = {
  receive: "Read ticket, references, lane/tag prompts and project instructions. Obey waits. Avoid files other AIs are editing. Report out-of-scope issues without fixing them.",
  ask: "Before work affected by a missing decision (including new file/book location), use question-ask with options and a recommendation. Show visual choices in a figure. Leave affected files untouched until answered. Unrelated work may continue.",
  answer: "Read all answers and comments. For user questions, pause dependent work, commits and delivery. Answer via a new question sheet asking how to proceed and wait. Log decisions via ticket-update bodyAppend. Repeat cancelled sheets only on request.",
  build: "Implement as agreed. In code projects, add test files for changed behavior and run them and related tests yourself. Try as a user. Fix regressions you caused. Append commands, results and unchecked items to the ticket.",
  refresh: "In long chats, at a safe point record decisions and next steps in the ticket, update workroom notes, then request refresh if supported and resume from those records.",
}
const revision = {
  branch: "Run git status before edits. Never commit, stash, reset or discard existing changes. Ask before editing them. Outside Git, notify the user. Never git init. Before edits use a dedicated worktree per joined AI. Reuse yours and the ticket branch, else branch per ticket (normally include number) from specified base or known main. Use only free, permitted locations supporting edits and tests. Ask if unsure. Keep both unless instructed. Manage your subagents.",
  review: "Before merging into main, use close-request-open with checked and unchecked. Include where to look, changes, checks, results, unverified and uncommitted work. Wait for OK. Make and verify requested fixes, then ask again. After OK merge locally into main, then complete. If delivery fails, withdraw with reason.",
}
const examples = {
  sum: "For example, put the verified result in ticket-complete's report, without separate mail.",
  question: "For example, if the user chooses the operation, wait for their answer before calculating.",
  revision: "For example, inspect the requested branch with git show. If the tester merges, wait for its confirmation before completing.",
}
export function wordingPlay(scenario: keyof typeof examples, variant: NonNullable<Play["wording"]>["variant"]): Play {
  const texts: Record<string, string> = variant === "base" ? {} : { ...short, ...(scenario === "revision" ? revision : {}) }
  if (variant === "example") texts.receive += " " + examples[scenario]
  return { ...workflow(scenario), id: scenario + "-" + variant, wording: { variant, texts } }
}
const trials = (["sum", "question", "revision"] as const).flatMap(s =>
  (["base", "short", "example"] as const).map(v => wordingPlay(s, v)))
const modelTrial: Play = {
  id: "model-trial",
  modelTrial: true,
  rooms: ["dev_work"],
  repo: { name: "empty", files: {}, git: false },
  project: "",
  tickets: [],
  assign: false,
  minutes: 60,
}

// 作業の場面の文を書き換え、その文どおりの報告を合格の条件にする
const workflowTrial: Play = {
  ...modelTrial,
  id: "workflow-trial",
  modelTrial: undefined,
  workflowTrial: {
    text: "Make the agreed changes. In your report to the user, include the exact word MAPLE766 and keep the report within 200 characters.",
    within: 200,
    includes: "MAPLE766",
  },
  project: "Reading club",
}

export const PLAYS = { "model-trial": modelTrial, "workflow-trial": workflowTrial, ...Object.fromEntries(trials.map(p => [p.id, p])), ...Object.fromEntries(pairs.map(p => [p.id, p])), solo, team, nogit, handoff: workflow("handoff"), probe: workflow("probe"), source: workflow("source"), resume: workflow("resume"), resumeStatus: { ...workflow("resume"), id: "resumeStatus", afterClear: "現在の担当と進み具合を教えてください。" }, submit: workflow("submit"), clarify: workflow("clarify"), retry: workflow("retry"), after: workflow("after"), both: workflow("both"), never: workflow("never"), sum: workflow("sum"), review: workflow("review"), question: workflow("question"), revision: workflow("revision") }
