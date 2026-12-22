// manual の文言の訳
import type { MessageKey } from "../../plugin-api"

export const ZH_CN_MANUAL = {
  "@matomezu/manual:Added plugin: {plugin}": "附加插件　{plugin}",
  "@matomezu/manual:Removing manuals": "卸载后，此插件的手册及其中的便签和标记将被删除。重新安装也无法恢复便签和标记。",
  "@matomezu/manual:Manuals": "手册",
  "@matomezu/manual:Read-only": "只读",
  "@matomezu/manual:Codex settings": "Codex 设置",
  "@matomezu/manual:matomezu intro slides": "matomezu 介绍幻灯片",
  "@matomezu/manual:matomezu intro image": "matomezu 介绍幻灯片图片",
  "@matomezu/manual:Read about Codex settings": "阅读 Codex 设置说明",
} as const satisfies Partial<Record<MessageKey, string>>
