// プロジェクト用語集: プロジェクトを作ると Off（隠しページ）で生まれ、プロジェクト設定の全般のタブの「プロジェクト用語集を使う」を On にすると（すぐ書く）、
// 書庫のプロジェクト情報のそのプロジェクトのブックに出る。用語の行は足すボタンと行ごとの［直す］ のダイアログで足す・直す・消し、使わない言葉は1 語ずつでもまとめても直せる。
// 題の行の［エクスポート］で md を落とし、ストーリーの地図の帯の［プロジェクト用語集］で開く。設定で Off にするときは、用語が在れば確かめ（そこからもエクスポートでき）、
// 用語集を空にして隠す（帯のボタンも消え、On に戻すと空。元に戻すでも戻らない）。ビジターの窓にも見える。
// AI の用語提案は、題の隣の「確認待ち N →」か、用語提案郵便の［開く］から開くスクリーンで 1 語ずつ採用・修正・断る。ビジターの窓には出ない
import { readFileSync } from "node:fs"
import { expect, type Locator, type Page, test } from "./fixtures"
import { aiPerform, joinedAiIn, userPerform } from "./helpers/ai"
import { afterFrames } from "./helpers/frames"
import { openLibraryScreen } from "./helpers/library"
import { mailboxPane } from "./helpers/mail"
import { openMailboxRow } from "./helpers/mail-row"
import { noteText, tellStand } from "./helpers/note"
import { openGeneral } from "./helpers/settings"
import { storedBooks, storedRecords } from "./helpers/stored"
import { addProject, showStoryMap } from "./helpers/taskboard"
import { switchTool } from "./helpers/tool-picker"
import { bookScreenUrl, CONTROL_CENTER_URL, controlCenterScreen, placeUrl } from "./helpers/url"

type Project = { id: string; name: string }
// ページの名前は作ったときの言葉で付く（AI が作ったプロジェクトは英語）
const GLOSSARY_TAB = /^(プロジェクト用語集|Project glossary)$/
const PROJECT = "@matomezu/taskboard:project"

// プロジェクトを 1 つ作り、その id と名前
async function newProject(page: Page): Promise<Project> {
  await page.goto(CONTROL_CENTER_URL)
  await addProject(page)
  return (await storedRecords<Project>(page.request, PROJECT))[0]!
}

// 書庫の画面で、プロジェクト情報のフォルダの中身を開く
async function openProjectInfo(page: Page) {
  await page.goto("/")
  await openLibraryScreen(page)
  await page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: "プロジェクト情報" }).dblclick()
  return page.getByRole("list", { name: "プロジェクト情報 の中身" })
}

