package session

import (
	"context"
	"errors"
	"fmt"
	"net"
	"regexp"
	"strings"
	"sync"
	"time"

	"xray-panel-desktop/internal/apiclient"
	"xray-panel-desktop/internal/local"
	"xray-panel-desktop/internal/store"
	"xray-panel-desktop/internal/tunnel"
)

const DefaultBackendUpdateScriptURL = "https://raw.githubusercontent.com/nxovaeng/apiserver/main/scripts/install.sh"

var ansiEscapeRegex = regexp.MustCompile(`\x1b\[[0-9;?]*[a-zA-Z]`)

// BackendUpdateResult reports the outcome of upgrading xray-panel-server over the SSH tunnel.
type BackendUpdateResult struct {
	Success  bool             `json:"success"`
	ExitCode int              `json:"exit_code"`
	Output   string           `json:"output"`
	Error    string           `json:"error,omitempty"`
	Status   ConnectionStatus `json:"status"`
}

// ConnectionStatus reports current connection state for the active server profile.
type ConnectionStatus struct {
	Connected        bool   `json:"connected"`
	ProfileID        string `json:"profile_id"`
	ProfileName      string `json:"profile_name"`
	Mode             string `json:"mode"`
	LatencyMs        int64  `json:"latency_ms"`
	SSHFingerprint   string `json:"ssh_fingerprint,omitempty"`
	ServerVersion    string `json:"server_version,omitempty"`
	TokenName        string `json:"token_name,omitempty"`
	ServerPublicHost string `json:"server_public_host,omitempty"`
	SubDomain        string `json:"sub_domain,omitempty"`
	SubPath          string `json:"sub_path,omitempty"`
	PanelTitle       string `json:"panel_title,omitempty"`
	Warning          string `json:"warning,omitempty"`
}

// Manager coordinates profile switching, SSH tunnel lifecycles, and API handshake verification.
type Manager struct {
	mu        sync.RWMutex
	connectMu sync.Mutex
	store     *store.ProfileStore
	profile   *store.ServerProfile
	secrets   *store.ProfileSecrets
	tun       *tunnel.Tunnel
	client    *apiclient.Client
	status    ConnectionStatus
}

func NewManager(profileStore *store.ProfileStore) *Manager {
	return &Manager{store: profileStore}
}

// Connect establishes a direct or SSH-tunneled session to profileID and verifies the Bearer token.
// It is serialized with a dedicated mutex: two concurrent Connect calls run one after
// the other instead of each building a tunnel and leaking the first one.
func (m *Manager) Connect(ctx context.Context, profileID string, trustTOFU bool) (*ConnectionStatus, error) {
	m.connectMu.Lock()
	defer m.connectMu.Unlock()
	return m.connectLocked(ctx, profileID, trustTOFU)
}

// buildTunnelConfig maps a profile + its secrets to a tunnel.Config.
func buildTunnelConfig(profile *store.ServerProfile, secrets *store.ProfileSecrets, trustTOFU bool, onFirstFingerprint func(string)) tunnel.Config {
	return tunnel.Config{
		Host:                profile.SSHHost,
		Port:                profile.SSHPort,
		User:                profile.SSHUser,
		AuthMethod:          tunnel.AuthMethod(profile.SSHAuthType),
		KeyPath:             profile.SSHKeyPath,
		KeyPEM:              secrets.SSHKeyPEM,
		KeyPassphrase:       secrets.SSHKeyPassphrase,
		Password:            secrets.SSHPassword,
		ExpectedFingerprint: profile.SSHFingerprint,
		TrustOnFirstUse:     trustTOFU,
		OnFirstFingerprint:  onFirstFingerprint,
	}
}

