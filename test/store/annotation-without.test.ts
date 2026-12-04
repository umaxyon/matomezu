// タイプが使わせないアノテーションの種類（annotations.without）: 伝言とマークを外したタイプのページには付けられず、右クリックのコマンドも出さない

import { expect, test } from "bun:test"
import { pagesOf } from "../../web/src/core/book"
import { definePageType } from "../../web/src/core/def/page-type"
import { HOME_ID } from "../../web/src/core/folders"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { createBookIn } from "../../web/src/plugins/base"
import { isShown } from "../../web/src/store/commands"
import { createMatomezu } from "../../web/src/store/create"
import { definePlugin } from "../../web/src/store/plugin"
import { joinedWorkroom } from "../support"

const PLAIN = definePageType({
  id: "plain:note",
  version: 1,
  title: "@matomezu/drawing:Drawing",
  grouping: "none",
  paper: { allowed: ["@matomezu/base:a4"], default: "@matomezu/base:a4", orientation: "landscape" },
  items: { allowed: [] },
  actions: {},
  annotations: { without: ["@matomezu/base:note", "@matomezu/base:mark"] },
  theme: "@matomezu/base:standard",
  themeTypes: ["@matomezu/base:diagram"],
  presentation: "@matomezu/paper:paper", // 画面に出さないので、プレゼンテーションは表にあるものを借りる
  tokens: [],
})

// 伝言とマークを外したタイプのページを 1 枚持つブックを開き、AI の参加したワークルームを作った store と、そのページの id
function ready() {
  let n = 0
  const store = createMatomezu({
    plugins: BUILTIN,
    controlCenter: BUILTIN_CONTROL_CENTER,
    newId: () => `n${++n}`,
  })
  store.use([definePlugin({ id: "plain", pageTypes: [PLAIN] })])
  createBookIn(store, "s1", { into: HOME_ID, title: "メモ", page: { type: PLAIN.id } })
  const page = Object.values(store.state.getState().books).flatMap(pagesOf)[0]?.id ?? ""
  joinedWorkroom(store)
  return { store, page }
}

test("伝言とマークを外したタイプのページには、伝言もマークも付けられない", () => {
  const { store, page } = ready()
  const on = { page }
  expect(
    store.actions.perform(
      "@matomezu/base:note-add",
      { workroom: "w", anchors: ["x"], text: "x", removeOnRead: false },
      on,
    ),
  ).toEqual({
    ok: false,
    reason: "not-allowed",
  })
  expect(store.actions.perform("@matomezu/base:mark-add", { workroom: "w", anchors: ["x"] }, on)).toEqual({
    ok: false,
    reason: "not-allowed",
  })
})

test("伝言とマークを外したタイプのページでは、右クリックの「AIに伝える」を出さない", () => {
  const { store } = ready()
  expect(isShown(store, store.state.getState(), "s1", "@matomezu/base:tell-ai" as never)).toBe(false)
})
