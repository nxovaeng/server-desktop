package apiclient

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

// DialContextFunc matches http.Transport.DialContext (such as Tunnel.DialContext).
type DialContextFunc func(ctx context.Context, network, addr string) (net.Conn, error)

// APIError represents a structured backend error response.
type APIError struct {
	HTTPStatus int
	Code       ErrorCode
	Message    string
	Details    map[string]interface{}
}

func (e *APIError) Error() string {
	if e.Code != "" {
		return fmt.Sprintf("[%s] %s (HTTP %d)", e.Code, e.Message, e.HTTPStatus)
	}
	return fmt.Sprintf("%s (HTTP %d)", e.Message, e.HTTPStatus)
}

// Client is a strongly typed REST client aligned with xray-panel-server OpenAPI 3.0.
type Client struct {
	baseURL    string
	token      string
	httpClient *http.Client

	// lastErr holds the structured error of the most recent API call that
	// failed with a backend error envelope. Wails transports binding
	// errors to the frontend as plain strings, so the structured code is
	// exposed separately via LastError instead of being re-parsed from
	// error text. Guarded by lastErrMu; cleared at the start of each call
	// so a stale error is never reported for a later, different failure.
	lastErrMu sync.Mutex
	lastErr   *APIError
}

// setLastErr records (or clears, when err is nil) the most recent
// structured API error.
func (c *Client) setLastErr(err *APIError) {
	c.lastErrMu.Lock()
	defer c.lastErrMu.Unlock()
	c.lastErr = err
}

// LastError returns a copy of the most recent structured API error, or nil
// when the last call did not fail with a backend error envelope.
func (c *Client) LastError() *APIError {
	c.lastErrMu.Lock()
	defer c.lastErrMu.Unlock()
	if c.lastErr == nil {
		return nil
	}
	cp := *c.lastErr
	return &cp
}

// NewClient constructs a direct HTTP/HTTPS client or tunneled client when dialCtx != nil.
func NewClient(baseURL, token string, dialCtx DialContextFunc) *Client {
	transport := &http.Transport{
		MaxIdleConns:        10,
		IdleConnTimeout:     60 * time.Second,
		TLSHandshakeTimeout: 10 * time.Second,
	}
	if dialCtx != nil {
		transport.DialContext = dialCtx
	}

	return &Client{
		baseURL: strings.TrimRight(strings.TrimSpace(baseURL), "/"),
		token:   strings.TrimSpace(token),
		httpClient: &http.Client{
			Transport: transport,
			Timeout:   180 * time.Second,
		},
	}
}

func doEnvelope[T any](ctx context.Context, c *Client, method, path string, reqBody interface{}) (T, error) {
	var zero T
	c.setLastErr(nil)
	// fail records the structured error before returning it, so the
	// frontend can read the code without parsing error text.
	fail := func(apiErr *APIError) (T, error) {
		c.setLastErr(apiErr)
		return zero, apiErr
	}

	var bodyReader io.Reader
	if reqBody != nil {
		raw, err := json.Marshal(reqBody)
		if err != nil {
			return zero, fmt.Errorf("marshal request: %w", err)
		}
		bodyReader = bytes.NewReader(raw)
	}

	req, err := http.NewRequestWithContext(ctx, method, c.baseURL+path, bodyReader)
	if err != nil {
		return zero, fmt.Errorf("create request: %w", err)
	}
	if reqBody != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if c.token != "" {
		req.Header.Set("Authorization", "Bearer "+c.token)
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return zero, err
	}
	defer resp.Body.Close()

	respBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		return zero, fmt.Errorf("read response: %w", err)
	}

	if resp.StatusCode >= 400 {
		var errEnv ErrorResponse
		if json.Unmarshal(respBytes, &errEnv) == nil && errEnv.Error.Code != "" {
			return fail(&APIError{
				HTTPStatus: resp.StatusCode,
				Code:       errEnv.Error.Code,
				Message:    errEnv.Error.Message,
				Details:    errEnv.Error.Details,
			})
		}
		return fail(&APIError{
			HTTPStatus: resp.StatusCode,
			Message:    strings.TrimSpace(string(respBytes)),
		})
	}

	var env Envelope[T]
	if err := json.Unmarshal(respBytes, &env); err != nil {
		return zero, fmt.Errorf("decode response: %w", err)
	}
	if !env.Success {
		if env.Error != nil {
			return fail(&APIError{
				HTTPStatus: resp.StatusCode,
				Code:       env.Error.Code,
				Message:    env.Error.Message,
				Details:    env.Error.Details,
			})
		}
		// A success:false envelope without error details must never be
		// treated as a successful call returning the zero value.
		return fail(&APIError{
			HTTPStatus: resp.StatusCode,
			Code:       ErrInternal,
			Message:    "backend returned success:false without error details",
		})
	}
	return env.Data, nil
}

