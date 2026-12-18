import type {
  AcmeAccountDTO,
  AcmeAccountListResponse,
  AcmeCertListResponse,
  CreateAcmeAccountRequest,
  RemoveAcmeCertRequest,
  RemoveAcmeCertResponse,
  UpdateAcmeReloadCmdRequest,
  UpdateAcmeReloadCmdResponse,
  APINginxResponse,
  APITokenDTO,
  AuditLogListResponse,
  CFTunnelActionResponse,
  CFTunnelInstallResponse,
  CFTunnelStatus,
  CreateTokenRequest,
  CreateTokenResponse,
  CreateUserRequest,
  DashboardResponse,
  DeleteResponse,
  DomainDTO,
  FrontMode,
  FrontModePrecheckReport,
  FrontModeStatus,
  FrontModeSwitchResponse,
  XrayRootOverrideResponse,
  GeoDataInfo,
  ImportCertRequest,
  ImportPresetResponse,
  InboundDTO,
  InboundListResponse,
  InboundWGClientConfigResponse,
  IssueCertRequest,
  IssueCertResponse,
  ClearLogsResponse,
  LogsResponse,
  OutboundDTO,
  OutboundListResponse,
  OutboundTestResult,
  ParsedWireGuardConfig,
  PVPNConnectResponse,
  PVPNCountriesResponse,
  PVPNActionResponse,
  PVPNConfigResponse,
  PVPNImportSessionRequest,
  PVPNLoginResponse,
  PVPNServersResponse,
  PVPNStatusResponse,
  RoutingRuleDTO,
  RoutingRuleListResponse,
  SettingsDTO,
  SpeedtestStatus,
  StreamIncludeApplyResult,
  StreamIncludePreview,
  StreamIncludeStatus,
  SubscriptionNginxResponse,
  UpdateSpeedtestRequest,
  TokenDeleteResponse,
  TokenListResponse,
  UpdateSettingsRequest,
  UpdateUserRequest,
  UpdateWGServerRequest,
  UploadCertRequest,
  UpsertDomainRequest,
  UpsertInboundRequest,
  UpsertOutboundRequest,
  UpsertRoutingRuleRequest,
  UpsertWGPeerRequest,
  UserDTO,
  UserListResponse,
  WGKeyPair,
  WGPeerDTO,
  WGPeerExportConfigResponse,
  WGPeerListResponse,
  WGServerConfigDTO,
  WGServiceActionResponse,
  WGServiceStatus,
  WGSetupEnvResponse,
  XrayApplyResponse,
  XrayConfigResponse,
  XrayRestartResponse,
  XrayStatusResponse
} from './types'

export type ConnectionMode = 'ssh_tunnel' | 'direct'
export type SSHAuthType = 'key_file' | 'key_pem' | 'password' | 'agent' | 'keyboard_interactive'

export interface ServerProfile {
  id: string
  name: string
  mode: ConnectionMode
  direct_url?: string
  allow_insecure_http?: boolean
  ssh_host?: string
  ssh_port?: number
  ssh_user?: string
  ssh_auth_type?: SSHAuthType
  ssh_key_path?: string
  ssh_fingerprint?: string
  remote_bind_host?: string
  remote_panel_port?: number
  has_api_token: boolean
  has_ssh_password: boolean
  has_ssh_key_pem: boolean
  has_ssh_key_passphrase: boolean
  created_at: string
  updated_at: string
  last_connected_at?: string | null
}

export interface ProfileSecrets {
  api_token?: string
  ssh_password?: string
  ssh_key_pem?: string
  ssh_key_passphrase?: string
}

export interface ProfileListResult {
  profiles: ServerProfile[]
  active_profile_id: string
}

export interface ConnectionStatus {
  connected: boolean
  profile_id: string
  profile_name: string
  mode: string
  latency_ms: number
  ssh_fingerprint?: string
  server_version?: string
  token_name?: string
  server_public_host?: string
  sub_domain?: string
  sub_path?: string
  panel_title?: string
  warning?: string
}