// connectLocked is Connect without the connectMu; callers must hold it.
func (m *Manager) connectLocked(ctx context.Context, profileID string, trustTOFU bool) (*ConnectionStatus, error) {
	profile, secrets, err := m.store.Get(profileID)
	if err != nil {
		return nil, err
	}
	if secrets.APIToken == "" {
		return nil, errors.New("profile is missing API token")
	}

	m.disconnectLocked()

	var newTun *tunnel.Tunnel
	var baseURL string
	var dialCtx apiclient.DialContextFunc
	var warning string
	var savedFP string

	if profile.Mode == store.ModeSSHTunnel {
		tunCfg := buildTunnelConfig(profile, secrets, trustTOFU, func(fp string) {
			savedFP = fp
		})

		newTun, err = tunnel.Connect(tunCfg)
		if err != nil {
			return nil, err
		}

		// NOTE: the TOFU fingerprint captured in savedFP is NOT persisted here.
		// It is only written to the profile after VerifyAuth succeeds below,
		// so a failed token check cannot pin a fingerprint for a host we
		// never authenticated against.
		bindHost := profile.RemoteBindHost
		if bindHost == "" {
			bindHost = "127.0.0.1"
		}
		port := profile.RemotePanelPort
		if port <= 0 {
			port = 8082
		}
		baseURL = fmt.Sprintf("http://%s", net.JoinHostPort(bindHost, fmt.Sprintf("%d", port)))
		dialCtx = newTun.DialContext
	} else {
		urlCheck, err := local.ValidateDirectURL(profile.DirectURL)
		if err != nil {
			return nil, err
		}
		if urlCheck.RequiresHTTPSWarn && !profile.AllowInsecureHTTP {
			return nil, errors.New("refusing plaintext http:// connection to non-local host without explicit allow_insecure_http")
		}
		if urlCheck.RequiresHTTPSWarn {
			warning = "当前使用明文 HTTP 直连公网节点，建议切换为 SSH 隧道或 HTTPS 域名"
		}
		baseURL = urlCheck.NormalizedURL
	}

	client := apiclient.NewClient(baseURL, secrets.APIToken, dialCtx)

	start := time.Now()
	verify, err := client.VerifyAuth(ctx)
	rtt := time.Since(start).Milliseconds()
	if err != nil {
		if newTun != nil {
			_ = newTun.Close()
		}
		return nil, fmt.Errorf("token verification failed: %w", err)
	}

	if newTun != nil && newTun.LatencyMs() > 0 && rtt == 0 {
		rtt = newTun.LatencyMs()
	}

	// Token verified: only now is it safe to trust the TOFU fingerprint
	// observed during the SSH handshake.
	if savedFP != "" {
		_ = m.store.UpdateSSHFingerprint(profile.ID, savedFP)
		profile.SSHFingerprint = savedFP
	}

	_ = m.store.SetActive(profile.ID)

	st := ConnectionStatus{
		Connected:        true,
		ProfileID:        profile.ID,
		ProfileName:      profile.Name,
		Mode:             string(profile.Mode),
		LatencyMs:        rtt,
		SSHFingerprint:   profile.SSHFingerprint,
		ServerVersion:    verify.Version,
		TokenName:        verify.TokenName,
		ServerPublicHost: verify.ServerPublicHost,
		SubDomain:        verify.SubDomain,
		SubPath:          verify.SubPath,
		PanelTitle:       verify.PanelTitle,
		Warning:          warning,
	}

	m.mu.Lock()
	m.profile = profile
	m.secrets = secrets
	m.tun = newTun
	m.client = client
	m.status = st
	m.mu.Unlock()

	return &st, nil
}

// Disconnect closes any active SSH tunnel and clears the active session client.
// It takes the same connectMu as Connect so a disconnect racing a connect
// cannot tear down a tunnel the connect just established.
func (m *Manager) Disconnect() {
	m.connectMu.Lock()
	defer m.connectMu.Unlock()
	m.disconnectLocked()
}

// disconnectLocked is Disconnect without the connectMu; callers must hold it.
func (m *Manager) disconnectLocked() {
	m.mu.Lock()
	tun := m.tun
	m.tun = nil
	m.client = nil
	m.profile = nil
	m.secrets = nil
	m.status = ConnectionStatus{Connected: false}
	m.mu.Unlock()

	if tun != nil {
		_ = tun.Close()
	}
}

