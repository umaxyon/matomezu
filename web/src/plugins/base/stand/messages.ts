// スタンドの文言: 問いの吹き出し（Ask.tsx）と、縁にまとめたマークポインタ（GatheredPointers.tsx）
import { defineMessages } from "../../../core/i18n/messages"

export const ASK_MESSAGES = defineMessages({
  Yes: { en: "Yes", ja: "はい" },
  "Show the nearest of {n} hidden things": {
    en: "Show the nearest of {n} hidden things",
    ja: "隠れている {n} 件のうち、一番近い物を見せる",
  },
})
