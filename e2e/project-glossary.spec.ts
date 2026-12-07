// プロジェクト用語集: プロジェクトを作ると Off（隠しページ）で生まれ、プロジェクト設定の全般のタブの「プロジェクト用語集を使う」を On にすると（すぐ書く）、
// 書庫のプロジェクト情報のそのプロジェクトのブックに出る。用語の行は足すボタンと行ごとの ✎ のダイアログで足す・直す・消し、使わない言葉は見出しの右の 1 つの ✎ で一覧をまとめて直す。
// 題の行のスイッチで Off にすると消え、隣のページが開く。ビジターの窓にも見える。
// AI の用語提案は、題の行の「確認待ち N →」から開くスクリーンで 1 語ずつ採用・修正・断る。ビジターの窓には出ない
import { expect, type Page, test } from "./fixtures"
import { aiPerform, joinedAiIn, userPerform } from "./helpers/ai"
import { openLibraryScreen } from "./helpers/library"
import { storedBooks, storedRecords } from "./helpers/stored"
import { CONTROL_CENTER_URL, controlCenterScreen, placeUrl } from "./helpers/url"

type Project = { id: string; name: string }
// ページの名前は作ったときの言葉で付く（AI が作ったプロジェクトは英語）
const GLOSSARY_TAB = /^(プロジェクト用語集|Project glossary)$/
const ADMIN_NOTE_TAB = /^(管理者ノート|Administrator's note)$/
const PROJECT = "@matomezu/taskboard:project"

// プロジェクトを 1 つ作り、その id と名前
async function newProject(page: Page): Promise<Project> {
  await page.goto(CONTROL_CENTER_URL)
  expect((await aiPerform(page, { action: "@matomezu/taskboard:project-add", args: {} })).ok).toBe(true)
  return (await storedRecords<Project>(page.request, PROJECT))[0]!
}

// 書庫の画面で、プロジェクト情報のフォルダの中身を開く
async function openProjectInfo(page: Page) {
  await page.goto("/")
  await openLibraryScreen(page)
  await page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: "プロジェクト情報" }).dblclick()
  return page.getByRole("list", { name: "プロジェクト情報 の中身" })
}

test("設定で On にすると書庫に出て、行と使わない言葉を足す・直す・消せ、題の行で Off にすると消えて隣のページを開く", async ({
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

  // ✎ で直す・消す
  await rows.filter({ hasText: "用語提案" }).getByRole("button", { name: "用語を直す" }).click()
  const edit = page.getByRole("dialog", { name: "用語を直す" })
  await edit.getByRole("textbox", { name: "意味" }).fill("直した意味")
  await edit.getByRole("button", { name: "保存" }).click()
  await expect(rows.filter({ hasText: "用語提案" })).toContainText("直した意味")
  await rows.filter({ hasText: "スクリーン" }).getByRole("button", { name: "用語を直す" }).click()
  await page.getByRole("dialog", { name: "用語を直す" }).getByRole("button", { name: "消す" }).click()
  await expect(rows.filter({ hasText: "スクリーン" })).toHaveCount(0)

  // 使わない言葉は、見出しの右の 1 つの ✎ で一覧をまとめて直す
  await page.getByRole("button", { name: "使わない言葉を直す" }).click()
  const banned = page.getByRole("dialog", { name: "使わない言葉を直す" })
  await banned.getByRole("button", { name: "＋ 語を足す" }).click()
  await banned.getByRole("textbox", { name: "語" }).fill("口")
  await banned.getByRole("textbox", { name: "代わり" }).fill("フィールド")
  await banned.getByRole("button", { name: "＋ 語を足す" }).click()
  await banned.getByRole("textbox", { name: "語" }).nth(1).fill("核")
  await banned.getByRole("button", { name: "保存" }).click()
  await expect(banned).toHaveCount(0)
  await expect(page.getByText("口（フィールド）核")).toBeVisible()
  await page.getByRole("button", { name: "使わない言葉を直す" }).click()
  await banned.getByRole("button", { name: "消す" }).nth(1).click()
  await banned.getByRole("button", { name: "保存" }).click()
  await expect(page.getByText("口（フィールド）", { exact: true })).toBeVisible()
  await expect(page.getByText("核", { exact: true })).toHaveCount(0)
  await page.screenshot({ path: "test-results/project-glossary.png" })

  // 題の行のスイッチで Off にすると、ページが消えて隣のページ（管理者ノート）を開く
  await page.getByRole("switch", { name: "プロジェクト用語集" }).click()
  await expect(page.getByRole("tab", { name: GLOSSARY_TAB })).toHaveCount(0)
  await expect(page.getByRole("tab", { name: ADMIN_NOTE_TAB, selected: true })).toBeVisible()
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
  await term.getByRole("button", { name: "キャンセル" }).click()

  const banned = page.getByRole("dialog", { name: "使わない言葉を直す" })
  await page.getByRole("button", { name: "使わない言葉を直す" }).click()
  await banned.getByRole("button", { name: "＋ 語を足す" }).click()
  await banned.getByRole("textbox", { name: "語" }).fill("口")
  await banned.getByRole("textbox", { name: "代わり" }).fill("フィールド")
  await page.reload()
  await page.getByRole("button", { name: "使わない言葉を直す" }).click()
  await expect(banned.getByRole("textbox", { name: "語" })).toHaveValue("口")
  await expect(banned.getByRole("textbox", { name: "代わり" })).toHaveValue("フィールド")
  await banned.getByRole("button", { name: "保存" }).click()
  await expect(page.getByText("口（フィールド）", { exact: true })).toBeVisible()
  // 保存した書きかけは残らない
  await page.getByRole("button", { name: "使わない言葉を直す" }).click()
  await expect(banned.getByRole("textbox", { name: "語" })).toHaveCount(1)
})

// プロジェクト project の用語集を On にし、ワークルーム sub3 の AI が語 items を提案する
async function proposeTerms(page: Page, project: Project, items: readonly object[]) {
  const on = await userPerform(page, "@matomezu/project-glossary:glossary-switch", { project: project.id, state: "on" })
  expect(on.ok, JSON.stringify(on)).toBe(true)
  const action = "@matomezu/project-glossary:term-propose"
  const made = await aiPerform(page, { action, args: { project: project.id, items } }, await joinedAiIn(page, "sub3"))
  expect(made.ok, JSON.stringify(made)).toBe(true)
}
const added = (term: string) => ({
  change: "add",
  term,
  meaning: `${term}の意味`,
  category: "中身",
  reason: "名前に使う",
})

test("題の行の確認待ちから用語提案のスクリーンを開き、採用・修正して採用・断ると次の語が選ばれ、用語集に入る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const project = await newProject(page)
  await proposeTerms(page, project, [added("郵便箱"), added("郵便"), added("手紙")])
  const info = await openProjectInfo(page)
  await info.getByRole("button", { name: project.name }).dblclick()
  await page.getByRole("tab", { name: GLOSSARY_TAB }).click()
  await page.getByRole("button", { name: "確認待ち 3 →" }).click()

  const detail = (word: string) => page.getByRole("region", { name: word, exact: true })
  await expect(page.getByRole("navigation", { name: "確認待ち 3" }).getByRole("button")).toHaveText([
    /郵便箱/,
    /郵便/,
    /手紙/,
  ])
  await expect(detail("郵便箱")).toContainText("名前に使う")
  await detail("郵便箱").getByRole("button", { name: "採用する" }).click()

  await detail("郵便").getByRole("button", { name: "修正" }).click()
  await detail("郵便").getByRole("textbox", { name: "意味" }).fill("直した意味")
  await detail("郵便").getByRole("combobox", { name: "分類" }).fill("新しい分類")
  await detail("郵便").getByRole("button", { name: "採用する" }).click()

  await detail("手紙").getByRole("button", { name: "断る" }).click()
  await detail("手紙").getByRole("textbox", { name: "理由（任意）" }).fill("郵便で足りる")
  await detail("手紙").getByRole("button", { name: "断る" }).click()
  await expect(page.getByText("確認待ちはありません")).toBeVisible()

  await page.getByRole("button", { name: "閉じる", exact: true }).click()
  await expect(page.getByRole("row").filter({ hasText: "郵便箱の意味" })).toBeVisible()
  await expect(page.getByRole("row").filter({ hasText: "直した意味" })).toBeVisible()
  await expect(page.getByRole("heading", { name: "新しい分類" })).toBeVisible()
  await expect(page.getByRole("button", { name: /確認待ち/ })).toHaveCount(0)
})

