import { expect, test } from "bun:test"
import { type Ports, readWake, Wakes } from "../../../clients/claude-code/hooks/wakes"

// 偽の口: submit は呼ばれた文と、解く関数を残す。ack は返した結果を残し、down の間は届かない。wait は進めるまで解けない
const world = () => {
  const submits: { text: string; settle: (r: { drop?: string }) => void; reject: () => void }[] = []
  const acks: string[] = []
  const waits: (() => void)[] = []
  const w = { down: false }
  const ports: Ports = {
    submit: text =>
      new Promise((settle, reject) => submits.push({ text, settle, reject: () => reject(new Error("x")) })),
    ack: async (lent, result) => {
      if (w.down) return false
      acks.push(`${lent.line}/${lent.id} ${result}`)
      return true
    },
    wait: () => new Promise(r => waits.push(r)),
  }
  return { w, ports, submits, acks, waits, wakes: new Wakes() }
}
const settled = () => new Promise(r => setImmediate(r))
const dropped = { drop: "the session was stopped and nobody has sent input since" }

test("会話に入った知らせは delivered、例外は failed を返す", async () => {
  const { ports, submits, acks, wakes } = world()
  wakes.take({ line: 1, id: "1", text: "a" }, ports)
  wakes.take({ line: 1, id: "2", text: "b" }, ports)
  await settled()
  expect(acks).toEqual([])
  submits[0]?.settle({})
  submits[1]?.reject()
  await settled()
  expect(acks).toEqual(["1/1 delivered", "1/2 failed"])
})

test("捨てられた知らせは held を返し、次のターンが始まったら順に failed を返す", async () => {
  const { ports, submits, acks, wakes } = world()
  wakes.take({ line: 1, id: "1", text: "a" }, ports)
  wakes.take({ line: 1, id: "2", text: "b" }, ports)
  for (const s of submits) s.settle(dropped)
  await settled()
  expect(acks.splice(0)).toEqual(["1/1 held", "1/2 held"])
  // 常駐が立て直されて届き直しても、会話には入れず held を返し直す
  wakes.take({ line: 7, id: "2", text: "b" }, ports)
  await settled()
  expect(acks.splice(0)).toEqual(["7/2 held"])
  expect(submits.length).toBe(2)
  wakes.turnStarted("hello")
  await settled()
  expect(acks).toEqual(["1/1 failed", "1/2 failed", "7/2 failed"])
  // 流し直された知らせは、もう一度会話に入れる
  wakes.take({ line: 1, id: "1", text: "a" }, ports)
  expect(submits.length).toBe(3)
})

test("ターンの間に捨てられたと分かった知らせは、ターンの終わりに返す", async () => {
  const { ports, submits, acks, wakes } = world()
  wakes.take({ line: 1, id: "1", text: "a" }, ports)
  wakes.turnStarted("hello")
  submits[0]?.settle(dropped)
  await settled()
  wakes.returnDropped()
  await settled()
  expect(acks).toEqual(["1/1 held", "1/1 failed"])
})

test("1 つの入力にまとめられた知らせは、submit が解けなくても delivered を返す。同じ文は 1 つずつ数える", async () => {
  const { ports, submits, acks, wakes } = world()
  for (const [i, text] of ["a\nx", "b", "b"].entries()) wakes.take({ line: 1, id: String(i), text }, ports)
  wakes.turnStarted("a\nx\nb")
  submits[1]?.settle({})
  await settled()
  expect(acks).toEqual(["1/0 delivered", "1/1 delivered"])
})

test("常駐が立て直されてもう一度届いた知らせは、二度入れず、結果は新しい番号にも返す", async () => {
  const { ports, submits, acks, wakes } = world()
  // 一緒に届いた 2 つが、同じ番号の通り道で別々に届き直す
  wakes.take({ line: 1, id: "1", text: "a\nb", with: ["2"] }, ports)
  wakes.take({ line: 1, id: "1", text: "a" }, ports)
  wakes.take({ line: 1, id: "2", text: "b" }, ports)
  expect(submits.length).toBe(1)
  // 同じ文の別の知らせは入れる
  wakes.take({ line: 1, id: "3", text: "b" }, ports)
  expect(submits.length).toBe(2)
  submits[0]?.settle({})
  await settled()
  expect(acks).toEqual(["1/1 delivered", "1/1 delivered", "1/2 delivered"])
})

test("渡せたと返したすぐあとに同じ知らせが届いたら返し直し、番号だけ同じ別の知らせは入れる", async () => {
  const { ports, submits, acks, waits, wakes } = world()
  wakes.take({ line: 4, id: "1", text: "a" }, ports)
  submits[0]?.settle({})
  await settled()
  wakes.take({ line: 1, id: "1", text: "a" }, ports)
  wakes.take({ line: 1, id: "1", text: "c" }, ports)
  await settled()
  expect(acks).toEqual(["4/1 delivered", "1/1 delivered"])
  expect(submits.map(s => s.text)).toEqual(["a", "c"])
  waits[0]?.()
  await settled()
  wakes.take({ line: 1, id: "1", text: "a" }, ports)
  expect(submits.length).toBe(3)
})

test("結果が常駐に届かなければ、間を置いて返し直す", async () => {
  const { w, ports, submits, acks, waits, wakes } = world()
  w.down = true
  wakes.take({ line: 1, id: "1", text: "a" }, ports)
  submits[0]?.reject()
  await settled()
  expect(acks).toEqual([])
  w.down = false
  for (const go of waits) go()
  await settled()
  expect(acks).toEqual(["1/1 failed"])
})

test("held が届かないうちに会話が動いたら、failed だけを返す", async () => {
  const { w, ports, submits, acks, waits, wakes } = world()
  w.down = true
  wakes.take({ line: 1, id: "1", text: "a" }, ports)
  submits[0]?.settle(dropped)
  await settled()
  w.down = false
  wakes.turnStarted("hello")
  for (const go of waits) go()
  await settled()
  expect(acks).toEqual(["1/1 failed"])
})

test("watch の行を読み戻す", () => {
  expect(readWake('{"line":3,"id":"12","text":"a\\nb "}')).toEqual({ line: 3, id: "12", text: "a\nb" })
  expect(readWake('{"line":3,"id":"12","text":"a","with":["13"]}')).toEqual({
    line: 3,
    id: "12",
    text: "a",
    with: ["13"],
  })
  expect(readWake('"a\\nb"')).toBe("a\nb")
  for (const bad of ["", "x", "null", '""', "{}", '{"line":1,"id":"1","text":" "}'])
    expect(readWake(bad)).toBeUndefined()
})
