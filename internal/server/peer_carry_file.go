package server

// ペアリングしたホストへ送るレシーバー宛ての封筒が添える運搬ファイルを運ぶ口。封筒には id だけを書き、受けたホストがレシーバーを行う前に、
// 送ったホストの GET /peer/v1/carry-files/{id}?envelope= から取り、続けて中の物が指すアセットを、封筒のアセットと同じ口から取る（peer_asset.go）。
// 受けるホストは、送ったホストの言う数や大きさを信じず、取りながら数えて上限で断る

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"

	"github.com/umaxyon/matomezu/internal/peer"
	"github.com/umaxyon/matomezu/internal/storage"
)

const (
	carryMax       = 50 << 20 // 1 通が運ぶ運搬ファイルと、中の物が指すアセットの大きさの合計の上限
	carryAssetsMax = 1000     // 運搬ファイル 1 つの中の物が指すアセットの数の上限
)

var (
	errCarryTooLarge = errors.New("it is over 50 MB with its images")
	errCarryBroken   = errors.New("it is not a carry file")
	errCarryOther    = errors.New("the carry file is not the one it told")
)

// carryFileAssets は、運搬ファイルの中身 b の頭に書いた、中の物が指すアセットの id（形に合わなければ errCarryBroken）
func carryFileAssets(b []byte) ([]string, error) {
	var head struct {
		Assets []string `json:"assets"`
	}
	if err := json.Unmarshal(b, &head); err != nil || head.Assets == nil || len(head.Assets) > carryAssetsMax {
		return nil, errCarryBroken
	}
	seen := map[string]bool{}
	for _, id := range head.Assets {
		if !assetIDPattern.MatchString(id) || seen[id] {
			return nil, errCarryBroken
		}
		seen[id] = true
	}
	return head.Assets, nil
}

// putCarryFile は、運搬ファイルの中身 b を置き場に入れ、その id を返す（中の物が指すアセットは assets。もう置き場に在ること）
func (h *Hub) putCarryFile(b []byte, assets []string) (string, error) {
	sum := sha256.Sum256(b)
	id := hex.EncodeToString(sum[:])
	return id, h.store.PutCarryFile(storage.CarryFile{ID: id, Assets: assets, Bytes: b, CreatedAt: stamp()})
}

// peerCarryFile は、運んで答えを待つ封筒（envelope）が添えた運搬ファイルの中身を、その封筒を受けるホストにだけ配る口（ほかは 404）
func (h *Hub) peerCarryFile(w http.ResponseWriter, r *http.Request) {
	from, _ := peer.RequestHost(r)
	id := r.PathValue("id")
	q := &h.hostQueues
	q.mu.Lock()
	l, ok := q.lent[r.URL.Query().Get("envelope")]
	q.mu.Unlock()
	if !ok || l.host != from || l.carryFile == "" || l.carryFile != id {
		http.NotFound(w, nil)
		return
	}
	f, err := h.store.CarryFile(id)
	if err != nil || f == nil {
		http.NotFound(w, nil)
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = w.Write(f.Bytes)
}

// fetchEnvelopeCarryFile は、ペアリングしたホスト host から届いた封筒 env が添える運搬ファイルと、その中の物が指すアセットのうち、まだ置き場に無い物を、そのホストから taken に取る
// （置き場には、レシーバーが受けると決まってから入る）
func (h *Hub) fetchEnvelopeCarryFile(e *hostEntrance, host string, env Envelope, taken *takenFiles) error {
	if env.CarryFile == "" {
		return nil
	}
	// もう置き場に在れば取らない（中の物が指すアセットは、置いたときにそろっている）
	if held, err := h.store.HasCarryFile(env.CarryFile); err != nil || held {
		return err
	}
	c, base, ok := h.peerTarget(e, host)
	if !ok {
		return errors.New("where the host listens is not known")
	}
	c = carrying(c)
	envelope := "?envelope=" + url.QueryEscape(env.ID)
	b, err := fetchPeerBytes(c, base+strings.Replace(peer.CarryFilePath, "{id}", env.CarryFile, 1)+envelope, carryMax)
	if err != nil {
		return err
	}
	if sum := sha256.Sum256(b); hex.EncodeToString(sum[:]) != env.CarryFile {
		return errCarryOther
	}
	assets, err := carryFileAssets(b)
	if err != nil {
		return err
	}
	left := carryMax - len(b)
	for _, id := range assets {
		has, err := h.store.HasAsset(id)
		if err != nil {
			return err
		}
		if has || taken.hasAsset(id) {
			continue
		}
		a, size, err := fetchPeerAsset(c, base+strings.Replace(peer.AssetPath, "{id}", id, 1)+envelope, id, min(left, maxAsset))
		if err != nil {
			return err
		}
		if err := taken.addAsset(a); err != nil {
			return err
		}
		left -= size
	}
	return taken.setCarryFile(storage.CarryFile{ID: env.CarryFile, Assets: slices.Clone(assets), Bytes: b, CreatedAt: stamp()})
}

// fetchPeerBytes は、c で url（ペアリングしたホストの配る口）から中身を取る（most バイトを超えたら errCarryTooLarge）
func fetchPeerBytes(c *http.Client, url string, most int) ([]byte, error) {
	resp, err := c.Get(url)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("it answered %d", resp.StatusCode)
	}
	b, err := io.ReadAll(io.LimitReader(resp.Body, int64(most)+1))
	if err != nil {
		return nil, err
	}
	if len(b) > most {
		return nil, errCarryTooLarge
	}
	return b, nil
}
