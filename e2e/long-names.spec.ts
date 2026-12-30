// 長い名前と狭い所: 枠の幅を決めるのは固定の文言だけで、長い題名やワークルームの名前では広がらない。押す物の字は折り返さない
import { expect, type Locator, type Page, test } from "./fixtures"
import { aiPerform, fullIds, joinParticipant, userPerform } from "./helpers/ai"
import { openLibraryScreen } from "./helpers/library"
import { linesOf } from "./helpers/lines"
import { directTab, tellStand } from "./helpers/note"
import { onPaper } from "./helpers/paper"
import { addProject, boardEntered } from "./helpers/taskboard"
import { bookScreen, CONTROL_CENTER_URL, openFirstBook, placeUrl } from "./helpers/url"

const NOW = "2026-12-16T00:00:00.000Z"
const widthOf = async (l: Locator) => (await l.boundingBox())!.width

test("クエスチョンの左の並びは、問いの題名が長くても広がらない", async ({ page }) => {
  await page.goto(CONTROL_CENTER_URL)
  const ai = (await joinParticipant(page, "たずね", { now: NOW })).headers
  const questions = [{ title: "とても長い問いの題名".repeat(6), question: "どうしますか" }]
  const asked = await aiPerform(
    page,
    { action: "@matomezu/question:question-ask", args: { title: "相談", questions } },
    ai,
  )
  expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true })
  const { book, pages } = (await fullIds(page, asked.result)) as { book: string; pages: string[] }
  await page.goto(placeUrl([bookScreen([{ book, page: pages[0]! }])]))
  const outline = page.getByRole("navigation", { name: "問い" })
  await expect(outline).toBeVisible()
  expect(await widthOf(outline)).toBeLessThan(200)
  expect(await linesOf(outline.getByRole("button", { name: /確かめる/ }))).toBe(1)
})

test("伝言のスタンドは、送り先の名前が長くても広がらない", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await joinParticipant(page, "とても長い名前のワークルームの名前です", { now: NOW })
  await joinParticipant(page, "Averylongworkroomnam", { now: NOW })
  await addProject(page)
  const board = page.locator("[data-board]").first()
  await boardEntered(board)
  await board.getByRole("button", { name: "チケット追加" }).click()
  const stand = tellStand(page)
  await directTab(page)
  await expect(stand.getByRole("group", { name: "送り先", exact: true })).toBeVisible()
  expect(await widthOf(stand)).toBeLessThanOrEqual(300)
})

test("基本設定の上のタブは 1 行で、左の並びの幅の上限に掛からない", async ({ page }) => {
  await openFirstBook(page)
  const empty = await onPaper(page, 900, 600)
  await page.mouse.click(empty.x, empty.y, { button: "right" })
  await page.getByRole("menu").getByRole("menuitem", { name: "基本設定…" }).click()
  const tabs = page.getByRole("dialog", { name: "基本設定" }).getByRole("tablist")
  expect(await widthOf(tabs)).toBeGreaterThan(300)
  for (const tab of await tabs.getByRole("tab").all()) expect(await linesOf(tab)).toBe(1)
})

// 設定画面の測り: ダイアログの中身の枠・左の並び・右の中身の幅
const settingsWidths = async (page: Page) => {
  await page.goto(CONTROL_CENTER_URL)
  await page.getByRole("button", { name: "全体設定" }).click()
  const dialog = page.getByRole("dialog", { name: "設定" })
  const tabs = dialog.getByRole("tablist")
  await expect(tabs).toBeVisible()
  const read = async () => ({
    dialog: await widthOf(dialog.locator("[data-dialog-body]")),
    tabs: await widthOf(tabs),
    panel: await widthOf(dialog.getByRole("tabpanel")),
  })
  return { tabs, read }
}

test("設定画面は、左の並びが広がった分だけダイアログも広がり、どちらも上限で止まる", async ({ page }) => {
  const { tabs, read } = await settingsWidths(page)
  const rename = (name: string) =>
    tabs
      .getByRole("tab")
      .nth(1)
      .evaluate((el, text) => {
        el.textContent = text
        el.setAttribute("data-title", text)
      }, name)
  const before = await read()
  expect(before.dialog - before.tabs).toBeCloseTo(720 - 160, 0)
  await rename("Cuadernos de las salas de trabajo")
  const wider = await read()
  expect(wider.tabs).toBeGreaterThan(before.tabs)
  expect(wider.dialog - wider.tabs).toBeCloseTo(720 - 160, 0)
  expect(wider.panel).toBeCloseTo(before.panel, 0)
  // 一番長い名前を選んでも（太字になる）、幅は動かない
  await tabs.getByRole("tab").nth(1).click()
  await expect(tabs.getByRole("tab").nth(1)).toHaveAttribute("aria-selected", "true")
  expect((await read()).tabs).toBeCloseTo(wider.tabs, 0)
  // どのタブを選んでも（中身が長くてスクロールバーが出ても）、幅は動かない
  for (const tab of await tabs.getByRole("tab").all()) {
    await tab.click()
    await expect(tab).toHaveAttribute("aria-selected", "true")
    expect((await read()).dialog).toBeCloseTo(wider.dialog, 0)
  }
  await rename("とても長い名前".repeat(20))
  const longest = await read()
  expect(longest.tabs).toBe(260)
  expect(longest.dialog).toBe(820)
  // 窓が狭ければ、ダイアログは窓に収まる
  await page.setViewportSize({ width: 760, height: 700 })
  expect((await read()).dialog).toBe(728)
})

