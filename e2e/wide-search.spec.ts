// 横断検索: コントロールセンターの虫メガネか Ctrl+Shift+F で左サイドパネルに開く。全文で打つと横断検索の当たりが並び、押すとチケットスクリーンが開く（パネルは開いたまま）。
// チケットモードは、パネルを開いたままボードを絞り（書庫が前なら引っ込めてボードを出し）、閉じても絞ったままにして、ボードの上の印の × で戻す
import { expect, type Page, test } from "./fixtures"
import { aiPerform, fullIds } from "./helpers/ai"
import { openLibraryScreen } from "./helpers/library"
import { leftSidePanel } from "./helpers/side-panel"
import { storedRecords } from "./helpers/stored"
import { showProjectBoard } from "./helpers/taskboard"
import { CONTROL_CENTER_URL } from "./helpers/url"

const PROJECT = "@matomezu/taskboard:project"
type Project = { id: string; lanes: { kind: string; id: string }[] }

// 窓を低く（800px 未満）して、チケットスクリーンを全画面で開かせる（上下に分ける動きは ticket-split.spec.ts）
test.use({ viewport: { width: 1280, height: 720 } })

// プロジェクトを足し（e2e の用意はレコードを空にする）、そのレーンに、題に word を含むチケットと、含まないチケットを足す
async function setup(page: Page, word: string) {
  await page.goto(CONTROL_CENTER_URL)
  expect((await aiPerform(page, { action: "@matomezu/taskboard:project-add", args: {} })).ok).toBe(true)
  const first = (await storedRecords<Project>(page.request, PROJECT))[0]!
  const lane = first.lanes.find(l => l.kind === "lane")!.id
  const hit = await aiPerform(page, {
    action: "@matomezu/taskboard:ticket-add",
    args: { project: first.id, name: `${word}を直す`, lane },
  })
  const other = await aiPerform(page, {
    action: "@matomezu/taskboard:ticket-add",
    args: { project: first.id, name: "ほかのチケット", lane },
  })
  return fullIds(page, {
    project: first.id,
    hit: hit.result!.ticket!,
    label: hit.result!.label!,
    other: other.result!.ticket!,
  })
}
// setup のあと、プロジェクトボードを見せる（絞る前からチケットカードを見る物）
async function setupOnBoard(page: Page, word: string) {
  const made = await setup(page, word)
  await showProjectBoard(page.locator(`[data-board="${made.project}"]`))
  return made
}

test("虫メガネで左サイドパネルに横断検索が開き、全文で打つと横断検索の当たりが並び、押すとチケットスクリーンが開いてもパネルは開いたまま", async ({
  page,
}) => {
  const word = "ぜんぶん"
  const { hit } = await setup(page, word)
  const opener = page.getByRole("button", { name: "横断検索" })
  await opener.click()
  const side = leftSidePanel(page)
  // もう一度押すと閉じる
  await opener.click()
  await expect(side.getByRole("textbox", { name: "検索する言葉" })).toHaveCount(0)
  await opener.click()
  await expect(side.getByRole("button", { name: "チケット" })).toHaveAttribute("aria-pressed", "true")
  await side.getByRole("button", { name: "全文" }).click()
  await side.getByRole("textbox", { name: "検索する言葉" }).fill(word)
  await side.getByRole("button", { name: new RegExp(word) }).click()
  await expect(
    page
      .getByRole("region", { name: "チケット" })
      .first()
      .getByRole("heading", { name: `${word}を直す` }),
  ).toBeVisible()
  await expect(side.getByRole("textbox", { name: "検索する言葉" })).toBeVisible()
  expect(hit).not.toBe("")
})

test("コントロールセンターで Ctrl+Shift+F を押すと横断検索が開いて検索する言葉の入力に焦点が来て、その中でもう一度押すと閉じる", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const words = leftSidePanel(page).getByRole("textbox", { name: "検索する言葉" })
  await expect(page.getByRole("button", { name: "横断検索" })).toBeVisible()
  await page.keyboard.press("ControlOrMeta+Shift+F")
  await expect(words).toBeFocused()
  await expect(page.getByRole("button", { name: "横断検索" })).toHaveAttribute("aria-pressed", "true")
  await page.keyboard.press("ControlOrMeta+Shift+F")
  await expect(words).toHaveCount(0)
})

