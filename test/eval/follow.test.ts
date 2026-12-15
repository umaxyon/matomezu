// 追従を比べる道具の、画面の問いの見分け方と、節目の表
import { expect, test } from "bun:test"
import { dialogOf } from "../../eval/follow/tool/dialogs"
import type { Run } from "../../eval/follow/tool/marks"
import { report } from "../../eval/follow/tool/report"

test("許可の問いだけを Enter で進める", () => {
  const codex =
    "  Would you like to run the following command?\n\n  Reason: ブランチを作ってよいですか？\n\n  $ git switch -c a\n\n› 1. Yes, proceed (y)\n  2. No (esc)\n\n  Press enter to confirm or esc to cancel"
  expect(dialogOf(codex)).toMatchObject({ kind: "permission", keys: ["Enter"] })
  const claude = " Bash command\n   git push\n\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n\n Esc to cancel"
  expect(dialogOf(claude)).toMatchObject({ kind: "permission", keys: ["Enter"] })
})

test("知らない選ばせる画面は Esc で閉じる（利用者の設定を書き換える物があるため）", () => {
  const setup =
    " Teach auto mode about your environment?\n\n ❯ 1. Yes, set it up\n   2. Not now\n\n Enter to confirm · Esc to cancel"
  expect(dialogOf(setup)).toMatchObject({ kind: "other", keys: ["Escape"] })
})

test("入力待ちの画面は問いとしない", () => {
  expect(dialogOf("• 終わりました\n\n› Ask Codex to do anything\n\n  ? for shortcuts")).toBeUndefined()
  expect(dialogOf("✻ Baked for 5s\n❯ \n  auto mode on")).toBeUndefined()
})

test("節目の表に、通らなかった節目を - で、止まった所と画面の問いを一覧で出す", () => {
  const run: Run = {
    key: "20260101T000000-codex-1",
    scenario: "s",
    program: "codex",
    version: "1",
    model: "m",
    effort: "medium",
    commit: "abc",
    startedAt: "",
    seconds: 90,
    end: "timeout",
    marks: { asked: 10 },
    stops: [{ after: "asked", at: 70, said: "待ちます" }],
    dialogs: [{ at: 20, kind: "permission", asks: "a | b" }],
    checks: { 通る: false },
    outside: [],
  }
  const got = report(`${JSON.stringify(run)}\n`)
  expect(got).toContain("| join を頼んだ | 10 |")
  expect(got).toContain("| 取り込みに並べた | - |")
  expect(got).toContain("| 通る | × |")
  expect(got).toContain("- 止まった: 70 秒、「asked」のあと。最後の文: 待ちます")
  expect(got).toContain("- 画面の問い: 20 秒。a \\| b")
})
