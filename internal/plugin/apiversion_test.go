package plugin

import "testing"

func TestAPIVersionIsSemver(t *testing.T) {
	if !versionPattern.MatchString(APIVersion) {
		t.Fatalf("api-version.txt is not a semver version: %q", APIVersion)
	}
}