test("設定で On にすると書庫に出て、行と使わない言葉を足す・直す・消せ、エクスポートと帯のボタンが効き、設定で確かめて Off にすると空になって消える", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const project = await newProject(page)
  const board = page.locator(`[data-board="${project.id}"]`)
  await board.getByRole("button", { name: "プロジェクト設定" }).click()
  const dialog = page.getByRole("dialog", { name: "プロジェクト設定" })
  const toggle = dialog.getByRole("switch", { name: "プロジェクト用語集を使う" })
  await expect(toggle).not.toBeChecked()
  await toggle.click()
  await expect(toggle).toBeChecked()
  // すぐ書くので、キャンセルしても On のまま
  await dialog.getByRole("button", { name: "キャンセル" }).click()
  await board.getByRole("button", { name: "プロジェクト設定" }).click()
  await expect(
    page.getByRole("dialog", { name: "プロジェクト設定" }).getByRole("switch", { name: "プロジェクト用語集を使う" }),
  ).toBeChecked()
  await page.getByRole("dialog", { name: "プロジェクト設定" }).getByRole("button", { name: "キャンセル" }).click()

  const info = await openProjectInfo(page)
  await info.getByRole("button", { name: project.name }).dblclick()
  await page.getByRole("tab", { name: GLOSSARY_TAB }).click()
  await expect(page.getByText("まだ用語がありません")).toBeVisible()

  // 用語を足す（分類あり・なし）
  const addTerm = async (term: string, meaning: string, category: string) => {
    await page.getByRole("button", { name: "＋ 用語を足す" }).click()
    const d = page.getByRole("dialog", { name: "用語を足す" })
    await d.getByRole("textbox", { name: "用語" }).fill(term)
    await d.getByRole("textbox", { name: "意味" }).fill(meaning)
    await d.getByRole("combobox", { name: "分類" }).fill(category)
    await d.getByRole("button", { name: "保存" }).click()
    await expect(d).toHaveCount(0)
  }
  await addTerm("用語提案", "AI が言葉を足す頼み", "ブックの中身")
  await addTerm("スクリーン", "窓が見せる画面 1 枚", "")
  const rows = page.getByRole("row")
  await expect(rows.filter({ hasText: "用語提案" })).toContainText("AI が言葉を足す頼み")
  await expect(page.getByRole("heading", { name: "ブックの中身" })).toBeVisible()
  await expect(page.getByRole("heading", { name: "分類なし" })).toBeVisible()

  await page.getByRole("tab", { name: /^ブックの中身/ }).click()
  await expect(rows.filter({ hasText: "スクリーン" })).toHaveCount(0)
  await page.getByRole("button", { name: "＋ 用語を足す" }).click()
  const add = page.getByRole("dialog", { name: "用語を足す" })
  await expect(add.getByRole("combobox", { name: "分類" })).toHaveValue("ブックの中身")
  await add.getByRole("button", { name: "キャンセル" }).click()
  await page.getByRole("button", { name: "分類名を変える" }).click()
  const rename = page.getByRole("dialog", { name: "分類名を変える" })
  await rename.getByLabel("新しい分類名").fill("中身")
  await rename.getByRole("button", { name: "1語の分類名を変える" }).click()
  await expect(page.getByRole("tab", { name: /^中身/, selected: true })).toBeVisible()
  await page.setViewportSize({ width: 768, height: 1024 })
  await page.getByRole("combobox", { name: "分類" }).selectOption({ index: 1 })
  await expect(rows.filter({ hasText: "スクリーン" })).toBeVisible()
  await page.getByRole("combobox", { name: "分類" }).selectOption({ index: 0 })
  await page.setViewportSize({ width: 1280, height: 800 })
  // 行のボタンで直す・消す
  await rows.filter({ hasText: "用語提案" }).getByRole("button", { name: "用語を直す" }).click()
  const edit = page.getByRole("dialog", { name: "用語を直す" })
  await edit.getByRole("textbox", { name: "意味" }).fill("直した意味")
  await edit.getByRole("button", { name: "保存" }).click()
  await expect(rows.filter({ hasText: "用語提案" })).toContainText("直した意味")
  await rows.filter({ hasText: "スクリーン" }).getByRole("button", { name: "用語を直す" }).click()
  await page.getByRole("dialog", { name: "用語を直す" }).getByRole("button", { name: "消す" }).click()
  await expect(rows.filter({ hasText: "スクリーン" })).toHaveCount(0)

  // 検索で見えていない語もまとめて直せる
  await page.getByRole("tab", { name: /^使わない言葉/ }).click()
  await page.getByRole("button", { name: /語をまとめて直す/ }).click()
  const banned = page.getByRole("dialog", { name: "使わない言葉を直す" })
  await banned.getByRole("button", { name: "＋ 語を足す" }).click()
  await banned.getByRole("textbox", { name: "語" }).fill("口")
  await banned.getByRole("textbox", { name: "代わり" }).fill("フィールド")
  await banned.getByRole("button", { name: "＋ 語を足す" }).click()
  await banned.getByRole("textbox", { name: "語" }).nth(1).fill("核")
  await banned.getByRole("button", { name: "保存" }).click()
  await expect(banned).toHaveCount(0)
  const filter = page.getByRole("searchbox", { name: /代わり/ })
  await filter.fill("フィールド")
  await expect(rows.filter({ hasText: "核" })).toHaveCount(0)
  await rows.filter({ hasText: "口" }).getByRole("button", { name: "語を直す" }).click()
  const one = page.getByRole("dialog", { name: "語を直す" })
  await one.getByLabel("代わり").fill("入力フィールド")
  await one.getByRole("button", { name: "保存" }).click()
  await expect(rows.filter({ hasText: "口" })).toContainText("入力フィールド")
  await expect(page.getByRole("button", { name: "全2語をまとめて直す" })).toBeVisible()
  await page.getByRole("button", { name: /語をまとめて直す/ }).click()
  await expect(banned.getByRole("textbox", { name: "語" }).nth(1)).toHaveValue("核")
  await banned.getByRole("textbox", { name: "代わり" }).first().fill("フィールド")
  await banned.getByRole("button", { name: "消す" }).nth(1).click()

  await banned.getByRole("button", { name: "保存" }).click()
  await expect(page.getByRole("row").filter({ hasText: "口" })).toContainText("フィールド")
  await expect(page.getByText("核", { exact: true })).toHaveCount(0)
  await page.screenshot({ path: "test-results/project-glossary.png" })

  // 題の行の右の［エクスポート］で、md をダウンロードする
  const mdOf = async (click: () => Promise<void>) => {
    const download = page.waitForEvent("download")
    await click()
    const file = await download
    expect(file.suggestedFilename()).toBe(`${project.name}-用語集.md`)
    return readFileSync(await file.path(), "utf8")
  }
  const md = await mdOf(() => page.getByRole("button", { name: "エクスポート", exact: true }).click())
  expect(md).toContain(`# ${project.name} 用語集`)
  expect(md).toContain("| 用語提案 | 直した意味 |")
  expect(md).toContain("口（フィールド）")

  // ストーリーの地図の帯の［プロジェクト用語集］で開く
  await page.goto(CONTROL_CENTER_URL)
  await showStoryMap(board)
  await board.getByRole("button", { name: "プロジェクト用語集" }).click()
  await expect(page.getByRole("tab", { name: GLOSSARY_TAB, selected: true })).toBeVisible()

  // 設定で Off にするときは確かめる。キャンセルなら On のまま、確かめからもエクスポートでき、Offにするで空にして隠す
  await page.goto(CONTROL_CENTER_URL)
  await board.getByRole("button", { name: "プロジェクト設定" }).click()
  const settings = page.getByRole("dialog", { name: "プロジェクト設定" })
  const confirm = page.getByRole("alertdialog", { name: "プロジェクト用語集機能をOffにしてもよいですか？" })
  await settings.getByRole("switch", { name: "プロジェクト用語集を使う" }).click()
  await expect(confirm).toContainText("※Offにすると用語集は削除されます")
  await confirm.getByRole("button", { name: "キャンセル" }).click()
  await expect(settings.getByRole("switch", { name: "プロジェクト用語集を使う" })).toBeChecked()
  await settings.getByRole("switch", { name: "プロジェクト用語集を使う" }).click()
  expect(await mdOf(() => confirm.getByRole("button", { name: "用語集のエクスポート" }).click())).toBe(md)
  await expect(confirm).toBeVisible()
  await confirm.getByRole("button", { name: "Offにする" }).click()
  await expect(confirm).toHaveCount(0)
  await expect(settings.getByRole("switch", { name: "プロジェクト用語集を使う" })).not.toBeChecked()
  await settings.getByRole("button", { name: "キャンセル" }).click()
  await showStoryMap(board)
  await expect(board.getByRole("button", { name: "リリースノート" })).toBeVisible()
  await expect(board.getByRole("button", { name: "プロジェクト用語集" })).toHaveCount(0)

  // On に戻すと空の用語集。空なら確かめずに Off になる
  await board.getByRole("button", { name: "プロジェクト設定" }).click()
  await settings.getByRole("switch", { name: "プロジェクト用語集を使う" }).click()
  await expect(settings.getByRole("switch", { name: "プロジェクト用語集を使う" })).toBeChecked()
  await settings.getByRole("button", { name: "キャンセル" }).click()
  await board.getByRole("button", { name: "プロジェクト用語集" }).click()
  await expect(page.getByText("まだ用語がありません")).toBeVisible()
  // 元に戻すでも、消した用語は戻らない
  await page.getByText("まだ用語がありません").click()
  await page.keyboard.press("ControlOrMeta+z")
  await page.keyboard.press("ControlOrMeta+z")
  await afterFrames(page)
  await expect(page.getByText("まだ用語がありません")).toBeVisible()
  await expect(page.getByRole("cell", { name: "用語提案" })).toHaveCount(0)
  await page.goto(CONTROL_CENTER_URL)
  await board.getByRole("button", { name: "プロジェクト設定" }).click()
  await settings.getByRole("switch", { name: "プロジェクト用語集を使う" }).click()
  await expect(confirm).toHaveCount(0)
  await expect(settings.getByRole("switch", { name: "プロジェクト用語集を使う" })).not.toBeChecked()
})

