// TypeScript API contract interfaces aligned with xray-panel-server/api/openapi.yaml

export type ApiErrorCode =
  | 'UNAUTHORIZED'
  | 'RATE_LIMITED'
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'FORBIDDEN'
  | 'XRAY_VALIDATION_FAILED'
  | 'SYSTEM_COMMAND_FAILED'
  | 'INTERNAL_ERROR'

export interface ApiErrorDetail {
  code: ApiErrorCode
  message: string
  details?: Record<string, unknown>
}

export interface ApiEnvelope<T> {
  success: boolean
  data?: T
  error?: ApiErrorDetail
}

export interface DeleteResponse {
  id: string
  deleted: boolean
}

export interface HealthResponse {
  status: string
  version: string
}

export interface AuthVerifyResponse {
  valid: boolean
  token_id: string
  token_name: string
  token_prefix: string
  token_role: string
  version: string
  server_public_host: string
  sub_domain: string
  sub_path: string
  panel_title: string
}

export interface APITokenDTO {
  id: string
  name: string
  token_prefix: string
  role: string
  expires_at: string | null
  revoked: boolean
  last_used_at: string | null
  last_ip: string
  created_at: string
}

export interface TokenListResponse {
  tokens: APITokenDTO[]
  total: number
}

export interface CreateTokenRequest {
  name: string
  expires_days?: number | null
  role?: string
}

export interface CreateTokenResponse {
  token: APITokenDTO
  plaintext_token: string
}

export interface TokenDeleteResponse {
  id: string
  revoked: boolean
  deleted: boolean
}

export interface DashboardCounts {
  total: number
  active: number
}

export interface DashboardTraffic {
  users_traffic_used_bytes: number
  monthly_net_sent_bytes: number
  monthly_net_recv_bytes: number
  monthly_net_total_bytes: number
  baseline_month: string
}

export interface DashboardSystemMetrics {
  hostname: string
  os: string
  platform: string
  uptime_seconds: number
  go_version: string
  cpu_model: string
  cpu_cores: number
  cpu_usage_percent: number
  mem_total_bytes: number
  mem_used_bytes: number
  mem_free_bytes: number
  mem_percent: number
  disk_total_bytes: number
  disk_used_bytes: number
  disk_free_bytes: number
  disk_percent: number
}

export interface DashboardServices {
  xray_active: boolean
  xray_status: string
  wireguard_installed: boolean
  wireguard_active: boolean
  wireguard_interface: string
  wireguard_online_peers: number
  wireguard_total_peers: number
}

export interface DashboardResponse {
  users: DashboardCounts
  inbounds: DashboardCounts
  outbounds: DashboardCounts
  domains: DashboardCounts
  routing_rules: DashboardCounts
  traffic: DashboardTraffic
  system: DashboardSystemMetrics
  services: DashboardServices
}

export interface UserSubURLs {
  base64: string
  plain: string
  json: string
  yaml: string
  relative_path: string
}

export interface UserDTO {
  id: string
  uuid: string
  name: string
  email: string
  traffic_limit_bytes: number
  traffic_used_bytes: number
  remaining_traffic_bytes: number
  traffic_reset_at: string | null
  expiry_date: string | null
  remaining_days: number
  enabled: boolean
  is_active: boolean
  sub_path: string
  sub_urls: UserSubURLs
  note: string
  wg_pub_key: string
  created_at: string
  updated_at: string
}

export interface UserListResponse {
  users: UserDTO[]
  total: number
}

export interface CreateUserRequest {
  name: string
  email?: string
  uuid?: string
  traffic_limit_bytes?: number
  expiry_date?: string | null
  expire_days?: number | null
  enabled?: boolean
  note?: string
  wg_pub_key?: string
}

export interface UpdateUserRequest {
  name: string
  email?: string
  uuid?: string
  traffic_limit_bytes?: number
  expiry_date?: string | null
  enabled?: boolean
  note?: string
  wg_pub_key?: string
}

export type InboundProtocol = 'vless' | 'trojan' | 'wireguard'
export type InboundTransport = 'xhttp' | 'grpc' | 'ws' | 'raw'
// xhttp mode 由客户端按 endpoint 选择：packet-up（默认，CDN 用）/ stream-up / stream-one（直连可用）；服务端恒 auto 全接受
export type XhttpMode = 'packet-up' | 'stream-up' | 'stream-one'
export type DomainType = 'direct' | 'cdn'