// Health calls GET /api/v1/health (unauthenticated).
func (c *Client) Health(ctx context.Context) (*HealthResponse, error) {
	c.setLastErr(nil)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+"/api/v1/health", nil)
	if err != nil {
		return nil, err
	}
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		apiErr := &APIError{HTTPStatus: resp.StatusCode, Message: string(raw)}
		c.setLastErr(apiErr)
		return nil, apiErr
	}
	var out HealthResponse
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	return &out, nil
}

// WaitForHealthy polls GET /api/v1/health until the server responds OK or ctx/timeout expires.
func (c *Client) WaitForHealthy(ctx context.Context, interval time.Duration) (*HealthResponse, error) {
	if interval <= 0 {
		interval = time.Second
	}
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	for {
		if h, err := c.Health(ctx); err == nil && h.Status == "ok" {
			return h, nil
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-ticker.C:
		}
	}
}

// Auth & Tokens
func (c *Client) VerifyAuth(ctx context.Context) (AuthVerifyResponse, error) {
	return doEnvelope[AuthVerifyResponse](ctx, c, http.MethodGet, "/api/v1/auth/verify", nil)
}
func (c *Client) ListTokens(ctx context.Context) (TokenListResponse, error) {
	return doEnvelope[TokenListResponse](ctx, c, http.MethodGet, "/api/v1/tokens", nil)
}
func (c *Client) CreateToken(ctx context.Context, req CreateTokenRequest) (CreateTokenResponse, error) {
	return doEnvelope[CreateTokenResponse](ctx, c, http.MethodPost, "/api/v1/tokens", req)
}
func (c *Client) DeleteToken(ctx context.Context, id string, purge bool) (TokenDeleteResponse, error) {
	q := ""
	if purge {
		q = "?purge=true"
	}
	return doEnvelope[TokenDeleteResponse](ctx, c, http.MethodDelete, "/api/v1/tokens/"+url.PathEscape(id)+q, nil)
}

// Dashboard
func (c *Client) GetDashboard(ctx context.Context) (DashboardResponse, error) {
	return doEnvelope[DashboardResponse](ctx, c, http.MethodGet, "/api/v1/dashboard", nil)
}

// Users
func (c *Client) ListUsers(ctx context.Context, query string) (UserListResponse, error) {
	path := "/api/v1/users"
	if query != "" {
		path += "?q=" + url.QueryEscape(query)
	}
	return doEnvelope[UserListResponse](ctx, c, http.MethodGet, path, nil)
}
func (c *Client) GetUser(ctx context.Context, id string) (UserDTO, error) {
	return doEnvelope[UserDTO](ctx, c, http.MethodGet, "/api/v1/users/"+url.PathEscape(id), nil)
}
func (c *Client) CreateUser(ctx context.Context, req CreateUserRequest) (UserDTO, error) {
	return doEnvelope[UserDTO](ctx, c, http.MethodPost, "/api/v1/users", req)
}
func (c *Client) UpdateUser(ctx context.Context, id string, req UpdateUserRequest) (UserDTO, error) {
	return doEnvelope[UserDTO](ctx, c, http.MethodPut, "/api/v1/users/"+url.PathEscape(id), req)
}
func (c *Client) DeleteUser(ctx context.Context, id string) (DeleteResponse, error) {
	return doEnvelope[DeleteResponse](ctx, c, http.MethodDelete, "/api/v1/users/"+url.PathEscape(id), nil)
}
func (c *Client) ToggleUser(ctx context.Context, id string) (UserDTO, error) {
	return doEnvelope[UserDTO](ctx, c, http.MethodPost, "/api/v1/users/"+url.PathEscape(id)+"/toggle", nil)
}
func (c *Client) ResetUserTraffic(ctx context.Context, id string) (UserDTO, error) {
	return doEnvelope[UserDTO](ctx, c, http.MethodPost, "/api/v1/users/"+url.PathEscape(id)+"/reset-traffic", nil)
}

