package server

// ペアリングしたホストへ送るレシーバー宛ての封筒が添えるアセット（画像）を運ぶ口。封筒の本文には載らない（envelopeBodyMax）ので、封筒には id だけを書き、
// 受けたホストがレシーバーを行う前に、送ったホストの GET /peer/v1/assets/{id}?envelope= から取る。送ったホストは、そのホストへ運んで答えを待っている封筒が
// 名乗った id だけを配る（id を名指すだけで、ほかのアセットを取らせない）。運び終えたら配らない。
// 古い版の相手は assets を捨て、この口も知らないと答える（郵便のレシーバーも無いので、その 1 通は断られる）

import (
	"errors"
	"net/http"
	"net/url"
	"slices"

	"github.com/umaxyon/matomezu/internal/peer"
)

// envelopeAssetsMax は、1 通の封筒が添えられるアセットの数の上限
const envelopeAssetsMax = 10

// lentAssets は、運んで答えを待つ封筒 1 通が、受けるホスト host に配るアセットの id
type lentAssets struct {
	host   string
	assets []string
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
	if len(d.envelope.Assets) == 0 {
		return func() {}
	}
	q := &h.hostQueues
	q.mu.Lock()
	if q.lent == nil {
		q.lent = map[string]lentAssets{}
	}
	q.lent[d.envelope.ID] = lentAssets{host: d.toHost, assets: d.envelope.Assets}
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

// fetchEnvelopeAssets は、ペアリングしたホスト host から届いた封筒 env が添えるアセットのうち、まだ置き場に無い物を、そのホストから取る。
// 取った物は、レシーバーが作ったレコードが指さなければ、次の起動で消える
func (h *Hub) fetchEnvelopeAssets(e *hostEntrance, host string, env Envelope) error {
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
	for _, id := range missing {
		if err := h.fetchPeerAsset(c, base+"/peer/v1/assets/"+id+"?envelope="+url.QueryEscape(env.ID), id); err != nil {
			return err
		}
	}
	return nil
}
