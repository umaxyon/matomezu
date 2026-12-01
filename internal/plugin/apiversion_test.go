package plugin

import (
	"testing"

	"github.com/Masterminds/semver/v3"
)

func TestAPIVersionIsSemver(t *testing.T) {
	if _, err := semver.StrictNewVersion(APIVersion); err != nil {
		t.Fatalf("api-version.txt is not a semver version: %q", APIVersion)
	}
}
