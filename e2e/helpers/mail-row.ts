// 郵便箱のスクリーンを、カレントスクリーン（ブックスクリーンなど）の下の段に出す e2e の補助。
// 画面から出す道は届いた郵便のしおりだけで、押すとその郵便を選んで見たことにするので、何も選ばずに出すには場所（URL）を替える
// （読み直さず、戻る・進むと同じに今の画面に当てはめる）
import { expect, type Page } from "@playwright/test"
import { aiPerform } from "./ai"
import { visibleMailboxPane } from "./mail"
import { urlPlace } from "./url"

const MAILBOX_SCREEN = "@matomezu/base:mailbox-screen"
const SPLIT_ROWS = "@matomezu/base:split-rows"

export async function openMailboxRow(page: Page) {
  await expect.poll(() => urlPlace(page)?.o.at(-1)).toBeTruthy()
  const place = urlPlace(page)
  const upper = place?.o.at(-1)
  if (!place || upper === undefined) throw new Error("no screen in the URL")
  // スクリーンの id は c と番号（core/address.ts が読む形）。開いている物と重ならない番号にする
  const lower = `c${Math.max(...place.s.map(x => Number(x.i.slice(1)))) + 1}`
  const next = {
    ...place,
    s: [...place.s.filter(x => x.d !== MAILBOX_SCREEN), { i: lower, d: MAILBOX_SCREEN }],
    o: [...place.o.filter(i => place.s.find(x => x.i === i)?.d !== MAILBOX_SCREEN), lower],
    a: SPLIT_ROWS,
    av: { screens: [upper, lower] },
  }
  await page.evaluate(
    search => {
      const state = window.history.state as { i?: number } | null
      window.history.pushState({ i: (state?.i ?? 0) + 1 }, "", search)
      window.dispatchEvent(new PopStateEvent("popstate"))
    },
    `/?sc=${encodeURIComponent(JSON.stringify(next))}`,
  )
  await expect(visibleMailboxPane(page)).toHaveCount(1)
}

// 利用者の操作で郵便箱のスクリーンを下の段に出す: 新しい郵便 title を届かせ、そのしおりを押す（その郵便を選んで見たことにする）。
// 開いたときに変わる物（コントロールセンターのコンテンツエリアなど）を見るテストが使う
export async function openMailboxByBookmark(page: Page, title = "しおりの郵便") {
  await aiPerform(page, { action: "@matomezu/base:mail-send", args: { from: "a", title } })
  await page.getByRole("button", { name: title, exact: true }).filter({ visible: true }).first().click()
  await expect(visibleMailboxPane(page)).toHaveCount(1)
}