test("使わない言葉の括弧と区切りは書き出すときの言語に合わせる", async ({ page }) => {
  const project = await newProject(page)
  const on = await userPerform(page, "@matomezu/project-glossary:glossary-switch", { project: project.id, state: "on" })
  expect(on.ok).toBe(true)
  const books: { id: string; lineup: { id: string; title: string }[] }[] = await storedBooks(page.request)
  const book = books.find(b => b.lineup.some(p => GLOSSARY_TAB.test(p.title)))!
  const glossary = book.lineup.find(p => GLOSSARY_TAB.test(p.title ?? ""))!
  const banned = [
    { word: "A", instead: "B" },
    { word: "C", instead: "" },
  ]
  const set = await userPerform(page, "@matomezu/project-glossary:banned-set", { banned }, { page: glossary.id })
  expect(set.ok).toBe(true)
  const exportMd = async (name: string) => {
    await page.goto(bookScreenUrl(book.id, glossary.id))
    const download = page.waitForEvent("download")
    await page.getByRole("button", { name, exact: true }).click()
    return readFileSync(await (await download).path(), "utf8")
  }
  expect(await exportMd("エクスポート")).toContain("A（B）・C")
  const general = await openGeneral(page)
  await general.getByLabel("言語").selectOption("matomezu:en")
  await expect(page.locator("html")).toHaveAttribute("lang", "en")
  expect(await exportMd("Export")).toContain("A (B), C")
})