export interface BackendUpdateResult {
  success: boolean
  exit_code: number
  output: string
  error?: string
  status: ConnectionStatus
}

export interface BackendDeployResult {
  success: boolean
  exit_code: number
  output: string
  error?: string
  already_installed?: boolean
  status: ConnectionStatus
}

export interface URLCheckResult {
  normalized_url: string
  is_plaintext_http: boolean
  is_loopback: boolean
  requires_https_warn: boolean
}

export interface APIErrorInfo {
  code: string
  http_status: number
  message: string
}

interface WailsAppBinding {
  ListProfiles(): Promise<ProfileListResult>
  SaveProfile(profile: Partial<ServerProfile>, secrets: ProfileSecrets): Promise<ServerProfile>
  DeleteProfile(id: string): Promise<void>
  ConnectProfile(id: string, trustTOFU: boolean): Promise<ConnectionStatus>
  Disconnect(): Promise<void>
  GetConnectionStatus(): Promise<ConnectionStatus>
  GetClientVersion(): Promise<string>
  LastAPIError(): Promise<APIErrorInfo>
  TestLatency(): Promise<number>
  GenerateLocalWGKeys(): Promise<WGKeyPair>
  DeriveLocalWGPublicKey(privKey: string): Promise<string>
  ValidateDirectURL(raw: string): Promise<URLCheckResult>
  SaveTextFile(defaultFilename: string, content: string): Promise<string>

  VerifyAuth(): Promise<Record<string, unknown>>
  ListTokens(): Promise<TokenListResponse>
  CreateToken(req: CreateTokenRequest): Promise<CreateTokenResponse>
  DeleteToken(id: string, purge: boolean): Promise<TokenDeleteResponse>

  GetDashboard(): Promise<DashboardResponse>

  ListUsers(query: string): Promise<UserListResponse>
  GetUser(id: string): Promise<UserDTO>
  CreateUser(req: CreateUserRequest): Promise<UserDTO>
  UpdateUser(id: string, req: UpdateUserRequest): Promise<UserDTO>
  DeleteUser(id: string): Promise<DeleteResponse>
  ToggleUser(id: string): Promise<UserDTO>
  ResetUserTraffic(id: string): Promise<UserDTO>

  ListInbounds(): Promise<InboundListResponse>
  GetInbound(id: string): Promise<InboundDTO>
  CreateInbound(req: UpsertInboundRequest): Promise<InboundDTO>
  UpdateInbound(id: string, req: UpsertInboundRequest): Promise<InboundDTO>
  DeleteInbound(id: string): Promise<DeleteResponse>
  ToggleInbound(id: string): Promise<InboundDTO>
  GetInboundWGClient(id: string): Promise<InboundWGClientConfigResponse>

  ListOutbounds(): Promise<OutboundListResponse>
  GetOutbound(id: string): Promise<OutboundDTO>
  CreateOutbound(req: UpsertOutboundRequest): Promise<OutboundDTO>
  UpdateOutbound(id: string, req: UpsertOutboundRequest): Promise<OutboundDTO>
  DeleteOutbound(id: string): Promise<DeleteResponse>
  ToggleOutbound(id: string): Promise<OutboundDTO>
  TestOutbound(id: string): Promise<OutboundTestResult>
  ImportOutbound(link: string): Promise<OutboundDTO>
  ParseWireGuardOutbound(cfg: string): Promise<ParsedWireGuardConfig>
  GenerateOutboundWGKeys(): Promise<WGKeyPair>

  ListRouting(): Promise<RoutingRuleListResponse>
  GetRouting(id: string): Promise<RoutingRuleDTO>
  CreateRouting(req: UpsertRoutingRuleRequest): Promise<RoutingRuleDTO>
  UpdateRouting(id: string, req: UpsertRoutingRuleRequest): Promise<RoutingRuleDTO>
  DeleteRouting(id: string): Promise<DeleteResponse>
  ToggleRouting(id: string): Promise<RoutingRuleDTO>
  ImportRoutingPreset(preset: string): Promise<ImportPresetResponse>
  GetGeoData(): Promise<GeoDataInfo>