// 入站连接端点（多优选域名）：Create/Update 整表替换，Get/List 返回。
// 只变连接面 address/port/mode；SNI 恒为入站实际域名、path 恒为入站
// path、Host 按传输派生（xhttp 留空取 SNI、ws 等于 SNI 域名），
// 均不可按端点修改。mode 仅 xhttp 端点可填。
export interface InboundEndpointDTO {
  remark: string
  address: string
  port: number
  mode: XhttpMode | ''
  enabled: boolean
  sort_order: number
}

export interface DomainSummaryDTO {
  id: string
  domain: string
  type: DomainType
  is_wildcard: boolean
  enabled: boolean
}

export interface InboundDTO {
  id: string
  tag: string
  protocol: InboundProtocol
  transport: InboundTransport
  port: number
  domain_id: string
  domain: DomainSummaryDTO | null
  path: string
  service_name: string
  host: string
  actual_domain: string
  custom_sni: string
  endpoints: InboundEndpointDTO[]
  has_wg_secret_key: boolean
  wg_public_key: string
  wg_peer_pub_key: string
  wg_mtu: number
  wg_local_ip: string
  exclude_from_sub: boolean
  enabled: boolean
  remark: string
  created_at: string
  updated_at: string
}

export interface InboundListResponse {
  inbounds: InboundDTO[]
  total: number
}

export interface UpsertInboundRequest {
  tag?: string
  protocol?: InboundProtocol
  transport?: InboundTransport
  port?: number
  domain_id?: string
  path?: string
  service_name?: string
  host?: string
  custom_sni?: string
  endpoints?: InboundEndpointDTO[]
  wg_secret_key?: string
  wg_public_key?: string
  wg_peer_pub_key?: string
  wg_mtu?: number
  wg_local_ip?: string
  exclude_from_sub?: boolean
  enabled?: boolean | null
  random_port?: boolean
  random_path?: boolean
  remark?: string
}

export interface InboundWGClientConfigResponse {
  inbound_id: string
  inbound_tag: string
  server_public_key: string
  server_host: string
  port: number
  endpoint: string
  peer_ip: string
  mtu: number
  wg_conf: string
}

export type OutboundType =
  | 'direct'
  | 'socks5'
  | 'wireguard'
  | 'trojan'
  | 'blackhole'
  | 'vless'
  | 'vmess'

export interface OutboundDTO {
  id: string
  tag: string
  type: OutboundType
  server: string
  port: number
  username: string
  has_password: boolean
  has_wg_secret_key: boolean
  wg_client_pub_key: string
  wg_public_key: string
  wg_reserved: string
  wg_local_ipv4: string
  wg_local_ipv6: string
  wg_mtu: number
  wg_dns: string
  has_trojan_password: boolean
  trojan_sni: string
  trojan_network: string
  uuid: string
  flow: string
  security: string
  network: string
  header_type: string
  request_host: string
  path: string
  service_name: string
  tls: boolean
  tls_server_name: string
  tls_alpn: string
  reality: boolean
  reality_pubkey: string
  reality_short_id: string
  reality_sni: string
  enabled: boolean
  priority: number
  remark: string
  created_at: string
  updated_at: string
}

export interface OutboundListResponse {
  outbounds: OutboundDTO[]
  total: number
}

export interface UpsertOutboundRequest {
  tag?: string
  type: OutboundType
  server?: string
  port?: number
  username?: string
  password?: string
  wg_secret_key?: string
  wg_client_pub_key?: string
  wg_public_key?: string
  wg_reserved?: string
  wg_local_ipv4?: string
  wg_local_ipv6?: string
  wg_mtu?: number
  wg_dns?: string
  trojan_password?: string
  trojan_sni?: string
  trojan_network?: string
  uuid?: string
  flow?: string
  security?: string
  network?: string
  header_type?: string
  request_host?: string
  path?: string
  service_name?: string
  tls?: boolean
  tls_server_name?: string
  tls_alpn?: string
  reality?: boolean
  reality_pubkey?: string
  reality_short_id?: string
  reality_sni?: string
  enabled?: boolean | null
  priority?: number
  remark?: string
}

export interface ParsedWireGuardConfig {
  private_key: string
  client_public_key: string
  public_key: string
  endpoint: string
  server: string
  port: number
  address: string
  local_ipv4: string
  local_ipv6: string
  dns: string
  mtu: number
}