test("用語と使わない言葉のダイアログの書きかけは、窓を読み直して開き直すと戻る", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const project = await newProject(page)
  const on = await userPerform(page, "@matomezu/project-glossary:glossary-switch", { project: project.id, state: "on" })
  expect(on.ok, JSON.stringify(on)).toBe(true)
  const info = await openProjectInfo(page)
  await info.getByRole("button", { name: project.name }).dblclick()
  await page.getByRole("tab", { name: GLOSSARY_TAB }).click()

  const term = page.getByRole("dialog", { name: "用語を足す" })
  await page.getByRole("button", { name: "＋ 用語を足す" }).click()
  await term.getByRole("textbox", { name: "用語" }).fill("郵便")
  await term.getByRole("textbox", { name: "意味" }).fill("知らせ 1 通")
  await term.getByRole("combobox", { name: "分類" }).fill("中身")
  await page.reload()
  await page.getByRole("button", { name: "＋ 用語を足す" }).click()
  await expect(term.getByRole("textbox", { name: "用語" })).toHaveValue("郵便")
  await expect(term.getByRole("textbox", { name: "意味" })).toHaveValue("知らせ 1 通")
  await expect(term.getByRole("combobox", { name: "分類" })).toHaveValue("中身")
  await term.getByRole("button", { name: "保存" }).click()
  await expect(term).toHaveCount(0)

  const rename = page.getByRole("dialog", { name: "分類名を変える" })
  await page.getByRole("tab", { name: /^中身/ }).click()
  await page.getByRole("button", { name: "分類名を変える" }).click()
  await rename.getByLabel("新しい分類名").fill("ブックの中身")
  await page.reload()
  await page.getByRole("tab", { name: /^中身/ }).click()
  await page.getByRole("button", { name: "分類名を変える" }).click()
  await expect(rename.getByLabel("新しい分類名")).toHaveValue("ブックの中身")
  await rename.getByRole("button", { name: "キャンセル" }).click()

  const banned = page.getByRole("dialog", { name: "使わない言葉を直す" })
  await page.getByRole("tab", { name: /^使わない言葉/ }).click()
  await page.getByRole("button", { name: /語をまとめて直す/ }).click()
  await banned.getByRole("button", { name: "＋ 語を足す" }).click()
  await banned.getByRole("textbox", { name: "語" }).fill("口")
  await banned.getByRole("textbox", { name: "代わり" }).fill("フィールド")
  await page.reload()
  await page.getByRole("tab", { name: /^使わない言葉/ }).click()
  await page.getByRole("button", { name: /語をまとめて直す/ }).click()
  await expect(banned.getByRole("textbox", { name: "語" })).toHaveValue("口")
  await expect(banned.getByRole("textbox", { name: "代わり" })).toHaveValue("フィールド")
  await banned.getByRole("button", { name: "保存" }).click()
  await expect(page.getByRole("row").filter({ hasText: "口" })).toContainText("フィールド")
  // 保存した書きかけは残らない
  await page.getByRole("button", { name: /語をまとめて直す/ }).click()
  await expect(banned.getByRole("textbox", { name: "語" })).toHaveCount(1)
  await banned.getByRole("button", { name: "キャンセル" }).click()

  // 1 語だけ足すダイアログ
  const another = page.getByRole("dialog", { name: "語を足す" })
  await page.getByRole("button", { name: "＋ 語を足す" }).click()
  await another.getByLabel("語", { exact: true }).fill("核")
  await page.reload()
  await page.getByRole("tab", { name: /^使わない言葉/ }).click()
  await page.getByRole("button", { name: "＋ 語を足す" }).click()
  await expect(another.getByLabel("語", { exact: true })).toHaveValue("核")
  await another.getByRole("button", { name: "キャンセル" }).click()

  // 1 語だけ直すダイアログ
  const one = page.getByRole("dialog", { name: "語を直す" })
  const openOne = () =>
    page.getByRole("row").filter({ hasText: "口" }).getByRole("button", { name: "語を直す" }).click()
  await openOne()
  await one.getByLabel("語", { exact: true }).fill("口と口")
  await one.getByLabel("代わり").fill("入力フィールド")
  await page.reload()
  await page.getByRole("tab", { name: /^使わない言葉/ }).click()
  await openOne()
  await expect(one.getByLabel("語", { exact: true })).toHaveValue("口と口")
  await expect(one.getByLabel("代わり")).toHaveValue("入力フィールド")
  await one.getByRole("button", { name: "保存" }).click()
  await expect(page.getByRole("row").filter({ hasText: "口と口" })).toContainText("入力フィールド")
})

