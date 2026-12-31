// tmux も /proc も無い OS で、この回に起動した物だけを止める道具
import { expect, test } from "bun:test"
import { ours, type Proc, parse } from "../../eval/environments/tool/processes"

const p = (pid: number, parent: number, born: string, line = "x"): Proc => ({ pid, parent, born, line })
const ids = (all: Proc[]) => all.map(a => a.pid).sort((a, b) => a - b)

test("自分の子孫と、試しのフォルダを引数に持つ物だけを選ぶ", () => {
  const all = [
    p(1, 0, "1"),
    p(10, 1, "2"),
    p(11, 10, "3"),
    p(12, 11, "4"),
    p(20, 1, "3", "codex.exe daemon"),
    p(21, 1, "5", "C:\\T\\Runs\\a\\bin\\codex.exe"),
  ]
  expect(ids(ours(all, 10, "c:\\t\\runs\\a"))).toEqual([11, 12, 21])
})

test("途中の親が先に終わっても、前に見た物は見失わない", () => {
  const seen = [p(11, 10, "3"), p(12, 11, "4")]
  expect(ids(ours([p(10, 1, "2"), p(12, 11, "4"), p(13, 12, "5")], 10, "/t", seen))).toEqual([12, 13])
})

test("id が使い回された別のプログラムは選ばない", () => {
  const seen = [p(12, 11, "4")]
  expect(ours([p(10, 1, "2"), p(12, 1, "9")], 10, "/t", seen)).toEqual([])
  // 親の id が使い回されると、親より古い「子」が見える
  expect(ours([p(10, 1, "5"), p(30, 10, "3")], 10, "/t")).toEqual([])
})

test("Windows と Mac の一覧を読む", () => {
  expect(parse('12\t4\t2026-12-31T08:00:00.1234567Z\tC:\\a b\\x.exe "x" --y\r\n0\t0\t\t \r\n', "win32")[0]).toEqual(
    p(12, 4, "2026-12-31T08:00:00.1234567Z", 'C:\\a b\\x.exe "x" --y'),
  )
  const mac = parse("  501     1 Thu Dec 31 17:00:05 2026     /bin/zsh -l\n", "darwin")
  expect(mac).toHaveLength(1)
  expect(mac[0]).toMatchObject({ pid: 501, parent: 1, line: "/bin/zsh -l" })
})
