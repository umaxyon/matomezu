// 選んだ場面の下書きから求める値（保存する文・引き継ぐ文・Git が変わったこと）
import { expect, test } from "bun:test"
import { initial } from "../../../web/src/plugins/workflow/prompts"
import { sceneEdit } from "../../../web/src/plugins/workflow/scene-edit"
import { COMMON, empty, type Settings } from "../../../web/src/plugins/workflow/settings"

const shared = empty(COMMON)
const local: Settings = { ...empty("p"), git: "merge" }

test("編集を始めたあとに Git の選択が変わると、始めたときの Git の文のまま、保存できない物になる", () => {
  const edit = { scene: "deliver", draft: { git: "merge", text: "x" } } as const
  expect(sceneEdit(edit, local, shared).stale).toBe(false)
  const moved = sceneEdit(edit, { ...local, git: "pr" }, shared)
  expect(moved.stale).toBe(true)
  expect(moved.change.git).toBe("merge")
})

test("標準の文と同じ文を書くと、文を保存しない（標準に戻す）", () => {
  const text = initial(local, "receive")
  expect(sceneEdit({ scene: "receive", draft: { text } }, local, shared).change.text).toBeNull()
  expect(sceneEdit({ scene: "receive", draft: { text: `${text}!` } }, local, shared).change.text).toBe(`${text}!`)
})

test("モデルに専用の文が無ければ、そのプログラムの文を引き継いで見せる", () => {
  const settings: Settings = {
    ...local,
    prompts: [{ scene: "receive", target: { program: "Claude" }, text: "for Claude" }],
  }
  const now = sceneEdit({ scene: "receive", target: { program: "Claude", model: "m" }, draft: {} }, settings, shared)
  expect(now.editing).toBe(false)
  expect(now.text).toBe("for Claude")
  expect(now.change.text).toBeNull()
})