test("「この提案の N 語を全部採用」は、書いている途中の語が在る間は押せず、採用できない語が在れば知らせて止め、断ったら残りを全部採用する。意味のバッククォートは等幅で見せる", async ({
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
  const all = (word: string, count: number) =>
    detail(word).getByRole("button", { name: `この提案の ${count} 語を全部採用` })
  await expect(detail("甲語").locator("code")).toHaveText("read_page")
  await page.screenshot({ path: "test-results/project-glossary-adopt-all.png" })
  await all("甲語", 3).click()
  await expect(detail("甲語").getByText("乙語: 同じ用語がもうあります")).toBeVisible()

  const list = page.getByRole("navigation", { name: "確認待ち 3" })
  await list.getByRole("button", { name: /乙語/ }).click()
  await detail("乙語").getByRole("button", { name: "断る" }).click()
  await list.getByRole("button", { name: /甲語/ }).click()
  await expect(all("甲語", 3)).toBeDisabled()
  await list.getByRole("button", { name: /乙語/ }).click()
  await detail("乙語").getByRole("button", { name: "断る" }).click()
  await all("丙語", 2).click()
  await expect(page.getByText("確認待ちはありません")).toBeVisible()
  await page.getByRole("button", { name: "閉じる", exact: true }).click()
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
  await button("甲語", "修正").click()
  await detail("甲語").getByRole("textbox", { name: "用語" }).fill("直した語")
  await detail("甲語").getByRole("combobox", { name: "分類" }).fill("直した分類")
  await list.getByRole("button", { name: "乙語" }).click()
  await button("乙語", "修正").click()
  await expect(detail("乙語").getByRole("textbox", { name: "用語" })).toHaveValue("乙語")
  await button("乙語", "やめる").click()
  await button("乙語", "断る").click()
  await detail("乙語").getByRole("textbox", { name: "理由（任意）" }).fill("書きかけ")
  await list.getByRole("button", { name: "甲語" }).click()
  await expect(detail("甲語").getByRole("textbox", { name: "用語" })).toHaveValue("直した語")
  await expect(detail("甲語").getByRole("combobox", { name: "分類" })).toHaveValue("直した分類")
  // 窓を読み直しても、入力Form を開くと戻る
  await page.reload()
  await button("甲語", "修正").click()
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
    await expect(button(next, "修正")).toBeEnabled()
  }
  await pressTwice("甲語", "採用する", "乙語")
  await button("乙語", "断る").click()
  await pressTwice("乙語", "断る", "丙語")
  await expect(list.getByRole("button")).toHaveText([/丙語/])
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
  await expect(v.getByRole("button", { name: "使わない言葉を直す" })).toHaveCount(0)
  await expect(v.getByRole("switch", { name: "プロジェクト用語集" })).toHaveCount(0)
})