// Client returns the active apiclient.Client or an error if not connected.
func (m *Manager) Client() (*apiclient.Client, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	if m.client == nil {
		return nil, errors.New("not connected to any server profile")
	}
	return m.client, nil
}

// Status returns a snapshot of the current connection status.
func (m *Manager) Status() ConnectionStatus {
	m.mu.RLock()
	defer m.mu.RUnlock()
	st := m.status
	if m.tun != nil && !m.tun.IsConnected() {
		st.Connected = false
	}
	return st
}

// TestLatency measures `/api/v1/health` roundtrip on the active session.
func (m *Manager) TestLatency(ctx context.Context) (int64, error) {
	client, err := m.Client()
	if err != nil {
		return 0, err
	}
	start := time.Now()
	if _, err := client.Health(ctx); err != nil {
		return 0, err
	}
	rtt := time.Since(start).Milliseconds()

	m.mu.Lock()
	m.status.LatencyMs = rtt
	m.mu.Unlock()
	return rtt, nil
}

// RestartPanelAndReconnect triggers panel restart and waits for health + tunnel recovery.
func (m *Manager) RestartPanelAndReconnect(ctx context.Context) (*ConnectionStatus, error) {
	m.mu.RLock()
	client := m.client
	prof := m.profile
	m.mu.RUnlock()

	if client == nil || prof == nil {
		return nil, errors.New("not connected to any server profile")
	}

	if _, err := client.RestartPanel(ctx); err != nil {
		return nil, err
	}

	// Allow backend 500ms restart delay to begin
	select {
	case <-ctx.Done():
		return nil, ctx.Err()
	case <-time.After(1500 * time.Millisecond):
	}

	waitCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()

	return m.refreshOrReconnect(waitCtx, prof.ID, client)
}

// UpdateBackendViaSSH executes the server install.sh update command over the active SSH tunnel,
// then waits for the restarted backend API to come back healthy and refreshes ServerVersion.
func (m *Manager) UpdateBackendViaSSH(ctx context.Context) (*BackendUpdateResult, error) {
	m.mu.RLock()
	client := m.client
	prof := m.profile
	tun := m.tun
	m.mu.RUnlock()

	if client == nil || prof == nil {
		return nil, errors.New("not connected to any server profile")
	}
	if prof.Mode != store.ModeSSHTunnel || tun == nil {
		return nil, errors.New("仅 SSH 隧道连接模式支持执行 SSH 在线更新")
	}
	if !tun.IsConnected() {
		return nil, errors.New("SSH 隧道已断开，请先重新连接")
	}

	rawOut, exitCode, runErr := tun.RunCommand(ctx, buildBackendUpdateCommand(DefaultBackendUpdateScriptURL))
	cleanOut := stripANSI(strings.TrimSpace(rawOut))
	if runErr != nil {
		errMsg := fmt.Sprintf("SSH 在线更新失败 (exit=%d): %v", exitCode, runErr)
		return &BackendUpdateResult{
			Success:  false,
			ExitCode: exitCode,
			Output:   cleanOut,
			Error:    errMsg,
			Status:   m.Status(),
		}, nil
	}

	waitCtx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()

	st, refreshErr := m.refreshOrReconnect(waitCtx, prof.ID, client)
	if refreshErr != nil {
		return &BackendUpdateResult{
			Success:  true,
			ExitCode: 0,
			Output:   cleanOut,
			Error:    "更新命令已执行，但等待面板重连失败: " + refreshErr.Error(),
			Status:   m.Status(),
		}, nil
	}

	return &BackendUpdateResult{
		Success:  true,
		ExitCode: 0,
		Output:   cleanOut,
		Status:   *st,
	}, nil
}

