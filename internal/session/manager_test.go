package session_test

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/binary"
	"encoding/json"
	"encoding/pem"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"golang.org/x/crypto/ssh"

	"xray-panel-desktop/internal/apiclient"
	"xray-panel-desktop/internal/session"
	"xray-panel-desktop/internal/store"
)

func TestSessionManagerDirectSwitchAndValidation(t *testing.T) {
	srv1 := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/health":
			_ = json.NewEncoder(w).Encode(apiclient.HealthResponse{Status: "ok", Version: "1.0.0"})
		case "/api/v1/auth/verify":
			_ = json.NewEncoder(w).Encode(apiclient.Envelope[apiclient.AuthVerifyResponse]{
				Success: true,
				Data: apiclient.AuthVerifyResponse{
					Valid: true, TokenID: "t1", TokenName: "work", Version: "1.0.0",
					ServerPublicHost: "node1.example.com", SubPath: "/d", PanelTitle: "Node 1",
				},
			})
		}
	}))
	defer srv1.Close()

	srv2 := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/health":
			_ = json.NewEncoder(w).Encode(apiclient.HealthResponse{Status: "ok", Version: "1.1.0"})
		case "/api/v1/auth/verify":
			_ = json.NewEncoder(w).Encode(apiclient.Envelope[apiclient.AuthVerifyResponse]{
				Success: true,
				Data: apiclient.AuthVerifyResponse{
					Valid: true, TokenID: "t2", TokenName: "mac", Version: "1.1.0",
					ServerPublicHost: "node2.example.com", SubPath: "/vip", PanelTitle: "Node 2",
				},
			})
		}
	}))
	defer srv2.Close()

	vault := store.NewMemoryVault()
	ps := store.NewProfileStore(filepath.Join(t.TempDir(), "profiles.json"), vault)

	p1, err := ps.Save(store.ServerProfile{
		Name: "Node 1", Mode: store.ModeDirect, DirectURL: srv1.URL,
	}, &store.ProfileSecrets{APIToken: "xrp_tok_1"})
	if err != nil {
		t.Fatal(err)
	}
	p2, err := ps.Save(store.ServerProfile{
		Name: "Node 2", Mode: store.ModeDirect, DirectURL: srv2.URL,
	}, &store.ProfileSecrets{APIToken: "xrp_tok_2"})
	if err != nil {
		t.Fatal(err)
	}

	// Non-loopback plaintext HTTP must be blocked unless AllowInsecureHTTP=true
	pPlain, err := ps.Save(store.ServerProfile{
		Name: "Unsafe Public", Mode: store.ModeDirect, DirectURL: "http://example.com:8082",
	}, &store.ProfileSecrets{APIToken: "xrp_tok_3"})
	if err != nil {
		t.Fatal(err)
	}

	mgr := session.NewManager(ps)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	if _, err := mgr.Connect(ctx, pPlain.ID, false); err == nil {
		t.Fatalf("expected plaintext public HTTP direct connection to be blocked")
	}

	st1, err := mgr.Connect(ctx, p1.ID, false)
	if err != nil || !st1.Connected || st1.ServerVersion != "1.0.0" || st1.PanelTitle != "Node 1" {
		t.Fatalf("Connect p1 failed: %+v err=%v", st1, err)
	}

	if rtt, err := mgr.TestLatency(ctx); err != nil || rtt < 0 {
		t.Fatalf("TestLatency failed: rtt=%d err=%v", rtt, err)
	}

	// Switch to Node 2
	st2, err := mgr.Connect(ctx, p2.ID, false)
	if err != nil || !st2.Connected || st2.ServerVersion != "1.1.0" || st2.SubPath != "/vip" {
		t.Fatalf("Switch to p2 failed: %+v err=%v", st2, err)
	}

	_, activeID, _ := ps.List()
	if activeID != p2.ID {
		t.Fatalf("expected active profile %s, got %s", p2.ID, activeID)
	}

	mgr.Disconnect()
	if mgr.Status().Connected {
		t.Fatalf("expected disconnected after Disconnect()")
	}
}

