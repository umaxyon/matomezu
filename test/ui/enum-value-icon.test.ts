// 列挙の値のアイコンの、出す絵（ui/plugin.ts の enumValueIconAt）

import { expect, test } from "bun:test"
import { enumValueIconAt } from "../../web/src/ui/plugin"

test("開け閉めのある絵は open に合う方を、ほかはその絵を出す", () => {
  const folder = { closed: "closed picture", open: "open picture" }
  expect(enumValueIconAt(folder, true)).toBe("open picture")
  expect(enumValueIconAt(folder, false)).toBe("closed picture")
  expect(enumValueIconAt("picture", true)).toBe("picture")
  expect(enumValueIconAt(undefined, true)).toBeUndefined()
})