func (m *Manager) refreshOrReconnect(ctx context.Context, profileID string, client *apiclient.Client) (*ConnectionStatus, error) {
	if _, err := client.WaitForHealthy(ctx, time.Second); err == nil {
		start := time.Now()
		if verify, vErr := client.VerifyAuth(ctx); vErr == nil {
			rtt := time.Since(start).Milliseconds()
			m.mu.Lock()
			if m.profile != nil && m.profile.ID == profileID {
				m.status.Connected = true
				m.status.LatencyMs = rtt
				m.status.ServerVersion = verify.Version
				m.status.TokenName = verify.TokenName
				m.status.ServerPublicHost = verify.ServerPublicHost
				m.status.SubDomain = verify.SubDomain
				m.status.SubPath = verify.SubPath
				m.status.PanelTitle = verify.PanelTitle
			}
			st := m.status
			m.mu.Unlock()
			return &st, nil
		}
	}

	// Re-establish session (rebuilds SSH tunnel if needed)
	return m.Connect(ctx, profileID, false)
}

func buildBackendUpdateCommand(scriptURL string) string {
	return fmt.Sprintf(`set -e
TMP_SCRIPT="$(mktemp /tmp/xray-panel-install.XXXXXX.sh)"
trap 'rm -f "$TMP_SCRIPT"' EXIT
if command -v curl >/dev/null 2>&1; then
  curl -fsSL %q -o "$TMP_SCRIPT"
elif command -v wget >/dev/null 2>&1; then
  wget -qO "$TMP_SCRIPT" %q
else
  echo "ERR: curl or wget is required" >&2
  exit 127
fi
chmod +x "$TMP_SCRIPT"
if [ "$(id -u)" -eq 0 ]; then
  bash "$TMP_SCRIPT" update
elif command -v sudo >/dev/null 2>&1 && sudo -n true 2>/dev/null; then
  sudo -n bash "$TMP_SCRIPT" update
else
  echo "ERR: 需要 root 权限或免密 sudo 才能在线更新后端服务" >&2
  exit 1
fi`, scriptURL, scriptURL)
}

// buildBackendInstallCommand mirrors buildBackendUpdateCommand for a first
// install: same temp download + root elevation, but runs `install` and pins
// the Release version through XRAY_PANEL_SERVER_VERSION (validated beforehand).
func buildBackendInstallCommand(scriptURL, version string) string {
	return fmt.Sprintf(`set -e
TMP_SCRIPT="$(mktemp /tmp/xray-panel-install.XXXXXX.sh)"
trap 'rm -f "$TMP_SCRIPT"' EXIT
if command -v curl >/dev/null 2>&1; then
  curl -fsSL %q -o "$TMP_SCRIPT"
elif command -v wget >/dev/null 2>&1; then
  wget -qO "$TMP_SCRIPT" %q
else
  echo "ERR: curl or wget is required" >&2
  exit 127
fi
chmod +x "$TMP_SCRIPT"
if [ "$(id -u)" -eq 0 ]; then
  XRAY_PANEL_SERVER_VERSION=%q bash "$TMP_SCRIPT" install
elif command -v sudo >/dev/null 2>&1 && sudo -n true 2>/dev/null; then
  sudo -n XRAY_PANEL_SERVER_VERSION=%q bash "$TMP_SCRIPT" install
else
  echo "ERR: 需要 root 权限或免密 sudo 才能部署后端服务" >&2
  exit 1
fi`, scriptURL, scriptURL, version, version)
}

// buildPreflightCommand probes a fresh host before install: supported OS +
// arch, root or passwordless sudo, port 8082 free, and whether the backend
// is already installed. It prints exactly one marker line:
// PRECHECK_OK arch=<arch> os=<id>, PRECHECK_ALREADY_INSTALLED, or
// PRECHECK_FAIL:<reason>.
func buildPreflightCommand() string {
	return `set -e
arch="$(uname -m)"
case "$arch" in
  x86_64) arch=amd64 ;;
  aarch64) arch=arm64 ;;
  *) echo "PRECHECK_FAIL:unsupported arch: $arch"; exit 0 ;;
esac
if [ -f /etc/os-release ]; then
  . /etc/os-release
else
  echo "PRECHECK_FAIL:cannot detect OS"; exit 0
fi
case "${ID:-}" in
  ubuntu|debian|centos|rocky|almalinux|alpine) ;;
  *) echo "PRECHECK_FAIL:unsupported OS: ${ID:-unknown}"; exit 0 ;;
esac
if [ "$(id -u)" -ne 0 ] && ! (command -v sudo >/dev/null 2>&1 && sudo -n true 2>/dev/null); then
  echo "PRECHECK_FAIL:need root or passwordless sudo"; exit 0
fi
if command -v ss >/dev/null 2>&1 && ss -ltn 2>/dev/null | grep -q ':8082 '; then
  echo "PRECHECK_FAIL:port 8082 already in use"; exit 0
fi
if command -v systemctl >/dev/null 2>&1 && systemctl is-active --quiet xray-panel-server 2>/dev/null; then
  echo "PRECHECK_ALREADY_INSTALLED"; exit 0
fi
echo "PRECHECK_OK arch=$arch os=$ID"`
}