// プロジェクト project の用語集を On にし、ワークルーム sub3 の AI が語 items を提案する。その AI として行うときのヘッダを返す
async function proposeTerms(page: Page, project: Project, items: readonly object[]) {
  const on = await userPerform(page, "@matomezu/project-glossary:glossary-switch", { project: project.id, state: "on" })
  expect(on.ok, JSON.stringify(on)).toBe(true)
  const action = "@matomezu/project-glossary:term-propose"
  const ai = await joinedAiIn(page, "sub3")
  const made = await aiPerform(page, { action, args: { project: project.id, items } }, ai)
  expect(made.ok, JSON.stringify(made)).toBe(true)
  return ai
}
const added = (term: string) => ({
  change: "add",
  term,
  meaning: `${term}の意味`,
  category: "中身",
  reason: "名前に使う",
})

test("用語提案郵便の［開く］で用語提案のスクリーンを開き、採用・修正して採用・断ると次の語が選ばれ、用語集に入る。決め終えたらリンクで用語集に移る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const project = await newProject(page)
  await proposeTerms(page, project, [added("郵便箱"), added("郵便"), added("手紙")])
  const info = await openProjectInfo(page)
  await info.getByRole("button", { name: project.name }).dblclick()
  await openMailboxRow(page)
  await mailboxPane(page).getByRole("tab", { name: /^質問/ }).click()
  await mailboxPane(page).getByRole("listitem").first().getByRole("button").click()
  await mailboxPane(page).getByRole("button", { name: "開く", exact: true }).click()

  const detail = (word: string) => page.getByRole("region", { name: word, exact: true })
  await expect(page.getByRole("navigation", { name: "確認待ち 3" }).getByRole("button")).toHaveText([
    "3 語を全部採用",
    /郵便箱/,
    /郵便/,
    /手紙/,
  ])
  await expect(detail("郵便箱")).toContainText("名前に使う")
  await detail("郵便箱").getByRole("button", { name: "採用する" }).click()

  await detail("郵便").getByRole("button", { name: "書き換えて採用" }).click()
  await detail("郵便").getByRole("textbox", { name: "意味" }).fill("直した意味")
  await detail("郵便").getByRole("combobox", { name: "分類" }).fill("新しい分類")
  await detail("郵便").getByRole("button", { name: "採用する" }).click()

  await detail("手紙").getByRole("button", { name: "断る" }).click()
  await detail("手紙").getByRole("textbox", { name: "理由（任意）" }).fill("郵便で足りる")
  await detail("手紙").getByRole("button", { name: "断る" }).click()
  await expect(page.getByText("確認待ちはありません")).toBeVisible()

  await page.getByRole("button", { name: "プロジェクト用語集", exact: true }).click()
  await expect(page.getByRole("tab", { name: GLOSSARY_TAB, selected: true })).toBeVisible()
  await expect(page.getByRole("row").filter({ hasText: "郵便箱の意味" })).toBeVisible()
  await expect(page.getByRole("row").filter({ hasText: "直した意味" })).toBeVisible()
  await expect(page.getByRole("heading", { name: "新しい分類" })).toBeVisible()
  await expect(page.getByRole("button", { name: /確認待ち/ })).toHaveCount(0)
})

test("窓が狭いと用語提案のカードのボタンは次の行へ折り返し、文言の長い言語でも全部がカードの中に見えて押せる", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const project = await newProject(page)
  await proposeTerms(page, project, [added("甲語")])
  const screen = { i: "c9", d: "@matomezu/project-glossary:term-proposals", p: { project: project.id } }
  await page.goto(placeUrl([controlCenterScreen, screen], ["c1", "c9"]))
  await expect(page.getByRole("button", { name: "採用する" })).toBeVisible()
  const german = { values: { "@matomezu/base:lang": "@matomezu/language-de:de" } }
  expect((await userPerform(page, "@matomezu/base:settings-set", german)).ok).toBe(true)
  await expect(page.getByRole("button", { name: "Umschreiben und übernehmen" })).toBeVisible()
  const buttons = page.getByRole("region", { name: "甲語", exact: true }).getByRole("button")
  const tops = () => buttons.evaluateAll(all => new Set(all.map(b => b.getBoundingClientRect().top)).size)

  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(buttons).toHaveCount(4)
  await expect.poll(tops).toBe(1)
  // 660 は左右に並ぶいちばん狭いあたり、300 は上下に積む幅
  for (const width of [900, 660, 300]) {
    await page.setViewportSize({ width, height: 800 })
    await expect.poll(tops).toBeGreaterThan(1)
    for (const button of await buttons.all()) await expect(button).toBeInViewport({ ratio: 1 })
  }
  await buttons.first().click()
  await expect(buttons).toHaveCount(0)
})

