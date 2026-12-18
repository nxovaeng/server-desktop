package apiclient

import "time"

// ErrorCode defines standard API error codes aligned with api/openapi.yaml.
type ErrorCode string

const (
	ErrUnauthorized         ErrorCode = "UNAUTHORIZED"
	ErrRateLimited          ErrorCode = "RATE_LIMITED"
	ErrValidation           ErrorCode = "VALIDATION_ERROR"
	ErrNotFound             ErrorCode = "NOT_FOUND"
	ErrConflict             ErrorCode = "CONFLICT"
	ErrForbidden            ErrorCode = "FORBIDDEN"
	ErrXrayValidationFailed ErrorCode = "XRAY_VALIDATION_FAILED"
	ErrSystemCommandFailed  ErrorCode = "SYSTEM_COMMAND_FAILED"
	ErrInternal             ErrorCode = "INTERNAL_ERROR"
)

type ErrorDetail struct {
	Code    ErrorCode              `json:"code"`
	Message string                 `json:"message"`
	Details map[string]interface{} `json:"details,omitempty"`
}

type ErrorResponse struct {
	Success bool        `json:"success"`
	Error   ErrorDetail `json:"error"`
}

type Envelope[T any] struct {
	Success bool         `json:"success"`
	Data    T            `json:"data"`
	Error   *ErrorDetail `json:"error,omitempty"`
}

type DeleteResponse struct {
	ID      string `json:"id"`
	Deleted bool   `json:"deleted"`
}

type HealthResponse struct {
	Status  string `json:"status"`
	Version string `json:"version"`
}

type AuthVerifyResponse struct {
	Valid            bool   `json:"valid"`
	TokenID          string `json:"token_id"`
	TokenName        string `json:"token_name"`
	TokenPrefix      string `json:"token_prefix"`
	TokenRole        string `json:"token_role"`
	Version          string `json:"version"`
	ServerPublicHost string `json:"server_public_host"`
	SubDomain        string `json:"sub_domain"`
	SubPath          string `json:"sub_path"`
	PanelTitle       string `json:"panel_title"`
}

type APITokenDTO struct {
	ID          string     `json:"id"`
	Name        string     `json:"name"`
	TokenPrefix string     `json:"token_prefix"`
	Role        string     `json:"role"`
	ExpiresAt   *time.Time `json:"expires_at"`
	Revoked     bool       `json:"revoked"`
	LastUsedAt  *time.Time `json:"last_used_at"`
	LastIP      string     `json:"last_ip"`
	CreatedAt   time.Time  `json:"created_at"`
}

type TokenListResponse struct {
	Tokens []APITokenDTO `json:"tokens"`
	Total  int           `json:"total"`
}

type CreateTokenRequest struct {
	Name        string `json:"name"`
	ExpiresDays *int   `json:"expires_days,omitempty"`
	Role        string `json:"role,omitempty"`
}

type CreateTokenResponse struct {
	Token          APITokenDTO `json:"token"`
	PlaintextToken string      `json:"plaintext_token"`
}

type TokenDeleteResponse struct {
	ID      string `json:"id"`
	Revoked bool   `json:"revoked"`
	Deleted bool   `json:"deleted"`
}

type DashboardCounts struct {
	Total  int64 `json:"total"`
	Active int64 `json:"active"`
}

type DashboardTraffic struct {
	UsersTrafficUsedBytes int64  `json:"users_traffic_used_bytes"`
	MonthlyNetSentBytes   uint64 `json:"monthly_net_sent_bytes"`
	MonthlyNetRecvBytes   uint64 `json:"monthly_net_recv_bytes"`
	MonthlyNetTotalBytes  uint64 `json:"monthly_net_total_bytes"`
	BaselineMonth         string `json:"baseline_month"`
}

type DashboardSystemMetrics struct {
	Hostname        string  `json:"hostname"`
	OS              string  `json:"os"`
	Platform        string  `json:"platform"`
	UptimeSeconds   uint64  `json:"uptime_seconds"`
	GoVersion       string  `json:"go_version"`
	CPUModel        string  `json:"cpu_model"`
	CPUCores        int     `json:"cpu_cores"`
	CPUUsagePercent float64 `json:"cpu_usage_percent"`
	MemTotalBytes   uint64  `json:"mem_total_bytes"`
	MemUsedBytes    uint64  `json:"mem_used_bytes"`
	MemFreeBytes    uint64  `json:"mem_free_bytes"`
	MemPercent      float64 `json:"mem_percent"`
	DiskTotalBytes  uint64  `json:"disk_total_bytes"`
	DiskUsedBytes   uint64  `json:"disk_used_bytes"`
	DiskFreeBytes   uint64  `json:"disk_free_bytes"`
	DiskPercent     float64 `json:"disk_percent"`
}

type DashboardServices struct {
	XrayActive           bool   `json:"xray_active"`
	XrayStatus           string `json:"xray_status"`
	WireguardInstalled   bool   `json:"wireguard_installed"`
	WireguardActive      bool   `json:"wireguard_active"`
	WireguardInterface   string `json:"wireguard_interface"`
	WireguardOnlinePeers int    `json:"wireguard_online_peers"`
	WireguardTotalPeers  int    `json:"wireguard_total_peers"`
}

type DashboardResponse struct {
	Users        DashboardCounts        `json:"users"`
	Inbounds     DashboardCounts        `json:"inbounds"`
	Outbounds    DashboardCounts        `json:"outbounds"`
	Domains      DashboardCounts        `json:"domains"`
	RoutingRules DashboardCounts        `json:"routing_rules"`
	Traffic      DashboardTraffic       `json:"traffic"`
	System       DashboardSystemMetrics `json:"system"`
	Services     DashboardServices      `json:"services"`
}

type UserSubURLs struct {
	Base64       string `json:"base64"`
	Plain        string `json:"plain"`
	JSON         string `json:"json"`
	YAML         string `json:"yaml"`
	RelativePath string `json:"relative_path"`
}

