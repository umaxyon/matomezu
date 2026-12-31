import { expect, test } from "bun:test"
import { settingsProblem } from "../../scripts/release/settings"
import { CHANGED_EXIT } from "../../scripts/settings-watch/files"

test("設定が変わらなければ、版を出せる", () => {
  expect(settingsProblem({ code: 0, out: "the settings stay the same" })).toBeUndefined()
})

test("設定が変わるときと、調べられないときは、別の訳と中身を出す", () => {
  const changed = settingsProblem({ code: CHANGED_EXIT, out: "added: ~/.npmrc" })
  expect(changed).toContain("設定が変わる（")
  expect(changed).toContain("added: ~/.npmrc")
  for (const code of [1, 2, 137, null])
    expect(settingsProblem({ code, out: "could not get npm@11" })).toContain("調べられなかった")
})
