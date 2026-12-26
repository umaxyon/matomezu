// 用語集の md: 分類ごとの表と使わない言葉。見出しの語は呼ぶ側が渡す
import { expect, test } from "bun:test"
import { glossaryMd } from "../../../web/src/plugins/project-glossary"

const TERMS = [
  { term: "書庫", meaning: "`a|b`\n の所", category: "画面" },
  { term: "紙", meaning: "用紙", category: "" },
  { term: "窓", meaning: "画面 1 枚", category: "画面" },
]
const BANNED = [
  { word: "甲", instead: "" },
  { word: "乙", instead: "フィールド" },
]

test("分類ごとの表と使わない言葉で、表を崩す字は逃がし、改行は詰める。見出しは渡した語", () => {
  const words = {
    head: "# 頭\n",
    noCategory: "None",
    term: "T",
    meaning: "M",
    banned: "Banned",
    withInstead: (word: string, instead: string) => `${word} (${instead})`,
    separator: ", ",
  }
  expect(glossaryMd({ terms: TERMS, banned: BANNED }, words)).toBe(
    [
      "# 頭\n",
      "## 画面\n\n| T | M |\n|---|---|\n| 書庫 | `a\\|b` の所 |\n| 窓 | 画面 1 枚 |\n",
      "## None\n\n| T | M |\n|---|---|\n| 紙 | 用紙 |\n",
      "## Banned\n\n甲, 乙 (フィールド)\n",
    ].join("\n"),
  )
})