test("窓が狭いと用語提案は一覧を上、カードを下に積み、語が多く意味が長くてもボタンがスクロールなしで見える。決めると次の語を頭から見せる", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const project = await newProject(page)
  const words = ["甲語", "乙語", "丙語", "丁語", "戊語", "己語", "庚語", "辛語"]
  await proposeTerms(
    page,
    project,
    words.map(w => ({ ...added(w), meaning: `${w}の意味を長く書く。`.repeat(20) })),
  )
  const screen = { i: "c9", d: "@matomezu/project-glossary:term-proposals", p: { project: project.id } }
  await page.goto(placeUrl([controlCenterScreen, screen], ["c1", "c9"]))
  const list = page.getByRole("navigation", { name: "確認待ち" })
  const card = (word: string) => page.getByRole("region", { name: word, exact: true })
  const adopt = page.getByRole("button", { name: "採用する", exact: true })
  const top = async (of: Locator) => (await of.boundingBox())!.y
  await expect(adopt).toBeVisible()
  for (const width of [480, 400, 300]) {
    await page.setViewportSize({ width, height: 700 })
    await expect.poll(async () => (await top(card("甲語"))) > (await top(list))).toBe(true)
    for (const button of await card("甲語").getByRole("button").all()) await expect(button).toBeInViewport({ ratio: 1 })
  }
  // 一覧の末尾の語も、一覧の中を送って選べる
  await list.getByRole("button", { name: "辛語" }).click()
  await expect(card("辛語")).toBeVisible()
  await list.getByRole("button", { name: "甲語" }).click()

  const heading = (word: string) => card(word).getByRole("heading", { name: word })
  await card("甲語").getByText("中身", { exact: true }).scrollIntoViewIfNeeded()
  await expect(heading("甲語")).not.toBeInViewport()
  await adopt.click()
  await expect(heading("乙語")).toBeInViewport({ ratio: 1 })
})

test("「N 語を全部採用」は確認ダイアログを出し、書いている途中の語が在る間は押せず、採用できない語が在れば知らせて止め、断ったら残りを全部採用する。意味のバッククォートは等幅で見せる。確認待ちが無くなったら「閉じる」で閉じる", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const project = await newProject(page)
  await proposeTerms(page, project, [{ ...added("甲語"), meaning: "`read_page` で読む" }, added("乙語"), added("丙語")])
  const info = await openProjectInfo(page)
  await info.getByRole("button", { name: project.name }).dblclick()
  await page.getByRole("tab", { name: GLOSSARY_TAB }).click()
  // 提案のあとに、利用者が同じ用語を足す
  await page.getByRole("button", { name: "＋ 用語を足す" }).click()
  const add = page.getByRole("dialog", { name: "用語を足す" })
  await add.getByRole("textbox", { name: "用語" }).fill("乙語")
  await add.getByRole("button", { name: "保存" }).click()
  await page.getByRole("button", { name: "確認待ち 3 →" }).click()

  const detail = (word: string) => page.getByRole("region", { name: word, exact: true })
  const all = (count: number) => page.getByRole("button", { name: `${count} 語を全部採用` })
  const asked = page.getByRole("dialog", { name: /語を全部採用/ })
  await expect(detail("甲語").locator("code")).toHaveText("read_page")
  await page.screenshot({ path: "test-results/project-glossary-adopt-all.png" })
  await all(3).click()
  await expect(asked.getByRole("listitem")).toHaveText([/甲語/, /乙語/, /丙語/])
  await asked.getByRole("button", { name: "採用する" }).click()
  await expect(asked.getByText("乙語: 同じ用語がもうあります")).toBeVisible()
  await asked.getByRole("button", { name: "キャンセル" }).click()

  const list = page.getByRole("navigation", { name: "確認待ち 3" })
  await list.getByRole("button", { name: /乙語/ }).click()
  await detail("乙語").getByRole("button", { name: "断る" }).click()
  await list.getByRole("button", { name: /甲語/ }).click()
  await expect(all(3)).toBeDisabled()
  await list.getByRole("button", { name: /乙語/ }).click()
  await detail("乙語").getByRole("button", { name: "断る" }).click()
  await all(2).click()
  await asked.getByRole("button", { name: "採用する" }).click()
  const none = page.getByText("確認待ちはありません")
  await expect(none).toBeVisible()
  await none.locator("..").getByRole("button", { name: "閉じる", exact: true }).click()
  await expect(page.getByRole("row").filter({ hasText: "甲語" }).locator("code")).toHaveText("read_page")
  await expect(page.getByRole("row").filter({ hasText: "丙語の意味" })).toBeVisible()
})