test("確かめるモーダルは、ボタンの行に合わせて枠が広がり、窓に入らないときだけボタンを次の行へ回す", async ({
  page,
}) => {
  await page.goto("/")
  const folder = async () => {
    const made = await aiPerform(page, {
      action: "@matomezu/base:folder-create",
      args: { title: "古い案", into: "library-home" },
    })
    expect(made).toMatchObject({ ok: true })
    return made.result.folder as string
  }
  // 捨てたフォルダと同じ名前のフォルダを作り、戻すときに確かめるモーダルを出す
  const entry = await folder()
  expect(await aiPerform(page, { action: "@matomezu/base:entry-trash", args: { entry } })).toMatchObject({ ok: true })
  await folder()
  await openLibraryScreen(page)
  await page.getByRole("navigation", { name: "フォルダ" }).getByRole("button", { name: "ゴミ箱", exact: true }).click()
  const row = page.getByRole("list", { name: "ゴミ箱" }).getByRole("listitem").filter({ hasText: "古い案" })
  await row.getByRole("button").first().click()
  await row.getByRole("button", { name: "戻す" }).click()
  const modal = page.getByRole("alertdialog", { name: "同じ名前があります" })
  const buttons = modal.getByRole("button")
  await expect(buttons).toHaveCount(3)
  const rename = async (name: string) => {
    for (const b of await buttons.all())
      await b.evaluate((el, text) => {
        el.textContent = text
      }, name)
  }
  // ボタンの縦の真ん中の位置の数（並んだ段の数）
  const rows = () =>
    buttons.evaluateAll(
      els =>
        new Set(
          els.map(el => {
            const r = el.getBoundingClientRect()
            return Math.round(r.top + r.height / 2)
          }),
        ).size,
    )
  await rename("はい")
  const least = await widthOf(modal)
  expect(await rows()).toBe(1)
  await rename("番号を付けて元に戻す")
  expect(await widthOf(modal)).toBeGreaterThan(least)
  expect(await rows()).toBe(1)
  await page.setViewportSize({ width: 400, height: 700 })
  expect(await rows()).toBeGreaterThan(1)
  expect(await widthOf(modal)).toBeLessThanOrEqual(400)
})

// 使える言語（設定の値と、html の lang）
const LANGS = [
  ["matomezu:en", "en"],
  ["@matomezu/language-de:de", "de"],
  ["@matomezu/language-es:es", "es"],
  ["@matomezu/language-fr:fr", "fr"],
  ["@matomezu/language-it:it", "it"],
  ["@matomezu/language-ko:ko", "ko"],
  ["@matomezu/language-pt-br:pt-br", "pt-BR"],
  ["@matomezu/language-zh-cn:zh-cn", "zh-CN"],
  ["@matomezu/language-zh-tw:zh-tw", "zh-TW"],
  ["matomezu:ja", "ja"],
  ["@matomezu/language-vi:vi", "vi"],
] as const

test("コントロールセンターの題は、どの言語でも字を小さくして 1 行で収まり、右のボタンが枠の中に見える", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const title = page.getByRole("heading", { level: 1 })
  const panel = page.locator("section", { has: title }).last()
  const help = panel.locator("h1 + span").getByRole("button").last()
  const text = title.locator("span").last()
  const fontSize = () => text.evaluate(el => Number.parseFloat(getComputedStyle(el).fontSize))
  const rightOf = async (l: Locator) => {
    const box = (await l.boundingBox())!
    return box.x + box.width
  }
  const sizes = new Map<string, number>()
  for (const [value, lang] of LANGS) {
    const set = await userPerform(page, "@matomezu/base:settings-set", { values: { "@matomezu/base:lang": value } })
    expect(set, lang).toMatchObject({ ok: true })
    await expect(page.locator("html")).toHaveAttribute("lang", lang)
    await page.evaluate(() => document.fonts.ready)
    await expect.poll(() => rightOf(help), lang).toBeLessThan(await rightOf(panel))
    await expect.poll(() => text.evaluate(el => el.scrollWidth - el.clientWidth), lang).toBeLessThanOrEqual(0)
    expect(await linesOf(text), lang).toBe(1)
    sizes.set(lang, await fontSize())
  }
  expect(sizes.get("ja")).toBe(14)
  expect(sizes.get("vi")).toBeLessThan(14)

  // 長い言語（最後の vi）のまま開き直しても、初めから収まる
  await page.reload()
  await expect(page.locator("html")).toHaveAttribute("lang", "vi")
  await expect.poll(fontSize).toBe(sizes.get("vi"))
  expect(await linesOf(text)).toBe(1)
  expect(await rightOf(help)).toBeLessThan(await rightOf(panel))

  // 置いた所の幅が同じでも、字の幅が変われば測り直す（言語の字体は、題を描いたあとに当たる）。OS の字体に頼らないよう、字の間で変える
  const setSpacing = (spacing: string) => panel.evaluate((el, s) => el.style.setProperty("letter-spacing", s), spacing)
  await setSpacing("3px")
  await expect.poll(() => linesOf(text)).toBeGreaterThan(1)
  await setSpacing("")
  await expect.poll(() => linesOf(text)).toBe(1)

  // いちばん小さくしても収まらない幅では、その大きさのまま折り返す。幅が戻れば 1 行に戻る
  const setWidth = (width: string) => panel.evaluate((el, w) => el.style.setProperty("width", w), width)
  await setWidth("170px")
  await expect.poll(() => linesOf(text)).toBeGreaterThan(1)
  expect(await fontSize()).toBe(11)
  expect(await rightOf(help)).toBeLessThan(await rightOf(panel))
  await setWidth("")
  await expect.poll(() => linesOf(text)).toBe(1)
})
