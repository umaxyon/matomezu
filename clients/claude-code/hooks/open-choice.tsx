// Claude Desktop の文を入力する所の下に、matomezu を開く小さな鳥を出す。押すと、文を入力する所の上に、横（内蔵ブラウザ）で開くか、通常のブラウザで開くかの行が出る。
// 出すか・字・今の様子は matomezu が決める（matomezu claude-code open-choice）。ここは出して、押した事を行うだけ（流れは open-flow.ts）。
// 会話の始まりとターンの終わりに訊き直すので、利用者が設定を変えると、次のターンの終わりに変わる。常駐が立っていない間は、最後の答えのとおりに出す（一度も答えていなければ出す。押すと常駐を立てる）。
// 知らない古い matomezu なら、何も出さない
import { atom, type Hook, type Register, read, update } from "claude-code"
import { BIRD } from "./bird"
import { type Choice, openBeside, type Ports, type Row, readChoice, reopenBeside, WORDS } from "./open-flow"

const OPEN_CHOICE = ["matomezu", "claude-code", "open-choice"]
const OPEN_START = ["matomezu", "claude-code", "open-choice", "--start"]
const OPEN_DONE = ["matomezu", "claude-code", "open-choice", "--done"]
const OPEN_USUAL = ["matomezu", "claude-code", "open-choice", "--usual"]

// LAST は、matomezu が最後に答えた、鳥を出すかと字を、会話をまたいで覚える所の鍵
const LAST = "openChoice"
type Last = Pick<Choice, "show" | "words">

const shown = atom({ plugin: "matomezu", key: "openShown" } as const, false)
const row = atom({ plugin: "matomezu", key: "openRow" } as const, { kind: "closed" })
const words = atom({ plugin: "matomezu", key: "openWords" } as const, WORDS)

type Engine = Parameters<Hook<"turn.complete">>[0]

// learnOpenChoice は、鳥を出すかと字を matomezu に訊き直す（会話の始まりと、ターンの終わりに呼ぶ）
export async function learnOpenChoice($: Engine) {
  await ask($, OPEN_CHOICE)
}

// settleOpenRow は、済んだ事の知らせの行を閉じる（ターンの始まりに呼ぶ。選んでいる途中の行は残す）
export async function settleOpenRow($: Engine) {
  await update($, row, now => (now.kind === "ask" ? now : ({ kind: "closed" } as Row)))
}

// opening は、開いている途中か（その間にもう一度押された物は行わない）
let opening = false

// once は、押した事 work を行い、出す行を替える
async function once($: Engine, work: () => Promise<Row>) {
  if (opening) return
  opening = true
  try {
    const next = await work()
    await update($, row, () => next)
  } finally {
    opening = false
  }
}

// drawOpenChoice は、鳥と行を出す。同じイベントは 1 つの mod で 1 度しか聞けないので、ほかの合図は register.ts が渡す
export function drawOpenChoice(on: Parameters<Register>[0]) {
  on("ui.render", { component: "SessionMode" }, async ($, e, next) => {
    if (e.surface !== "desktop" || !(await read($, shown))) return next(e)
    const { Box, Button, Svg } = $.ui.resolve(e)
    const say = await read($, words)
    // ほかの mod と、アプリ自身の表示を残す
    const beneath = await next(e)
    const press = () =>
      once($, async () => {
        if ((await read($, row)).kind !== "closed") return { kind: "closed" }
        const choice = await ask($, OPEN_CHOICE)
        return choice?.show === false ? { kind: "closed" } : { kind: "ask", usualOpen: choice?.usualOpen === true }
      })
    return (
      <Box gap="sm">
        <Button key="matomezu-bird" label={say.open} onPress={press}>
          <Svg source={BIRD} alt={say.open} width={16} height={16} />
        </Button>
        {beneath}
      </Box>
    )
  })
  on("ui.render", { component: "AbovePrompt" }, async ($, e, next) => {
    const now = await read($, row)
    if (e.surface !== "desktop" || e.props.hasSurvey || now.kind === "closed" || !(await read($, shown))) return next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    const say = await read($, words)
    const beneath = await next(e)
    const mine =
      now.kind === "ask" ? (
        <Box gap="sm">
          <Text dimColor>{say.open}</Text>
          <Button key="matomezu-beside" label={say.beside} onPress={() => once($, () => openBeside(portsOf($)))} />
          {now.usualOpen ? null : (
            <Button key="matomezu-usual" label={say.usual} onPress={() => once($, () => openUsual($))} />
          )}
        </Box>
      ) : now.kind === "fronted" ? (
        <Box gap="sm">
          <Text dimColor>{say.fronted}</Text>
          <Button
            key="matomezu-reopen"
            label={say.reopen}
            onPress={() => once($, () => reopenBeside(portsOf($), now.tab))}
          />
          <Text dimColor>{say.reopenLoses}</Text>
        </Box>
      ) : (
        <Text dimColor>{say[now.kind]}</Text>
      )
    return (
      <Box flexDirection="column">
        {beneath}
        {mine}
      </Box>
    )
  })
}

// ask は、今の様子を matomezu に訊き、鳥を出すかと字を覚える（読めなければ、前に覚えた物のまま null）。more は、会話の id の後ろに足す引数
async function ask($: Engine, argv: readonly string[], ...more: string[]): Promise<Choice | null> {
  try {
    const session = await $.session.id()
    const ran = await $.process.run([...argv, `--session=${session}`, ...more], { env: await $.process.hookEnv() })
    const choice = ran.exitCode === 0 ? readChoice(ran.stdout.trim()) : null
    if (choice === null) return null
    const last = await lastAnswer($)
    // 字が空なら、matomezu は利用者の言語をまだ知らない（前の字のまま出す）
    const said = Object.keys(choice.words ?? {}).length > 0 ? choice.words : last.words
    const now: Last = choice.running ? { show: choice.show, words: said } : last
    await update($, shown, () => now.show !== false)
    if (now.words) await update($, words, was => ({ ...was, ...now.words }))
    if (JSON.stringify(now) !== JSON.stringify(last)) await $.store.set(LAST, now).catch(() => undefined)
    return { ...choice, show: now.show }
  } catch {
    // matomezu が無い
    return null
  }
}

// lastAnswer は、matomezu が最後に答えた、鳥を出すかと字（無い・読めなければ空）
async function lastAnswer($: Engine): Promise<Last> {
  try {
    return ((await $.store.get(LAST)) ?? {}) as Last
  } catch {
    return {}
  }
}

function portsOf($: Engine): Ports {
  return {
    choose: start => ask($, start ? OPEN_START : OPEN_CHOICE),
    done: async tools => {
      await ask($, OPEN_DONE, `--tools=${tools}`)
    },
    tool: async call => {
      const said = await $.tool.call(call as Parameters<Engine["tool"]["call"]>[0])
      if (said.deny !== undefined || said.isError) throw new Error(`${call.tool} did not work`)
      return said.result
    },
  }
}

// openUsual は、通常のブラウザで開く（matomezu open と同じ。常駐が立っていなければ立てる）
async function openUsual($: Engine): Promise<Row> {
  return (await ask($, OPEN_USUAL)) === null ? { kind: "failed" } : { kind: "closed" }
}