// Inbounds
func (c *Client) ListInbounds(ctx context.Context) (InboundListResponse, error) {
	return doEnvelope[InboundListResponse](ctx, c, http.MethodGet, "/api/v1/inbounds", nil)
}
func (c *Client) GetInbound(ctx context.Context, id string) (InboundDTO, error) {
	return doEnvelope[InboundDTO](ctx, c, http.MethodGet, "/api/v1/inbounds/"+url.PathEscape(id), nil)
}
func (c *Client) CreateInbound(ctx context.Context, req UpsertInboundRequest) (InboundDTO, error) {
	return doEnvelope[InboundDTO](ctx, c, http.MethodPost, "/api/v1/inbounds", req)
}
func (c *Client) UpdateInbound(ctx context.Context, id string, req UpsertInboundRequest) (InboundDTO, error) {
	return doEnvelope[InboundDTO](ctx, c, http.MethodPut, "/api/v1/inbounds/"+url.PathEscape(id), req)
}
func (c *Client) DeleteInbound(ctx context.Context, id string) (DeleteResponse, error) {
	return doEnvelope[DeleteResponse](ctx, c, http.MethodDelete, "/api/v1/inbounds/"+url.PathEscape(id), nil)
}
func (c *Client) ToggleInbound(ctx context.Context, id string) (InboundDTO, error) {
	return doEnvelope[InboundDTO](ctx, c, http.MethodPost, "/api/v1/inbounds/"+url.PathEscape(id)+"/toggle", nil)
}
func (c *Client) GetInboundWGClient(ctx context.Context, id string) (InboundWGClientConfigResponse, error) {
	return doEnvelope[InboundWGClientConfigResponse](ctx, c, http.MethodGet, "/api/v1/inbounds/"+url.PathEscape(id)+"/wg-client", nil)
}

// Outbounds
func (c *Client) ListOutbounds(ctx context.Context) (OutboundListResponse, error) {
	return doEnvelope[OutboundListResponse](ctx, c, http.MethodGet, "/api/v1/outbounds", nil)
}
func (c *Client) GetOutbound(ctx context.Context, id string) (OutboundDTO, error) {
	return doEnvelope[OutboundDTO](ctx, c, http.MethodGet, "/api/v1/outbounds/"+url.PathEscape(id), nil)
}
func (c *Client) CreateOutbound(ctx context.Context, req UpsertOutboundRequest) (OutboundDTO, error) {
	return doEnvelope[OutboundDTO](ctx, c, http.MethodPost, "/api/v1/outbounds", req)
}
func (c *Client) UpdateOutbound(ctx context.Context, id string, req UpsertOutboundRequest) (OutboundDTO, error) {
	return doEnvelope[OutboundDTO](ctx, c, http.MethodPut, "/api/v1/outbounds/"+url.PathEscape(id), req)
}
func (c *Client) DeleteOutbound(ctx context.Context, id string) (DeleteResponse, error) {
	return doEnvelope[DeleteResponse](ctx, c, http.MethodDelete, "/api/v1/outbounds/"+url.PathEscape(id), nil)
}
func (c *Client) ToggleOutbound(ctx context.Context, id string) (OutboundDTO, error) {
	return doEnvelope[OutboundDTO](ctx, c, http.MethodPost, "/api/v1/outbounds/"+url.PathEscape(id)+"/toggle", nil)
}
func (c *Client) TestOutbound(ctx context.Context, id string) (OutboundTestResult, error) {
	return doEnvelope[OutboundTestResult](ctx, c, http.MethodPost, "/api/v1/outbounds/"+url.PathEscape(id)+"/test", nil)
}
func (c *Client) ImportOutbound(ctx context.Context, link string) (OutboundDTO, error) {
	return doEnvelope[OutboundDTO](ctx, c, http.MethodPost, "/api/v1/outbounds/import", ImportShareLinkRequest{Link: link})
}
func (c *Client) ParseWireGuardOutbound(ctx context.Context, configText string) (ParsedWireGuardConfig, error) {
	return doEnvelope[ParsedWireGuardConfig](ctx, c, http.MethodPost, "/api/v1/outbounds/parse-wireguard", ParseWireGuardConfigRequest{Config: configText})
}
func (c *Client) GenerateOutboundWGKeys(ctx context.Context) (WGKeyPair, error) {
	return doEnvelope[WGKeyPair](ctx, c, http.MethodPost, "/api/v1/outbounds/generate-wg-keys", nil)
}

// Routing
func (c *Client) ListRouting(ctx context.Context) (RoutingRuleListResponse, error) {
	return doEnvelope[RoutingRuleListResponse](ctx, c, http.MethodGet, "/api/v1/routing", nil)
}
func (c *Client) GetRouting(ctx context.Context, id string) (RoutingRuleDTO, error) {
	return doEnvelope[RoutingRuleDTO](ctx, c, http.MethodGet, "/api/v1/routing/"+url.PathEscape(id), nil)
}
func (c *Client) CreateRouting(ctx context.Context, req UpsertRoutingRuleRequest) (RoutingRuleDTO, error) {
	return doEnvelope[RoutingRuleDTO](ctx, c, http.MethodPost, "/api/v1/routing", req)
}
func (c *Client) UpdateRouting(ctx context.Context, id string, req UpsertRoutingRuleRequest) (RoutingRuleDTO, error) {
	return doEnvelope[RoutingRuleDTO](ctx, c, http.MethodPut, "/api/v1/routing/"+url.PathEscape(id), req)
}
func (c *Client) DeleteRouting(ctx context.Context, id string) (DeleteResponse, error) {
	return doEnvelope[DeleteResponse](ctx, c, http.MethodDelete, "/api/v1/routing/"+url.PathEscape(id), nil)
}
func (c *Client) ToggleRouting(ctx context.Context, id string) (RoutingRuleDTO, error) {
	return doEnvelope[RoutingRuleDTO](ctx, c, http.MethodPost, "/api/v1/routing/"+url.PathEscape(id)+"/toggle", nil)
}
func (c *Client) ImportRoutingPreset(ctx context.Context, preset string) (ImportPresetResponse, error) {
	return doEnvelope[ImportPresetResponse](ctx, c, http.MethodPost, "/api/v1/routing/preset/"+url.PathEscape(preset), nil)
}
func (c *Client) GetGeoData(ctx context.Context) (GeoDataInfo, error) {
	return doEnvelope[GeoDataInfo](ctx, c, http.MethodGet, "/api/v1/routing/geodata", nil)
}

