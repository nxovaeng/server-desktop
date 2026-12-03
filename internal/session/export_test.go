package session

// Test-only accessors for unexported deploy helpers (used by session_test).

type PreflightResultForTest struct {
	Arch             string
	OS               string
	AlreadyInstalled bool
}

func BuildBackendInstallCommandForTest(scriptURL, version string) string {
	return buildBackendInstallCommand(scriptURL, version)
}

func ParseDeployTokenForTest(out string) string {
	return parseDeployToken(out)
}

func ParsePreflightOutputForTest(out string) (PreflightResultForTest, error) {
	res, err := parsePreflightOutput(out)
	return PreflightResultForTest{Arch: res.arch, OS: res.os, AlreadyInstalled: res.alreadyInstalled}, err
}

func NormalizeDeployVersionForTest(version string) (string, error) {
	return normalizeDeployVersion(version)
}
