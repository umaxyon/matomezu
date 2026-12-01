package main

import "github.com/Masterminds/semver/v3"

// versionLess は、版 a が b より古いか（semver の順。+ の後ろのビルドの印は比べない）。どちらかが semver の形でなければ文字列で比べる
func versionLess(a, b string) bool {
	av, aerr := semver.StrictNewVersion(a)
	bv, berr := semver.StrictNewVersion(b)
	if aerr != nil || berr != nil {
		return a < b
	}
	return av.LessThan(bv)
}
