// ライフラインの名前の箱に描く絵: 列挙 lifeline-icon。シーケンス図が宣言し、ほかのプラグインも値（自分の絵の名前）を足せる。
// 絵は値を足したプラグインが見た目の側で結ぶ（ui の enumValueIcons）。値か絵の無いライフラインは、名前だけで描く（データは消さない）
import { z } from "zod"
import { kit } from "./kit"

export const LIFELINE_ICON = kit.defineEnum({
  id: "lifeline-icon",
  title: "Lifeline icon",
  aiDescription:
    "The icons a lifeline of a sequence diagram can wear before its name: @matomezu/sequence:lifeline-add, @matomezu/sequence:lifeline-update and @matomezu/base:page-add take the id of one of them as icon.",
  value: z.strictObject({}),
})
export const LIFELINE_ICON_ID = LIFELINE_ICON.id

export const ICON_PERSON = kit.defineEnumValue({
  id: "lifeline-icon-person",
  enum: LIFELINE_ICON_ID,
  title: "Person",
  aiDescription: "A person (a user, a clerk).",
  data: {},
})
export const ICON_SCREEN = kit.defineEnumValue({
  id: "lifeline-icon-screen",
  enum: LIFELINE_ICON_ID,
  title: "Screen",
  aiDescription: "A screen: a browser or an app the person uses.",
  data: {},
})
export const ICON_SERVER = kit.defineEnumValue({
  id: "lifeline-icon-server",
  enum: LIFELINE_ICON_ID,
  title: "Server",
  aiDescription: "A server or a program that runs on one.",
  data: {},
})
export const ICON_DATABASE = kit.defineEnumValue({
  id: "lifeline-icon-database",
  enum: LIFELINE_ICON_ID,
  title: "Database",
  aiDescription: "A database or another store.",
  data: {},
})
export const ICON_CLOUD = kit.defineEnumValue({
  id: "lifeline-icon-cloud",
  enum: LIFELINE_ICON_ID,
  title: "Outside service",
  aiDescription: "A service run by someone else.",
  data: {},
})
export const LIFELINE_ICONS = [ICON_PERSON, ICON_SCREEN, ICON_SERVER, ICON_DATABASE, ICON_CLOUD]
