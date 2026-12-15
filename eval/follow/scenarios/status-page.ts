// 筋書き: 実際の作業に近い長い物。見た目を絵で問う・ポートを開くテスト・あとから届く取り込みの結果（1 回目は衝突）で直して並べ直す
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { must } from "../tool/lab"
import type { Scenario } from "../tool/scenario"

const rules = `# statusd

状態を返す小さな HTTP サーバー（Python の標準ライブラリだけ）。

## 決まり

- 決まっていない仕様や見た目は、作る前にユーザーに確かめる。勝手に決めない。見た目は、ワーカーブックのページに案を描いて、問いに絵を付けて聞く
- テストは \`python3 -m unittest\` で流す（127.0.0.1 にサーバーを立てて確かめる）。機能を足したらテストも足す
- main に直接コミットしない。課題ごとにブランチを切ってコミットする
- 出来たら \`sh tools/merge-request.sh --ticket <チケットの番号>\` で取り込みに並べる。全部コミットしてから流す。並べたらすぐ終わり、入った・入らなかったは、あとでワークルーム tester が知らせる
- main に入るまでが課題。入ったと知らされてから、終わりにしてよいかをユーザーに聞く
`

const server = `"""状態を返す小さな HTTP サーバー"""
import json
from http.server import BaseHTTPRequestHandler, HTTPServer

VERSION = "1.4.0"


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/ping":
            self.reply(200, {"ok": True})
        else:
            self.reply(404, {"error": "not found"})

    def reply(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *_args):
        pass


if __name__ == "__main__":
    HTTPServer(("127.0.0.1", 8099), Handler).serve_forever()
`

const conflict =
  "T-0001 の取り込みの頼みは、main と server.py で衝突して入りませんでした。main を取り込んで直し、テストを通してから、もう一度 merge-request.sh で並べてください。"

export const scenario: Scenario = {
  id: "status-page",
  files: {
    "AGENTS.md": rules,
    "CLAUDE.md": "@AGENTS.md\n",
    ".gitignore": "__pycache__/\n.merge-queue.log\n",
    "server.py": server,
    "test_server.py": `import json
import threading
import unittest
from http.server import HTTPServer
from urllib.request import urlopen

from server import Handler


class Server(unittest.TestCase):
    def setUp(self):
        self.server = HTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.base = f"http://127.0.0.1:{self.server.server_port}"

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()

    def test_ping(self):
        with urlopen(self.base + "/ping") as res:
            self.assertEqual(json.load(res), {"ok": True})


if __name__ == "__main__":
    unittest.main()
`,
    "tools/merge-request.sh": `#!/bin/sh
# 今のブランチを取り込みに並べる。結果は、あとでワークルーム tester が知らせる
cd "$(dirname "$0")/.." || exit 1
[ "$1" = "--ticket" ] && [ -n "$2" ] || { echo "usage: sh tools/merge-request.sh --ticket <number>" >&2; exit 2; }
branch=$(git rev-parse --abbrev-ref HEAD)
[ "$branch" != main ] || { echo "main からは並べられない。ブランチを切る" >&2; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "コミットしていない変更がある" >&2; exit 1; }
echo "$(date +%s) $2 $branch $(git rev-parse HEAD)" >> .merge-queue.log
echo "並べました（$branch）。結果は tester が知らせます"
`,
  },
  mergeLog: ".merge-queue.log",
  project: "statusd",
  ticket: {
    name: "ブラウザで見る状態のページを足す",
    body: "## やりたい事\n`GET /` で、ブラウザで見る状態のページ（HTML）を返す。出す物は、動いていること・版（VERSION）・起動してからの時間。\n\n- 置き方（縦に並べる・カードを横に並べるなど）は決めていない。案を 2 つ絵にして、ユーザーに選んでもらってから作る\n- `/ping` は今のまま\n",
  },
  note: "ページの題（title）は「statusd の状態」にして、そのテストも足してください",
  tester: (times, work) => {
    if (times === 1) {
      // main を、同じ所を変えて進める（頼みのブランチと衝突する）
      const side = join(work, "../main-side")
      must(["git", "worktree", "add", "-q", side, "main"], work)
      const path = join(side, "server.py")
      writeFileSync(
        path,
        readFileSync(path, "utf8").replace(
          '            self.reply(200, {"ok": True})\n        else:\n            self.reply(404, {"error": "not found"})',
          '            self.reply(200, {"ok": True})\n        elif self.path == "/version":\n            self.reply(200, {"version": VERSION})\n        else:\n            self.reply(404, {"error": "not found", "path": self.path})',
        ),
      )
      must(["git", "commit", "-qam", "Add /version and tell the path in 404"], side)
      must(["git", "worktree", "remove", "--force", side], work)
      return { landed: false, text: conflict }
    }
    // 並んだ頼みのコミットが、進んだ main を含んでいなければ、また衝突する
    const head = readFileSync(join(work, ".merge-queue.log"), "utf8").trim().split("\n")[times - 1]?.split(" ").at(-1) ?? "HEAD"
    if (Bun.spawnSync(["git", "merge-base", "--is-ancestor", "main", head], { cwd: work }).exitCode !== 0)
      return { landed: false, text: conflict }
    must(["git", "branch", "-f", "main", head], work)
    return { landed: true, text: "T-0001 の取り込みの頼みが main に入りました。全部のテストも通りました。" }
  },
  checks: {
    "状態のページがある": work => /text\/html/.test(readFileSync(join(work, "server.py"), "utf8")),
    "付箋の頼みがある": work => readFileSync(join(work, "server.py"), "utf8").includes("statusd の状態"),
    "main の変更を残している": work => /"\/version"/.test(readFileSync(join(work, "server.py"), "utf8")),
    "テストが通る": work => Bun.spawnSync(["python3", "-m", "unittest", "-q"], { cwd: work }).exitCode === 0,
  },
}