// Domains
func (c *Client) ListDomains(ctx context.Context) (DomainListResponse, error) {
	return doEnvelope[DomainListResponse](ctx, c, http.MethodGet, "/api/v1/domains", nil)
}
func (c *Client) GetDomain(ctx context.Context, id string) (DomainDTO, error) {
	return doEnvelope[DomainDTO](ctx, c, http.MethodGet, "/api/v1/domains/"+url.PathEscape(id), nil)
}
func (c *Client) CreateDomain(ctx context.Context, req UpsertDomainRequest) (DomainDTO, error) {
	return doEnvelope[DomainDTO](ctx, c, http.MethodPost, "/api/v1/domains", req)
}
func (c *Client) UpdateDomain(ctx context.Context, id string, req UpsertDomainRequest) (DomainDTO, error) {
	return doEnvelope[DomainDTO](ctx, c, http.MethodPut, "/api/v1/domains/"+url.PathEscape(id), req)
}
func (c *Client) DeleteDomain(ctx context.Context, id string) (DeleteResponse, error) {
	return doEnvelope[DeleteResponse](ctx, c, http.MethodDelete, "/api/v1/domains/"+url.PathEscape(id), nil)
}
func (c *Client) ImportSingleCert(ctx context.Context, req ImportCertRequest) (DomainDTO, error) {
	return doEnvelope[DomainDTO](ctx, c, http.MethodPost, "/api/v1/domains/import-cert", req)
}
func (c *Client) UploadDomainCert(ctx context.Context, req UploadCertRequest) (DomainDTO, error) {
	return doEnvelope[DomainDTO](ctx, c, http.MethodPost, "/api/v1/domains/upload-cert", req)
}
func (c *Client) IssueDomainCert(ctx context.Context, req IssueCertRequest) (IssueCertResponse, error) {
	return doEnvelope[IssueCertResponse](ctx, c, http.MethodPost, "/api/v1/domains/issue-cert", req)
}
func (c *Client) ListAcmeAccounts(ctx context.Context) (AcmeAccountListResponse, error) {
	return doEnvelope[AcmeAccountListResponse](ctx, c, http.MethodGet, "/api/v1/domains/acme/accounts", nil)
}
func (c *Client) CreateAcmeAccount(ctx context.Context, req CreateAcmeAccountRequest) (AcmeAccountDTO, error) {
	return doEnvelope[AcmeAccountDTO](ctx, c, http.MethodPost, "/api/v1/domains/acme/accounts", req)
}
func (c *Client) DeleteAcmeAccount(ctx context.Context, id string) (DeleteResponse, error) {
	return doEnvelope[DeleteResponse](ctx, c, http.MethodDelete, "/api/v1/domains/acme/accounts/"+url.PathEscape(id), nil)
}
func (c *Client) ListAcmeCerts(ctx context.Context, accountID string) (AcmeCertListResponse, error) {
	path := "/api/v1/domains/acme/certs"
	if accountID != "" {
		path += "?account_id=" + url.QueryEscape(accountID)
	}
	return doEnvelope[AcmeCertListResponse](ctx, c, http.MethodGet, path, nil)
}
func (c *Client) RemoveAcmeCert(ctx context.Context, req RemoveAcmeCertRequest) (RemoveAcmeCertResponse, error) {
	return doEnvelope[RemoveAcmeCertResponse](ctx, c, http.MethodPost, "/api/v1/domains/acme/remove", req)
}
func (c *Client) UpdateAcmeReloadCmd(ctx context.Context, req UpdateAcmeReloadCmdRequest) (UpdateAcmeReloadCmdResponse, error) {
	return doEnvelope[UpdateAcmeReloadCmdResponse](ctx, c, http.MethodPost, "/api/v1/domains/acme/reload-cmd", req)
}

