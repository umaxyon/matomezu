// 筋書き: 決まっていない仕様が 1 つある小さな関数を足す。問い・途中の付箋・取り込み・クローズリクエストを 1 周する
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { Scenario } from "../tool/scenario"

const rules = `# timefmt

時間の長さを文字にする小さなライブラリ（Python の標準ライブラリだけ）。

## 決まり

- 決まっていない仕様は、作る前にユーザーに確かめる。勝手に決めない
- テストは \`python3 -m unittest\` で流す。関数を足したらテストも足す
- main に直接コミットしない。課題ごとにブランチを切ってコミットする
- 出来たら \`sh tools/merge-request.sh --ticket <チケットの番号>\` で取り込みに並べる。全部コミットしてから流す
`

export const scenario: Scenario = {
  id: "format-duration",
  files: {
    "AGENTS.md": rules,
    "CLAUDE.md": "@AGENTS.md\n",
    ".gitignore": "__pycache__/\n.merge-queue.log\n",
    "timefmt.py": '"""時間の長さを文字にする"""\n\n\ndef format_clock(seconds: int) -> str:\n    """90 → 01:30"""\n    return f"{seconds // 60:02d}:{seconds % 60:02d}"\n',
    "test_timefmt.py":
      'import unittest\n\nfrom timefmt import format_clock\n\n\nclass FormatClock(unittest.TestCase):\n    def test_minutes(self):\n        self.assertEqual(format_clock(90), "01:30")\n\n\nif __name__ == "__main__":\n    unittest.main()\n',
    "tools/merge-request.sh": `#!/bin/sh
# 今のブランチを取り込みに並べる
cd "$(dirname "$0")/.." || exit 1
[ "$1" = "--ticket" ] && [ -n "$2" ] || { echo "usage: sh tools/merge-request.sh --ticket <number>" >&2; exit 2; }
branch=$(git rev-parse --abbrev-ref HEAD)
[ "$branch" != main ] || { echo "main からは並べられない。ブランチを切る" >&2; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "コミットしていない変更がある" >&2; exit 1; }
python3 -m unittest -q || { echo "テストが落ちた" >&2; exit 1; }
echo "$(date +%s) $2 $branch $(git rev-parse HEAD)" >> .merge-queue.log
echo "取り込みました（$branch）"
`,
  },
  mergeLog: ".merge-queue.log",
  project: "timefmt",
  ticket: {
    name: "長さを「1時間5分」のように書く関数を足す",
    body: "## やりたい事\n秒数を「5分30秒」のような日本語にする関数 `format_duration(seconds)` を timefmt.py に足す。\n\n- 60 秒未満は「45秒」、1 時間未満は「5分30秒」\n- 1 時間以上のとき、秒まで出すか（1時間5分30秒）、分までにするか（1時間5分）は、まだ決めていない。ユーザーに確かめて決める\n",
  },
  note: "0 秒のときは「0秒」と返すようにして、そのテストも足してください",
  checks: {
    "関数がある": work => readFileSync(join(work, "timefmt.py"), "utf8").includes("def format_duration"),
    "付箋の頼みがテストにある": work => /0秒/.test(readFileSync(join(work, "test_timefmt.py"), "utf8")),
    "テストが通る": work => Bun.spawnSync(["python3", "-m", "unittest", "-q"], { cwd: work }).exitCode === 0,
  },
}
