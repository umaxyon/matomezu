// Texts of ex1. Keys can be anything (the kit adds the prefix); each has English (en) and a Japanese translation
import { defineMessages } from "matomezu"

export const EX1_MESSAGES = defineMessages({
  sayHello: { en: "Say hello", ja: "あいさつする" },
  helloName: { en: "Hello, {name}", ja: "こんにちは、{name}" },
  switchLanguage: { en: "Switch language", ja: "言語を切り替える" },
  switchToJapanese: { en: "Switch to Japanese", ja: "日本語に切り替える" },
  inspectItem: { en: "Inspect item", ja: "アイテムを調べる" },
  itemId: { en: "Item {id}", ja: "アイテム {id}" },
  pageSettings: { en: "Page settings by ex1", ja: "ex1 のページの設定" },
  close: { en: "Close", ja: "閉じる" },
  greetingName: { en: "Name to greet", ja: "あいさつで呼ぶ名前" },
  "Example buttons": { en: "Example buttons", ja: "試しのボタン" },
})

// Bring in French (translations of its own texts and of the built-in texts)
export const EX1_FRENCH = {
  lang: "fr",
  name: "Français",
  messages: {
    "ex1:sayHello": "Dire bonjour",
    "ex1:helloName": "Bonjour, {name}",
    "ex1:switchLanguage": "Changer de langue",
    "Add page": "Ajouter une page",
  },
} as const
