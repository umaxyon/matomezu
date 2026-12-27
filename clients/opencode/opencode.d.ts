// opencode が opencode のプラグインに貸すモジュールのうち、使う所の型
declare module "effect" {
  export const Schema: {
    String: unknown
    Array(item: unknown): unknown
    Struct(fields: Record<string, unknown>): unknown
  }
}

declare module "@opencode/plugin/rpc" {
  export const Rpc: {
    define<T extends { id: string; methods: Record<string, unknown>; events: Record<string, { schema: unknown }> }>(
      definition: T,
    ): T
  }
}

// デスクトップ版のアプリが画面のプラグイン（gui/）に貸すモジュール
declare module "@opencode/plugin" {
  import type { Services } from "./gui/clear"

  const plugin: {
    defineWindow(setup: (ctx: { GetService<K extends keyof Services>(name: K): Services[K] }) => void): unknown
  }
  export default plugin
}
