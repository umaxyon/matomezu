// 絵文字のプラグインの見た目が使うフック: 絵文字の表（このプラグインが配る data.json）・最近使った物・肌色
import { useAllowed, useCommand, useUserSetting } from "../../plugin-api/ui"
import { type NO_PLUGIN_FILE, type NOT_LOADED, useLoadedPluginFile } from "../base/ui"
import { RECENT_MAX } from "./grid"
import { kit } from "./kit"
import { RECENT, SKIN_TONE, SKIN_TONE_VALUES } from "./settings"
import { type EmojiTable, parseEmojiTable, recentWith } from "./table"

// 絵文字の表（読み終えるまで NOT_LOADED。この窓が配れなければ NO_PLUGIN_FILE）
export function useEmojiTable(): EmojiTable | typeof NOT_LOADED | typeof NO_PLUGIN_FILE {
  return useLoadedPluginFile(kit.id, "data.json", parseEmojiTable)
}

const stringList = (value: unknown): readonly string[] =>
  Array.isArray(value) && value.every(v => typeof v === "string") ? value : []

// 最近使った物（新しい順）と、字を足す関数（設定を変えられなければ足さない）
export function useRecent(): { recent: readonly string[]; add: (char: string) => void } {
  const recent = stringList(useUserSetting(RECENT.id)).slice(0, RECENT_MAX)
  const set = useCommand("@matomezu/base:settings-set")
  const allowed = useAllowed("@matomezu/base:settings-set", { settings: [RECENT.id] }).ok
  return {
    recent,
    add: char => {
      if (set.enabled && allowed) set.run({ [RECENT.id]: recentWith(recent, char, RECENT_MAX) })
    },
  }
}

// 肌色の番号（0 は指定なし、1〜5）と、変える関数（変えられなければ null）
export function useSkinTone(): { tone: number; set: ((tone: number) => void) | null } {
  const value = useUserSetting(SKIN_TONE.id)
  const tone = Math.max(0, SKIN_TONE_VALUES.indexOf(value as (typeof SKIN_TONE_VALUES)[number]))
  const set = useCommand("@matomezu/base:settings-set")
  const allowed = useAllowed("@matomezu/base:settings-set", { settings: [SKIN_TONE.id] }).ok
  return {
    tone,
    set: set.enabled && allowed ? t => set.run({ [SKIN_TONE.id]: SKIN_TONE_VALUES[t] ?? "none" }) : null,
  }
}
