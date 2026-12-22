// お気に入りの星: 形は 1 つで、メニューの行（線）・お気に入りのフォルダ（固定色の金）・一覧の ★（置く側の色）が、塗りと大きさだけを変えて使う（24 の四角）
const STAR = "M12 3l2.7 5.7 6.2.8-4.5 4.3 1.1 6.2-5.5-3-5.5 3 1.1-6.2L3.1 9.5l6.2-.8z"

// お気に入りに追加するコマンドの絵（線の太さと色はメニューが決める）
export const STAR_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={STAR} />
  </svg>
)

// お気に入りのフォルダの絵
export const FavoritesFolderIcon = ({ size = 16 }: { size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none">
    <path d={STAR} fill="#E2AE3C" stroke="#C08C22" strokeLinejoin="round" />
  </svg>
)

// 塗った星（色は currentColor）
export const FilledStar = ({ size = 16 }: { size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
    <path d={STAR} fill="currentColor" />
  </svg>
)

// お気に入りから外すコマンドの絵（一覧の ★ と同じ、塗った星）
export const FILLED_STAR_ICON = <FilledStar />
