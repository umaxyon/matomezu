// 常駐が送る追加プラグインの行の問題を、窓が落とさずに受け取る
import { expect, test } from "bun:test"
import { DataSchema } from "../../web/src/host-client/server-schemas"
import type { PluginProblems } from "../../web/src/store/host-state"

test("追加プラグインの行の問題は、どの項目も落とさずに受け取る", () => {
  const sent: Required<PluginProblems> = {
    dropped: [{ id: "a", folder: "/a", uninstall: "a" }],
    owners: { page: ["a"] },
    warned: ["a"],
    unmet: { a: [{ kind: "version", dependency: "b", range: "^1.0.0", version: "2.0.0" }] },
    failed: { a: "engine: stopped" },
    timedOut: { a: "assembly", b: "data" },
  }
  expect<unknown>(DataSchema.shape.pluginProblems.parse(sent)).toEqual(sent)
})
