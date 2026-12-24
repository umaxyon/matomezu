// 参加の文の、知らせの頭にならない行の印。AI は知らせの頭（matomezu …:）と利用者の頼みの印を行の頭で見分けるので、ほかの者の書いた名前や文が入る行の頭に付ける

// 印（常駐の aiwire.NoHeadMark と同じ）
const NO_HEAD_MARK = "| "

// AI のプログラムや端末が改行と見うる字（常駐の aiwire/notice_marks.go と同じ集合）
const LINE_BREAK = /\r\n|[\n\r\v\f\u0085\u2028\u2029]/

// 文 text のどの行の頭にも印を付けた文（空なら空）
export const markedLines = (text: string): string =>
  text === ""
    ? ""
    : text
        .split(LINE_BREAK)
        .map(line => NO_HEAD_MARK + line)
        .join("\n")
