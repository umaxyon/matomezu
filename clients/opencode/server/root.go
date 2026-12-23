package server

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"
)

// rootTimeout は、一番上の会話を聞く時間の上限（MCP のツールの呼び出しを待たせる）
const rootTimeout = 3 * time.Second

// rootDepth は、親をたどる段数の上限
const rootDepth = 16

// Roots は、opencode の会話の、一番上の会話（サブエージェントの会話なら、それを始めた会話を親へたどった先）を、動いているサーバーに聞いて覚える。
// 会話の置き場はどのサーバーも同じなので、service.json のサーバーは、ほかのサーバーで動く会話の親も答える
type Roots struct {
	path  string            // service.json
	known map[string]string // 聞けた答え（会話 → 一番上の会話）
}

// NewRoots は、service.json（path）のサーバーに聞く Roots
func NewRoots(path string) *Roots {
	return &Roots{path: path, known: map[string]string{}}
}

// Root は、会話 session の一番上の会話の id。親が無いか、聞けなければ session のまま（聞けなかった答えは覚えず、次に聞き直す）
func (r *Roots) Root(session string) string {
	if session == "" {
		return ""
	}
	if root, ok := r.known[session]; ok {
		return root
	}
	ctx, cancel := context.WithTimeout(context.Background(), rootTimeout)
	defer cancel()
	root, err := r.climb(ctx, session)
	if err != nil {
		return session
	}
	r.known[session] = root
	return root
}

// climb は、会話 session から親をたどった、親の無い会話
func (r *Roots) climb(ctx context.Context, session string) (string, error) {
	s, err := readService(r.path)
	if err != nil {
		return "", err
	}
	for range rootDepth {
		parent, err := s.parent(ctx, session)
		if err != nil {
			return "", err
		}
		if parent == "" {
			return session, nil
		}
		session = parent
	}
	return "", fmt.Errorf("more than %d parents", rootDepth)
}

// parent は、サーバー s に聞いた、会話 session の親の会話（無ければ空。フォークした会話には無い）
func (s service) parent(ctx context.Context, session string) (string, error) {
	req, err := s.request(ctx, http.MethodGet, session, "", nil)
	if err != nil {
		return "", err
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return "", fmt.Errorf("the opencode server answered %s", res.Status)
	}
	var got struct {
		Data struct {
			ID       string `json:"id"`
			ParentID string `json:"parentID"`
		} `json:"data"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&got); err != nil {
		return "", err
	}
	if got.Data.ID != session {
		return "", fmt.Errorf("the opencode server did not answer conversation %s", session)
	}
	return got.Data.ParentID, nil
}