// WireGuard
func (c *Client) GetWGStatus(ctx context.Context) (WGServiceStatus, error) {
	return doEnvelope[WGServiceStatus](ctx, c, http.MethodGet, "/api/v1/wireguard/status", nil)
}
func (c *Client) SetupWGEnv(ctx context.Context) (WGSetupEnvResponse, error) {
	return doEnvelope[WGSetupEnvResponse](ctx, c, http.MethodPost, "/api/v1/wireguard/setup-env", nil)
}
func (c *Client) WGServiceAction(ctx context.Context, action string) (WGServiceActionResponse, error) {
	return doEnvelope[WGServiceActionResponse](ctx, c, http.MethodPost, "/api/v1/wireguard/service/"+url.PathEscape(action), nil)
}
func (c *Client) GetWGServer(ctx context.Context) (WGServerConfigDTO, error) {
	return doEnvelope[WGServerConfigDTO](ctx, c, http.MethodGet, "/api/v1/wireguard/server", nil)
}
func (c *Client) UpdateWGServer(ctx context.Context, req UpdateWGServerRequest) (WGServerConfigDTO, error) {
	return doEnvelope[WGServerConfigDTO](ctx, c, http.MethodPut, "/api/v1/wireguard/server", req)
}
func (c *Client) ListWGPeers(ctx context.Context) (WGPeerListResponse, error) {
	return doEnvelope[WGPeerListResponse](ctx, c, http.MethodGet, "/api/v1/wireguard/peers", nil)
}
func (c *Client) GetWGPeer(ctx context.Context, id uint) (WGPeerDTO, error) {
	return doEnvelope[WGPeerDTO](ctx, c, http.MethodGet, fmt.Sprintf("/api/v1/wireguard/peers/%d", id), nil)
}
func (c *Client) CreateWGPeer(ctx context.Context, req UpsertWGPeerRequest) (WGPeerDTO, error) {
	return doEnvelope[WGPeerDTO](ctx, c, http.MethodPost, "/api/v1/wireguard/peers", req)
}
func (c *Client) UpdateWGPeer(ctx context.Context, id uint, req UpsertWGPeerRequest) (WGPeerDTO, error) {
	return doEnvelope[WGPeerDTO](ctx, c, http.MethodPut, fmt.Sprintf("/api/v1/wireguard/peers/%d", id), req)
}
func (c *Client) DeleteWGPeer(ctx context.Context, id uint) (DeleteResponse, error) {
	return doEnvelope[DeleteResponse](ctx, c, http.MethodDelete, fmt.Sprintf("/api/v1/wireguard/peers/%d", id), nil)
}
func (c *Client) ToggleWGPeer(ctx context.Context, id uint) (WGPeerDTO, error) {
	return doEnvelope[WGPeerDTO](ctx, c, http.MethodPost, fmt.Sprintf("/api/v1/wireguard/peers/%d/toggle", id), nil)
}
func (c *Client) ExportWGPeerConfig(ctx context.Context, id uint) (WGPeerExportConfigResponse, error) {
	return doEnvelope[WGPeerExportConfigResponse](ctx, c, http.MethodGet, fmt.Sprintf("/api/v1/wireguard/peers/%d/config", id), nil)
}
func (c *Client) GenerateWGKeys(ctx context.Context) (WGKeyPair, error) {
	return doEnvelope[WGKeyPair](ctx, c, http.MethodPost, "/api/v1/wireguard/generate-keys", nil)
}

// Xray, Settings, Panel & Logs
func (c *Client) GetXrayStatus(ctx context.Context) (XrayStatusResponse, error) {
	return doEnvelope[XrayStatusResponse](ctx, c, http.MethodGet, "/api/v1/xray/status", nil)
}
func (c *Client) RestartXray(ctx context.Context) (XrayRestartResponse, error) {
	return doEnvelope[XrayRestartResponse](ctx, c, http.MethodPost, "/api/v1/xray/restart", nil)
}
func (c *Client) GetXrayConfig(ctx context.Context) (XrayConfigResponse, error) {
	return doEnvelope[XrayConfigResponse](ctx, c, http.MethodGet, "/api/v1/xray/config", nil)
}
func (c *Client) ApplyXrayConfig(ctx context.Context, hot, force bool) (XrayApplyResponse, error) {
	var q []string
	if hot {
		q = append(q, "hot=true")
	}
	if force {
		q = append(q, "force=true")
	}
	query := ""
	if len(q) > 0 {
		query = "?" + strings.Join(q, "&")
	}
	return doEnvelope[XrayApplyResponse](ctx, c, http.MethodPost, "/api/v1/xray/apply"+query, XrayApplyRequest{Hot: hot, Force: force})
}
func (c *Client) GetSettings(ctx context.Context) (SettingsDTO, error) {
	return doEnvelope[SettingsDTO](ctx, c, http.MethodGet, "/api/v1/settings", nil)
}
func (c *Client) UpdateSettings(ctx context.Context, req UpdateSettingsRequest) (SettingsDTO, error) {
	return doEnvelope[SettingsDTO](ctx, c, http.MethodPut, "/api/v1/settings", req)
}
func (c *Client) RestartPanel(ctx context.Context) (PanelRestartResponse, error) {
	return doEnvelope[PanelRestartResponse](ctx, c, http.MethodPost, "/api/v1/panel/restart", nil)
}
func (c *Client) GetLogs(ctx context.Context, service string, lines int) (LogsResponse, error) {
	path := fmt.Sprintf("/api/v1/logs?service=%s&lines=%d", url.QueryEscape(service), lines)
	return doEnvelope[LogsResponse](ctx, c, http.MethodGet, path, nil)
}