export interface OutboundTestResult {
  success: boolean
  message: string
  latency_ms?: number
  endpoint?: string
  outbound_ip?: string
  location?: string
}

export interface WGKeyPair {
  private_key: string
  public_key: string
}

export type RuleType = 'inbound' | 'domain' | 'ip' | 'geosite' | 'geoip' | 'protocol'

export interface RoutingRuleDTO {
  id: string
  name: string
  type: RuleType
  inbound_tag: string
  domains: string
  ips: string
  geosite_tags: string
  geoip_codes: string
  protocols: string
  outbound_tag: string
  priority: number
  enabled: boolean
  remark: string
  created_at: string
  updated_at: string
}

export interface RoutingRuleListResponse {
  rules: RoutingRuleDTO[]
  total: number
}

export interface UpsertRoutingRuleRequest {
  name: string
  type: RuleType
  inbound_tag?: string
  domains?: string
  ips?: string
  geosite_tags?: string
  geoip_codes?: string
  protocols?: string
  outbound_tag: string
  priority?: number
  enabled?: boolean | null
  remark?: string
}

export interface ImportPresetResponse {
  preset: string
  imported_count: number
  skipped_count: number
  rules: RoutingRuleDTO[]
}

export interface GeoDataInfo {
  geosite_available: boolean
  geoip_available: boolean
  geosite_tags: string[]
  geoip_codes: string[]
}

export interface DomainDTO {
  id: string
  domain: string
  type: DomainType
  is_wildcard: boolean
  cert_path: string
  key_path: string
  enabled: boolean
  has_cert: boolean
  cert_expiry_date: string | null
  days_to_expiry: number | null
  cert_issuer: string
  created_at: string
  updated_at: string
}

export interface DomainListResponse {
  domains: DomainDTO[]
  total: number
}

export interface UpsertDomainRequest {
  domain: string
  type?: DomainType
  is_wildcard?: boolean
  cert_path?: string
  key_path?: string
  enabled?: boolean | null
}

export interface ImportCertRequest {
  domain: string
  cert_path: string
  key_path: string
}

export interface UploadCertRequest {
  domain: string
  type?: 'direct' | 'cdn'
  cert_pem: string
  key_pem: string
  enabled?: boolean | null
}

export interface IssueCertRequest {
  account_id?: string
  reload_cmd?: string
  domain: string
  include_wildcard?: boolean
  type?: 'direct' | 'cdn'
  provider: 'cf' | 'luadns'
  cf_token?: string
  cf_key?: string
  cf_email?: string
  cf_zone_id?: string
  lua_key?: string
  lua_email?: string
  ca_server?: 'letsencrypt' | 'zerossl'
  email?: string
  force?: boolean
}

export interface IssueCertResponse {
  domain: DomainDTO
  account_id: string
  provider: string
  ca_server: string
  reused_existing: boolean
  output: string
  warnings: string[]
}

export interface AcmeAccountDTO {
  id: string
  name: string
  slug: string
  ca_server: string
  email: string
  is_default: boolean
  cert_count: number
  config_home: string
  cert_home: string
  created_at: string
  updated_at: string
}

export interface AcmeAccountListResponse {
  accounts: AcmeAccountDTO[]
}

export interface CreateAcmeAccountRequest {
  name: string
  slug?: string
  ca_server?: 'letsencrypt' | 'zerossl'
  email?: string
}

export type AcmeCertStatus = 'linked' | 'acme_only' | 'panel_only'

export interface AcmeCertDTO {
  account_id: string
  domain: string
  san_domains: string
  key_length: string
  is_ecc: boolean
  ca: string
  created_at: string
  next_renew_at: string | null
  reload_cmd: string
  real_cert_path: string
  real_key_path: string
  real_fullchain_path: string
  cert_dir: string
  status: AcmeCertStatus
  panel_domain_id: string
  panel_domain: string
  cert_expiry_date: string | null
  days_to_expiry: number | null
}

export interface AcmeCertListResponse {
  account: AcmeAccountDTO
  certs: AcmeCertDTO[]
  warnings: string[]
}

export interface RemoveAcmeCertRequest {
  account_id?: string
  domain: string
  delete_panel_record: boolean
  delete_files: boolean
}