type UserDTO struct {
	ID                    string      `json:"id"`
	UUID                  string      `json:"uuid"`
	Name                  string      `json:"name"`
	Email                 string      `json:"email"`
	TrafficLimitBytes     int64       `json:"traffic_limit_bytes"`
	TrafficUsedBytes      int64       `json:"traffic_used_bytes"`
	RemainingTrafficBytes int64       `json:"remaining_traffic_bytes"`
	TrafficResetAt        *time.Time  `json:"traffic_reset_at"`
	ExpiryDate            *time.Time  `json:"expiry_date"`
	RemainingDays         int         `json:"remaining_days"`
	Enabled               bool        `json:"enabled"`
	IsActive              bool        `json:"is_active"`
	SubPath               string      `json:"sub_path"`
	SubURLs               UserSubURLs `json:"sub_urls"`
	Note                  string      `json:"note"`
	WGPubKey              string      `json:"wg_pub_key"`
	CreatedAt             time.Time   `json:"created_at"`
	UpdatedAt             time.Time   `json:"updated_at"`
}

type UserListResponse struct {
	Users []UserDTO `json:"users"`
	Total int       `json:"total"`
}

type CreateUserRequest struct {
	Name              string     `json:"name"`
	Email             string     `json:"email,omitempty"`
	UUID              string     `json:"uuid,omitempty"`
	TrafficLimitBytes int64      `json:"traffic_limit_bytes"`
	ExpiryDate        *time.Time `json:"expiry_date,omitempty"`
	ExpireDays        *int       `json:"expire_days,omitempty"`
	Enabled           *bool      `json:"enabled,omitempty"`
	Note              string     `json:"note,omitempty"`
	WGPubKey          string     `json:"wg_pub_key,omitempty"`
}

type UpdateUserRequest struct {
	Name              string     `json:"name"`
	Email             string     `json:"email"`
	UUID              string     `json:"uuid"`
	TrafficLimitBytes int64      `json:"traffic_limit_bytes"`
	ExpiryDate        *time.Time `json:"expiry_date"`
	Enabled           *bool      `json:"enabled,omitempty"`
	Note              string     `json:"note"`
	WGPubKey          string     `json:"wg_pub_key"`
}

type DomainSummaryDTO struct {
	ID         string `json:"id"`
	Domain     string `json:"domain"`
	Type       string `json:"type"`
	IsWildcard bool   `json:"is_wildcard"`
	Enabled    bool   `json:"enabled"`
}

// InboundEndpointDTO is one preferred connect address of an inbound.
// Only address/port/mode vary per endpoint; SNI/Host/Path are always
// derived from the inbound by the server. Mode is the client-side
// xhttp mode (packet-up/stream-up/stream-one); empty for other
// transports.
type InboundEndpointDTO struct {
	ID        string `json:"id"`
	Remark    string `json:"remark"`
	Address   string `json:"address"`
	Port      int    `json:"port"`
	Mode      string `json:"mode"`
	Enabled   bool   `json:"enabled"`
	SortOrder int    `json:"sort_order"`
}

type InboundDTO struct {
	ID             string               `json:"id"`
	Tag            string               `json:"tag"`
	Protocol       string               `json:"protocol"`
	Transport      string               `json:"transport"`
	Port           int                  `json:"port"`
	DomainID       string               `json:"domain_id"`
	Domain         *DomainSummaryDTO    `json:"domain"`
	Path           string               `json:"path"`
	ServiceName    string               `json:"service_name"`
	Host           string               `json:"host"`
	ActualDomain   string               `json:"actual_domain"`
	CustomSNI      string               `json:"custom_sni"`
	Endpoints      []InboundEndpointDTO `json:"endpoints"`
	HasWGSecretKey bool                 `json:"has_wg_secret_key"`
	WGPublicKey    string               `json:"wg_public_key"`
	WGPeerPubKey   string               `json:"wg_peer_pub_key"`
	WGMTU          int                  `json:"wg_mtu"`
	WGLocalIP      string               `json:"wg_local_ip"`
	ExcludeFromSub bool                 `json:"exclude_from_sub"`
	Enabled        bool                 `json:"enabled"`
	Remark         string               `json:"remark"`
	CreatedAt      time.Time            `json:"created_at"`
	UpdatedAt      time.Time            `json:"updated_at"`
}

type InboundListResponse struct {
	Inbounds []InboundDTO `json:"inbounds"`
	Total    int          `json:"total"`
}

type UpsertInboundRequest struct {
	Tag            string               `json:"tag,omitempty"`
	Protocol       string               `json:"protocol,omitempty"`
	Transport      string               `json:"transport,omitempty"`
	Port           int                  `json:"port,omitempty"`
	DomainID       string               `json:"domain_id,omitempty"`
	Path           string               `json:"path,omitempty"`
	ServiceName    string               `json:"service_name,omitempty"`
	Host           string               `json:"host,omitempty"`
	CustomSNI      string               `json:"custom_sni,omitempty"`
	Endpoints      []InboundEndpointDTO `json:"endpoints"`
	WGSecretKey    string               `json:"wg_secret_key,omitempty"`
	WGPublicKey    string               `json:"wg_public_key,omitempty"`
	WGPeerPubKey   string               `json:"wg_peer_pub_key,omitempty"`
	WGMTU          int                  `json:"wg_mtu,omitempty"`
	WGLocalIP      string               `json:"wg_local_ip,omitempty"`
	ExcludeFromSub bool                 `json:"exclude_from_sub"`
	Enabled        *bool                `json:"enabled,omitempty"`
	RandomPort     bool                 `json:"random_port,omitempty"`
	RandomPath     bool                 `json:"random_path,omitempty"`
	Remark         string               `json:"remark,omitempty"`
}

type InboundWGClientConfigResponse struct {
	InboundID       string `json:"inbound_id"`
	InboundTag      string `json:"inbound_tag"`
	ServerPublicKey string `json:"server_public_key"`
	ServerHost      string `json:"server_host"`
	Port            int    `json:"port"`
	Endpoint        string `json:"endpoint"`
	PeerIP          string `json:"peer_ip"`
	MTU             int    `json:"mtu"`
	WGConf          string `json:"wg_conf"`
}

