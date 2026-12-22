// AI に見せるレコードのアノテーションの鳥レンジ表示対象: 機能台帳の定義の物（ページのタイプ・作例）には、エンジンが英語の名前を添える。引けない id とほかの種類は、そのまま
import { expect, test } from "bun:test"
import "../../web/src/engine/engine"

const engine = globalThis as unknown as { matomezuAiRecordAnnotations(items: string): string }

function contentForAi(content: unknown): unknown {
  const range = { regions: ["@matomezu/base:library-view"], x: 0, y: 0, w: 0.5, h: 0.5, content }
  const note = { id: "n1", annotation: "@matomezu/base:tell-ai", anchors: [range], props: {} }
  const item = { subject: "@matomezu/base:screen-record", id: "r1", record: {}, annotations: [note] }
  const [held] = JSON.parse(engine.matomezuAiRecordAnnotations(JSON.stringify([item])))
  return held.annotations[0].anchors[0].content
}

test.each([
  [{ kind: "page-type", id: "@matomezu/flowchart:flowchart" }, "Flowchart"],
  [{ kind: "example", id: "@matomezu/flowchart:branch" }, "Branch"],
])("%o に名前を添える", (content, name) => {
  expect(contentForAi(content)).toEqual({ ...content, name })
})

test.each([
  { kind: "page-type", id: "@ex/gone:type" },
  { kind: "example", id: "@ex/gone:example" },
  { kind: "folder", id: "f1" },
  "none",
])("%o はそのまま", content => {
  expect(contentForAi(content)).toEqual(content)
})
