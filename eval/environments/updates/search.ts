// 流れてくるバイトの中に、名前（UTF-8）が在るかを探す。大きな配布物を丸ごとメモリに載せないために、流しながら見る
export class Search {
  readonly missing: Set<string>
  bytes = 0
  #tail = Buffer.alloc(0)
  readonly #keep: number
  readonly #bytes: Map<string, Buffer>

  constructor(names: string[]) {
    this.missing = new Set(names)
    this.#bytes = new Map(names.map(n => [n, Buffer.from(n)]))
    this.#keep = Math.max(1, ...[...this.#bytes.values()].map(b => b.length)) - 1
  }

  push(chunk: Uint8Array): void {
    this.bytes += chunk.length
    const all = Buffer.concat([this.#tail, chunk])
    for (const name of this.missing) if (all.includes(this.#bytes.get(name) as Buffer)) this.missing.delete(name)
    // 塊の境目にまたがる名前のために、終わりを残す
    this.#tail = Buffer.from(all.subarray(Math.max(0, all.length - this.#keep)))
  }

  // 別のファイルに移る。前のファイルの終わりと次の始まりを、つながった字と見ない
  cut(): void {
    this.#tail = Buffer.alloc(0)
  }
}
