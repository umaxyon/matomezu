// base のプラグインの id（utils の文言の組が頭に使う）。kit.ts も同じ文字を書き（見張りが kit.ts から読むため）、satisfies で食い違いを型で断る
export const BASE_ID = "@matomezu/base"

// 物かプラグインの id が、ビルトインプラグインの物か（ホストは、この頭の id の追加プラグインを読まない）
export const isBuiltinId = (id: string): boolean => id.startsWith("@matomezu/")
