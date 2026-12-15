// 印刷区画 1 つのビューと、印刷区画の数を測るだけのビューが受け取る物の型と、それを PresentationViewExtras（printSheet・printMeasure）に足す宣言

import type { ComponentType } from "react"
import type { Size } from "../../../core/geom"
import type { Page } from "../../../core/schema/book"
import type { PrintMeasured } from "./measures-state"

// 印刷区画 1 つのビュー（プレゼンテーションのビューの定義の printSheet）が受け取る物: ページと、
// そのページを紙の大きさ paper で区切った column 列目・row 行目の印刷区画（0 から）。ビューはページの中身を、ページの原点で描く
// （印刷区画の左上が原点になるようずらし、はみ出した所を切るのは印刷プレビュー）。描く物を、その印刷区画に載る物に絞ってよい。入力は受けない
// ビューを置く原点の入れ物は大きさを持たない。% や inset で広げる物は、ビューが大きさを付けた箱に入れる（入れないと大きさが 0 になる）
export interface PrintSheetProps {
  zoom: number // 描いている倍率（紙の上の 1px が画面の何 px か。画面の上で一定に描く線などに使う）
  page: Page
  column: number
  row: number
  paper: Size
  background: boolean // ページの背景（背景を持つタイプのページの slide）を描くか。印刷で「背景の印刷」が「出さない」のときだけ false
  measured: unknown // 測るだけのビュー（printMeasure）が知らせたデータ（測らないプレゼンテーションと、まだ測っていない間は NOT_MEASURED）
}

// 測るだけのビュー（プレゼンテーションのビューの定義の printMeasure）が受け取る物: ページと、紙の大きさ paper、測った結果を知らせる report。
// ページの中身を見えない所に描いて測り、印刷区画の数（rows。1 列に並べる）と、各印刷区画のビューに渡すデータ（data。印刷区画 1 つのビューの
// measured に届く）を知らせる。測り直すたびに知らせてよい（同じ結果なら並べ直さない）。入力は受けない。
// 縮めて見せる所（スクラップ・サンプルのサムネイルなど。外の要素の transform）にも描くので、長さは紙の上の長さで知らせる（見えている四角を drawnScaleOf で割る）
export interface PrintMeasureProps {
  page: Page
  paper: Size
  report(measured: PrintMeasured): void
}

declare module "../../../core/catalog" {
  interface PresentationViewExtras {
    // 印刷プレビューと印刷で、印刷区画 1 つの中身を描くビュー。無ければ白紙
    printSheet?: ComponentType<PrintSheetProps>
    // 印刷区画の数と切り方を、描いて測ってから決めるプレゼンテーション（マークダウンなど）が、ページごとに測るだけのビュー。印刷プレビューが見えない所に
    // ページ 1 つに 1 回描き、測り終えるまで、そのページの印刷区画は並べない
    printMeasure?: ComponentType<PrintMeasureProps>
  }
}