  ListDomains(): Promise<{ domains: DomainDTO[]; total: number }>
  GetDomain(id: string): Promise<DomainDTO>
  CreateDomain(req: UpsertDomainRequest): Promise<DomainDTO>
  UpdateDomain(id: string, req: UpsertDomainRequest): Promise<DomainDTO>
  DeleteDomain(id: string): Promise<DeleteResponse>
  ImportSingleCert(req: ImportCertRequest): Promise<DomainDTO>
  UploadDomainCert(req: UploadCertRequest): Promise<DomainDTO>
  IssueDomainCert(req: IssueCertRequest): Promise<IssueCertResponse>
  ListAcmeAccounts(): Promise<AcmeAccountListResponse>
  CreateAcmeAccount(req: CreateAcmeAccountRequest): Promise<AcmeAccountDTO>
  DeleteAcmeAccount(id: string): Promise<DeleteResponse>
  ListAcmeCerts(accountID: string): Promise<AcmeCertListResponse>
  RemoveAcmeCert(req: RemoveAcmeCertRequest): Promise<RemoveAcmeCertResponse>
  UpdateAcmeReloadCmd(req: UpdateAcmeReloadCmdRequest): Promise<UpdateAcmeReloadCmdResponse>

  GetWGStatus(): Promise<WGServiceStatus>
  SetupWGEnv(): Promise<WGSetupEnvResponse>
  WGServiceAction(action: string): Promise<WGServiceActionResponse>
  GetWGServer(): Promise<WGServerConfigDTO>
  UpdateWGServer(req: UpdateWGServerRequest): Promise<WGServerConfigDTO>
  ListWGPeers(): Promise<WGPeerListResponse>
  GetWGPeer(id: number): Promise<WGPeerDTO>
  CreateWGPeer(req: UpsertWGPeerRequest): Promise<WGPeerDTO>
  UpdateWGPeer(id: number, req: UpsertWGPeerRequest): Promise<WGPeerDTO>
  DeleteWGPeer(id: number): Promise<DeleteResponse>
  ToggleWGPeer(id: number): Promise<WGPeerDTO>
  ExportWGPeerConfig(id: number): Promise<WGPeerExportConfigResponse>
  GenerateWGKeys(): Promise<WGKeyPair>

  GetXrayStatus(): Promise<XrayStatusResponse>
  RestartXray(): Promise<XrayRestartResponse>
  GetXrayConfig(): Promise<XrayConfigResponse>
  ApplyXrayConfig(hot: boolean, force: boolean): Promise<XrayApplyResponse>
  GetSettings(): Promise<SettingsDTO>
  UpdateSettings(req: UpdateSettingsRequest): Promise<SettingsDTO>
  RestartPanelAndReconnect(): Promise<ConnectionStatus>
  UpdateBackendViaSSH(): Promise<BackendUpdateResult>
  DeployBackendViaSSH(profileId: string, version: string, trustTOFU: boolean): Promise<BackendDeployResult>
  GetLogs(serviceName: string, lines: number): Promise<LogsResponse>
  ClearLogs(serviceName: string): Promise<ClearLogsResponse>
  StartLogsStream(serviceName: string, lines: number): Promise<void>
  StopLogsStream(): Promise<void>
  GetAuditLogs(limit: number, offset: number, method: string, q: string): Promise<AuditLogListResponse>
  ApplySubscriptionNginx(certDomainID: string): Promise<SubscriptionNginxResponse>
  DisableSubscriptionNginx(): Promise<SubscriptionNginxResponse>
  ApplyAPINginx(certDomainID: string): Promise<APINginxResponse>
  DisableAPINginx(): Promise<APINginxResponse>
  GetStreamIncludeStatus(): Promise<StreamIncludeStatus>
  PreviewStreamIncludeFix(): Promise<StreamIncludePreview>
  ApplyStreamIncludeFix(): Promise<StreamIncludeApplyResult>
  GetFrontMode(): Promise<FrontModeStatus>
  PrecheckFrontMode(target: string): Promise<FrontModePrecheckReport>
  SwitchFrontMode(frontMode: string): Promise<FrontModeSwitchResponse>
  ApplyXrayRootOverride(): Promise<XrayRootOverrideResponse>
  GetSpeedtestStatus(): Promise<SpeedtestStatus>
  UpdateSpeedtest(req: UpdateSpeedtestRequest): Promise<SpeedtestStatus>
  StartSpeedtest(): Promise<SpeedtestStatus>
  StopSpeedtest(): Promise<SpeedtestStatus>
  GetCFTunnelStatus(): Promise<CFTunnelStatus>
  InstallCFTunnel(): Promise<CFTunnelInstallResponse>
  SetupCFTunnel(tunnelToken: string): Promise<CFTunnelActionResponse>
  CFTunnelServiceAction(action: string): Promise<CFTunnelActionResponse>

