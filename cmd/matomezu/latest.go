package main

// 新しい版を聞く: npm のレジストリに matomezu の一番新しい版（dist-tags.latest）を HTTP で聞く。npm は起動しない。
// レジストリは npm の設定から決める（internal/npmreg）

import (
	"context"
	"net/http"
	"time"

	"github.com/umaxyon/matomezu/internal/npmreg"
)

// updateCheckEvery は、常駐が自分で新しい版を確かめる間
const updateCheckEvery = 24 * time.Hour

// latestTimeout は、レジストリに聞くのを待つ長さ
const latestTimeout = 10 * time.Second

// latestVersion は、npm の設定 cfg のレジストリの matomezu の一番新しい版
func latestVersion(ctx context.Context, client *http.Client, cfg npmreg.Config) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, latestTimeout)
	defer cancel()
	return cfg.Latest(ctx, client, "matomezu")
}

// latestFor は、今の版 current と比べる、新しい版を聞く口（聞くたびに npm の設定を読み直す。利用者が .npmrc を直したら次から効く）
func latestFor(current string) func(context.Context) (string, bool, error) {
	return func(ctx context.Context) (string, bool, error) {
		v, err := latestVersion(ctx, http.DefaultClient, npmreg.FromEnv())
		if err != nil {
			return "", false, err
		}
		return v, versionLess(current, v), nil
	}
}