export interface RemoveAcmeCertResponse {
  domain: string
  removed: boolean
  panel_record_deleted: boolean
  files_deleted: boolean
  output: string
}

export interface UpdateAcmeReloadCmdRequest {
  account_id?: string
  domain: string
  reload_cmd: string
}

export interface UpdateAcmeReloadCmdResponse {
  domain: string
  reload_cmd: string
  output: string
}

export interface WGServiceStatus {
  is_linux: boolean
  is_installed: boolean
  is_active: boolean
  is_enabled: boolean
  interface_name: string
  listen_port: number
  public_key: string
  address: string
  total_peers: number
  active_peers: number
  online_peers: number
  port_conflict: boolean
  conflict_inbound: string
  ipv4_forwarding: boolean
  ipv6_forwarding: boolean
  enable_nat: boolean
}

export interface WGSetupEnvResponse {
  success: boolean
  message: string
}

export interface WGServiceActionResponse {
  action: 'start' | 'stop' | 'restart' | 'enable' | 'disable'
  success: boolean
  status: WGServiceStatus
}

export interface WGServerConfigDTO {
  id: number
  interface_name: string
  has_private_key: boolean
  public_key: string
  listen_port: number
  address: string
  mtu: number
  enable_nat: boolean
  post_up: string
  post_down: string
  enabled: boolean
  updated_at: string
}

export interface UpdateWGServerRequest {
  interface_name?: string
  listen_port?: number
  address?: string
  mtu?: number
  private_key?: string
  enable_nat?: boolean | null
  post_up?: string
  post_down?: string
  enabled?: boolean | null
}

export interface WGPeerRuntimeStats {
  public_key: string
  endpoint: string
  allowed_ips: string
  latest_handshake: string | null
  handshake_ago: string
  transfer_rx: number
  transfer_tx: number
  transfer_rx_human: string
  transfer_tx_human: string
  is_online: boolean
}

export interface WGPeerDTO {
  id: number
  name: string
  public_key: string
  has_private_key: boolean
  has_preshared_key: boolean
  allowed_ips: string
  endpoint: string
  persistent_keepalive: number
  enabled: boolean
  runtime: WGPeerRuntimeStats
  created_at: string
  updated_at: string
}

export interface WGPeerListResponse {
  peers: WGPeerDTO[]
  next_available_ip: string
  total: number
}

export interface UpsertWGPeerRequest {
  name: string
  public_key?: string
  private_key?: string
  preshared_key?: string
  allowed_ips?: string
  endpoint?: string
  persistent_keepalive?: number
  enabled?: boolean | null
}

export interface WGPeerExportConfigResponse {
  peer_id: number
  peer_name: string
  server_host: string
  endpoint: string
  wg_conf: string
  xray_json: string
  has_private_key: boolean
}

export interface XrayStatusResponse {
  status: string
  active: boolean
}

export interface XrayRestartResponse {
  restarted: boolean
  status: string
  active: boolean
}

export interface XrayConfigResponse {
  config: Record<string, unknown>
  raw: string
  // 与后端约定的脏状态字段（后端尚未部署时可能缺失，均为可选）
  current_hash?: string
  applied_hash?: string
  dirty?: boolean
}

export interface XrayApplyResponse {
  applied: boolean
  method: 'restart' | 'force_restart' | 'hot_reload' | 'unchanged' | string
  config_len: number
  changed?: boolean
  warnings?: string[]
  message: string
}

export type DirectDomainStrategy = 'AsIs' | 'UseIP' | 'UseIPv4' | 'UseIPv6'
export type XrayLogLevel = 'debug' | 'info' | 'warning' | 'error' | 'none'

export interface SettingsDTO {
  panel_title: string
  sub_domain: string
  sub_path: string
  sub_nginx_enabled: boolean
  api_domain: string
  api_nginx_enabled: boolean
  server_public_host: string
  xray_log_level: XrayLogLevel
  enable_traffic_stats: boolean
  enable_sniffing: boolean
  default_traffic_limit: number
  default_expire_days: number
  direct_domain_strategy: DirectDomainStrategy
  cn_ip_fallback: string
  monthly_net_baseline_sent: string
  monthly_net_baseline_recv: string
  monthly_net_baseline_month: string
  // 全局前置模式：stream（默认）| http；旧后端不返回时按 stream
  front_mode: FrontMode
}

