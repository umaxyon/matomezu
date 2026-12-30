package server

// ペアリングしたホストへ送るレシーバー宛ての封筒が添えるアセット（画像）を運ぶ口。封筒の本文には載らない（envelopeBodyMax）ので、封筒には id だけを書き、
// 受けたホストがレシーバーを行う前に、送ったホストの GET /peer/v1/assets/{id}?envelope= から取る。送ったホストは、そのホストへ運んで答えを待っている封筒が
// 名乗った id だけを配る（id を名指すだけで、ほかのアセットを取らせない）。運び終えたら配らない

import (
	"errors"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/internal/peer"
)

const (
	envelopeAssetsMax = 10 // 1 通の封筒が添えられるアセットの数の上限
	// アセットを添えた封筒を運ぶ頼みと、受けたホストがそのアセットを取る頼みの上限（ほかの頼みは peerAskTimeout）。
	// 受けたホストは、アセットを取り終えてから答えるので、大きな画像を何枚も添えた 1 通でも切れない長さにする
	peerCarryTimeout = 3 * time.Minute
)

// carrying は、ペアリングしたホストへ頼む client c（peerTarget。相手が張った接続の上のこともある）を、アセットを添えた封筒を運ぶ・そのアセットを取る頼みの上限にした物
func carrying(c *http.Client) *http.Client {
	long := *c
	long.Timeout = peerCarryTimeout
	return &long
}

// lentAssets は、運んで答えを待つ封筒 1 通が、受けるホスト host に配るアセットの id
type lentAssets struct {
	host      string
	assets    []string
	carryFile string // 添える運搬ファイルの id（無ければ空。中の物が指すアセットは assets に入る）
}

// fitsAssets は、封筒の添えるアセットの id の並びが形に合うか（数が上限まで・どれもアセットの id の形・重ならない）
func fitsAssets(ids []string) bool {
	if len(ids) > envelopeAssetsMax {
		return false
	}
	for i, id := range ids {
		if !assetIDPattern.MatchString(id) || slices.Contains(ids[:i], id) {
			return false
		}
	}
	return true
}

// lendAssets は、ほかのホストへ運ぶ 1 通 d が添えるアセットを、運んで答えを待つ間だけ配れるようにする。返す関数で配るのをやめる
func (h *Hub) lendAssets(d delivery) func() {
	if len(d.envelope.Assets) == 0 && d.envelope.CarryFile == "" {
		return func() {}
	}
	assets := d.envelope.Assets
	if d.envelope.CarryFile != "" {
		// 読めなければ、受けるホストが取れずに断る
		if inside, err := h.store.AssetsOfCarryFile(d.envelope.CarryFile); err == nil {
			assets = append(slices.Clone(assets), inside...)
		}
	}
	q := &h.hostQueues
	q.mu.Lock()
	if q.lent == nil {
		q.lent = map[string]lentAssets{}
	}
	q.lent[d.envelope.ID] = lentAssets{host: d.toHost, assets: assets, carryFile: d.envelope.CarryFile}
	q.mu.Unlock()
	return func() {
		q.mu.Lock()
		delete(q.lent, d.envelope.ID)
		q.mu.Unlock()
	}
}

// peerAsset は、運んで答えを待つ封筒（envelope）が名乗ったアセットの中身を、その封筒を受けるホストにだけ配る口（ほかは 404）
func (h *Hub) peerAsset(w http.ResponseWriter, r *http.Request) {
	from, _ := peer.RequestHost(r)
	id := r.PathValue("id")
	q := &h.hostQueues
	q.mu.Lock()
	l, ok := q.lent[r.URL.Query().Get("envelope")]
	q.mu.Unlock()
	if !ok || l.host != from || !slices.Contains(l.assets, id) {
		http.NotFound(w, nil)
		return
	}
	a, err := h.Asset(id)
	if err != nil || a == nil {
		http.NotFound(w, nil)
		return
	}
	w.Header().Set("Content-Type", a.Mime)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = w.Write(a.Bytes)
}

// fetchEnvelopeAssets は、ペアリングしたホスト host から届いた封筒 env が添えるアセットのうち、まだ置き場に無い物を、そのホストから taken に取る（置き場には、レシーバーが受けると決まってから入る）
func (h *Hub) fetchEnvelopeAssets(e *hostEntrance, host string, env Envelope, taken *takenFiles) error {
	var missing []string
	for _, id := range env.Assets {
		if a, err := h.Asset(id); err != nil || a == nil {
			missing = append(missing, id)
		}
	}
	if len(missing) == 0 {
		return nil
	}
	c, base, ok := h.peerTarget(e, host)
	if !ok {
		return errors.New("where the host listens is not known")
	}
	c = carrying(c)
	for _, id := range missing {
		a, _, err := fetchPeerAsset(c, base+strings.Replace(peer.AssetPath, "{id}", id, 1)+"?envelope="+url.QueryEscape(env.ID), id, maxAsset)
		if err != nil {
			return err
		}
		if err := taken.addAsset(a); err != nil {
			return err
		}
	}
	return nil
}