  GetPVPNStatus(): Promise<PVPNStatusResponse>
  GetPVPNCountries(): Promise<PVPNCountriesResponse>
  GetPVPNServers(country: string): Promise<PVPNServersResponse>
  ConnectPVPN(country: string, server: string, ensureOutbound: boolean): Promise<PVPNConnectResponse>
  DisconnectPVPN(): Promise<PVPNActionResponse>
  PVPNServiceAction(action: string): Promise<PVPNActionResponse>
  InstallPVPN(): Promise<PVPNActionResponse>
  EnsurePVPNOutbound(): Promise<OutboundDTO>
  GetPVPNConfig(): Promise<PVPNConfigResponse>
  UpdatePVPNConfig(socksPort: number, apiProxyUrl?: string): Promise<PVPNConfigResponse>
  LoginPVPN(captchaToken?: string, apiProxyUrl?: string): Promise<PVPNLoginResponse>
  ImportPVPNsession(req: PVPNImportSessionRequest): Promise<PVPNLoginResponse>
  OpenBrowserURL(url: string): Promise<void>
}

declare global {
  interface Window {
    go?: {
      main?: {
        App?: WailsAppBinding
      }
    }
  }
}

export function getApp(): WailsAppBinding {
  const app = window.go?.main?.App
  if (!app) {
    throw new Error('Wails runtime bridge (window.go.main.App) is unavailable')
  }
  return app
}

export function formatError(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === 'string') return err
  return String(err)
}

// ---- 401 统一处理中心点 ----
// Go 端 APIError 的结构化 code 经 App.LastAPIError() 单独返回：Wails 桥只传
// 错误字符串，文本匹配曾是唯一办法，现已改为按 code 判断。调用方在捕获
// 绑定错误后应立即查询（下一次 API 调用会覆盖记录）。
export async function isUnauthorizedError(): Promise<boolean> {
  try {
    const info = await getApp().LastAPIError()
    return info?.code === 'UNAUTHORIZED'
  } catch {
    return false
  }
}

type UnauthorizedHandler = () => void
let unauthorizedHandler: UnauthorizedHandler | null = null

// 由 stores/connection.ts 在模块加载时注册，避免 client.ts 反向 import store 形成循环依赖。
export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler
}

type AnyApiFn = (...args: any[]) => Promise<any>

// connectProfile 的 401 由调用方（连接流程）自己展示“连接失败”，不再重复触发失效提示。
const noUnauthorizedHandling = new Set<string>(['connectProfile', 'getClientVersion'])