func TestManagerUpdateBackendViaSSH(t *testing.T) {
	// 1. Direct-mode connection must reject SSH update
	directSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/health":
			_ = json.NewEncoder(w).Encode(apiclient.HealthResponse{Status: "ok", Version: "1.0.0"})
		case "/api/v1/auth/verify":
			_ = json.NewEncoder(w).Encode(apiclient.Envelope[apiclient.AuthVerifyResponse]{
				Success: true,
				Data:    apiclient.AuthVerifyResponse{Valid: true, TokenID: "t1", TokenName: "direct", Version: "1.0.0"},
			})
		}
	}))
	defer directSrv.Close()

	vault := store.NewMemoryVault()
	ps := store.NewProfileStore(filepath.Join(t.TempDir(), "profiles.json"), vault)
	pDirect, err := ps.Save(store.ServerProfile{Name: "Direct", Mode: store.ModeDirect, DirectURL: directSrv.URL}, &store.ProfileSecrets{APIToken: "xrp_direct"})
	if err != nil {
		t.Fatal(err)
	}

	mgr := session.NewManager(ps)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if _, err := mgr.Connect(ctx, pDirect.ID, false); err != nil {
		t.Fatal(err)
	}
	if _, err := mgr.UpdateBackendViaSSH(ctx); err == nil {
		t.Fatalf("expected direct connection mode to reject SSH backend update")
	}
	mgr.Disconnect()

	// 2. SSH-tunnel mode executes remote install.sh update and refreshes ServerVersion
	var version atomic.Value
	version.Store("1.0.0")

	apiSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		v := version.Load().(string)
		switch r.URL.Path {
		case "/api/v1/health":
			_ = json.NewEncoder(w).Encode(apiclient.HealthResponse{Status: "ok", Version: v})
		case "/api/v1/auth/verify":
			_ = json.NewEncoder(w).Encode(apiclient.Envelope[apiclient.AuthVerifyResponse]{
				Success: true,
				Data: apiclient.AuthVerifyResponse{
					Valid: true, TokenID: "t-ssh", TokenName: "ssh", Version: v, PanelTitle: "Panel",
				},
			})
		}
	}))
	defer apiSrv.Close()

	parsedURL, _ := url.Parse(apiSrv.URL)
	apiHost, apiPortStr, _ := net.SplitHostPort(parsedURL.Host)
	apiPort, _ := strconv.Atoi(apiPortStr)

	_, hostPriv, _ := ed25519.GenerateKey(rand.Reader)
	hostSigner, _ := ssh.NewSignerFromKey(hostPriv)
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	pemBlock, _ := ssh.MarshalPrivateKey(priv, "")
	clientKeyPEM := string(pem.EncodeToMemory(pemBlock))
	clientPub, _ := ssh.NewPublicKey(pub)

	var failNext atomic.Bool
	failNext.Store(true)
	var seenCmd atomic.Value

	sshCfg := &ssh.ServerConfig{
		PublicKeyCallback: func(c ssh.ConnMetadata, key ssh.PublicKey) (*ssh.Permissions, error) {
			if string(key.Marshal()) == string(clientPub.Marshal()) {
				return &ssh.Permissions{}, nil
			}
			return nil, errors.New("unauthorized")
		},
	}
	sshCfg.AddHostKey(hostSigner)

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()

	go func() {
		for {
			raw, err := ln.Accept()
			if err != nil {
				return
			}
			go func(c net.Conn) {
				sshConn, chans, reqs, err := ssh.NewServerConn(c, sshCfg)
				if err != nil {
					return
				}
				defer sshConn.Close()
				go ssh.DiscardRequests(reqs)
				for nc := range chans {
					switch nc.ChannelType() {
					case "direct-tcpip":
						var d struct {
							DestAddr   string
							DestPort   uint32
							OriginAddr string
							OriginPort uint32
						}
						_ = ssh.Unmarshal(nc.ExtraData(), &d)
						tgt, err := net.Dial("tcp", net.JoinHostPort(d.DestAddr, strconv.Itoa(int(d.DestPort))))
						if err != nil {
							_ = nc.Reject(ssh.ConnectionFailed, err.Error())
							continue
						}
						ch, chReqs, _ := nc.Accept()
						go ssh.DiscardRequests(chReqs)
						go func() { _, _ = io.Copy(ch, tgt); _ = ch.CloseWrite() }()
						go func() { _, _ = io.Copy(tgt, ch); _ = tgt.Close() }()
					case "session":
						ch, chReqs, _ := nc.Accept()
						go func() {
							for req := range chReqs {
								if req.Type == "exec" {
									var p struct{ Command string }
									_ = ssh.Unmarshal(req.Payload, &p)
									seenCmd.Store(p.Command)
									_ = req.Reply(true, nil)
									var exitCode uint32
									if failNext.Swap(false) {
										_, _ = io.WriteString(ch, "\x1b[31m[ERR]\x1b[0m download failed\n")
										exitCode = 1
									} else {
										version.Store("1.2.3")
										_, _ = io.WriteString(ch, "\x1b[32m[OK]\x1b[0m xray-panel-server 升级完成\n")
										exitCode = 0
									}
									var exitMsg [4]byte
									binary.BigEndian.PutUint32(exitMsg[:], exitCode)
									_, _ = ch.SendRequest("exit-status", false, exitMsg[:])
									_ = ch.CloseWrite()
									_ = ch.Close()
								}
							}
						}()
					default:
						_ = nc.Reject(ssh.UnknownChannelType, "unsupported")
					}
				}
			}(raw)
		}
	}()

	sshHost, sshPortStr, _ := net.SplitHostPort(ln.Addr().String())
	sshPort, _ := strconv.Atoi(sshPortStr)

	pSSH, err := ps.Save(store.ServerProfile{
		Name:            "SSH Node",
		Mode:            store.ModeSSHTunnel,
		SSHHost:         sshHost,
		SSHPort:         sshPort,
		SSHUser:         "root",
		SSHAuthType:     "key_pem",
		RemoteBindHost:  apiHost,
		RemotePanelPort: apiPort,
	}, &store.ProfileSecrets{
		APIToken:  "xrp_ssh",
		SSHKeyPEM: clientKeyPEM,
	})
	if err != nil {
		t.Fatal(err)
	}

	st, err := mgr.Connect(ctx, pSSH.ID, true)
	if err != nil || st.ServerVersion != "1.0.0" {
		t.Fatalf("SSH Connect failed: %+v err=%v", st, err)
	}

	// First run returns remote failure output with ANSI stripped
	failRes, err := mgr.UpdateBackendViaSSH(ctx)
	if err != nil || failRes.Success || failRes.ExitCode != 1 || failRes.Output != "[ERR] download failed" {
		t.Fatalf("expected structured remote failure with ANSI stripped, got res=%+v err=%v", failRes, err)
	}

	// Second run succeeds, verifies install.sh update command, and refreshes ServerVersion to 1.2.3
	okRes, err := mgr.UpdateBackendViaSSH(ctx)
	if err != nil || !okRes.Success || okRes.ExitCode != 0 || okRes.Output != "[OK] xray-panel-server 升级完成" {
		t.Fatalf("expected SSH update success, got res=%+v err=%v", okRes, err)
	}
	if okRes.Status.ServerVersion != "1.2.3" || mgr.Status().ServerVersion != "1.2.3" {
		t.Fatalf("expected refreshed ServerVersion 1.2.3, got res=%s mgr=%s", okRes.Status.ServerVersion, mgr.Status().ServerVersion)
	}
	cmdStr, _ := seenCmd.Load().(string)
	if !strings.Contains(cmdStr, session.DefaultBackendUpdateScriptURL) || !strings.Contains(cmdStr, "update") {
		t.Fatalf("expected update command to invoke install.sh update, got: %s", cmdStr)
	}
}

