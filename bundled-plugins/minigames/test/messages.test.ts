// Every text of the pack has a translation for each language matomezu has, with the same {name} places
import { expect, test } from "bun:test"
import { MINIGAMES_MESSAGES } from "../messages"

const LANGS = ["en", "ja", "de", "es", "fr", "it", "ko", "pt-BR", "vi", "zh-CN", "zh-TW"]
const places = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join()

test("only Japanese and Chinese texts have full-width brackets", () => {
  const wrong = Object.entries<Readonly<Record<string, string>>>(MINIGAMES_MESSAGES).flatMap(([key, texts]) =>
    LANGS.filter(lang => !/^(ja|zh)/.test(lang) && /[（）]/.test(texts[lang] ?? "")).map(lang => `${lang}: ${key}`),
  )
  expect(wrong).toEqual([])
})

test("every text is translated into every language", () => {
  const wrong = Object.entries<Readonly<Record<string, string>>>(MINIGAMES_MESSAGES).flatMap(([key, texts]) =>
    LANGS.filter(lang => !texts[lang] || places(texts[lang]) !== places(texts.en as string)).map(
      lang => `${lang}: ${key}`,
    ),
  )
  expect(wrong).toEqual([])
})
