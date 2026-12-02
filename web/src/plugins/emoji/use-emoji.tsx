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

// 利用者の設定の項目 id 1 つを読み（read で形を整える）、変えるフック。変えられるか（コントロールセンターが変えさせない項目でないか）を先に問い、変えられなければ書かない
function useOwnSetting<T>(
  id: typeof RECENT.id | typeof SKIN_TONE.id,
  read: (value: unknown) => T,
): { value: T; canChange: boolean; set: (value: unknown) => void } {
  const value = useUserSetting(id)
  const set = useCommand("@matomezu/base:settings-set")
  const allowed = useAllowed("@matomezu/base:settings-set", { settings: [id] }).ok
  const canChange = set.enabled && allowed
  return {
    value: read(value),
    canChange,
    set: value => {
      if (canChange) set.run({ [id]: value })
    },
  }
}

const recentOf = (value: unknown): readonly string[] =>
  Array.isArray(value) && value.every(v => typeof v === "string") ? value.slice(0, RECENT_MAX) : []

// 最近使った物（新しい順）と、字を足す関数（設定を変えられなければ足さない）
export function useRecent(): { recent: readonly string[]; add: (char: string) => void } {
  const { value: recent, set } = useOwnSetting(RECENT.id, recentOf)
  return { recent, add: char => set(recentWith(recent, char, RECENT_MAX)) }
}

const toneOf = (value: unknown): number =>
  Math.max(0, SKIN_TONE_VALUES.indexOf(value as (typeof SKIN_TONE_VALUES)[number]))

// 肌色の番号（0 は指定なし、1〜5）と、変えられるかと、変える関数（変えられなければ変えない）
export function useSkinTone(): { tone: number; canChange: boolean; set: (tone: number) => void } {
  const { value: tone, canChange, set } = useOwnSetting(SKIN_TONE.id, toneOf)
  return { tone, canChange, set: t => set(SKIN_TONE_VALUES[t] ?? "none") }
}
