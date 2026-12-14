// レーンとチケットタグの名前の上限は幅で数える（全角の字は 1.6、ほかは 1）。初期テンプレの名前は、どの言語で写しても上限に収まる（言語パックの訳が長いと、プロジェクトを作れない）
import { expect, test } from "bun:test"
import {
  clipName,
  LANE_NAME_MAX,
  LANES,
  nameWidth,
  TAG_NAME_MAX,
} from "../../../web/src/plugins/taskboard/project/project"
import { sayIn, templateOf } from "../../../web/src/plugins/taskboard/project/template"
import { CORE_CATALOG } from "../../support"

test("初期テンプレのレーンとタグの名前は、どの言語でも上限に収まる", () => {
  const langs = [...CORE_CATALOG.languages.keys()]
  expect(langs).toContain("de")
  for (const lang of langs) {
    let n = 0
    const template = templateOf(sayIn(CORE_CATALOG.messages, lang), () => `id${n++}`)
    for (const lane of template.lanes.filter(l => l.kind === "lane"))
      expect([lang, lane.name, nameWidth(lane.name) <= LANE_NAME_MAX]).toEqual([lang, lane.name, true])
    for (const tag of template.tags)
      expect([lang, tag.name, nameWidth(tag.name) <= TAG_NAME_MAX]).toEqual([lang, tag.name, true])
  }
})

test("名前の幅は、全角の字を 1.6、ほかの字を 1 と数える", () => {
  expect(nameWidth("Offen")).toBe(5)
  expect(nameWidth("未着手")).toBe(4.8)
  expect(nameWidth("진행 중")).toBe(5.8)
  expect(nameWidth("Ｔｏｄｏ")).toBe(6.4)
  // 日本語は 10 字、ドイツ語は 16 字まで
  expect(nameWidth("あいうえおかきくけこ")).toBe(LANE_NAME_MAX)
  expect(nameWidth("Zur Überprüfung!")).toBe(LANE_NAME_MAX)
  expect(clipName("あいうえおかきくけこさ", LANE_NAME_MAX)).toBe("あいうえおかきくけこ")
  expect(clipName("abcあいう", 6)).toBe("abcあ")
})

test("レーンの記録は、名前の幅が上限を超えると形に合わない", () => {
  const lane = { kind: "lane", id: "l", prompt: "", cardSize: "inherit" }
  const lanes = (name: string) => [
    { ...lane, name },
    { kind: "unsorted", shown: false },
  ]
  expect(LANES.safeParse(lanes("あいうえおかきくけこ")).success).toBe(true)
  expect(LANES.safeParse(lanes("あいうえおかきくけこさ")).success).toBe(false)
})