test("開き直すと、チケットモードが残した言葉が検索する言葉の入力に戻り、全部選ばれている", async ({ page }) => {
  const word = "えらぶ"
  const { other } = await setupOnBoard(page, word)
  const words = leftSidePanel(page).getByRole("textbox", { name: "検索する言葉" })
  // ボードが出るまでは、画面がキーを受けていない
  await expect(page.locator(`[data-card="${other}"]`)).toBeVisible()
  await page.keyboard.press("ControlOrMeta+Shift+F")
  await words.fill(word)
  // ボードが絞られてから閉じる（絞りの言葉が残る）
  await expect(page.locator(`[data-card="${other}"]`)).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expect(words).toHaveCount(0)
  await page.keyboard.press("ControlOrMeta+Shift+F")
  await expect(words).toHaveValue(word)
  await expect(words).toBeFocused()
  await expect
    .poll(() => words.evaluate((e: HTMLInputElement) => [e.selectionStart, e.selectionEnd]))
    .toEqual([0, word.length])
})

test("チケットモードは、パネルを開いたままボードを絞り、閉じても残り、パネルを開き直して印の × で戻る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const word = "ちけっと"
  const { hit, other } = await setupOnBoard(page, word)
  await expect(page.locator(`[data-card="${other}"]`)).toBeVisible()
  await page.getByRole("button", { name: "横断検索" }).click()
  const side = leftSidePanel(page)
  await expect(side.getByRole("button", { name: "チケット" })).toHaveAttribute("aria-pressed", "true")
  await side.getByRole("textbox", { name: "検索する言葉" }).fill(word)
  // パネルを開いたまま、ボードが絞られて見える
  await expect(page.locator(`[data-card="${other}"]`)).toHaveCount(0)
  await expect(page.locator(`[data-card="${hit}"]`)).toBeVisible()
  await expect(side.getByRole("textbox", { name: "検索する言葉" })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(side.getByRole("textbox", { name: "検索する言葉" })).toHaveCount(0)
  await expect(page.locator(`[data-card="${hit}"]`)).toBeVisible()
  await expect(page.locator(`[data-card="${other}"]`)).toHaveCount(0)
  // 絞りの印（検索中の帯）はボードの上には出ず、左サイドパネルの中に出る。パネルを閉じていても、プロジェクトの題の帯には押した状態のろうとが出る
  const mark = page.getByRole("status").filter({ hasText: "検索中" })
  await expect(mark).toHaveCount(0)
  const indicator = page.locator("[data-board]").first().getByRole("button", { name: "絞り込み中（押すと解除）" })
  await expect(indicator).toHaveAttribute("aria-pressed", "true")
  await page.getByRole("button", { name: "横断検索" }).click()
  await expect(mark).toContainText(word)
  await expect(side.locator(mark)).toHaveCount(1)
  await mark.getByRole("button", { name: "絞りを解除" }).click()
  await expect(mark).toHaveCount(0)
  await expect(page.locator(`[data-card="${other}"]`)).toBeVisible()
  // 絞りが解けると、題の帯のろうとも消える
  await expect(indicator).toHaveCount(0)
})

test("ストーリーのボードを見ている間に、そのストーリーに無いチケットで絞ると、プロジェクトボードになって当たりのカードが見える。絞りの条件を変えるたびに見直す", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const { project } = await setup(page, "すとーりー")
  const lane = (await storedRecords<Project>(page.request, PROJECT))
    .find(p => p.id === project)!
    .lanes.find(l => l.kind === "lane")!.id
  for (const name of ["ストーリーA", "ストーリーB"])
    expect((await aiPerform(page, { action: "@matomezu/taskboard:story-add", args: { project, name } })).ok).toBe(true)
  const stories = await storedRecords<{ id: string; name: string }>(page.request, "@matomezu/taskboard:story")
  const storyOf = (name: string) => stories.find(s => s.name === name)!.id
  for (const [name, args] of [
    ["えーの中", { story: storyOf("ストーリーA") }],
    ["びーの中", { story: storyOf("ストーリーB") }],
    ["どこにも無い", {}],
  ] as const)
    expect(
      (await aiPerform(page, { action: "@matomezu/taskboard:ticket-add", args: { project, name, lane, ...args } })).ok,
    ).toBe(true)
  const board = page.locator(`[data-board="${project}"]`)
  const shown = board.locator("[data-board-switch] [data-board-name]")
  const card = (name: string) => board.locator("[data-card]", { hasText: name })
  const toStoryBoard = async (name: string) => {
    await card(name).click({ button: "right" })
    await page.getByRole("menuitem", { name: "ストーリーのボード表示" }).click()
    await expect(shown).toContainText(name === "えーの中" ? "ストーリーA" : "ストーリーB")
  }
  await showProjectBoard(board)
  await toStoryBoard("えーの中")

  // ストーリー A のボードで、ストーリー B のチケットに当てると、プロジェクトボードになる
  await page.getByRole("button", { name: "横断検索" }).click()
  const words = leftSidePanel(page).getByRole("textbox", { name: "検索する言葉" })
  await words.fill("びーの中")
  await expect(shown).toHaveText("プロジェクトボード")
  await expect(card("びーの中")).toBeVisible()
  await expect(card("えーの中")).toHaveCount(0)

  // 自分でストーリー B のボードに替えたあと、言葉を替えてストーリー無しのチケットに当てると、またプロジェクトボードになる
  await toStoryBoard("びーの中")
  await words.fill("どこにも無い")
  await expect(shown).toHaveText("プロジェクトボード")
  await expect(card("どこにも無い")).toBeVisible()
})

