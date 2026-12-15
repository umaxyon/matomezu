// 「タスクボード」の使い方のツアーの、プロジェクト設定のスポットが指すランドマーク。どれもツアー用のプロジェクトの設定の物だけで、
// 設定はスポットがその間だけ開く（準備と ref は settings-refs.tsx）
import { kit } from "../kit"

const LANDMARK = "@matomezu/base:landmark"

export const SETTINGS_GENERAL_LANDMARK = kit.defineEnumValue({
  id: "settings-general",
  enum: LANDMARK,
  title: "General tab of the project settings",
  aiDescription:
    "The project settings with the General tab chosen (the project's name, the prefixes, how tickets look, the export). Pointing at it opens the settings. It is there only during the usage tour that makes that project.",
  data: {},
})

export const SETTINGS_ROWS_LANDMARK = kit.defineEnumValue({
  id: "settings-plugin-rows",
  enum: LANDMARK,
  title: "Rows other plugins add to the project settings",
  aiDescription:
    "The rows other plugins add to the General tab of the project settings, such as the project glossary. Pointing at it opens the settings. It is there only during the usage tour that makes that project.",
  data: {},
})

export const SETTINGS_TAGS_LANDMARK = kit.defineEnumValue({
  id: "settings-tags",
  enum: LANDMARK,
  title: "Ticket tags tab of the project settings",
  aiDescription:
    "The project settings with the Ticket tags tab chosen. Pointing at it opens the settings. It is there only during the usage tour that makes that project.",
  data: {},
})

export const SETTINGS_LANES_LANDMARK = kit.defineEnumValue({
  id: "settings-lanes",
  enum: LANDMARK,
  title: "Lanes tab of the project settings",
  aiDescription:
    "The project settings with the Lanes tab chosen. Pointing at it opens the settings. It is there only during the usage tour that makes that project.",
  data: {},
})

export const SETTINGS_LANDMARKS = [
  SETTINGS_GENERAL_LANDMARK,
  SETTINGS_ROWS_LANDMARK,
  SETTINGS_TAGS_LANDMARK,
  SETTINGS_LANES_LANDMARK,
]
