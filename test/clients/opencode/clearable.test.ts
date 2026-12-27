import { expect, test } from "bun:test"
import { CLEARABLE_KEEP, CLEARABLE_RESEND, clearableOf, onClearable } from "../../../clients/opencode/clearable"
import { noteClearable, type Processes, startWatch } from "../../../clients/opencode/matomezu"

// 画面の知らせが止まって CLEARABLE_KEEP を過ぎた会話は、クリアできる会話から外れる
test("a conversation stays clearable only while a screen keeps telling it", () => {
  const at = new Map<string, number>()
  onClearable(at, ["b", "a"], 0)
  onClearable(at, ["a"], CLEARABLE_KEEP)
  expect(clearableOf(at, CLEARABLE_KEEP)).toEqual(["a", "b"])
  expect(clearableOf(at, CLEARABLE_KEEP + 1)).toEqual(["a"])
})

// 集まりは変わったときすぐに、変わらなくても送り直す間隔ごとに、watch の標準入力へ送る
test("the watch gets the clearable conversations when they change and again after a while", () => {
  const lines: string[] = []
  const stdin = {
    on() {},
    write(line: string) {
      lines.push(line)
    },
  } as unknown as NodeJS.WritableStream
  const p: Processes = {
    run: async () => ({ out: "" }),
    spawn: () => ({ stdin, exitCode: null, signalCode: null, kill() {} }),
  }
  const stop = startWatch({ bin: "/x/clearable-matomezu" }, p)
  try {
    const now = 1_000 // 昔の時刻: ほかのテストに会話を残さない
    noteClearable(["a"], now)
    noteClearable(["a"], now + CLEARABLE_RESEND - 1)
    noteClearable(["a"], now + CLEARABLE_RESEND)
    noteClearable(["b"], now + CLEARABLE_RESEND + 1)
    expect(lines).toEqual(['{"clearable":["a"]}\n', '{"clearable":["a"]}\n', '{"clearable":["a","b"]}\n'])
  } finally {
    stop()
  }
})