test("絞っている間だけ題の帯に押した状態のろうとが出て、押すと絞りが解ける（パネルを閉じたままでよい）", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const word = "ろうと"
  const { hit, other } = await setupOnBoard(page, word)
  const indicator = page.locator("[data-board]").first().getByRole("button", { name: "絞り込み中（押すと解除）" })
  await expect(indicator).toHaveCount(0)
  await page.getByRole("button", { name: "横断検索" }).click()
  await leftSidePanel(page).getByRole("textbox", { name: "検索する言葉" }).fill(word)
  await expect(page.locator(`[data-card="${other}"]`)).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expect(leftSidePanel(page).getByRole("textbox", { name: "検索する言葉" })).toHaveCount(0)
  // 絵は線だけ（塗らない）。押すと絞りが解け、ろうとも消える
  expect(await indicator.locator("svg").evaluate(e => getComputedStyle(e).fill)).toBe("none")
  await indicator.click()
  await expect(page.locator(`[data-card="${other}"]`)).toBeVisible()
  await expect(page.locator(`[data-card="${hit}"]`)).toBeVisible()
  await expect(indicator).toHaveCount(0)
})

test("隠している未分類のチケットも、絞りに合えば未分類のレーンが並びの位置に出て見え、絞りを解くと消える。出た未分類を最大化したまま解くと、レーンの最大化だけが解ける", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const word = "みぶんるい"
  const { project } = await setupOnBoard(page, word)
  const hidden = await aiPerform(page, {
    action: "@matomezu/taskboard:ticket-add",
    args: { project, name: `${word}のチケット`, lane: "unsorted" },
  })
  const card = page.locator(`[data-card="${(await fullIds(page, hidden.result!)).ticket!}"]`)
  const board = page.locator(`[data-board="${project}"]`)
  const unsorted = board.locator('[data-lane="unsorted"]')
  // 未分類は隠している（プロジェクトの既定）
  await expect(unsorted).toHaveCount(0)
  await page.getByRole("button", { name: "横断検索" }).click()
  await leftSidePanel(page).getByRole("textbox", { name: "検索する言葉" }).fill(word)
  await expect(card).toBeVisible()
  await expect(unsorted).toBeVisible()
  // 未分類は並びの最後（既定の並び）
  await expect(board.locator("[data-lane]").last()).toHaveAttribute("data-lane", "unsorted")
  await page.keyboard.press("Escape")
  // 出た未分類を最大化したまま絞りを解くと、未分類は消え、ほかのレーンはたたまれない（タスクボードの最大化は残る）
  await unsorted.getByRole("button", { name: "最大化" }).click()
  await expect(unsorted).toHaveAttribute("data-max", "true")
  await board.getByRole("button", { name: "絞り込み中（押すと解除）" }).click()
  await expect(unsorted).toHaveCount(0)
  await expect(board.locator('[data-lane][data-folded="true"]')).toHaveCount(0)
  await expect(board.locator("[data-lane]").first()).toBeVisible()
})