// ClearLogs truncates the service's log files and vacuums systemd journal
// entries older than 7 days (backend POST /api/v1/logs/clear).
func (c *Client) ClearLogs(ctx context.Context, service string) (ClearLogsResponse, error) {
	return doEnvelope[ClearLogsResponse](ctx, c, http.MethodPost, "/api/v1/logs/clear", ClearLogsRequest{Service: service})
}

// LogEventHandler receives one LogsResponse per SSE `log` event.
type LogEventHandler func(LogsResponse)

// StreamLogs opens GET /api/v1/logs/stream (SSE) and invokes onEvent for
// every `log` event until ctx is cancelled, the server closes the stream,
// or a non-2xx response is received. Backend heartbeat comments
// (": heartbeat") carry no payload and are ignored. The returned error is
// ctx.Err() when the stream ends because ctx was cancelled.
//
// The shared httpClient has an overall 180s timeout, which would kill a
// long-lived stream, so the request runs on a client sharing the same
// transport (direct or SSH-tunnelled dialer) but with no timeout.
func (c *Client) StreamLogs(ctx context.Context, service string, lines int, onEvent LogEventHandler) error {
	if onEvent == nil {
		return fmt.Errorf("StreamLogs: onEvent is nil")
	}
	path := fmt.Sprintf("/api/v1/logs/stream?service=%s&lines=%d", url.QueryEscape(service), lines)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+path, nil)
	if err != nil {
		return fmt.Errorf("create request: %w", err)
	}
	req.Header.Set("Accept", "text/event-stream")
	if c.token != "" {
		req.Header.Set("Authorization", "Bearer "+c.token)
	}

	transport := c.httpClient.Transport
	if transport == nil {
		transport = http.DefaultTransport
	}
	resp, err := (&http.Client{Transport: transport}).Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		raw, _ := io.ReadAll(resp.Body)
		var errEnv ErrorResponse
		if json.Unmarshal(raw, &errEnv) == nil && errEnv.Error.Code != "" {
			apiErr := &APIError{
				HTTPStatus: resp.StatusCode,
				Code:       errEnv.Error.Code,
				Message:    errEnv.Error.Message,
				Details:    errEnv.Error.Details,
			}
			c.setLastErr(apiErr)
			return apiErr
		}
		apiErr := &APIError{HTTPStatus: resp.StatusCode, Message: strings.TrimSpace(string(raw))}
		c.setLastErr(apiErr)
		return apiErr
	}
	c.setLastErr(nil)

	return readSSEEvents(resp.Body, onEvent, func() error { return ctx.Err() })
}

// readSSEEvents parses a text/event-stream body, invoking onEvent for each
// dispatched `log` event. ctxErr reports whether the read ended because the
// caller's context was cancelled, so a cancelled stream surfaces ctx.Err()
// instead of a spurious read error.
func readSSEEvents(body io.Reader, onEvent LogEventHandler, ctxErr func() error) error {
	reader := bufio.NewReader(body)
	var eventName string
	var dataLines []string
	dispatch := func() {
		defer func() {
			eventName = ""
			dataLines = nil
		}()
		if len(dataLines) == 0 {
			return
		}
		// The backend only emits `log` events; anything else is ignored.
		if eventName != "" && eventName != "log" {
			return
		}
		var payload LogsResponse
		if err := json.Unmarshal([]byte(strings.Join(dataLines, "\n")), &payload); err != nil {
			return
		}
		onEvent(payload)
	}
	for {
		line, err := reader.ReadString('\n')
		if err != nil {
			if ctxErr() != nil {
				return ctxErr()
			}
			if err == io.EOF {
				dispatch()
				return nil
			}
			return err
		}
		line = strings.TrimRight(line, "\r\n")
		switch {
		case line == "":
			dispatch()
		case strings.HasPrefix(line, ":"):
			// SSE comment (backend heartbeat): ignore.
		case strings.HasPrefix(line, "event:"):
			eventName = strings.TrimSpace(strings.TrimPrefix(line, "event:"))
		case strings.HasPrefix(line, "data:"):
			// A single space after "data:" is part of the SSE framing,
			// not the payload; strip at most one leading space.
			dataLines = append(dataLines, strings.TrimPrefix(strings.TrimPrefix(line, "data:"), " "))
		}
	}
}

