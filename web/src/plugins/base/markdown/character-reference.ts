// 文字参照（&amp;・&#38;・&#x26;）を字に読む（Markdown を読むライブラリと同じ読み方）。名前の表のライブラリ（decode-named-character-reference）を読むのはこのファイルだけ
import { decodeNamedCharacterReference } from "decode-named-character-reference"

const REFERENCE = /^&(?:#([0-9]{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z][A-Za-z0-9]{0,31}));/

// 字にならない番号は置き換えの字（U+FFFD）に読む（制御文字・サロゲート・非文字・範囲の外）
const numeric = (code: number): string =>
  code < 9 ||
  code === 11 ||
  (code > 13 && code < 32) ||
  (code > 126 && code < 160) ||
  (code > 55295 && code < 57344) ||
  (code > 64975 && code < 65008) ||
  (code & 65535) === 65535 ||
  (code & 65535) === 65534 ||
  code > 1114111
    ? "�"
    : String.fromCodePoint(code)

// 頭が文字参照でないときの値
export const NO_CHARACTER_REFERENCE = "none"

// text の頭にある文字参照: その原文の字数と、読んだ字
export function readCharacterReference(
  text: string,
): { length: number; value: string } | typeof NO_CHARACTER_REFERENCE {
  const m = REFERENCE.exec(text)
  if (!m) return NO_CHARACTER_REFERENCE
  const [whole, decimal, hex, name] = m
  if (decimal !== undefined) return { length: whole.length, value: numeric(Number.parseInt(decimal, 10)) }
  if (hex !== undefined) return { length: whole.length, value: numeric(Number.parseInt(hex, 16)) }
  const value = decodeNamedCharacterReference(name ?? "")
  return value === false ? NO_CHARACTER_REFERENCE : { length: whole.length, value }
}
