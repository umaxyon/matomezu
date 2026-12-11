// ほかのホストへ運ぶ文の字数の上限: taskboard が AI に見せる数は、常駐の上限の写し
import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { OTHER_HOST_TEXT_MAX } from "../../../web/src/plugins/taskboard/ticket/actions"

const ROOT = join(import.meta.dir, "../../..")

test("OTHER_HOST_TEXT_MAX は、常駐と AI の側が共に使う MessageTextMax（internal/aiwire）と同じ", () => {
  const go = readFileSync(join(ROOT, "internal/aiwire/answers.go"), "utf8")
  expect(/MessageTextMax\s*=\s*(\d+)/.exec(go)?.[1]).toBe(String(OTHER_HOST_TEXT_MAX))
})