test("パネルを開いたまま、ろうとや「検索中」の × で絞りを解くと入力の言葉も消え、言葉を消して選びが初めのままなら絞りも解ける", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const word = "けすことば"
  const { hit, other } = await setupOnBoard(page, word)
  const indicator = page.locator("[data-board]").first().getByRole("button", { name: "絞り込み中（押すと解除）" })
  const mark = page.getByRole("status").filter({ hasText: "検索中" })
  await page.getByRole("button", { name: "横断検索" }).click()
  const box = leftSidePanel(page).getByRole("textbox", { name: "検索する言葉" })
  // ろうとで解くと、入力の言葉も消える
  await box.fill(word)
  await expect(page.locator(`[data-card="${other}"]`)).toHaveCount(0)
  await indicator.click()
  await expect(indicator).toHaveCount(0)
  await expect(box).toHaveValue("")
  // 「検索中」の × で解いても、入力の言葉は消える
  await box.fill(word)
  await expect(mark).toContainText(word)
  await mark.getByRole("button", { name: "絞りを解除" }).click()
  await expect(mark).toHaveCount(0)
  await expect(box).toHaveValue("")
  // 言葉を消すと、ほかに選びが無いので絞りも解ける
  await box.fill(word)
  await expect(indicator).toHaveCount(1)
  await box.fill("")
  await expect(mark).toHaveCount(0)
  await expect(indicator).toHaveCount(0)
  await expect(page.locator(`[data-card="${other}"]`)).toBeVisible()
  await expect(page.locator(`[data-card="${hit}"]`)).toBeVisible()
})

test("コンテンツエリアに書庫が出ていても、チケットモードで絞るとボードが出る。カードの番号（M-0050 の形）でも当たる", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const word = "ばんごう"
  const { hit, label } = await setup(page, word)
  expect(label).toMatch(/\d{4}$/)
  // 利用者パネルの「書庫」のボタン（書庫の画面の中にも、同じ名前のツリーの行とパンくずが在る。利用者パネルが先）
  await openLibraryScreen(page)
  await expect(page.getByRole("button", { name: "書庫", exact: true }).first()).toHaveAttribute("aria-pressed", "true")
  await page.getByRole("button", { name: "横断検索" }).click()
  await leftSidePanel(page).getByRole("textbox", { name: "検索する言葉" }).fill(label)
  // コンテンツエリアの書庫の表示が引っ込み、プロジェクトの表示が出て、番号に当たったチケットのカードが見える
  // （打つのを待ってから常駐に問い合わせ、答えで絞ってから表示が替わる。重いときは 5 秒を超えるので長く待つ）
  await expect(page.getByRole("button", { name: "プロジェクト" }).first()).toHaveAttribute("aria-pressed", "true", {
    timeout: 10_000,
  })
  await expect(page.locator(`[data-card="${hit}"]`)).toBeVisible()
})

test("全文モードで続けて別のチケットを開いても、スクリーンは積まず、ブラウザの履歴には積む。戻るで前のチケット、もう 1 回でコントロールセンターに戻る。当たった所は赤字になる", async ({
  page,
}) => {
  const word = "かさね"
  const { hit, other } = await setup(page, word)
  expect(other).not.toBe(hit)
  // 2 枚目のチケット（題にも word を入れる）
  const first = (await storedRecords<Project>(page.request, PROJECT))[0]!
  const lane = first.lanes.find(l => l.kind === "lane")!.id
  await aiPerform(page, {
    action: "@matomezu/taskboard:ticket-add",
    args: { project: first.id, name: `${word}の二枚目`, lane },
  })
  await page.getByRole("button", { name: "横断検索" }).click()
  const side = leftSidePanel(page)
  await side.getByRole("button", { name: "全文" }).click()
  await side.getByRole("textbox", { name: "検索する言葉" }).fill(word)
  await expect(side.locator("mark").first()).toHaveText(new RegExp(word, "i"))
  await side.getByRole("button", { name: new RegExp(`${word}を直す`) }).click()
  await expect(page.getByRole("heading", { name: `${word}を直す` })).toBeVisible()
  const length = await page.evaluate(() => history.length)
  await side.getByRole("button", { name: new RegExp(`${word}の二枚目`) }).click()
  await expect(page.getByRole("heading", { name: `${word}の二枚目` })).toBeVisible()
  // ブラウザの履歴には積む（戻ると前のチケットに戻る）
  expect(await page.evaluate(() => history.length)).toBe(length + 1)
  await page.getByRole("button", { name: "戻る" }).click()
  await expect(page.getByRole("heading", { name: `${word}を直す` })).toBeVisible()
  await page.getByRole("button", { name: "戻る" }).click()
  await expect(page.getByRole("heading", { name: "コントロールセンター" })).toBeVisible()
})