func TestBuildBackendInstallCommand(t *testing.T) {
	cmd := session.BuildBackendInstallCommandForTest(session.DefaultBackendUpdateScriptURL, "v0.1.9")
	if !strings.Contains(cmd, session.DefaultBackendUpdateScriptURL) {
		t.Fatalf("expected install command to reference script URL, got: %s", cmd)
	}
	if !strings.Contains(cmd, " install") {
		t.Fatalf("expected install command to run install.sh install, got: %s", cmd)
	}
	if !strings.Contains(cmd, "XRAY_PANEL_SERVER_VERSION=\"v0.1.9\"") {
		t.Fatalf("expected install command to pin version env, got: %s", cmd)
	}
	latest := session.BuildBackendInstallCommandForTest(session.DefaultBackendUpdateScriptURL, "latest")
	if !strings.Contains(latest, "XRAY_PANEL_SERVER_VERSION=\"latest\"") {
		t.Fatalf("expected latest install command to pass latest version, got: %s", latest)
	}
}

func TestParseDeployToken(t *testing.T) {
	marker := "done\nXRAY_PANEL_DEPLOY_TOKEN=xrp_abc123XYZ\nmore"
	if got := session.ParseDeployTokenForTest(marker); got != "xrp_abc123XYZ" {
		t.Fatalf("expected marker token, got %q", got)
	}
	legacy := "ID: 1\nToken:  xrp_legacy456\nExpiry: never\n"
	if got := session.ParseDeployTokenForTest(legacy); got != "xrp_legacy456" {
		t.Fatalf("expected legacy Token: line fallback, got %q", got)
	}
	if got := session.ParseDeployTokenForTest("nothing here\n"); got != "" {
		t.Fatalf("expected empty token, got %q", got)
	}
}

