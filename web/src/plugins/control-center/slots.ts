// コントロールセンターが開くスロットの名前（control-center の ui で、core/catalog.ts の SlotTable に書き足す）。
// ほかのプラグインは、ここを読まず id で選ぶ
import { kit } from "./kit"

// サイドカラムに並べるウィジェットを置くスロット（利用者パネル・プロジェクトの一覧・参加者リスト・ほかのホストなど）。利用者が並べ替え・隠せる。選んでいる物（PICKED。無ければ NO_STATE）と、狭い窓で自分が隠れているか（hidden）を受け取る
export const SIDE_COLUMN = kit.name("side-column")
// スロット side-column に置くウィジェットの定義に書き足すフィールドの名前（WidgetExtras）。書いた物は、狭い窓では［参加者］のボタンで出し、書かない物は［メニュー］のボタンで出す
export const NARROW_WITH_PARTICIPANTS = kit.name("narrow-with-participants")
// コントロールセンターがスロット side-column に置く、利用者パネルと参加者リストのウィジェットの id
export const USER_PANEL = kit.name("user-panel")
export const PARTICIPANT_LIST = kit.name("participant-list")
// フッタフレームのワークルームの詳しい所（workroom-footer）に、選んでいる物を描くウィジェットを置くスロット。ワークルームのほかの種類のうち、選んだ物の種類を名乗る（forKind）1 つだけを描く。そのレコードの id を受け取る
export const PICKED_DETAIL = kit.name("picked-detail")
// プロジェクトの画面の上の領域に置くウィジェットを置くスロット（タスクボードなど）。何も受け取らない
export const PROJECTS = kit.name("projects")
// ワークルームの枠に、情報の列の右に並べる列のウィジェットを置くスロット（カレントチケット・チケット履歴など）。選んでいるワークルームの id を受け取る
export const WORKROOM_COLUMNS = kit.name("workroom-columns")
// 参加者の一覧の、準備中でない行（空室の行も）の下の 1 行に出すウィジェットを置くスロット（今のタスクなど）。その行のワークルームの id と、管理者かと、在室の状態（occupancy）を受け取る
export const WORKROOM_ROW_LINE = kit.name("workroom-row-line")
// 利用者パネルのボタンの並びのウィジェットを置くスロット。置いた順に、利用者パネルにボタンを並べる（ウィジェットの定義の content-area-tile）。利用者が並べ替え・隠せる。
// ボタンは、コンテンツエリアに画面を出す物（プロジェクト・書庫・郵便箱など）・ダイアログを開く物・左サイドパネルを開け閉めする物（横断検索など）。
// 画面を出す物は、出している 1 つだけが見え、ほかは描いたまま隠す（隠した物の中の、画面いっぱいを使う名乗りは数えない）。フッタフレームを出す画面はメインフレームに、出さない画面はコンテンツエリアの全部に描く。何も受け取らない
export const CONTENT_AREAS = kit.name("content-areas")
// コントロールセンターがスロット content-areas に置く画面のウィジェットの id（プラグイン状態 content-area の値になる）
export const PROJECTS_AREA = kit.name("projects-area")
export const LIBRARY_AREA = kit.name("library-area")
export const MAILBOX_AREA = kit.name("mailbox-area")
export const DEVELOPER_LOG_AREA = kit.name("developer-log-area")
// コントロールセンターがスロット content-areas に置く、横断検索を開け閉めするボタンのウィジェットの id
export const WIDE_SEARCH_TILE = kit.name("wide-search-tile")
// スロット content-areas に置くウィジェットの定義に書き足すフィールドの名前（WidgetExtras。中身は control-center の ui の ContentAreaTile）
export const CONTENT_AREA_TILE = kit.name("content-area-tile")
// フッタフレームの中身のウィジェットを置くスロット。コンテンツエリアに出している画面の定義の footer が名指す 1 つを描く。何も受け取らない
export const FOOTER_FRAMES = kit.name("footer-frames")
// コントロールセンターがスロット footer-frames に置く、選んでいる物の詳しい所のウィジェットの id
export const WORKROOM_FOOTER = kit.name("workroom-footer")