export interface UpdateSettingsRequest {
  panel_title?: string | null
  sub_domain?: string | null
  sub_path?: string | null
  sub_nginx_enabled?: boolean | null
  api_domain?: string | null
  api_nginx_enabled?: boolean | null
  server_public_host?: string | null
  xray_log_level?: XrayLogLevel | null
  enable_traffic_stats?: boolean | null
  enable_sniffing?: boolean | null
  default_traffic_limit?: number | null
  default_expire_days?: number | null
  direct_domain_strategy?: DirectDomainStrategy | null
  cn_ip_fallback?: string | null
  // 与当前/已应用模式不同时 PUT /settings 会在服务端跑事务切换
  // （失败 400，error.details.front_mode_switch 带 switch 响应）。
  // 桌面端走 precheck/switch 预览流程，普通保存不带此字段。
  front_mode?: FrontMode | null
}

export interface SubscriptionNginxResponse {
  enabled: boolean
  domain: string
  sub_path: string
  config_path: string
  matched_cert_domain: string
  stream_config_path: string
  stream_route: string
  warnings?: string[]
  reloaded: boolean
  message: string
}

export interface APINginxResponse {
  enabled: boolean
  domain: string
  direct_url: string
  config_path: string
  matched_cert_domain: string
  stream_config_path: string
  stream_route: string
  warnings?: string[]
  reloaded: boolean
  message: string
}

// nginx.conf 是否引用 stream.d（443 SNI 分流配置是否被加载）
export type StreamIncludeState = 'ready' | 'missing' | 'conflict' | 'unknown'

export interface StreamIncludeStatus {
  status: StreamIncludeState | string
  main_config: string
  stream_dir: string
  managed: boolean
  conflicts: string[]
  warnings: string[]
  message: string
}

export interface StreamIncludePreview {
  status: StreamIncludeState | string
  main_config: string
  diff: string
  snippet: string
  // 后端给行号或位置描述均可，前端只展示
  insert_position: string | number
  conflicts: string[]
  warnings: string[]
  message: string
}

export interface StreamIncludeApplyResult {
  status: StreamIncludeState | string
  applied: boolean
  main_config: string
  backup_path: string
  reloaded: boolean
  warnings: string[]
  message: string
}

// 全局前置模式：stream = nginx stream SNI 直通、xray 终结 TLS 独占 443；
// http = nginx http 443 终结 TLS 按 location 分流（xhttp/grpc 走
// grpc_pass h2c、ws 走 proxy_pass），可与站点共用 443。
export type FrontMode = 'stream' | 'http'

// 预检单项：status 分级 ok | warning | error，error 阻止切换
export interface FrontModeCheck {
  key: string
  status: 'ok' | 'warning' | 'error' | string
  message: string
  details: string[]
}

// 目标模式下某域名 server 的一个 location；kind: xhttp | grpc | ws |
// subscription | api | panel | speedtest | manual
export interface FrontModeLocationPreview {
  prefix: string
  kind: string
  label: string
}

export interface FrontModeDomainPreview {
  domain: string
  cert_domain: string
  cert_path: string
  locations: FrontModeLocationPreview[]
  manual_locations: boolean
}

export interface FrontModeFileChanges {
  create: string[]
  update: string[]
  delete: string[]
}

// GET /api/v1/nginx/front-mode/precheck?target=http|stream
export interface FrontModePrecheckReport {
  current_mode: FrontMode | string
  applied_mode: FrontMode | string
  target_mode: FrontMode | string
  ok: boolean
  already_in_mode: boolean
  checks: FrontModeCheck[]
  warnings: string[]
  errors: string[]
  domains: FrontModeDomainPreview[]
  files: FrontModeFileChanges
}

// xray unit 服务用户探测：非 root 读不了 0600 root 证书私钥，
// stream 模式启动 permission denied；fixable 时可一键改 root
export interface XrayServiceUserStatus {
  known: boolean
  skipped: boolean
  user: string
  group: string
  dynamic_user: boolean
  is_root: boolean
  fixable: boolean
  unreadable_keys: string[]
  message: string
}

// POST /api/v1/xray/root-override：一键写 systemd override 改 root
export interface XrayRootOverrideResponse {
  applied: boolean
  already_root: boolean
  rolled_back: boolean
  override_path: string
  backup_path: string
  xray_restarted: boolean
  active: boolean
  warnings: string[]
  message: string
}