func TestParsePreflightOutput(t *testing.T) {
	res, err := session.ParsePreflightOutputForTest("PRECHECK_OK arch=amd64 os=ubuntu\n")
	if err != nil || res.Arch != "amd64" || res.OS != "ubuntu" || res.AlreadyInstalled {
		t.Fatalf("expected ok preflight, got %+v err=%v", res, err)
	}
	res, err = session.ParsePreflightOutputForTest("PRECHECK_ALREADY_INSTALLED\n")
	if err != nil || !res.AlreadyInstalled {
		t.Fatalf("expected already-installed preflight, got %+v err=%v", res, err)
	}
	if _, err := session.ParsePreflightOutputForTest("PRECHECK_FAIL:port 8082 already in use\n"); err == nil || !strings.Contains(err.Error(), "8082") {
		t.Fatalf("expected port failure, got err=%v", err)
	}
	if _, err := session.ParsePreflightOutputForTest("garbage\n"); err == nil {
		t.Fatalf("expected unrecognized preflight output to fail")
	}
}

func TestNormalizeDeployVersion(t *testing.T) {
	for _, tc := range []struct{ in, want string }{
		{"", "latest"},
		{"latest", "latest"},
		{"v0.1.9", "v0.1.9"},
		{"v1.2.3-rc.1", "v1.2.3-rc.1"},
	} {
		got, err := session.NormalizeDeployVersionForTest(tc.in)
		if err != nil || got != tc.want {
			t.Fatalf("normalize %q: got %q err=%v, want %q", tc.in, got, err, tc.want)
		}
	}
	for _, bad := range []string{"1.2.3", "v0.1", "v0.1.9; rm -rf /", "v0.1.9$(id)"} {
		if _, err := session.NormalizeDeployVersionForTest(bad); err == nil {
			t.Fatalf("expected version %q to be rejected", bad)
		}
	}
}

// startMockSSHDeployServer starts a mock SSH server whose exec handler is
// driven by execFn. It returns host, port and a client key PEM for key_pem auth.
func startMockSSHDeployServer(t *testing.T, execFn func(cmd string) (string, uint32)) (string, int, string) {
	t.Helper()
	_, hostPriv, _ := ed25519.GenerateKey(rand.Reader)
	hostSigner, _ := ssh.NewSignerFromKey(hostPriv)
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	pemBlock, _ := ssh.MarshalPrivateKey(priv, "")
	clientKeyPEM := string(pem.EncodeToMemory(pemBlock))
	clientPub, _ := ssh.NewPublicKey(pub)

	sshCfg := &ssh.ServerConfig{
		PublicKeyCallback: func(c ssh.ConnMetadata, key ssh.PublicKey) (*ssh.Permissions, error) {
			if string(key.Marshal()) == string(clientPub.Marshal()) {
				return &ssh.Permissions{}, nil
			}
			return nil, errors.New("unauthorized")
		},
	}
	sshCfg.AddHostKey(hostSigner)

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = ln.Close() })

	go func() {
		for {
			raw, err := ln.Accept()
			if err != nil {
				return
			}
			go func(c net.Conn) {
				sshConn, chans, reqs, err := ssh.NewServerConn(c, sshCfg)
				if err != nil {
					return
				}
				defer sshConn.Close()
				go ssh.DiscardRequests(reqs)
				for nc := range chans {
					switch nc.ChannelType() {
					case "direct-tcpip":
						var d struct {
							DestAddr   string
							DestPort   uint32
							OriginAddr string
							OriginPort uint32
						}
						_ = ssh.Unmarshal(nc.ExtraData(), &d)
						tgt, err := net.Dial("tcp", net.JoinHostPort(d.DestAddr, strconv.Itoa(int(d.DestPort))))
						if err != nil {
							_ = nc.Reject(ssh.ConnectionFailed, err.Error())
							continue
						}
						ch, chReqs, _ := nc.Accept()
						go ssh.DiscardRequests(chReqs)
						go func() { _, _ = io.Copy(ch, tgt); _ = ch.CloseWrite() }()
						go func() { _, _ = io.Copy(tgt, ch); _ = tgt.Close() }()
					case "session":
						ch, chReqs, _ := nc.Accept()
						go func() {
							for req := range chReqs {
								if req.Type == "exec" {
									var p struct{ Command string }
									_ = ssh.Unmarshal(req.Payload, &p)
									_ = req.Reply(true, nil)
									out, code := execFn(p.Command)
									_, _ = io.WriteString(ch, out)
									var exitMsg [4]byte
									binary.BigEndian.PutUint32(exitMsg[:], code)
									_, _ = ch.SendRequest("exit-status", false, exitMsg[:])
									_ = ch.CloseWrite()
									_ = ch.Close()
								}
							}
						}()
					default:
						_ = nc.Reject(ssh.UnknownChannelType, "unsupported")
					}
				}
			}(raw)
		}
	}()

	host, portStr, _ := net.SplitHostPort(ln.Addr().String())
	port, _ := strconv.Atoi(portStr)
	return host, port, clientKeyPEM
}