type OutboundDTO struct {
	ID                string    `json:"id"`
	Tag               string    `json:"tag"`
	Type              string    `json:"type"`
	Server            string    `json:"server"`
	Port              int       `json:"port"`
	Username          string    `json:"username"`
	HasPassword       bool      `json:"has_password"`
	HasWGSecretKey    bool      `json:"has_wg_secret_key"`
	WGClientPubKey    string    `json:"wg_client_pub_key"`
	WGPublicKey       string    `json:"wg_public_key"`
	WGReserved        string    `json:"wg_reserved"`
	WGLocalIPv4       string    `json:"wg_local_ipv4"`
	WGLocalIPv6       string    `json:"wg_local_ipv6"`
	WGMTU             int       `json:"wg_mtu"`
	WGDNS             string    `json:"wg_dns"`
	HasTrojanPassword bool      `json:"has_trojan_password"`
	TrojanSNI         string    `json:"trojan_sni"`
	TrojanNetwork     string    `json:"trojan_network"`
	UUID              string    `json:"uuid"`
	Flow              string    `json:"flow"`
	Security          string    `json:"security"`
	Network           string    `json:"network"`
	HeaderType        string    `json:"header_type"`
	RequestHost       string    `json:"request_host"`
	Path              string    `json:"path"`
	ServiceName       string    `json:"service_name"`
	TLS               bool      `json:"tls"`
	TLSServerName     string    `json:"tls_server_name"`
	TLSALPN           string    `json:"tls_alpn"`
	Reality           bool      `json:"reality"`
	RealityPubKey     string    `json:"reality_pubkey"`
	RealityShortID    string    `json:"reality_short_id"`
	RealitySNI        string    `json:"reality_sni"`
	Enabled           bool      `json:"enabled"`
	Priority          int       `json:"priority"`
	Remark            string    `json:"remark"`
	CreatedAt         time.Time `json:"created_at"`
	UpdatedAt         time.Time `json:"updated_at"`
}

type OutboundListResponse struct {
	Outbounds []OutboundDTO `json:"outbounds"`
	Total     int           `json:"total"`
}

type UpsertOutboundRequest struct {
	Tag            string `json:"tag,omitempty"`
	Type           string `json:"type"`
	Server         string `json:"server,omitempty"`
	Port           int    `json:"port,omitempty"`
	Username       string `json:"username,omitempty"`
	Password       string `json:"password,omitempty"`
	WGSecretKey    string `json:"wg_secret_key,omitempty"`
	WGClientPubKey string `json:"wg_client_pub_key,omitempty"`
	WGPublicKey    string `json:"wg_public_key,omitempty"`
	WGReserved     string `json:"wg_reserved,omitempty"`
	WGLocalIPv4    string `json:"wg_local_ipv4,omitempty"`
	WGLocalIPv6    string `json:"wg_local_ipv6,omitempty"`
	WGMTU          int    `json:"wg_mtu,omitempty"`
	WGDNS          string `json:"wg_dns,omitempty"`
	TrojanPassword string `json:"trojan_password,omitempty"`
	TrojanSNI      string `json:"trojan_sni,omitempty"`
	TrojanNetwork  string `json:"trojan_network,omitempty"`
	UUID           string `json:"uuid,omitempty"`
	Flow           string `json:"flow,omitempty"`
	Security       string `json:"security,omitempty"`
	Network        string `json:"network,omitempty"`
	HeaderType     string `json:"header_type,omitempty"`
	RequestHost    string `json:"request_host,omitempty"`
	Path           string `json:"path,omitempty"`
	ServiceName    string `json:"service_name,omitempty"`
	TLS            bool   `json:"tls"`
	TLSServerName  string `json:"tls_server_name,omitempty"`
	TLSALPN        string `json:"tls_alpn,omitempty"`
	Reality        bool   `json:"reality"`
	RealityPubKey  string `json:"reality_pubkey,omitempty"`
	RealityShortID string `json:"reality_short_id,omitempty"`
	RealitySNI     string `json:"reality_sni,omitempty"`
	Enabled        *bool  `json:"enabled,omitempty"`
	Priority       int    `json:"priority"`
	Remark         string `json:"remark,omitempty"`
}

type ImportShareLinkRequest struct {
	Link string `json:"link"`
}

type ParseWireGuardConfigRequest struct {
	Config string `json:"config"`
}

type ParsedWireGuardConfig struct {
	PrivateKey      string `json:"private_key"`
	ClientPublicKey string `json:"client_public_key"`
	PublicKey       string `json:"public_key"`
	Endpoint        string `json:"endpoint"`
	Server          string `json:"server"`
	Port            int    `json:"port"`
	Address         string `json:"address"`
	LocalIPv4       string `json:"local_ipv4"`
	LocalIPv6       string `json:"local_ipv6"`
	DNS             string `json:"dns"`
	MTU             int    `json:"mtu"`
}

type OutboundTestResult struct {
	Success    bool   `json:"success"`
	Message    string `json:"message"`
	LatencyMs  int64  `json:"latency_ms,omitempty"`
	Endpoint   string `json:"endpoint,omitempty"`
	OutboundIP string `json:"outbound_ip,omitempty"`
	Location   string `json:"location,omitempty"`
}

type WGKeyPair struct {
	PrivateKey string `json:"private_key"`
	PublicKey  string `json:"public_key"`
}

