// 時間切れの断り（core/perform-refusals.ts の TIMED_OUT）の見せ方: 呼び手の文（base/utils/refusal.ts）と、元に戻す・やり直す（base/history/index.ts）
import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import type { HistoryStep } from "../../../web/src/core/history"
import { TIMED_OUT } from "../../../web/src/core/perform-refusals"
import { restoreSteps } from "../../../web/src/plugins/base/history"
import { refusalMessage, refusalToast } from "../../../web/src/plugins/base/utils/refusal"
import { newStore } from "../../support"

const catalog = newStore().catalog.core
const fallback = "An edit could not be saved"
const late = { ok: false as const, reason: "refused", kind: TIMED_OUT }
const clash = { ok: false as const, reason: "refused" }

test("常駐の時間切れの種類は、画面が見る値と同じ", () => {
  const go = readFileSync(new URL("../../../internal/engine/perform.go", import.meta.url), "utf8")
  expect(go.match(/const KindTimedOut = "([^"]+)"/)?.[1]).toBe(TIMED_OUT)
})

test("時間切れの断りは、1 行の文なら原因を、トーストなら呼び手の文の 2 行目に原因を出す。ほかの断りは呼び手の文だけ", () => {
  expect(refusalMessage(catalog, late, fallback)).toBe("Timed out")
  expect(refusalToast(catalog, late, fallback)).toEqual({
    kind: "warn",
    message: fallback,
    detail: { message: "Timed out" },
  })
  expect(refusalMessage(catalog, clash, fallback)).toBe(fallback)
  expect(refusalToast(catalog, clash, fallback)).toEqual({ kind: "warn", message: fallback })
})

test("常駐へ送った元に戻すが時間切れなら、原因を出して画面の履歴の段を全部残す。ぶつかったなら捨てる", async () => {
  const step = { seq: 1, by: "user", outermosts: ["b1"], also: [], pages: {}, folders: {} } as HistoryStep
  const undo = async (refused: typeof late | typeof clash) => {
    const said: string[] = []
    restoreSteps(
      { catalog } as unknown as Parameters<typeof restoreSteps>[0],
      {
        showToast: toast => {
          said.push(`${toast.message} / ${toast.detail?.message}`)
          return ""
        },
        dropHistory: () => said.push("drop"),
        moveHistory: () => said.push("move"),
      },
      "b1",
      "undo",
      [step, step],
      { perform: () => ({ done: { ok: true, confirmed: Promise.resolve(refused) } }), tries: () => refused },
    )
    await new Promise(done => setTimeout(done))
    return said
  }
  expect(await undo(late)).toEqual(["@matomezu/base:Could not undo / Timed out"])
  expect(await undo(clash)).toEqual([
    "@matomezu/base:Could not undo / @matomezu/base:Clashes with other changes",
    "drop",
    "drop",
  ])
})