// GET /api/v1/nginx/front-mode：配置/已应用模式 + dirty + 另一模式预检
export interface FrontModeStatus {
  front_mode: FrontMode | string
  applied_front_mode: FrontMode | string
  dirty: boolean
  precheck: FrontModePrecheckReport | null
  xray_service_user?: XrayServiceUserStatus | null
}

// POST /api/v1/nginx/front-mode/switch：域结果恒 200。applied=false 且
// rolled_back=true 表示中途失败已回滚文件集/front_mode/xray 配置；
// applied=false 且未回滚表示预检未过或已在目标模式，未改动。
export interface FrontModeSwitchResponse {
  applied: boolean
  rolled_back: boolean
  current_mode: FrontMode | string
  target_mode: FrontMode | string
  front_mode: FrontMode | string
  nginx_restarted: boolean
  xray_restarted: boolean
  warnings: string[]
  message: string
  preview: FrontModePrecheckReport | null
}

export interface CFTunnelStatus {
  is_linux: boolean
  installed: boolean
  binary_path: string
  version: string
  service_installed: boolean
  active: boolean
  enabled: boolean
  status: string
  panel_listen: string
  sub_domain: string
  sub_path: string
  recommended_service: string
  recommended_path_rule: string
}

export interface SpeedtestStatus {
  enabled: boolean
  domain: string
  sub_path: string
  file_exists: boolean
  file_size: number
  url: string
  config_path: string
}

export interface UpdateSpeedtestRequest {
  domain?: string | null
  sub_path?: string | null
}

export interface CFTunnelInstallResponse {
  installed: boolean
  binary_path: string
  version: string
  message: string
}

export interface CFTunnelActionResponse {
  action: string
  success: boolean
  status: CFTunnelStatus
  message: string
}

export interface PanelRestartResponse {
  restarting: boolean
  message: string
}

export interface LogsResponse {
  service: 'xray' | 'panel' | 'wireguard' | 'nginx'
  lines: number
  content: string
}

export interface ClearLogsResponse {
  service: string
  truncated_files: string[]
  journal_cleared: boolean
  warnings: string[]
}

export interface AuditLogDTO {
  id: string
  created_at: string
  token_id: string
  token_name: string
  token_prefix: string
  method: string
  path: string
  params: string
  status_code: number
  success: boolean
  client_ip: string
}

export interface AuditLogListResponse {
  logs: AuditLogDTO[]
  total: number
}

// ===== Proton VPN Wireproxy =====

export interface PVPNStatusResponse {
  installed: boolean
  service_status: string
  running: boolean
  server: string
  country: string
  ip: string
  port: number
  logged_in: boolean
  auth_mode: string
  cert_expires_at: number
  total_servers: number
  tier: number
  outbound_exists: boolean
  outbound_tag: string
  api_endpoint: string
  session_path?: string
}

export interface PVPNCountryDTO {
  code: string
  name: string
  count: number
  avg_load: number
}

export interface PVPNCountriesResponse {
  countries: PVPNCountryDTO[]
}

export interface PVPNServerDTO {
  name: string
  entry_ip: string
  country: string
  tier: number
  load: number
  score: number
  status: number
}

export interface PVPNServersResponse {
  servers: PVPNServerDTO[]
}

export interface PVPNConnectRequest {
  country: string
  server?: string
  ensure_outbound: boolean
}

export interface PVPNConnectResponse {
  success: boolean
  server: string
  country?: string
  outbound_tag?: string
  message: string
}

export interface PVPNActionResponse {
  success: boolean
  message: string
}

export interface PVPNConfigRequest {
  socks_port: number
  api_proxy_url?: string
}

export interface PVPNConfigResponse {
  socks_port: number
  socks_host: string
  data_dir: string
  session_path: string
  api_proxy_url?: string
  message?: string
}

export interface PVPNImportSessionRequest {
  access_token: string
  refresh_token?: string
  uid?: string
  user_id?: string
  wg_private_key?: string
  wg_certificate?: string
  cert_expires_at?: number
}

export interface PVPNLoginResponse {
  success: boolean
  message: string
  cert_expires_at?: number
  auth_mode?: string
  session_path?: string
  human_verification_needed?: boolean
  captcha_web_url?: string
  captcha_token?: string
  captcha_methods?: string[]
}