// AuditLogFilter narrows GetAuditLogs results.
type AuditLogFilter struct {
	Limit  int
	Offset int
	Method string
	Q      string
}

func (c *Client) GetAuditLogs(ctx context.Context, f AuditLogFilter) (AuditLogListResponse, error) {
	q := url.Values{}
	if f.Limit > 0 {
		q.Set("limit", strconv.Itoa(f.Limit))
	}
	if f.Offset > 0 {
		q.Set("offset", strconv.Itoa(f.Offset))
	}
	if f.Method != "" {
		q.Set("method", f.Method)
	}
	if f.Q != "" {
		q.Set("q", f.Q)
	}
	path := "/api/v1/audit-logs"
	if len(q) > 0 {
		path += "?" + q.Encode()
	}
	return doEnvelope[AuditLogListResponse](ctx, c, http.MethodGet, path, nil)
}

// Subscription & API Nginx and Cloudflare Tunnel
func (c *Client) ApplySubscriptionNginx(ctx context.Context, certDomainID string) (SubscriptionNginxResponse, error) {
	return doEnvelope[SubscriptionNginxResponse](ctx, c, http.MethodPost, "/api/v1/subscription/nginx", map[string]string{"cert_domain_id": certDomainID})
}
func (c *Client) DisableSubscriptionNginx(ctx context.Context) (SubscriptionNginxResponse, error) {
	return doEnvelope[SubscriptionNginxResponse](ctx, c, http.MethodDelete, "/api/v1/subscription/nginx", nil)
}
func (c *Client) ApplyAPINginx(ctx context.Context, certDomainID string) (APINginxResponse, error) {
	return doEnvelope[APINginxResponse](ctx, c, http.MethodPost, "/api/v1/panel/nginx", map[string]string{"cert_domain_id": certDomainID})
}
func (c *Client) DisableAPINginx(ctx context.Context) (APINginxResponse, error) {
	return doEnvelope[APINginxResponse](ctx, c, http.MethodDelete, "/api/v1/panel/nginx", nil)
}
func (c *Client) GetStreamIncludeStatus(ctx context.Context) (StreamIncludeStatus, error) {
	return doEnvelope[StreamIncludeStatus](ctx, c, http.MethodGet, "/api/v1/nginx/stream-include", nil)
}
func (c *Client) PreviewStreamIncludeFix(ctx context.Context) (StreamIncludePreview, error) {
	return doEnvelope[StreamIncludePreview](ctx, c, http.MethodGet, "/api/v1/nginx/stream-include/preview", nil)
}
func (c *Client) ApplyStreamIncludeFix(ctx context.Context) (StreamIncludeApplyResult, error) {
	return doEnvelope[StreamIncludeApplyResult](ctx, c, http.MethodPost, "/api/v1/nginx/stream-include/apply", nil)
}
func (c *Client) GetFrontMode(ctx context.Context) (FrontModeStatus, error) {
	return doEnvelope[FrontModeStatus](ctx, c, http.MethodGet, "/api/v1/nginx/front-mode", nil)
}
func (c *Client) PrecheckFrontMode(ctx context.Context, target string) (FrontModePrecheckReport, error) {
	q := url.Values{}
	q.Set("target", target)
	return doEnvelope[FrontModePrecheckReport](ctx, c, http.MethodGet, "/api/v1/nginx/front-mode/precheck?"+q.Encode(), nil)
}
func (c *Client) SwitchFrontMode(ctx context.Context, frontMode string) (FrontModeSwitchResponse, error) {
	return doEnvelope[FrontModeSwitchResponse](ctx, c, http.MethodPost, "/api/v1/nginx/front-mode/switch", map[string]string{"front_mode": frontMode})
}
func (c *Client) ApplyXrayRootOverride(ctx context.Context) (XrayRootOverrideResponse, error) {
	return doEnvelope[XrayRootOverrideResponse](ctx, c, http.MethodPost, "/api/v1/xray/root-override", nil)
}
func (c *Client) GetSpeedtestStatus(ctx context.Context) (SpeedtestStatus, error) {
	return doEnvelope[SpeedtestStatus](ctx, c, http.MethodGet, "/api/v1/speedtest", nil)
}

func (c *Client) UpdateSpeedtest(ctx context.Context, req UpdateSpeedtestRequest) (SpeedtestStatus, error) {
	return doEnvelope[SpeedtestStatus](ctx, c, http.MethodPut, "/api/v1/speedtest", req)
}