test("用語提案の書きかけは語ごとに残り、「採用する」「断る」を二度押ししても次の語は決まらない", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const project = await newProject(page)
  await proposeTerms(page, project, ["甲語", "乙語", "丙語"].map(added))
  const info = await openProjectInfo(page)
  await info.getByRole("button", { name: project.name }).dblclick()
  await page.getByRole("tab", { name: GLOSSARY_TAB }).click()
  await page.getByRole("button", { name: "確認待ち 3 →" }).click()
  const detail = (word: string) => page.getByRole("region", { name: word, exact: true })
  const list = page.getByRole("navigation", { name: /確認待ち/ })
  const button = (word: string, name: string) => detail(word).getByRole("button", { name })

  // 別の語を見て戻っても、修正と断る理由の書きかけが残り、ほかの語には出ない
  await button("甲語", "書き換えて採用").click()
  await detail("甲語").getByRole("textbox", { name: "用語" }).fill("直した語")
  await detail("甲語").getByRole("combobox", { name: "分類" }).fill("直した分類")
  await list.getByRole("button", { name: "乙語" }).click()
  await button("乙語", "書き換えて採用").click()
  await expect(detail("乙語").getByRole("textbox", { name: "用語" })).toHaveValue("乙語")
  await button("乙語", "やめる").click()
  await button("乙語", "断る").click()
  await detail("乙語").getByRole("textbox", { name: "理由（任意）" }).fill("書きかけ")
  await list.getByRole("button", { name: "甲語" }).click()
  await expect(detail("甲語").getByRole("textbox", { name: "用語" })).toHaveValue("直した語")
  await expect(detail("甲語").getByRole("combobox", { name: "分類" })).toHaveValue("直した分類")
  // 窓を読み直しても、入力Form を開くと戻る
  await page.reload()
  await button("甲語", "書き換えて採用").click()
  await expect(detail("甲語").getByRole("textbox", { name: "用語" })).toHaveValue("直した語")
  await expect(detail("甲語").getByRole("combobox", { name: "分類" })).toHaveValue("直した分類")
  await button("甲語", "やめる").click()
  await list.getByRole("button", { name: "乙語" }).click()
  await button("乙語", "断る").click()
  await expect(detail("乙語").getByRole("textbox", { name: "理由（任意）" })).toHaveValue("書きかけ")
  await button("乙語", "やめる").click()
  await list.getByRole("button", { name: "甲語" }).click()

  // 二度押し: 2 回目は、次の語が出た後に同じ場所を押す
  const pressTwice = async (word: string, name: string, next: string) => {
    const box = (await button(word, name).boundingBox())!
    await button(word, name).hover()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await expect(detail(next)).toBeVisible()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    // 次の語が押せるようになっても、決まらず、入力Form も出ていない
    await expect(button(next, "書き換えて採用")).toBeEnabled()
  }
  await pressTwice("甲語", "採用する", "乙語")
  await button("乙語", "断る").click()
  await pressTwice("乙語", "断る", "丙語")
  await expect(list.getByRole("button")).toHaveText([/丙語/])
})

test("「相談する」は提案した AI 宛てのスタンドを開き、送ると全部の語を決められず、AI が語を差し替えて答えると決められる。鳥ツールでも相談でき、頼むのをやめられる", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const project = await newProject(page)
  const ai = await proposeTerms(page, project, [added("甲語"), added("乙語")])
  const screen = { i: "c9", d: "@matomezu/project-glossary:term-proposals", p: { project: project.id } }
  await page.goto(placeUrl([controlCenterScreen, screen], ["c1", "c9"]))
  const detail = (word: string) => page.getByRole("region", { name: word, exact: true })
  const button = (word: string, name: string) => detail(word).getByRole("button", { name })
  const band = page.getByText("AI に相談しています")

  // 書いている間は相談できない
  await button("甲語", "断る").click()
  await page.getByRole("navigation").getByRole("button", { name: /乙語/ }).click()
  await expect(button("乙語", "相談する")).toBeDisabled()
  await page.getByRole("navigation").getByRole("button", { name: /甲語/ }).click()
  await button("甲語", "やめる").click()

  await button("甲語", "相談する").click()
  await expect(tellStand(page).getByRole("radio", { name: /^sub3/ })).toBeChecked()
  await noteText(tellStand(page)).fill("短くできますか")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(band).toBeVisible()
  await expect(detail("甲語")).toContainText("短くできますか")
  for (const name of ["採用する", "書き換えて採用", "相談する", "断る"])
    await expect(detail("甲語").getByRole("button", { name, exact: true })).toBeDisabled()
  await expect(page.getByRole("button", { name: "2 語を全部採用" })).toBeDisabled()
  await page.screenshot({ path: "test-results/project-glossary-consult.png" })

  const read = async (id?: string) => {
    const query = { kind: "@matomezu/project-glossary:term-proposal", ...(id ? { id } : {}) }
    const res = await page.request.get(`/api/ai/records?${new URLSearchParams(query)}`, { headers: ai })
    return (await res.json()) as {
      records: { id: string }[]
      record: { id: string; items: { consults?: { note: string }[] }[] }
    }
  }
  const proposal = (await read()).records[0]!.id
  const note = (await read(proposal)).record.items[0]!.consults![0]!.note
  const answers = [{ item: "1", note, text: "短くしました", replace: added("丙") }]
  const done = await aiPerform(
    page,
    { action: "@matomezu/project-glossary:term-answer", args: { proposal, answers } },
    ai,
  )
  expect(done.ok, JSON.stringify(done)).toBe(true)
  await expect(band).toHaveCount(0)
  await expect(detail("丙")).toContainText("短くしました")
  await page.screenshot({ path: "test-results/project-glossary-answered.png" })

  // 後ろのコントロールセンターにも道具の輪が在るので、上のスクリーンの輪（後に並ぶ）を押す
  const wheel = page.locator("button[data-tool]").last()
  await wheel.click()
  await detail("丙").getByText("名前に使う").click()
  await tellStand(page).getByRole("button", { name: "示す", exact: true }).click()
  await expect(band).toBeVisible()
  await wheel.click()
  await page.getByRole("button", { name: "頼むのをやめる" }).click()
  await expect(band).toHaveCount(0)
  await button("丙", "採用する").click()
  await expect(detail("乙語")).toBeVisible()
})