func startMockAPIServerForDeploy(t *testing.T, version string) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/health":
			_ = json.NewEncoder(w).Encode(apiclient.HealthResponse{Status: "ok", Version: version})
		case "/api/v1/auth/verify":
			_ = json.NewEncoder(w).Encode(apiclient.Envelope[apiclient.AuthVerifyResponse]{
				Success: true,
				Data:    apiclient.AuthVerifyResponse{Valid: true, TokenID: "t-deploy", TokenName: "initial-admin", Version: version},
			})
		}
	}))
}

func TestManagerDeployBackendViaSSH(t *testing.T) {
	apiSrv := startMockAPIServerForDeploy(t, "0.1.9")
	defer apiSrv.Close()
	parsedURL, _ := url.Parse(apiSrv.URL)
	apiHost, apiPortStr, _ := net.SplitHostPort(parsedURL.Host)
	apiPort, _ := strconv.Atoi(apiPortStr)

	var seenMu sync.Mutex
	var seenCmds []string
	sshHost, sshPort, clientKeyPEM := startMockSSHDeployServer(t, func(cmd string) (string, uint32) {
		seenMu.Lock()
		seenCmds = append(seenCmds, cmd)
		seenMu.Unlock()
		switch {
		case strings.Contains(cmd, "PRECHECK_OK"):
			return "PRECHECK_OK arch=amd64 os=ubuntu\n", 0
		case strings.Contains(cmd, "install"):
			return "[OK] xray-panel-server 安装并启动成功！\nToken:  xrp_deploytoken0123456789abcdef\nXRAY_PANEL_DEPLOY_TOKEN=xrp_deploytoken0123456789abcdef\n", 0
		default:
			return "unexpected command\n", 1
		}
	})

	vault := store.NewMemoryVault()
	ps := store.NewProfileStore(filepath.Join(t.TempDir(), "profiles.json"), vault)
	p, err := ps.Save(store.ServerProfile{
		Name: "Fresh VPS", Mode: store.ModeSSHTunnel,
		SSHHost: sshHost, SSHPort: sshPort, SSHUser: "root", SSHAuthType: "key_pem",
		RemoteBindHost: apiHost, RemotePanelPort: apiPort,
	}, &store.ProfileSecrets{SSHKeyPEM: clientKeyPEM})
	if err != nil {
		t.Fatal(err)
	}

	mgr := session.NewManager(ps)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	res, err := mgr.DeployBackendViaSSH(ctx, p.ID, "v0.1.9", true)
	if err != nil {
		t.Fatalf("deploy failed: %v", err)
	}
	if !res.Success || res.Status.ServerVersion != "0.1.9" || !res.Status.Connected {
		t.Fatalf("expected successful deploy + connect, got %+v", res)
	}

	// 初始 Token 已存入 Keyring
	_, saved, err := ps.Get(p.ID)
	if err != nil {
		t.Fatal(err)
	}
	if saved.APIToken != "xrp_deploytoken0123456789abcdef" {
		t.Fatalf("expected deployed token saved to keyring, got %q", saved.APIToken)
	}

	seenMu.Lock()
	defer seenMu.Unlock()
	if len(seenCmds) != 2 {
		t.Fatalf("expected preflight + install commands, got %d", len(seenCmds))
	}
	if !strings.Contains(seenCmds[1], session.DefaultBackendUpdateScriptURL) || !strings.Contains(seenCmds[1], " install") || !strings.Contains(seenCmds[1], "XRAY_PANEL_SERVER_VERSION=\"v0.1.9\"") {
		t.Fatalf("expected install command with script URL + version, got: %s", seenCmds[1])
	}
}