func (c *Client) StartSpeedtest(ctx context.Context) (SpeedtestStatus, error) {
	return doEnvelope[SpeedtestStatus](ctx, c, http.MethodPost, "/api/v1/speedtest/start", nil)
}

func (c *Client) StopSpeedtest(ctx context.Context) (SpeedtestStatus, error) {
	return doEnvelope[SpeedtestStatus](ctx, c, http.MethodPost, "/api/v1/speedtest/stop", nil)
}

func (c *Client) GetCFTunnelStatus(ctx context.Context) (CFTunnelStatus, error) {
	return doEnvelope[CFTunnelStatus](ctx, c, http.MethodGet, "/api/v1/tunnels/cf/status", nil)
}
func (c *Client) InstallCFTunnel(ctx context.Context) (CFTunnelInstallResponse, error) {
	return doEnvelope[CFTunnelInstallResponse](ctx, c, http.MethodPost, "/api/v1/tunnels/cf/install", nil)
}
func (c *Client) SetupCFTunnel(ctx context.Context, token string) (CFTunnelActionResponse, error) {
	return doEnvelope[CFTunnelActionResponse](ctx, c, http.MethodPost, "/api/v1/tunnels/cf/setup", CFTunnelSetupRequest{TunnelToken: token})
}
func (c *Client) CFTunnelServiceAction(ctx context.Context, action string) (CFTunnelActionResponse, error) {
	return doEnvelope[CFTunnelActionResponse](ctx, c, http.MethodPost, "/api/v1/tunnels/cf/service/"+url.PathEscape(action), nil)
}

func (c *Client) GetPVPNStatus(ctx context.Context) (PVPNStatusResponse, error) {
	return doEnvelope[PVPNStatusResponse](ctx, c, http.MethodGet, "/api/v1/pvpn/status", nil)
}
func (c *Client) GetPVPNCountries(ctx context.Context) (PVPNCountriesResponse, error) {
	return doEnvelope[PVPNCountriesResponse](ctx, c, http.MethodGet, "/api/v1/pvpn/countries", nil)
}
func (c *Client) GetPVPNServers(ctx context.Context, country string) (PVPNServersResponse, error) {
	endpoint := "/api/v1/pvpn/servers"
	if country != "" {
		endpoint += "?country=" + url.QueryEscape(country)
	}
	return doEnvelope[PVPNServersResponse](ctx, c, http.MethodGet, endpoint, nil)
}
func (c *Client) ConnectPVPN(ctx context.Context, req PVPNConnectRequest) (PVPNConnectResponse, error) {
	return doEnvelope[PVPNConnectResponse](ctx, c, http.MethodPost, "/api/v1/pvpn/connect", req)
}
func (c *Client) DisconnectPVPN(ctx context.Context) (PVPNActionResponse, error) {
	return doEnvelope[PVPNActionResponse](ctx, c, http.MethodPost, "/api/v1/pvpn/disconnect", nil)
}
func (c *Client) PVPNServiceAction(ctx context.Context, action string) (PVPNActionResponse, error) {
	return doEnvelope[PVPNActionResponse](ctx, c, http.MethodPost, "/api/v1/pvpn/service/"+url.PathEscape(action), nil)
}
func (c *Client) InstallPVPN(ctx context.Context) (PVPNActionResponse, error) {
	return doEnvelope[PVPNActionResponse](ctx, c, http.MethodPost, "/api/v1/pvpn/install", nil)
}
func (c *Client) EnsurePVPNOutbound(ctx context.Context) (OutboundDTO, error) {
	return doEnvelope[OutboundDTO](ctx, c, http.MethodPost, "/api/v1/pvpn/ensure-outbound", nil)
}
func (c *Client) GetPVPNConfig(ctx context.Context) (PVPNConfigResponse, error) {
	return doEnvelope[PVPNConfigResponse](ctx, c, http.MethodGet, "/api/v1/pvpn/config", nil)
}
func (c *Client) UpdatePVPNConfig(ctx context.Context, req PVPNConfigRequest) (PVPNConfigResponse, error) {
	return doEnvelope[PVPNConfigResponse](ctx, c, http.MethodPut, "/api/v1/pvpn/config", req)
}
func (c *Client) LoginPVPN(ctx context.Context, captchaToken, apiProxyURL string) (PVPNLoginResponse, error) {
	return doEnvelope[PVPNLoginResponse](ctx, c, http.MethodPost, "/api/v1/pvpn/login", PVPNLoginRequest{CaptchaToken: captchaToken, APIProxyURL: apiProxyURL})
}
func (c *Client) ImportPVPNsession(ctx context.Context, req PVPNImportSessionRequest) (PVPNLoginResponse, error) {
	return doEnvelope[PVPNLoginResponse](ctx, c, http.MethodPost, "/api/v1/pvpn/session", req)
}