type preflightResult struct {
	arch             string
	os               string
	alreadyInstalled bool
}

// parsePreflightOutput interprets the output of buildPreflightCommand.
func parsePreflightOutput(out string) (preflightResult, error) {
	for _, line := range strings.Split(out, "\n") {
		line = strings.TrimSpace(line)
		switch {
		case line == "PRECHECK_ALREADY_INSTALLED":
			return preflightResult{alreadyInstalled: true}, nil
		case strings.HasPrefix(line, "PRECHECK_FAIL:"):
			return preflightResult{}, errors.New(strings.TrimSpace(strings.TrimPrefix(line, "PRECHECK_FAIL:")))
		case strings.HasPrefix(line, "PRECHECK_OK"):
			res := preflightResult{}
			for _, field := range strings.Fields(line) {
				if kv := strings.SplitN(field, "=", 2); len(kv) == 2 {
					switch kv[0] {
					case "arch":
						res.arch = kv[1]
					case "os":
						res.os = kv[1]
					}
				}
			}
			return res, nil
		}
	}
	return preflightResult{}, errors.New("预检输出无法识别")
}

var deployTokenMarkerRegex = regexp.MustCompile(`XRAY_PANEL_DEPLOY_TOKEN=(xrp_[A-Za-z0-9_-]+)`)
var deployTokenLineRegex = regexp.MustCompile(`(?m)^Token:\s+(xrp_\S+)\s*$`)

var deployVersionRegex = regexp.MustCompile(`^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$`)

// parseDeployToken extracts the initial API token from install output,
// preferring the machine-readable XRAY_PANEL_DEPLOY_TOKEN marker.
func parseDeployToken(out string) string {
	if m := deployTokenMarkerRegex.FindStringSubmatch(out); m != nil {
		return m[1]
	}
	if m := deployTokenLineRegex.FindStringSubmatch(out); m != nil {
		return m[1]
	}
	return ""
}

// normalizeDeployVersion validates the requested Release version:
// "" or "latest" means the latest Release, otherwise a vX.Y.Z tag.
func normalizeDeployVersion(version string) (string, error) {
	v := strings.TrimSpace(version)
	if v == "" || v == "latest" {
		return "latest", nil
	}
	if !deployVersionRegex.MatchString(v) {
		return "", fmt.Errorf("无效的版本号: %s (应为 latest 或 vX.Y.Z)", v)
	}
	return v, nil
}

// BackendDeployResult reports the outcome of a first-time backend deploy over SSH.
type BackendDeployResult struct {
	Success          bool             `json:"success"`
	ExitCode         int              `json:"exit_code"`
	Output           string           `json:"output"`
	Error            string           `json:"error,omitempty"`
	AlreadyInstalled bool             `json:"already_installed,omitempty"`
	Status           ConnectionStatus `json:"status"`
}

