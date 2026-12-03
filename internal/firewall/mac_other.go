//go:build !darwin

package firewall

// MacForThisOS は、Mac のファイアウォールが matomezu を止めているかを読む物（Mac のほかは nil）
func MacForThisOS() func() MacState { return nil }
