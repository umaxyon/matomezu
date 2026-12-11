// 知らせの結果の値: フックが常駐に返す値は、常駐の側の値（internal/aiwire の Wake…）の写し
import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { RESULTS } from "../../../clients/claude-code/hooks/wakes"

const ROOT = join(import.meta.dir, "../../..")

test("フックが返す知らせの結果は、どれも常駐の WakeAck の結果（internal/aiwire の Wake…）にある", () => {
  const go = readFileSync(join(ROOT, "internal/aiwire/answers.go"), "utf8")
  const wire = [...go.matchAll(/^\s*Wake[A-Z]\w*\s*=\s*"([^"]+)"/gm)].map(m => m[1])
  expect(wire.length).toBeGreaterThan(0)
  expect(RESULTS.filter(r => !wire.includes(r))).toEqual([])
})
