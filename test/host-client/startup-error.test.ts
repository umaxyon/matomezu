// 追加プラグインを組めずに起動を止めた窓の、起動エラーの画面の原因の集め方と直す手: 出している物をホストに外させ、途中で断られたら残りに減らす
import { expect, test } from "bun:test"
import { matomezuError, problem } from "../../web/src/core/errors"
import type { ScreenPluginsDisabled } from "../../web/src/host-client/client"
import { pluginsNotAdded, pluginsNotAddedError } from "../../web/src/host-client/startup-error"
import type { StartupCause } from "../../web/src/store/options"

const causes = [
  { name: "ex1", reason: "a" },
  { name: "ex2", reason: "b" },
  { name: "ex3", reason: "c" },
]

// 答えを順に返し、頼まれた id を残す
function host(...answers: (ScreenPluginsDisabled | Error)[]) {
  const asked: (readonly string[])[] = []
  const disable = async (plugins: readonly StartupCause[]) => {
    asked.push(plugins.map(p => p.name))
    const next = answers.shift()
    if (!next) throw new Error("no answer")
    if (next instanceof Error) throw next
    return next
  }
  return { asked, disable }
}

test("全部無効にできたら fixed", async () => {
  const { asked, disable } = host({ state: "disabled" })
  const error = pluginsNotAddedError(causes, disable)
  expect(error.kind).toBe("plugins-not-added")
  expect(error.causes).toEqual(causes)
  expect(await error.fix(causes)).toEqual({ state: "fixed" })
  expect(asked).toEqual([["ex1", "ex2", "ex3"]])
})

test("途中で断られたら、断られた物から後ろを残りにする（画面は残りを出し、また押すと残りだけを頼む）", async () => {
  const { asked, disable } = host({ state: "refused", id: "ex2", reason: "locked" }, { state: "disabled" })
  const error = pluginsNotAddedError(causes, disable)
  expect(await error.fix(causes)).toEqual({ state: "refused", reason: "locked", causes: causes.slice(1) })
  expect(await error.fix(causes.slice(1))).toEqual({ state: "fixed" })
  expect(asked).toEqual([
    ["ex1", "ex2", "ex3"],
    ["ex2", "ex3"],
  ])
})

test("常駐につながらなければ unreachable で、原因はそのまま（また押すと全部を頼む）", async () => {
  const { asked, disable } = host({ state: "unreachable" }, { state: "disabled" })
  const error = pluginsNotAddedError(causes, disable)
  expect(await error.fix(causes)).toEqual({ state: "unreachable" })
  await error.fix(causes)
  expect(asked).toEqual([
    ["ex1", "ex2", "ex3"],
    ["ex1", "ex2", "ex3"],
  ])
})

test("常駐が断った（E405 などを投げた）ら、その error の文を理由に refused、原因はそのまま", async () => {
  const { disable } = host(new Error("E405 the server could not disable the plugins: 500"))
  const error = pluginsNotAddedError(causes, disable)
  expect(await error.fix(causes)).toEqual({
    state: "refused",
    reason: "E405 the server could not disable the plugins: 500",
    causes,
  })
})

test("組めなかった追加プラグインは、読み込めなかった物のあとに、use が E317 で断った物を details の順に並べる", () => {
  const e317 = matomezuError(problem("E317", { count: 2 }), [
    problem("E318", { plugin: "ex2", reason: "E204 plugin ex2: item ex2:a has no view" }),
    problem("E318", { plugin: "ex4", reason: "no view" }),
  ])
  const causes = pluginsNotAdded([{ id: "ex1", error: new Error("broken") }], () => {
    throw e317
  })
  expect(causes).toEqual([
    { name: "ex1", reason: "broken" },
    { name: "ex2", reason: "E204 plugin ex2: item ex2:a has no view" },
    { name: "ex4", reason: "no view" },
  ])
  expect(pluginsNotAdded([], () => {})).toEqual([])
})

test("use が E317 のほかを投げたら、そのまま投げる", () => {
  const other = new Error("other")
  expect(() =>
    pluginsNotAdded([], () => {
      throw other
    }),
  ).toThrow(other)
})
