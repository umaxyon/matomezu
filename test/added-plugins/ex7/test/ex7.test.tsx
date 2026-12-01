// ex6 と ex7 で、定義オブジェクトの拡張ポイントを確かめる: ex6-spec が形の拡張ポイントに書き足したメソッド "ex6:weight" に ex7 の木箱が答え、
// ex6 のアクションが機能台帳から引いて使う。ex6 と ex7 を一緒に組むので、このテストだけは ex6 のコード（ex6/ui）を読む

import { expect, test } from "bun:test"
import { act } from "@testing-library/react"
import EX6_UI from "ex6/ui"
import { addPageIn, createBookIn, pagesOf } from "matomezu"
import { BUILTIN_CONTROL_CENTER, BUILTIN_UI, createMatomezu, openedIn } from "matomezu/testing"
import EX7_UI from "../ui"

test("ex6 のページの重さは、ex7 の木箱が ex6:weight で答えた重さを足し合わせる", () => {
  const instance = createMatomezu({
    plugins: BUILTIN_UI,
    added: [EX6_UI, EX7_UI],
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
  })
  // 最初のブックを窓に出す（ブックが無ければ、何も開かないステージのブックスクリーンを開く）
  if (!instance.actions.showBook(Object.keys(instance.state.getState().books)[0] ?? ""))
    instance.actions.openScreen("@matomezu/base:book-screen", {})
  act(() => {
    expect(createBookIn(instance, "s1", { title: "置き場" })).toBe(true)
  })
  const book = (openedIn(instance) as { book: string }).book
  act(() => {
    expect(addPageIn(instance, "s1", { type: "ex7:yard", title: "p1" })).toBe(true)
  })
  const page = pagesOf(instance.state.getState().books[book]!)[0]!.id
  act(() => {
    for (const [x, load] of [
      [40, 3],
      [200, 4],
    ] as const)
      expect(
        instance.actions.perform(
          "@matomezu/paper:item-place",
          { item: "ex7:crate", at: { x, y: 40 }, props: { load } },
          { page },
        ),
      ).toMatchObject({ ok: true })
  })
  expect(instance.actions.perform("ex6:page-weight", {}, { page })).toMatchObject({ ok: true, result: { weight: 7 } })
})