// DeployBackendViaSSH installs xray-panel-server on a fresh host over SSH:
// preflight, install.sh install from the latest (or pinned) GitHub Release,
// capture of the initial API token into the profile keyring, then connect
// to verify. It uses a dedicated SSH connection and does not depend on an
// existing backend session.
func (m *Manager) DeployBackendViaSSH(ctx context.Context, profileID, version string, trustTOFU bool) (*BackendDeployResult, error) {
	m.connectMu.Lock()
	defer m.connectMu.Unlock()

	version, err := normalizeDeployVersion(version)
	if err != nil {
		return nil, err
	}

	profile, secrets, err := m.store.Get(profileID)
	if err != nil {
		return nil, err
	}
	if profile.Mode != store.ModeSSHTunnel {
		return nil, errors.New("仅 SSH 隧道模式的节点支持部署后端")
	}
	if m.Status().Connected {
		return nil, errors.New("当前已有连接的后端，请先断开连接再部署")
	}

	tun, err := tunnel.Connect(buildTunnelConfig(profile, secrets, trustTOFU, nil))
	if err != nil {
		return nil, err
	}
	defer func() { _ = tun.Close() }()

	// 1. 预检（标记行是唯一结果信号：PRECHECK_FAIL 也以 0 退出，
	// 只有脚本本身执行出错才返回非零退出码）
	preOut, _, preErr := tun.RunCommand(ctx, buildPreflightCommand())
	preOut = stripANSI(strings.TrimSpace(preOut))
	pre, err := parsePreflightOutput(preOut)
	if err != nil {
		// 输出里有 PRECHECK_FAIL 标记：预检执行了并明确不通过，err 就是原因
		if strings.Contains(preOut, "PRECHECK_FAIL:") {
			return &BackendDeployResult{Success: false, ExitCode: 1, Output: preOut, Error: "部署预检不通过: " + err.Error()}, nil
		}
		if preErr != nil {
			return &BackendDeployResult{Success: false, ExitCode: -1, Output: preOut, Error: "部署预检执行失败: " + preErr.Error()}, nil
		}
		return &BackendDeployResult{Success: false, ExitCode: 1, Output: preOut, Error: "部署预检不通过: " + err.Error()}, nil
	}
	if pre.alreadyInstalled {
		return &BackendDeployResult{Success: false, Output: preOut, AlreadyInstalled: true, Error: "目标机已安装并运行 xray-panel-server，无需重复部署；升级请使用 SSH 在线更新"}, nil
	}

	// 2. 安装
	installOut, exitCode, runErr := tun.RunCommand(ctx, buildBackendInstallCommand(DefaultBackendUpdateScriptURL, version))
	installOut = stripANSI(strings.TrimSpace(installOut))
	if runErr != nil {
		return &BackendDeployResult{Success: false, ExitCode: exitCode, Output: installOut, Error: fmt.Sprintf("SSH 首次部署失败 (exit=%d): %v", exitCode, runErr)}, nil
	}
	if strings.Contains(installOut, "XRAY_PANEL_ALREADY_INSTALLED=1") {
		return &BackendDeployResult{Success: false, Output: installOut, AlreadyInstalled: true, Error: "目标机已安装并运行 xray-panel-server，无需重复部署；升级请使用 SSH 在线更新"}, nil
	}

	// 3. 取回初始 Token 并存入 Keyring
	token := parseDeployToken(installOut)
	if token == "" {
		return &BackendDeployResult{Success: false, ExitCode: exitCode, Output: installOut, Error: "安装已完成，但未能从输出中解析出初始 API Token，请在目标机执行 xray-panel-server token list 检查"}, nil
	}
	freshProfile, freshSecrets, err := m.store.Get(profileID)
	if err != nil {
		return nil, err
	}
	freshSecrets.APIToken = token
	if _, err := m.store.Save(*freshProfile, freshSecrets); err != nil {
		return &BackendDeployResult{Success: false, ExitCode: exitCode, Output: installOut, Error: "初始 Token 已生成，但保存到本地 Keyring 失败: " + err.Error()}, nil
	}

	// 4. 连接验证（同时按 Connect 的规则落盘 TOFU 指纹）
	st, err := m.connectLocked(ctx, profileID, trustTOFU)
	if err != nil {
		return &BackendDeployResult{Success: true, ExitCode: exitCode, Output: installOut, Error: "后端已安装且 Token 已保存，但连接验证失败: " + err.Error(), Status: m.Status()}, nil
	}
	return &BackendDeployResult{Success: true, ExitCode: exitCode, Output: installOut, Status: *st}, nil
}

func stripANSI(s string) string {
	return ansiEscapeRegex.ReplaceAllString(s, "")
}