func TestManagerDeployBackendPreflightGuards(t *testing.T) {
	apiSrv := startMockAPIServerForDeploy(t, "0.1.9")
	defer apiSrv.Close()
	parsedURL, _ := url.Parse(apiSrv.URL)
	apiHost, apiPortStr, _ := net.SplitHostPort(parsedURL.Host)
	apiPort, _ := strconv.Atoi(apiPortStr)

	newManager := func(t *testing.T, execFn func(cmd string) (string, uint32)) (*session.Manager, string) {
		t.Helper()
		sshHost, sshPort, clientKeyPEM := startMockSSHDeployServer(t, execFn)
		vault := store.NewMemoryVault()
		ps := store.NewProfileStore(filepath.Join(t.TempDir(), "profiles.json"), vault)
		p, err := ps.Save(store.ServerProfile{
			Name: "Fresh VPS", Mode: store.ModeSSHTunnel,
			SSHHost: sshHost, SSHPort: sshPort, SSHUser: "root", SSHAuthType: "key_pem",
			RemoteBindHost: apiHost, RemotePanelPort: apiPort,
		}, &store.ProfileSecrets{SSHKeyPEM: clientKeyPEM})
		if err != nil {
			t.Fatal(err)
		}
		return session.NewManager(ps), p.ID
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	// 已装过：预检返回 ALREADY_INSTALLED，不执行安装命令
	mgr, id := newManager(t, func(cmd string) (string, uint32) {
		if strings.Contains(cmd, "PRECHECK_OK") {
			return "PRECHECK_ALREADY_INSTALLED\n", 0
		}
		return "should not run install\n", 1
	})
	res, err := mgr.DeployBackendViaSSH(ctx, id, "", true)
	if err != nil || !res.AlreadyInstalled || res.Success {
		t.Fatalf("expected already-installed result, got res=%+v err=%v", res, err)
	}

	// 预检失败：端口占用，安装不执行
	mgr, id = newManager(t, func(cmd string) (string, uint32) {
		return "PRECHECK_FAIL:port 8082 already in use\n", 1
	})
	res, err = mgr.DeployBackendViaSSH(ctx, id, "", true)
	if err != nil || res.Success || !strings.Contains(res.Error, "8082") {
		t.Fatalf("expected preflight failure mentioning 8082, got res=%+v err=%v", res, err)
	}

	// 安装成功但输出里没有 Token：报失败，不保存空 Token
	mgr, id = newManager(t, func(cmd string) (string, uint32) {
		if strings.Contains(cmd, "PRECHECK_OK") {
			return "PRECHECK_OK arch=amd64 os=ubuntu\n", 0
		}
		return "[OK] installed but no token printed\n", 0
	})
	res, err = mgr.DeployBackendViaSSH(ctx, id, "", true)
	if err != nil || res.Success || !strings.Contains(res.Error, "Token") {
		t.Fatalf("expected missing-token failure, got res=%+v err=%v", res, err)
	}

	// 非 SSH 模式拒绝部署
	vault := store.NewMemoryVault()
	ps := store.NewProfileStore(filepath.Join(t.TempDir(), "profiles.json"), vault)
	pDirect, err := ps.Save(store.ServerProfile{Name: "Direct", Mode: store.ModeDirect, DirectURL: apiSrv.URL}, &store.ProfileSecrets{APIToken: "xrp_direct"})
	if err != nil {
		t.Fatal(err)
	}
	mgr = session.NewManager(ps)
	if _, err := mgr.DeployBackendViaSSH(ctx, pDirect.ID, "", true); err == nil {
		t.Fatalf("expected direct-mode profile to reject deploy")
	}

	// 非法版本在 SSH 之前就拒绝
	mgr, id = newManager(t, func(cmd string) (string, uint32) { return "", 0 })
	if _, err := mgr.DeployBackendViaSSH(ctx, id, "not-a-version", true); err == nil {
		t.Fatalf("expected invalid version to be rejected")
	}
}