type RoutingRuleDTO struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	Type        string    `json:"type"`
	InboundTag  string    `json:"inbound_tag"`
	Domains     string    `json:"domains"`
	IPs         string    `json:"ips"`
	GeoSiteTags string    `json:"geosite_tags"`
	GeoIPCodes  string    `json:"geoip_codes"`
	Protocols   string    `json:"protocols"`
	OutboundTag string    `json:"outbound_tag"`
	Priority    int       `json:"priority"`
	Enabled     bool      `json:"enabled"`
	Remark      string    `json:"remark"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

type RoutingRuleListResponse struct {
	Rules []RoutingRuleDTO `json:"rules"`
	Total int              `json:"total"`
}

type UpsertRoutingRuleRequest struct {
	Name        string `json:"name"`
	Type        string `json:"type"`
	InboundTag  string `json:"inbound_tag,omitempty"`
	Domains     string `json:"domains,omitempty"`
	IPs         string `json:"ips,omitempty"`
	GeoSiteTags string `json:"geosite_tags,omitempty"`
	GeoIPCodes  string `json:"geoip_codes,omitempty"`
	Protocols   string `json:"protocols,omitempty"`
	OutboundTag string `json:"outbound_tag"`
	Priority    int    `json:"priority"`
	Enabled     *bool  `json:"enabled,omitempty"`
	Remark      string `json:"remark,omitempty"`
}

type ImportPresetResponse struct {
	Preset        string           `json:"preset"`
	ImportedCount int              `json:"imported_count"`
	SkippedCount  int              `json:"skipped_count"`
	Rules         []RoutingRuleDTO `json:"rules"`
}

type GeoDataInfo struct {
	GeoSiteAvailable bool     `json:"geosite_available"`
	GeoIPAvailable   bool     `json:"geoip_available"`
	GeoSiteTags      []string `json:"geosite_tags"`
	GeoIPCodes       []string `json:"geoip_codes"`
}

type DomainDTO struct {
	ID             string     `json:"id"`
	Domain         string     `json:"domain"`
	Type           string     `json:"type"`
	IsWildcard     bool       `json:"is_wildcard"`
	CertPath       string     `json:"cert_path"`
	KeyPath        string     `json:"key_path"`
	Enabled        bool       `json:"enabled"`
	HasCert        bool       `json:"has_cert"`
	CertExpiryDate *time.Time `json:"cert_expiry_date"`
	DaysToExpiry   *int       `json:"days_to_expiry"`
	CertIssuer     string     `json:"cert_issuer"`
	CreatedAt      time.Time  `json:"created_at"`
	UpdatedAt      time.Time  `json:"updated_at"`
}

type DomainListResponse struct {
	Domains []DomainDTO `json:"domains"`
	Total   int         `json:"total"`
}

type UpsertDomainRequest struct {
	Domain     string `json:"domain"`
	Type       string `json:"type,omitempty"`
	IsWildcard bool   `json:"is_wildcard"`
	CertPath   string `json:"cert_path,omitempty"`
	KeyPath    string `json:"key_path,omitempty"`
	Enabled    *bool  `json:"enabled,omitempty"`
}

type ImportCertRequest struct {
	Domain   string `json:"domain"`
	CertPath string `json:"cert_path"`
	KeyPath  string `json:"key_path"`
}

type UploadCertRequest struct {
	Domain  string `json:"domain"`
	Type    string `json:"type,omitempty"`
	CertPEM string `json:"cert_pem"`
	KeyPEM  string `json:"key_pem"`
	Enabled *bool  `json:"enabled,omitempty"`
}

type IssueCertRequest struct {
	AccountID       string `json:"account_id,omitempty"`
	ReloadCmd       string `json:"reload_cmd,omitempty"`
	Domain          string `json:"domain"`
	IncludeWildcard bool   `json:"include_wildcard"`
	Type            string `json:"type,omitempty"`
	Provider        string `json:"provider"`
	CFToken         string `json:"cf_token,omitempty"`
	CFKey           string `json:"cf_key,omitempty"`
	CFEmail         string `json:"cf_email,omitempty"`
	CFZoneID        string `json:"cf_zone_id,omitempty"`
	LuaKey          string `json:"lua_key,omitempty"`
	LuaEmail        string `json:"lua_email,omitempty"`
	CAServer        string `json:"ca_server,omitempty"`
	Email           string `json:"email,omitempty"`
	Force           bool   `json:"force"`
}

type IssueCertResponse struct {
	Domain         DomainDTO `json:"domain"`
	AccountID      string    `json:"account_id"`
	Provider       string    `json:"provider"`
	CAServer       string    `json:"ca_server"`
	ReusedExisting bool      `json:"reused_existing"`
	Output         string    `json:"output"`
	Warnings       []string  `json:"warnings"`
}

type AcmeAccountDTO struct {
	ID         string    `json:"id"`
	Name       string    `json:"name"`
	Slug       string    `json:"slug"`
	CAServer   string    `json:"ca_server"`
	Email      string    `json:"email"`
	IsDefault  bool      `json:"is_default"`
	CertCount  int       `json:"cert_count"`
	ConfigHome string    `json:"config_home"`
	CertHome   string    `json:"cert_home"`
	CreatedAt  time.Time `json:"created_at"`
	UpdatedAt  time.Time `json:"updated_at"`
}

type AcmeAccountListResponse struct {
	Accounts []AcmeAccountDTO `json:"accounts"`
}

type CreateAcmeAccountRequest struct {
	Name     string `json:"name"`
	Slug     string `json:"slug,omitempty"`
	CAServer string `json:"ca_server,omitempty"`
	Email    string `json:"email,omitempty"`
}

type AcmeCertDTO struct {
	AccountID      string     `json:"account_id"`
	Domain         string     `json:"domain"`
	SANDomains     string     `json:"san_domains"`
	KeyLength      string     `json:"key_length"`
	IsECC          bool       `json:"is_ecc"`
	CA             string     `json:"ca"`
	CreatedAt      string     `json:"created_at"`
	NextRenewAt    *time.Time `json:"next_renew_at"`
	ReloadCmd      string     `json:"reload_cmd"`
	RealCertPath   string     `json:"real_cert_path"`
	RealKeyPath    string     `json:"real_key_path"`
	RealFullChain  string     `json:"real_fullchain_path"`
	CertDir        string     `json:"cert_dir"`
	Status         string     `json:"status"`
	PanelDomainID  string     `json:"panel_domain_id"`
	PanelDomain    string     `json:"panel_domain"`
	CertExpiryDate *time.Time `json:"cert_expiry_date"`
	DaysToExpiry   *int       `json:"days_to_expiry"`
}

type AcmeCertListResponse struct {
	Account  AcmeAccountDTO `json:"account"`
	Certs    []AcmeCertDTO  `json:"certs"`
	Warnings []string       `json:"warnings"`
}

type RemoveAcmeCertRequest struct {
	AccountID         string `json:"account_id,omitempty"`
	Domain            string `json:"domain"`
	DeletePanelRecord bool   `json:"delete_panel_record"`
	DeleteFiles       bool   `json:"delete_files"`
}

type RemoveAcmeCertResponse struct {
	Domain             string `json:"domain"`
	Removed            bool   `json:"removed"`
	PanelRecordDeleted bool   `json:"panel_record_deleted"`
	FilesDeleted       bool   `json:"files_deleted"`
	Output             string `json:"output"`
}

type UpdateAcmeReloadCmdRequest struct {
	AccountID string `json:"account_id,omitempty"`
	Domain    string `json:"domain"`
	ReloadCmd string `json:"reload_cmd"`
}

type UpdateAcmeReloadCmdResponse struct {
	Domain    string `json:"domain"`
	ReloadCmd string `json:"reload_cmd"`
	Output    string `json:"output"`
}

type WGServiceStatus struct {
	IsLinux         bool   `json:"is_linux"`
	IsInstalled     bool   `json:"is_installed"`
	IsActive        bool   `json:"is_active"`
	IsEnabled       bool   `json:"is_enabled"`
	InterfaceName   string `json:"interface_name"`
	ListenPort      int    `json:"listen_port"`
	PublicKey       string `json:"public_key"`
	Address         string `json:"address"`
	TotalPeers      int    `json:"total_peers"`
	ActivePeers     int    `json:"active_peers"`
	OnlinePeers     int    `json:"online_peers"`
	PortConflict    bool   `json:"port_conflict"`
	ConflictInbound string `json:"conflict_inbound"`
	IPv4Forwarding  bool   `json:"ipv4_forwarding"`
	IPv6Forwarding  bool   `json:"ipv6_forwarding"`
	EnableNAT       bool   `json:"enable_nat"`
}

type WGSetupEnvResponse struct {
	Success bool   `json:"success"`
	Message string `json:"message"`
}

type WGServiceActionResponse struct {
	Action  string          `json:"action"`
	Success bool            `json:"success"`
	Status  WGServiceStatus `json:"status"`
}

type WGServerConfigDTO struct {
	ID            uint      `json:"id"`
	InterfaceName string    `json:"interface_name"`
	HasPrivateKey bool      `json:"has_private_key"`
	PublicKey     string    `json:"public_key"`
	ListenPort    int       `json:"listen_port"`
	Address       string    `json:"address"`
	MTU           int       `json:"mtu"`
	EnableNAT     bool      `json:"enable_nat"`
	PostUp        string    `json:"post_up"`
	PostDown      string    `json:"post_down"`
	Enabled       bool      `json:"enabled"`
	UpdatedAt     time.Time `json:"updated_at"`
}

type UpdateWGServerRequest struct {
	InterfaceName string `json:"interface_name,omitempty"`
	ListenPort    int    `json:"listen_port,omitempty"`
	Address       string `json:"address,omitempty"`
	MTU           int    `json:"mtu,omitempty"`
	PrivateKey    string `json:"private_key,omitempty"`
	EnableNAT     *bool  `json:"enable_nat,omitempty"`
	PostUp        string `json:"post_up,omitempty"`
	PostDown      string `json:"post_down,omitempty"`
	Enabled       *bool  `json:"enabled,omitempty"`
}

type WGPeerRuntimeStats struct {
	PublicKey       string     `json:"public_key"`
	Endpoint        string     `json:"endpoint"`
	AllowedIPs      string     `json:"allowed_ips"`
	LatestHandshake *time.Time `json:"latest_handshake"`
	HandshakeAgo    string     `json:"handshake_ago"`
	TransferRx      int64      `json:"transfer_rx"`
	TransferTx      int64      `json:"transfer_tx"`
	TransferRxHuman string     `json:"transfer_rx_human"`
	TransferTxHuman string     `json:"transfer_tx_human"`
	IsOnline        bool       `json:"is_online"`
}

type WGPeerDTO struct {
	ID                  uint               `json:"id"`
	Name                string             `json:"name"`
	PublicKey           string             `json:"public_key"`
	HasPrivateKey       bool               `json:"has_private_key"`
	HasPresharedKey     bool               `json:"has_preshared_key"`
	AllowedIPs          string             `json:"allowed_ips"`
	Endpoint            string             `json:"endpoint"`
	PersistentKeepalive int                `json:"persistent_keepalive"`
	Enabled             bool               `json:"enabled"`
	Runtime             WGPeerRuntimeStats `json:"runtime"`
	CreatedAt           time.Time          `json:"created_at"`
	UpdatedAt           time.Time          `json:"updated_at"`
}

type WGPeerListResponse struct {
	Peers           []WGPeerDTO `json:"peers"`
	NextAvailableIP string      `json:"next_available_ip"`
	Total           int         `json:"total"`
}

type UpsertWGPeerRequest struct {
	Name                string `json:"name"`
	PublicKey           string `json:"public_key,omitempty"`
	PrivateKey          string `json:"private_key,omitempty"`
	PresharedKey        string `json:"preshared_key,omitempty"`
	AllowedIPs          string `json:"allowed_ips,omitempty"`
	Endpoint            string `json:"endpoint,omitempty"`
	PersistentKeepalive int    `json:"persistent_keepalive,omitempty"`
	Enabled             *bool  `json:"enabled,omitempty"`
}

type WGPeerExportConfigResponse struct {
	PeerID        uint   `json:"peer_id"`
	PeerName      string `json:"peer_name"`
	ServerHost    string `json:"server_host"`
	Endpoint      string `json:"endpoint"`
	WGConf        string `json:"wg_conf"`
	XrayJSON      string `json:"xray_json"`
	HasPrivateKey bool   `json:"has_private_key"`
}

type XrayStatusResponse struct {
	Status string `json:"status"`
	Active bool   `json:"active"`
}

type XrayRestartResponse struct {
	Restarted bool   `json:"restarted"`
	Status    string `json:"status"`
	Active    bool   `json:"active"`
}

type XrayConfigResponse struct {
	Config      map[string]interface{} `json:"config"`
	Raw         string                 `json:"raw"`
	CurrentHash string                 `json:"current_hash,omitempty"`
	AppliedHash string                 `json:"applied_hash,omitempty"`
	Dirty       bool                   `json:"dirty,omitempty"`
}

type XrayApplyRequest struct {
	Hot   bool `json:"hot"`
	Force bool `json:"force"`
}

type XrayApplyResponse struct {
	Applied   bool     `json:"applied"`
	Method    string   `json:"method"`
	ConfigLen int      `json:"config_len"`
	Changed   bool     `json:"changed"`
	Warnings  []string `json:"warnings,omitempty"`
	Message   string   `json:"message"`
}

type SettingsDTO struct {
	PanelTitle              string `json:"panel_title"`
	SubDomain               string `json:"sub_domain"`
	SubPath                 string `json:"sub_path"`
	SubNginxEnabled         bool   `json:"sub_nginx_enabled"`
	APIDomain               string `json:"api_domain"`
	APINginxEnabled         bool   `json:"api_nginx_enabled"`
	ServerPublicHost        string `json:"server_public_host"`
	XrayLogLevel            string `json:"xray_log_level"`
	EnableTrafficStats      bool   `json:"enable_traffic_stats"`
	EnableSniffing          bool   `json:"enable_sniffing"`
	DefaultTrafficLimit     int64  `json:"default_traffic_limit"`
	DefaultExpireDays       int    `json:"default_expire_days"`
	DirectDomainStrategy    string `json:"direct_domain_strategy"`
	CNIPFallback            string `json:"cn_ip_fallback"`
	MonthlyNetBaselineSent  string `json:"monthly_net_baseline_sent"`
	MonthlyNetBaselineRecv  string `json:"monthly_net_baseline_recv"`
	MonthlyNetBaselineMonth string `json:"monthly_net_baseline_month"`
	// FrontMode is the global front-door mode: stream (default) or http.
	FrontMode string `json:"front_mode"`
}

type UpdateSettingsRequest struct {
	PanelTitle           *string `json:"panel_title,omitempty"`
	SubDomain            *string `json:"sub_domain,omitempty"`
	SubPath              *string `json:"sub_path,omitempty"`
	SubNginxEnabled      *bool   `json:"sub_nginx_enabled,omitempty"`
	APIDomain            *string `json:"api_domain,omitempty"`
	APINginxEnabled      *bool   `json:"api_nginx_enabled,omitempty"`
	ServerPublicHost     *string `json:"server_public_host,omitempty"`
	XrayLogLevel         *string `json:"xray_log_level,omitempty"`
	EnableTrafficStats   *bool   `json:"enable_traffic_stats,omitempty"`
	EnableSniffing       *bool   `json:"enable_sniffing,omitempty"`
	DefaultTrafficLimit  *int64  `json:"default_traffic_limit,omitempty"`
	DefaultExpireDays    *int    `json:"default_expire_days,omitempty"`
	DirectDomainStrategy *string `json:"direct_domain_strategy,omitempty"`
	CNIPFallback         *string `json:"cn_ip_fallback,omitempty"`
	// FrontMode, when different from the current/applied mode, makes
	// PUT /settings run the transactional front-mode switch server-side
	// (failure: 400 with error.details.front_mode_switch). The desktop
	// switches via the precheck/switch endpoints instead and does not
	// send this on ordinary saves.
	FrontMode *string `json:"front_mode,omitempty"`
}

type SubscriptionNginxResponse struct {
	Enabled           bool     `json:"enabled"`
	Domain            string   `json:"domain"`
	SubPath           string   `json:"sub_path"`
	ConfigPath        string   `json:"config_path"`
	MatchedCertDomain string   `json:"matched_cert_domain"`
	StreamConfigPath  string   `json:"stream_config_path"`
	StreamRoute       string   `json:"stream_route"`
	Warnings          []string `json:"warnings,omitempty"`
	Reloaded          bool     `json:"reloaded"`
	Message           string   `json:"message"`
}

type APINginxResponse struct {
	Enabled           bool     `json:"enabled"`
	Domain            string   `json:"domain"`
	DirectURL         string   `json:"direct_url"`
	ConfigPath        string   `json:"config_path"`
	MatchedCertDomain string   `json:"matched_cert_domain"`
	StreamConfigPath  string   `json:"stream_config_path"`
	StreamRoute       string   `json:"stream_route"`
	Warnings          []string `json:"warnings,omitempty"`
	Reloaded          bool     `json:"reloaded"`
	Message           string   `json:"message"`
}

// StreamIncludeStatus mirrors GET /api/v1/nginx/stream-include: whether
// nginx.conf references the managed stream.d directory so the 443 SNI
// routing config is actually loaded. Status is one of
// ready|missing|conflict|unknown.
type StreamIncludeStatus struct {
	Status     string   `json:"status"`
	MainConfig string   `json:"main_config"`
	StreamDir  string   `json:"stream_dir"`
	Managed    bool     `json:"managed"`
	Conflicts  []string `json:"conflicts"`
	Warnings   []string `json:"warnings"`
	Message    string   `json:"message"`
}

// StreamIncludePreview mirrors GET /api/v1/nginx/stream-include/preview:
// the diff a fix would apply to nginx.conf, without writing anything.
// InsertPosition is kept opaque (line number or description, backend's
// choice) and only displayed.
type StreamIncludePreview struct {
	Status         string   `json:"status"`
	MainConfig     string   `json:"main_config"`
	Diff           string   `json:"diff"`
	Snippet        string   `json:"snippet"`
	InsertPosition any      `json:"insert_position"`
	Conflicts      []string `json:"conflicts"`
	Warnings       []string `json:"warnings"`
	Message        string   `json:"message"`
}

// StreamIncludeApplyResult mirrors POST /api/v1/nginx/stream-include/apply.
type StreamIncludeApplyResult struct {
	Status     string   `json:"status"`
	Applied    bool     `json:"applied"`
	MainConfig string   `json:"main_config"`
	BackupPath string   `json:"backup_path"`
	Reloaded   bool     `json:"reloaded"`
	Warnings   []string `json:"warnings"`
	Message    string   `json:"message"`
}

// FrontModeCheck is one structured precheck item for a front-mode
// switch. Status is ok | warning | error; error blocks the switch.
type FrontModeCheck struct {
	Key     string   `json:"key"`
	Status  string   `json:"status"`
	Message string   `json:"message"`
	Details []string `json:"details"`
}

// FrontModeLocationPreview is one location a domain server will
// serve in the target mode. Kind: xhttp | grpc | ws | subscription |
// api | panel | speedtest | manual.
type FrontModeLocationPreview struct {
	Prefix string `json:"prefix"`
	Kind   string `json:"kind"`
	Label  string `json:"label"`
}

// FrontModeDomainPreview is one domain's target-mode shape.
type FrontModeDomainPreview struct {
	Domain          string                     `json:"domain"`
	CertDomain      string                     `json:"cert_domain"`
	CertPath        string                     `json:"cert_path"`
	Locations       []FrontModeLocationPreview `json:"locations"`
	ManualLocations bool                       `json:"manual_locations"`
}

// FrontModeFileChanges previews the managed file-set delta.
type FrontModeFileChanges struct {
	Create []string `json:"create"`
	Update []string `json:"update"`
	Delete []string `json:"delete"`
}

// FrontModePrecheckReport mirrors GET /api/v1/nginx/front-mode/precheck:
// the structured migration report rendered before a switch.
type FrontModePrecheckReport struct {
	CurrentMode   string                   `json:"current_mode"`
	AppliedMode   string                   `json:"applied_mode"`
	TargetMode    string                   `json:"target_mode"`
	OK            bool                     `json:"ok"`
	AlreadyInMode bool                     `json:"already_in_mode"`
	Checks        []FrontModeCheck         `json:"checks"`
	Warnings      []string                 `json:"warnings"`
	Errors        []string                 `json:"errors"`
	Domains       []FrontModeDomainPreview `json:"domains"`
	Files         FrontModeFileChanges     `json:"files"`
}

// XrayServiceUserStatus mirrors the backend xray unit service-user
// probe: non-root units cannot read 0600 root certificate keys in
// stream mode (xray terminates TLS); Fixable offers the root
// override one-click fix.
type XrayServiceUserStatus struct {
	Known          bool     `json:"known"`
	Skipped        bool     `json:"skipped"`
	User           string   `json:"user"`
	Group          string   `json:"group"`
	DynamicUser    bool     `json:"dynamic_user"`
	IsRoot         bool     `json:"is_root"`
	Fixable        bool     `json:"fixable"`
	UnreadableKeys []string `json:"unreadable_keys"`
	Message        string   `json:"message"`
}

// XrayRootOverrideResponse mirrors POST /api/v1/xray/root-override.
type XrayRootOverrideResponse struct {
	Applied       bool     `json:"applied"`
	AlreadyRoot   bool     `json:"already_root"`
	RolledBack    bool     `json:"rolled_back"`
	OverridePath  string   `json:"override_path"`
	BackupPath    string   `json:"backup_path"`
	XrayRestarted bool     `json:"xray_restarted"`
	Active        bool     `json:"active"`
	Warnings      []string `json:"warnings"`
	Message       string   `json:"message"`
}

// FrontModeStatus mirrors GET /api/v1/nginx/front-mode: configured and
// applied mode, dirty flag, plus the precheck for the other mode.
type FrontModeStatus struct {
	FrontMode        string                   `json:"front_mode"`
	AppliedFrontMode string                   `json:"applied_front_mode"`
	Dirty            bool                     `json:"dirty"`
	Precheck         *FrontModePrecheckReport `json:"precheck"`
	XrayServiceUser  *XrayServiceUserStatus   `json:"xray_service_user"`
}

// FrontModeSwitchResponse mirrors POST /api/v1/nginx/front-mode/switch.
// Domain outcomes are always HTTP 200: Applied=false with
// RolledBack=true means a step failed and the previous file set,
// front_mode and xray config were restored; Applied=false without
// rollback means precheck/already-in-mode stopped it before changes.
type FrontModeSwitchResponse struct {
	Applied        bool                     `json:"applied"`
	RolledBack     bool                     `json:"rolled_back"`
	CurrentMode    string                   `json:"current_mode"`
	TargetMode     string                   `json:"target_mode"`
	FrontMode      string                   `json:"front_mode"`
	NginxRestarted bool                     `json:"nginx_restarted"`
	XrayRestarted  bool                     `json:"xray_restarted"`
	Warnings       []string                 `json:"warnings"`
	Message        string                   `json:"message"`
	Preview        *FrontModePrecheckReport `json:"preview"`
}

type CFTunnelStatus struct {
	IsLinux             bool   `json:"is_linux"`
	Installed           bool   `json:"installed"`
	BinaryPath          string `json:"binary_path"`
	Version             string `json:"version"`
	ServiceInstalled    bool   `json:"service_installed"`
	Active              bool   `json:"active"`
	Enabled             bool   `json:"enabled"`
	Status              string `json:"status"`
	PanelListen         string `json:"panel_listen"`
	SubDomain           string `json:"sub_domain"`
	SubPath             string `json:"sub_path"`
	RecommendedService  string `json:"recommended_service"`
	RecommendedPathRule string `json:"recommended_path_rule"`
}

type CFTunnelSetupRequest struct {
	TunnelToken string `json:"tunnel_token"`
}

type SpeedtestStatus struct {
	Enabled    bool   `json:"enabled"`
	Domain     string `json:"domain"`
	SubPath    string `json:"sub_path"`
	FileExists bool   `json:"file_exists"`
	FileSize   int64  `json:"file_size"`
	URL        string `json:"url"`
	ConfigPath string `json:"config_path"`
}

type UpdateSpeedtestRequest struct {
	Domain  *string `json:"domain,omitempty"`
	SubPath *string `json:"sub_path,omitempty"`
}

type CFTunnelInstallResponse struct {
	Installed  bool   `json:"installed"`
	BinaryPath string `json:"binary_path"`
	Version    string `json:"version"`
	Message    string `json:"message"`
}

type CFTunnelActionResponse struct {
	Action  string         `json:"action"`
	Success bool           `json:"success"`
	Status  CFTunnelStatus `json:"status"`
	Message string         `json:"message"`
}

type PanelRestartResponse struct {
	Restarting bool   `json:"restarting"`
	Message    string `json:"message"`
}

type LogsResponse struct {
	Service string `json:"service"`
	Lines   int    `json:"lines"`
	Content string `json:"content"`
}

type ClearLogsRequest struct {
	Service string `json:"service"`
}

// ClearLogsResponse mirrors the backend per-item clear report. JournalCleared
// means the journal vacuum ran (all units, entries older than 7 days only;
// journald cannot delete one unit).
type ClearLogsResponse struct {
	Service        string   `json:"service"`
	TruncatedFiles []string `json:"truncated_files"`
	JournalCleared bool     `json:"journal_cleared"`
	Warnings       []string `json:"warnings"`
}

type AuditLogDTO struct {
	ID          string    `json:"id"`
	CreatedAt   time.Time `json:"created_at"`
	TokenID     string    `json:"token_id"`
	TokenName   string    `json:"token_name"`
	TokenPrefix string    `json:"token_prefix"`
	Method      string    `json:"method"`
	Path        string    `json:"path"`
	Params      string    `json:"params"`
	StatusCode  int       `json:"status_code"`
	Success     bool      `json:"success"`
	ClientIP    string    `json:"client_ip"`
}

type AuditLogListResponse struct {
	Logs  []AuditLogDTO `json:"logs"`
	Total int64         `json:"total"`
}

// ===== Proton VPN Wireproxy =====

type PVPNStatusResponse struct {
	Installed      bool   `json:"installed"`
	ServiceStatus  string `json:"service_status"`
	Running        bool   `json:"running"`
	Server         string `json:"server"`
	Country        string `json:"country"`
	IP             string `json:"ip"`
	Port           int    `json:"port"`
	LoggedIn       bool   `json:"logged_in"`
	AuthMode       string `json:"auth_mode"`
	CertExpiresAt  int64  `json:"cert_expires_at"`
	TotalServers   int    `json:"total_servers"`
	Tier           int    `json:"tier"`
	OutboundExists bool   `json:"outbound_exists"`
	OutboundTag    string `json:"outbound_tag"`
	APIEndpoint    string `json:"api_endpoint"`
	SessionPath    string `json:"session_path,omitempty"`
}

type PVPNCountryDTO struct {
	Code    string `json:"code"`
	Name    string `json:"name"`
	Count   int    `json:"count"`
	AvgLoad int    `json:"avg_load"`
}

type PVPNCountriesResponse struct {
	Countries []PVPNCountryDTO `json:"countries"`
}

type PVPNServerDTO struct {
	Name    string  `json:"name"`
	EntryIP string  `json:"entry_ip"`
	Country string  `json:"country"`
	Tier    int     `json:"tier"`
	Load    int     `json:"load"`
	Score   float64 `json:"score"`
	Status  int     `json:"status"`
}

type PVPNServersResponse struct {
	Servers []PVPNServerDTO `json:"servers"`
}

type PVPNConnectRequest struct {
	Country        string `json:"country"`
	Server         string `json:"server,omitempty"`
	EnsureOutbound bool   `json:"ensure_outbound"`
}

type PVPNConnectResponse struct {
	Success     bool   `json:"success"`
	Server      string `json:"server"`
	Country     string `json:"country,omitempty"`
	OutboundTag string `json:"outbound_tag,omitempty"`
	Message     string `json:"message"`
}

type PVPNActionResponse struct {
	Success bool   `json:"success"`
	Message string `json:"message"`
}

type PVPNConfigRequest struct {
	SocksPort   int    `json:"socks_port"`
	APIProxyURL string `json:"api_proxy_url,omitempty"`
}

type PVPNConfigResponse struct {
	SocksPort   int    `json:"socks_port"`
	SocksHost   string `json:"socks_host"`
	DataDir     string `json:"data_dir"`
	SessionPath string `json:"session_path"`
	APIProxyURL string `json:"api_proxy_url,omitempty"`
	Message     string `json:"message,omitempty"`
}

type PVPNLoginRequest struct {
	CaptchaToken string `json:"captcha_token,omitempty"`
	APIProxyURL  string `json:"api_proxy_url,omitempty"`
}

type PVPNImportSessionRequest struct {
	AccessToken   string `json:"access_token"`
	RefreshToken  string `json:"refresh_token,omitempty"`
	UID           string `json:"uid,omitempty"`
	UserID        string `json:"user_id,omitempty"`
	WGPrivateKey  string `json:"wg_private_key,omitempty"`
	WGCertificate string `json:"wg_certificate,omitempty"`
	CertExpiresAt int64  `json:"cert_expires_at,omitempty"`
}

type PVPNLoginResponse struct {
	Success                 bool     `json:"success"`
	Message                 string   `json:"message"`
	CertExpiresAt           int64    `json:"cert_expires_at,omitempty"`
	AuthMode                string   `json:"auth_mode,omitempty"`
	SessionPath             string   `json:"session_path,omitempty"`
	HumanVerificationNeeded bool     `json:"human_verification_needed,omitempty"`
	CaptchaWebURL           string   `json:"captcha_web_url,omitempty"`
	CaptchaToken            string   `json:"captcha_token,omitempty"`
	CaptchaMethods          []string `json:"captcha_methods,omitempty"`
}
