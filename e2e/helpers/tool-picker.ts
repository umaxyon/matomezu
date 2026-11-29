// 道具のアイコン（右ボタンの長押しか Space で開く）を押す e2e の補助
import { expect, type Page } from "@playwright/test"

export const picker = (page: Page) => page.getByRole("toolbar", { name: "ツールの切り替え" })

// 道具のアイコンが広がり終わるのを待つ。広がり始める前のアイコンはポインタの所に重なって止まっているので、
// その間に押すと、押してから離すまでの間にアイコンが動き出し、離したのがアイコンの外になって押したことにならない
export const pickerSettled = (page: Page) =>
  expect
    .poll(() =>
      picker(page).evaluate(el => el.getAnimations({ subtree: true }).filter(a => a.playState === "running").length),
    )
    .toBe(0)

// 開いている道具のアイコンの name を、広がり終わってから押す
export async function pickTool(page: Page, name: string) {
  await pickerSettled(page)
  await picker(page).getByRole("button", { name }).click()
}