test("用語集のブックを開いていない窓で用語提案のスクリーンを開いても、今の行との差分と、今の用語集との字面の当たりが出る", async ({
  page,
}) => {
  const project = await newProject(page)
  const switched = { project: project.id, state: "on" }
  expect((await userPerform(page, "@matomezu/project-glossary:glossary-switch", switched)).ok).toBe(true)
  const glossary = (await storedBooks(page.request)).flatMap(b => b.lineup).find(p => GLOSSARY_TAB.test(p.title ?? ""))!
  const add = (term: string) =>
    userPerform(
      page,
      "@matomezu/project-glossary:term-set",
      { term, meaning: `今の${term}`, category: "" },
      { page: glossary.id },
    )
  expect((await add("郵便")).ok).toBe(true)
  await proposeTerms(page, project, [
    { change: "edit", now: "郵便", meaning: "今の手紙と郵便", reason: "r" },
    added("手紙箱"),
  ])
  // 提案の後に足した用語とも照らす
  expect((await add("手紙")).ok).toBe(true)
  const screen = { i: "c9", d: "@matomezu/project-glossary:term-proposals", p: { project: project.id } }
  await page.goto(placeUrl([controlCenterScreen, screen], ["c1", "c9"]))
  const edited = page.getByRole("region", { name: "郵便", exact: true })
  await expect(edited.getByRole("deletion")).toHaveText("今の郵便")
  await expect(edited.getByRole("insertion")).toHaveText("今の手紙と郵便")
  await expect(edited.locator("ins mark")).toHaveText("手紙と")
  await page.screenshot({ path: "test-results/project-glossary-edit.png" })
  await page.getByRole("navigation", { name: "確認待ち 2" }).getByRole("button", { name: "手紙箱" }).click()
  await expect(page.getByRole("region", { name: "手紙箱" }).getByRole("listitem")).toHaveText(["手紙 — 今の手紙"])
})

test("On の用語集は、ビジターの窓の書庫のプロジェクト情報からも見える", async ({ page, newVisitorPage }) => {
  const project = await newProject(page)
  await proposeTerms(page, project, [added("郵便")])
  const v = await newVisitorPage()
  const info = await openProjectInfo(v)
  await info.getByRole("button", { name: project.name }).dblclick()
  await v.getByRole("tab", { name: GLOSSARY_TAB }).click()
  await expect(v.getByText("まだ用語がありません")).toBeVisible()
  // 書く物と用語提案は出さない
  await expect(v.getByRole("button", { name: /確認待ち/ })).toHaveCount(0)
  await expect(v.getByRole("button", { name: "＋ 用語を足す" })).toHaveCount(0)
  await expect(v.getByRole("button", { name: /語をまとめて直す/ })).toHaveCount(0)
})

test("用語提案の右の詳細の物の無い所を囲んで付けた伝言は、ほかの語を選ぶと消え、元の語に戻ると出る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const project = await newProject(page)
  await proposeTerms(page, project, ["甲語", "乙語"].map(added))
  const info = await openProjectInfo(page)
  await info.getByRole("button", { name: project.name }).dblclick()
  await page.getByRole("tab", { name: GLOSSARY_TAB }).click()
  await page.getByRole("button", { name: "確認待ち 2 →" }).click()
  const list = page.getByRole("navigation", { name: /確認待ち/ })
  await list.getByRole("button", { name: "甲語" }).click()
  const card = page.getByRole("region", { name: "甲語", exact: true })
  await switchTool(page, "@matomezu/base:bird")
  // カードの下の空いた所を囲む
  const box = (await card.boundingBox())!
  await page.mouse.move(box.x + 60, box.y + box.height + 60)
  await page.mouse.down()
  await page.mouse.move(box.x + 100, box.y + box.height + 80, { steps: 4 })
  await page.mouse.up()
  await noteText(tellStand(page)).fill("この語のここ")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toContainText("この語のここ")
  await list.getByRole("button", { name: "乙語" }).click()
  await expect(bubble).toHaveCount(0)
  await list.getByRole("button", { name: "甲語" }).click()
  await expect(bubble).toContainText("この語のここ")
})
