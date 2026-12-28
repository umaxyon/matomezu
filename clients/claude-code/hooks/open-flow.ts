// matomezu を開くボタン（open-choice.tsx）を押した時の流れ。Claude Code の口には触れず、使う物を Ports で受ける。
// 横（Claude Desktop の内蔵ブラウザ）で開くと、部品のフック（hooks.json の hook pane）が番地に印を足し、その窓から答えを送れるようになる

import type { MatomezuOpenRow, MatomezuOpenWords } from "../types"

// Choice は、matomezu claude-code open-choice の答え（常駐が立っていなければ running だけ）
export type Choice = {
  running: boolean
  show?: boolean
  url?: string
  usualOpen?: boolean
  busy?: boolean
  words?: Record<string, string>
}

export type Row = MatomezuOpenRow

export type Ports = {
  // choose は、常駐の様子を訊く。start なら、立っていない常駐を立てる（読めなければ null）
  choose: (start: boolean) => Promise<Choice | null>
  // done は、横で開く仕事を終えた事と、使った内蔵ブラウザのツールの数を matomezu に知らせる（AI が使った物と数えないように）
  done: (tools: number) => Promise<void>
  // tool は、デスクトップアプリのツールを使う。断られた・失敗したなら投げる
  tool: (call: { tool: string; [arg: string]: string }) => Promise<unknown>
}

const TABS = "mcp__Claude_Browser__tabs_context"
const SELECT = "mcp__Claude_Browser__tabs_select"
const OPEN = "mcp__Claude_Browser__preview_start"
const NAVIGATE = "mcp__Claude_Browser__navigate"
const SHOW = "mcp__ccd_view__show_pane"

// WORDS は、常駐が一度も字を答えていない間の字（常駐が答えた字は、その上に重ねる）
export const WORDS: MatomezuOpenWords = {
  open: "Open matomezu",
  beside: "Open beside the chat",
  usual: "Open in your usual browser",
  fronted: "The tab beside the chat is in front",
  reopen: "Open it again",
  reopenLoses: "Text you have not sent will be lost",
  busy: "The AI is using the browser. Press this after it finishes",
  failed: "Could not open matomezu",
}

// readChoice は、open-choice が出した 1 行を読む（形が違えば null）
export function readChoice(line: string): Choice | null {
  try {
    const got = JSON.parse(line) as Partial<Choice> | null
    return typeof got?.running === "boolean" ? (got as Choice) : null
  } catch {
    return null
  }
}

// Last は、常駐が最後に答えた、鳥を出すかと字
export type Last = Pick<Choice, "show" | "words">

// keptAnswer は、答え choice のあとに覚えておく物。常駐が立っていなければ前のまま。
// 字が空なら、常駐は利用者の言語をまだ知らないので、字だけ前のまま
export function keptAnswer(choice: Choice, last: Last): Last {
  if (!choice.running) return last
  return { show: choice.show, words: Object.keys(choice.words ?? {}).length > 0 ? choice.words : last.words }
}

// openedTab は、内蔵ブラウザのタブの一覧（ツールの返事）から、番地 url の matomezu を開いているタブの id を探す（前に出ている物を先に）。
// 無い・読めないなら null（ほかのページを上書きしないように、新しいタブで開く）
export function openedTab(said: unknown, url: string): string | null {
  const here = placeOf(url)
  const open = tabsIn(said).filter(t => here !== null && placeOf(t.origin) === here)
  return (open.find(t => t.isActive) ?? open[0])?.tabId ?? null
}

type Tab = { tabId: string; origin: string; isActive?: boolean }

// tabsIn は、ツールの返事の文にある一覧の JSON（後ろに、パネルが見えているかの 1 行が付く）
function tabsIn(said: unknown): Tab[] {
  const texts =
    typeof said === "string" ? [said] : Array.isArray(said) ? said.map(b => (b as { text?: unknown })?.text) : []
  for (const text of texts) {
    if (typeof text !== "string") continue
    try {
      const got = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as { tabs?: unknown }
      if (Array.isArray(got.tabs))
        return got.tabs.filter((t): t is Tab => typeof t?.tabId === "string" && typeof t.origin === "string")
    } catch {
      // 一覧でない文
    }
  }
  return []
}

// placeOf は、番地のポート（このマシンの http でなければ null。localhost・127.0.0.1・[::1] は同じ所）
function placeOf(url: string): string | null {
  try {
    const at = new URL(url)
    const own = ["localhost", "127.0.0.1", "[::1]"].includes(at.hostname)
    return at.protocol === "http:" && own ? at.port || "80" : null
  } catch {
    return null
  }
}

// openBeside は、横で開く。開いているタブがあれば、読み直さずに前に出す（書きかけを失わない）
export async function openBeside(ports: Ports): Promise<Row> {
  return beside(ports, async (url, tool) => {
    const tab = openedTab(await tool({ tool: TABS }), url)
    if (tab === null) {
      await tool({ tool: OPEN, url })
      return { kind: "closed" }
    }
    await tool({ tool: SELECT, tabId: tab })
    return { kind: "fronted", tab }
  })
}

// reopenBeside は、前に出したタブ tab を開き直す（送れなくなったタブに、鍵を渡し直す）。タブが閉じられたか、ほかのページに移っていれば、新しいタブで開く
export async function reopenBeside(ports: Ports, tab: string): Promise<Row> {
  return beside(ports, async (url, tool) => {
    const still = tabsIn(await tool({ tool: TABS })).some(t => t.tabId === tab && placeOf(t.origin) === placeOf(url))
    await tool(still ? { tool: NAVIGATE, url, tabId: tab } : { tool: OPEN, url })
    return { kind: "closed" }
  })
}

// beside は、常駐を立てて番地を訊き、open（内蔵ブラウザのツール tool で開く）を行い、アプリのパネルをブラウザに切り替える
async function beside(ports: Ports, open: (url: string, tool: Ports["tool"]) => Promise<Row>): Promise<Row> {
  const choice = await ports.choose(true)
  if (!choice?.url) return { kind: "failed" }
  if (choice.busy) return { kind: "busy" }
  let tools = 0
  try {
    const row = await open(choice.url, call => {
      tools++
      return ports.tool(call)
    })
    // 開くだけでは、パネルがブラウザに切り替わらない。切り替えられなくても、タブは開けている
    await ports.tool({ tool: SHOW, pane: "preview" }).catch(() => undefined)
    return row
  } catch {
    return { kind: "failed" }
  } finally {
    await ports.done(tools)
  }
}
