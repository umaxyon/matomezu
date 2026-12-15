// 常駐のエンジンのアクションの言語: 画面で先に行っていないアクション（AI が頼んだ物など）は、設定の言語の項目で決め、選んでいなければ常駐が渡す利用者の窓の言語（userLang）、それも無ければ英語

import { expect, test } from "bun:test"
import "../../web/src/engine/engine"
import { drawingPage, testBook } from "../lineup"
import { worldRows } from "../support"

const engine = globalThis as unknown as { matomezuPerform(input: string): string }

// AI がブック b1 に名前を付けずにページを足したときの、新しいページの名前
function addedTitle(more: Record<string, unknown>): string {
  const rows = worldRows([testBook("b1", "ブック", [drawingPage("p1")])], [])
  const out = JSON.parse(
    engine.matomezuPerform(
      JSON.stringify({
        actions: [
          {
            action: "@matomezu/base:page-add",
            args: { type: "@matomezu/drawing:drawing" },
            on: { book: "b1" },
            now: "2026-11-20T00:00:00.000Z",
          },
        ],
        settings: {},
        ...rows,
        actor: { kind: "ai", workroom: "room" },
        ...more,
      }),
    ),
  ) as { ok: boolean; result: { page: string }; pages: { id: string; row: { title: string } }[] }
  expect(out.ok).toBe(true)
  return out.pages.find(p => p.id === out.result.page)?.row.title ?? ""
}

test("言語を設定していなければ userLang の言語で、設定していればそちらが先で、どちらも無ければ英語", () => {
  expect(addedTitle({})).toBe("Untitled")
  expect(addedTitle({ userLang: "ja" })).toBe("（無題）")
  expect(addedTitle({ userLang: "ja", settings: { "@matomezu/base:lang": "matomezu:en" } })).toBe("Untitled")
  expect(addedTitle({ userLang: "not a language" })).toBe("Untitled")
})