function wrapApiCall(fn: AnyApiFn, key: string): AnyApiFn {
  if (noUnauthorizedHandling.has(key)) return fn
  return async (...args: any[]) => {
    try {
      return await fn(...args)
    } catch (err) {
      if (await isUnauthorizedError()) unauthorizedHandler?.()
      throw err
    }
  }
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 2)} ${units[i]}`
}

export function formatUptime(seconds: number): string {
  if (!seconds || seconds < 60) return `${Math.max(0, Math.floor(seconds || 0))} 秒`
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const mins = Math.floor((seconds % 3600) / 60)
  if (days > 0) return `${days} 天 ${hours} 小时`
  if (hours > 0) return `${hours} 小时 ${mins} 分钟`
  return `${mins} 分钟`
}

export async function copyToClipboard(text: string): Promise<void> {
  await navigator.clipboard.writeText(text)
}

const rawDesktopApi = {
  listProfiles: () => getApp().ListProfiles(),
  saveProfile: (profile: Partial<ServerProfile>, secrets: ProfileSecrets) =>
    getApp().SaveProfile(profile, secrets),
  deleteProfile: (id: string) => getApp().DeleteProfile(id),
  connectProfile: (id: string, trustTOFU: boolean) => getApp().ConnectProfile(id, trustTOFU),
  disconnect: () => getApp().Disconnect(),
  getConnectionStatus: () => getApp().GetConnectionStatus(),
  getClientVersion: () => getApp().GetClientVersion(),
  testLatency: () => getApp().TestLatency(),
  generateLocalWGKeys: () => getApp().GenerateLocalWGKeys(),
  deriveLocalWGPublicKey: (priv: string) => getApp().DeriveLocalWGPublicKey(priv),
  validateDirectURL: (raw: string) => getApp().ValidateDirectURL(raw),
  saveTextFile: (name: string, content: string) => getApp().SaveTextFile(name, content),

  listTokens: () => getApp().ListTokens(),
  createToken: (req: CreateTokenRequest) => getApp().CreateToken(req),
  deleteToken: (id: string, purge: boolean) => getApp().DeleteToken(id, purge),

  getDashboard: () => getApp().GetDashboard(),

  listUsers: (q = '') => getApp().ListUsers(q),
  getUser: (id: string) => getApp().GetUser(id),
  createUser: (req: CreateUserRequest) => getApp().CreateUser(req),
  updateUser: (id: string, req: UpdateUserRequest) => getApp().UpdateUser(id, req),
  deleteUser: (id: string) => getApp().DeleteUser(id),
  toggleUser: (id: string) => getApp().ToggleUser(id),
  resetUserTraffic: (id: string) => getApp().ResetUserTraffic(id),

  listInbounds: () => getApp().ListInbounds(),
  getInbound: (id: string) => getApp().GetInbound(id),
  createInbound: (req: UpsertInboundRequest) => getApp().CreateInbound(req),
  updateInbound: (id: string, req: UpsertInboundRequest) => getApp().UpdateInbound(id, req),
  deleteInbound: (id: string) => getApp().DeleteInbound(id),
  toggleInbound: (id: string) => getApp().ToggleInbound(id),
  getInboundWGClient: (id: string) => getApp().GetInboundWGClient(id),

  listOutbounds: () => getApp().ListOutbounds(),
  getOutbound: (id: string) => getApp().GetOutbound(id),
  createOutbound: (req: UpsertOutboundRequest) => getApp().CreateOutbound(req),
  updateOutbound: (id: string, req: UpsertOutboundRequest) => getApp().UpdateOutbound(id, req),
  deleteOutbound: (id: string) => getApp().DeleteOutbound(id),
  toggleOutbound: (id: string) => getApp().ToggleOutbound(id),
  testOutbound: (id: string) => getApp().TestOutbound(id),
  importOutbound: (link: string) => getApp().ImportOutbound(link),
  parseWireGuardOutbound: (cfg: string) => getApp().ParseWireGuardOutbound(cfg),
  generateOutboundWGKeys: () => getApp().GenerateOutboundWGKeys(),

  listRouting: () => getApp().ListRouting(),
  getRouting: (id: string) => getApp().GetRouting(id),
  createRouting: (req: UpsertRoutingRuleRequest) => getApp().CreateRouting(req),
  updateRouting: (id: string, req: UpsertRoutingRuleRequest) => getApp().UpdateRouting(id, req),
  deleteRouting: (id: string) => getApp().DeleteRouting(id),
  toggleRouting: (id: string) => getApp().ToggleRouting(id),
  importRoutingPreset: (preset: string) => getApp().ImportRoutingPreset(preset),
  getGeoData: () => getApp().GetGeoData(),

  listDomains: () => getApp().ListDomains(),
  getDomain: (id: string) => getApp().GetDomain(id),
  createDomain: (req: UpsertDomainRequest) => getApp().CreateDomain(req),
  updateDomain: (id: string, req: UpsertDomainRequest) => getApp().UpdateDomain(id, req),
  deleteDomain: (id: string) => getApp().DeleteDomain(id),
  importSingleCert: (req: ImportCertRequest) => getApp().ImportSingleCert(req),
  uploadDomainCert: (req: UploadCertRequest) => getApp().UploadDomainCert(req),
  issueDomainCert: (req: IssueCertRequest) => getApp().IssueDomainCert(req),
  listAcmeAccounts: () => getApp().ListAcmeAccounts(),
  createAcmeAccount: (req: CreateAcmeAccountRequest) => getApp().CreateAcmeAccount(req),
  deleteAcmeAccount: (id: string) => getApp().DeleteAcmeAccount(id),
  listAcmeCerts: (accountID: string) => getApp().ListAcmeCerts(accountID),
  removeAcmeCert: (req: RemoveAcmeCertRequest) => getApp().RemoveAcmeCert(req),
  updateAcmeReloadCmd: (req: UpdateAcmeReloadCmdRequest) => getApp().UpdateAcmeReloadCmd(req),

  getWGStatus: () => getApp().GetWGStatus(),
  setupWGEnv: () => getApp().SetupWGEnv(),
  wgServiceAction: (action: string) => getApp().WGServiceAction(action),
  getWGServer: () => getApp().GetWGServer(),
  updateWGServer: (req: UpdateWGServerRequest) => getApp().UpdateWGServer(req),
  listWGPeers: () => getApp().ListWGPeers(),
  getWGPeer: (id: number) => getApp().GetWGPeer(id),
  createWGPeer: (req: UpsertWGPeerRequest) => getApp().CreateWGPeer(req),
  updateWGPeer: (id: number, req: UpsertWGPeerRequest) => getApp().UpdateWGPeer(id, req),
  deleteWGPeer: (id: number) => getApp().DeleteWGPeer(id),
  toggleWGPeer: (id: number) => getApp().ToggleWGPeer(id),
  exportWGPeerConfig: (id: number) => getApp().ExportWGPeerConfig(id),
  generateWGKeys: () => getApp().GenerateWGKeys(),

  getXrayStatus: () => getApp().GetXrayStatus(),
  restartXray: () => getApp().RestartXray(),
  getXrayConfig: () => getApp().GetXrayConfig(),
  applyXrayConfig: (hot = false, force = false) => getApp().ApplyXrayConfig(hot, force),
  getSettings: () => getApp().GetSettings(),
  updateSettings: (req: UpdateSettingsRequest) => getApp().UpdateSettings(req),
  restartPanelAndReconnect: () => getApp().RestartPanelAndReconnect(),
  updateBackendViaSSH: () => getApp().UpdateBackendViaSSH(),
  deployBackendViaSSH: (profileId: string, version = 'latest', trustTOFU = false) =>
    getApp().DeployBackendViaSSH(profileId, version, trustTOFU),
  getLogs: (serviceName: string, lines: number) => getApp().GetLogs(serviceName, lines),
  clearLogs: (serviceName: string) => getApp().ClearLogs(serviceName),
  startLogsStream: (serviceName: string, lines: number) =>
    getApp().StartLogsStream(serviceName, lines),
  stopLogsStream: () => getApp().StopLogsStream(),
  getAuditLogs: (limit = 100, offset = 0, method = '', q = '') =>
    getApp().GetAuditLogs(limit, offset, method, q),

  applySubscriptionNginx: (certDomainID = '') => getApp().ApplySubscriptionNginx(certDomainID),
  disableSubscriptionNginx: () => getApp().DisableSubscriptionNginx(),
  applyAPINginx: (certDomainID = '') => getApp().ApplyAPINginx(certDomainID),
  disableAPINginx: () => getApp().DisableAPINginx(),
  getStreamIncludeStatus: () => getApp().GetStreamIncludeStatus(),
  previewStreamIncludeFix: () => getApp().PreviewStreamIncludeFix(),
  applyStreamIncludeFix: () => getApp().ApplyStreamIncludeFix(),
  getFrontMode: () => getApp().GetFrontMode(),
  precheckFrontMode: (target: FrontMode) => getApp().PrecheckFrontMode(target),
  switchFrontMode: (frontMode: FrontMode) => getApp().SwitchFrontMode(frontMode),
  applyXrayRootOverride: () => getApp().ApplyXrayRootOverride(),
  getSpeedtestStatus: () => getApp().GetSpeedtestStatus(),
  updateSpeedtest: (req: UpdateSpeedtestRequest) => getApp().UpdateSpeedtest(req),
  startSpeedtest: () => getApp().StartSpeedtest(),
  stopSpeedtest: () => getApp().StopSpeedtest(),
  getCFTunnelStatus: () => getApp().GetCFTunnelStatus(),
  installCFTunnel: () => getApp().InstallCFTunnel(),
  setupCFTunnel: (tunnelToken: string) => getApp().SetupCFTunnel(tunnelToken),
  cfTunnelServiceAction: (action: 'start' | 'stop' | 'restart' | 'uninstall') =>
    getApp().CFTunnelServiceAction(action),

  getPVPNStatus: () => getApp().GetPVPNStatus(),
  getPVPNCountries: () => getApp().GetPVPNCountries(),
  getPVPNServers: (country = '') => getApp().GetPVPNServers(country),
  connectPVPN: (country: string, server = '', ensureOutbound = true) =>
    getApp().ConnectPVPN(country, server, ensureOutbound),
  disconnectPVPN: () => getApp().DisconnectPVPN(),
  pvpnServiceAction: (action: string) => getApp().PVPNServiceAction(action),
  installPVPN: () => getApp().InstallPVPN(),
  ensurePVPNOutbound: () => getApp().EnsurePVPNOutbound(),
  getPVPNConfig: () => getApp().GetPVPNConfig(),
  updatePVPNConfig: (socksPort: number, apiProxyUrl = '') => getApp().UpdatePVPNConfig(socksPort, apiProxyUrl),
  loginPVPN: (captchaToken = '', apiProxyUrl = '') => getApp().LoginPVPN(captchaToken, apiProxyUrl),
  importPVPNsession: (req: PVPNImportSessionRequest) => getApp().ImportPVPNsession(req),
  openBrowserURL: (url: string) => getApp().OpenBrowserURL(url)
}

// 所有 desktopApi 调用都经此 Proxy：任一方法返回 401 即触发一次已注册的
// unauthorizedHandler（见 stores/connection.ts 的 handleUnauthorized），
// 原始错误仍原样抛给调用方，各页面的 message.error 逻辑不受影响。
export const desktopApi: typeof rawDesktopApi = new Proxy(rawDesktopApi, {
  get(target, prop, receiver) {
    const value = Reflect.get(target, prop, receiver)
    if (typeof value === 'function' && typeof prop === 'string') {
      return wrapApiCall(value as AnyApiFn, prop)
    }
    return value
  }
})

// 取客户端版本号：纯本地绑定，不依赖连接状态。桥不可用（静态预览）
// 或绑定缺失（旧构建）时降级返回空串，调用方隐藏客户端版本，绝不报错。
export async function fetchClientVersion(): Promise<string> {
  try {
    const ver = await desktopApi.getClientVersion()
    return typeof ver === 'string' ? ver : ''
  } catch {
    return ''
  }
}

export type { APITokenDTO }
