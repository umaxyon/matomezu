// ステージの下の行のブックの名前のボタンと、その上に上がるフッタメニュー
import { expect, type Locator, type Page } from "@playwright/test"
import { stillBox } from "./motion"

// ブックの名前のボタン trigger の、フッタメニュー
export const menuOf = (trigger: Locator) => trigger.locator("xpath=../following-sibling::div[1]")

// i 番目のステージの下の行のブックの名前のボタン
export const menuTrigger = (page: Page, i = 0) => page.locator('[data-book-name] button[aria-haspopup="menu"]').nth(i)

// i 番目のステージの下の行のブックの名前のボタンにマウスを乗せ、上がったフッタメニューの中のボタン name を返す。
// ボタンが止まってから乗せ、メニューが上がるまで乗せ直す（ステージが伸びるなどで、下の行がマウスの下から外れるとメニューが下がる）
export async function fromMenu(page: Page, name: string, i = 0) {
  const trigger = menuTrigger(page, i)
  const item = menuOf(trigger).getByRole("button", { name })
  await expect(async () => {
    await stillBox(trigger)
    await trigger.hover()
    await expect(item).toBeVisible({ timeout: 1000 })
  }).toPass()
  return item
}

// i 番目のステージのフッタメニューのボタン name を押す。重いときは、止まって見えたあとに下の行が動いてメニューが下がることがあるので、押せるまで乗せ直す
export const pickFromMenu = (page: Page, name: string, i = 0) => pickInFooterMenu(page, () => fromMenu(page, name, i))

// find（メニューを上げて、フッタメニューの中のボタンを返す）で出したボタンを、押せるまで出し直して押す。
// 重いと、押せて画面が変わったのに click が時間切れで投げることがある。押せたかは click が届いたかで見て、押せたあとは押し直さない
// （押し直すと、押して消えたボタン（「画面を分割」など）を待ち続けるか、切り替えのボタンを押し戻す）
export async function pickInFooterMenu(page: Page, find: () => Promise<Locator>) {
  await page.evaluate(() => {
    const w = window as { pickedInFooterMenu?: boolean; watchingFooterMenu?: boolean }
    w.pickedInFooterMenu = false
    if (w.watchingFooterMenu) return
    w.watchingFooterMenu = true
    document.addEventListener(
      "click",
      e => {
        if (e.target instanceof Element && e.target.closest("[data-book-name] + div button"))
          w.pickedInFooterMenu = true
      },
      true,
    )
  })
  const picked = () => page.evaluate(() => (window as { pickedInFooterMenu?: boolean }).pickedInFooterMenu === true)
  await expect(async () => {
    if (await picked()) return
    const item = await find()
    try {
      await item.click({ timeout: 2_000 })
    } catch (e) {
      if (!(await picked())) throw e
    }
  }).toPass()
}

// pickInFooterMenu の、フッタメニューのボタンを押せた印を消す（find の中で、目当てのボタンを出すために別のボタンを押したとき）
export const forgetPick = (page: Page) =>
  page.evaluate(() => {
    ;(window as { pickedInFooterMenu?: boolean }).pickedInFooterMenu = false
  })
