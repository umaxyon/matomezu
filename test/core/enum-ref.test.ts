// 列挙の印（core/enum-ref.ts）: AI に見せる形に値の一覧が並ぶこと、印の所の道と列挙を辿ること、アクションの引数の無い値を perform がまとめて断ること
import { describe, expect, test } from "bun:test"
import { z } from "zod"
import { ENUM_REF, enumRefOf } from "../../web/src/core/enum-ref"
import { markedPaths } from "../../web/src/core/id-ref"
import { aiCatalog } from "../../web/src/engine/ai-catalog"
import { aiSchema } from "../../web/src/engine/ai-schema"
import { perform } from "../../web/src/engine/host-perform"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { LANDMARK } from "../../web/src/plugins/base/landmark/landmark"
import { autoInputOf } from "../../web/src/plugins/base/settings/user-settings"
import { EMOJI_SET, EMOJI_SET_NOTO } from "../../web/src/plugins/base/text/emoji-set"
import { enumRef } from "../../web/src/plugins/base/utils/enum-ref"
import { assemble } from "../../web/src/store/plugin"
import { worldRows } from "../support"

const ASSEMBLED = assemble(BUILTIN, [], BUILTIN_CONTROL_CENTER)
const CATALOG = ASSEMBLED.catalog.core

describe("markedPaths（列挙の印）", () => {
  test("印の所の道と列挙の id を返す（作り直した形・optional・並びも辿る）", () => {
    const schema = z.strictObject({
      one: enumRef("@x/y:a").describe("one"),
      many: z.array(enumRef("@x/y:b")).optional(),
      other: z.string(),
    })
    expect(markedPaths(schema, { one: "v", many: ["p", "q"], other: "o" }, enumRefOf)).toEqual([
      { path: ["one"], mark: "@x/y:a" },
      { path: ["many", 0], mark: "@x/y:b" },
      { path: ["many", 1], mark: "@x/y:b" },
    ])
  })

  test("union は、値に合いそうな枝の全部が同じ道に同じ列挙の印を付けているときだけ", () => {
    const same = z.union([
      z.strictObject({ kind: enumRef("@x/y:a"), n: z.number().optional() }),
      z.strictObject({ kind: enumRef("@x/y:a"), s: z.string().optional() }),
    ])
    expect(markedPaths(same, { kind: "v" }, enumRefOf)).toEqual([{ path: ["kind"], mark: "@x/y:a" }])
    const other = z.union([z.strictObject({ kind: enumRef("@x/y:a") }), z.strictObject({ kind: enumRef("@x/y:b") })])
    expect(markedPaths(other, { kind: "v" }, enumRefOf)).toEqual([])
    // 値のキーが片方の枝にしか無ければ、その枝だけで決まる
    const keyed = z.union([z.strictObject({ kind: enumRef("@x/y:a") }), z.strictObject({ name: z.string() })])
    expect(markedPaths(keyed, { kind: "v" }, enumRefOf)).toEqual([{ path: ["kind"], mark: "@x/y:a" }])
  })
})

describe("AI に見せる形", () => {
  test("印は外し、説明に機能台帳の値の id と aiDescription を並べる（説明があれば後ろに足す）", () => {
    const got = aiSchema(
      z.strictObject({ set: enumRef(EMOJI_SET.id).describe("the set"), bare: enumRef(EMOJI_SET.id) }),
      CATALOG,
    )
    expect(JSON.stringify(got)).not.toContain(ENUM_REF)
    const props = got.properties as Record<string, { description: string }>
    expect(props.set?.description).toStartWith("the set\nOne of the values of the enum @matomezu/base:emoji-set:\n")
    expect(props.set?.description).toContain(`${EMOJI_SET_NOTO.id}: ${EMOJI_SET_NOTO.aiDescription}`)
    expect(props.bare?.description).toStartWith("One of the values of the enum @matomezu/base:emoji-set:\n")
  })

  test("ツアーのランドマークと、絵文字セットの設定に、値が並ぶ", () => {
    const ai = aiCatalog(ASSEMBLED)
    const tour = ai.actions.find(a => a.id === "@matomezu/tour:tour-offer")
    expect(JSON.stringify(tour?.args)).toContain("@matomezu/control-center:mailbox-button: ")
    const emoji = ai.settings.find(s => s.id === "@matomezu/base:emoji-set")
    expect(JSON.stringify(emoji?.schema)).toContain(`${EMOJI_SET_NOTO.id}: `)
    expect(LANDMARK.id).toBe("@matomezu/base:landmark")
  })
})

describe("無い値を断る", () => {
  const settingsSet = (value: string) =>
    perform(ASSEMBLED, {
      actions: [
        {
          now: "2026-12-10T00:00:00.000Z",
          action: "@matomezu/base:settings-set",
          args: { values: { [EMOJI_SET.id]: value } },
        },
      ],
      settings: {},
      ...worldRows([]),
      actor: { kind: "user" as const },
    })

  test("アクションの引数の印の所に、機能台帳に無い値が来たら bad-args で断り、値の一覧を detail に書く", () => {
    const refused = settingsSet("@ex/nothing:here")
    expect(refused).toMatchObject({ ok: false, reason: "bad-args" })
    expect((refused as { detail: string }).detail).toContain("@ex/nothing:here is not a value of the enum")
    expect(settingsSet(EMOJI_SET_NOTO.id)).toMatchObject({ ok: true })
  })

  test("設定の画面は、印の付いた項目を、値の id のセレクトForm にする", () => {
    const def = CATALOG.userSettings.get(EMOJI_SET.id)
    if (!def) throw new Error("no emoji-set setting")
    expect(autoInputOf(CATALOG, def)).toEqual({ kind: "select", options: [EMOJI_SET_NOTO.id] })
  })
})
