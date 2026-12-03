import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { UNAUTHORIZED_MESSAGE, useConnectionStore } from './connection'
import type { BackendDeployResult, ProfileListResult, ServerProfile } from '@/api/client'

// connection store：401 统一处理入口（handleUnauthorized）与连接流程。
// desktopApi 整体 mock，只保留真实的 formatError / setUnauthorizedHandler。

const apiStubs = vi.hoisted(() => ({
  listProfiles: vi.fn((): Promise<ProfileListResult> =>
    Promise.resolve({ profiles: [], active_profile_id: '' })
  ),
  getConnectionStatus: vi.fn(() =>
    Promise.resolve({ connected: false, profile_id: '', profile_name: '', mode: '', latency_ms: 0 })
  ),
  connectProfile: vi.fn(() =>
    Promise.resolve({
      connected: true,
      profile_id: 'p1',
      profile_name: 'Node 1',
      mode: 'direct',
      latency_ms: 12
    })
  ),
  disconnect: vi.fn(() => Promise.resolve(undefined)),
  testLatency: vi.fn(() => Promise.resolve(42)),
  restartPanelAndReconnect: vi.fn(() =>
    Promise.resolve({ connected: true, profile_id: 'p1', profile_name: 'Node 1', mode: 'direct', latency_ms: 9 })
  ),
  updateBackendViaSSH: vi.fn(() =>
    Promise.resolve({ success: true, exit_code: 0, output: 'ok', status: { connected: true, profile_id: 'p1', profile_name: 'Node 1', mode: 'ssh_tunnel', latency_ms: 5 } })
  ),
  deployBackendViaSSH: vi.fn((): Promise<BackendDeployResult> =>
    Promise.resolve({ success: true, exit_code: 0, output: 'installed', status: { connected: true, profile_id: 'p1', profile_name: 'Node 1', mode: 'ssh_tunnel', latency_ms: 8 } })
  ),
  getGeoData: vi.fn(() => Promise.resolve({ geoip: 'ok' }))
}))

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, desktopApi: apiStubs }
})

const profile1: ServerProfile = {
  id: 'p1',
  name: 'Node 1',
  mode: 'direct',
  has_api_token: true,
  has_ssh_password: false,
  has_ssh_key_pem: false,
  has_ssh_key_passphrase: false,
  created_at: '',
  updated_at: ''
}

const profile2 = {
  ...profile1,
  id: 'p2',
  name: 'Node 2'
}

function makeStore() {
  setActivePinia(createPinia())
  return useConnectionStore()
}

describe('useConnectionStore 基础状态', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('初始未连接、无 profile、无 401 提示', () => {
    const store = makeStore()
    expect(store.status.connected).toBe(false)
    expect(store.profiles).toEqual([])
    expect(store.authError).toBeNull()
    expect(store.authErrorSeq).toBe(0)
    expect(store.activeProfile).toBeUndefined()
  })

  it('loadProfiles 写入列表与服务端指定的 active id', async () => {
    apiStubs.listProfiles.mockResolvedValueOnce({
      profiles: [profile1, profile2],
      active_profile_id: 'p2'
    })
    const store = makeStore()
    await store.loadProfiles()
    expect(store.profiles).toHaveLength(2)
    expect(store.activeProfileId).toBe('p2')
    expect(store.activeProfile?.name).toBe('Node 2')
  })

  it('loadProfiles 无 active id 时默认选中第一个 profile', async () => {
    apiStubs.listProfiles.mockResolvedValueOnce({
      profiles: [profile1, profile2],
      active_profile_id: ''
    })
    const store = makeStore()
    await store.loadProfiles()
    expect(store.activeProfileId).toBe('p1')
  })

  it('loadProfiles 空列表时 active id 保持为空', async () => {
    const store = makeStore()
    await store.loadProfiles()
    expect(store.activeProfileId).toBe('')
  })
})

describe('useConnectionStore 401 处理', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('handleUnauthorized：连接置 false、保留 profile 身份、提示文案与序号各更新一次', () => {
    const store = makeStore()
    store.status = {
      connected: true,
      profile_id: 'p1',
      profile_name: 'Node 1',
      mode: 'direct',
      latency_ms: 12
    }
    store.handleUnauthorized()
    expect(store.status.connected).toBe(false)
    expect(store.status.profile_id).toBe('p1')
    expect(store.status.profile_name).toBe('Node 1')
    expect(store.authError).toBe(UNAUTHORIZED_MESSAGE)
    expect(store.authErrorSeq).toBe(1)
  })

  it('重复 401 时 authErrorSeq 每次 +1（相同文案 watch 也能感知）', () => {
    const store = makeStore()
    store.handleUnauthorized()
    store.handleUnauthorized()
    expect(store.authErrorSeq).toBe(2)
    expect(store.authError).toBe(UNAUTHORIZED_MESSAGE)
  })

  it('clearAuthError 只清文案不碰序号', () => {
    const store = makeStore()
    store.handleUnauthorized()
    store.clearAuthError()
    expect(store.authError).toBeNull()
    expect(store.authErrorSeq).toBe(1)
  })
})

describe('useConnectionStore 连接流程', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('connect 成功：写状态、清 TOFU、刷新 profile 列表，connecting 复位', async () => {
    apiStubs.listProfiles.mockResolvedValueOnce({
      profiles: [profile1],
      active_profile_id: 'p1'
    })
    const store = makeStore()
    const st = await store.connect('p1')
    expect(st?.connected).toBe(true)
    expect(store.status.profile_name).toBe('Node 1')
    expect(store.activeProfileId).toBe('p1')
    expect(store.tofuChallenge).toBeNull()
    expect(store.connecting).toBe(false)
    expect(apiStubs.connectProfile).toHaveBeenCalledWith('p1', false)
  })

  it('connect 遇未知 SSH host key：返回 null 并记录 TOFU 挑战，不抛错', async () => {
    apiStubs.connectProfile.mockRejectedValueOnce(
      new Error('unknown SSH host key for 1.2.3.4 (fingerprint: SHA256:abc123)')
    )
    const store = makeStore()
    store.profiles = [profile1]
    const st = await store.connect('p1')
    expect(st).toBeNull()
    expect(store.tofuChallenge).toEqual({
      profileId: 'p1',
      profileName: 'Node 1',
      fingerprint: 'SHA256:abc123'
    })
    expect(store.connecting).toBe(false)
  })

  it('connect 其他错误原样抛出，connecting 复位', async () => {
    apiStubs.connectProfile.mockRejectedValueOnce(new Error('connection refused'))
    const store = makeStore()
    await expect(store.connect('p1')).rejects.toThrow('connection refused')
    expect(store.connecting).toBe(false)
  })

  it('confirmTOFU 用 trust=true 重连并清空挑战；cancelTOFU 只清挑战', async () => {
    apiStubs.listProfiles.mockResolvedValue({ profiles: [profile1], active_profile_id: 'p1' })
    const store = makeStore()
    store.tofuChallenge = { profileId: 'p1', profileName: 'Node 1', fingerprint: 'SHA256:x' }
    const st = await store.confirmTOFU()
    expect(st?.connected).toBe(true)
    expect(apiStubs.connectProfile).toHaveBeenCalledWith('p1', true)
    expect(store.tofuChallenge).toBeNull()

    store.tofuChallenge = { profileId: 'p1', profileName: 'Node 1', fingerprint: 'SHA256:x' }
    store.cancelTOFU()
    expect(store.tofuChallenge).toBeNull()
  })

  it('confirmTOFU 无挑战时返回 null 且不调 API', async () => {
    const store = makeStore()
    await expect(store.confirmTOFU()).resolves.toBeNull()
    expect(apiStubs.connectProfile).not.toHaveBeenCalled()
  })

  it('disconnect 后状态复位为未连接', async () => {
    const store = makeStore()
    store.status = {
      connected: true,
      profile_id: 'p1',
      profile_name: 'Node 1',
      mode: 'direct',
      latency_ms: 12
    }
    await store.disconnect()
    expect(apiStubs.disconnect).toHaveBeenCalled()
    expect(store.status.connected).toBe(false)
    expect(store.status.profile_id).toBe('')
  })

  it('syncStatus 成功同步状态与 active id；失败时静默忽略', async () => {
    const store = makeStore()
    apiStubs.getConnectionStatus.mockResolvedValueOnce({
      connected: true,
      profile_id: 'p2',
      profile_name: 'Node 2',
      mode: 'direct',
      latency_ms: 7
    })
    await store.syncStatus()
    expect(store.status.profile_id).toBe('p2')
    expect(store.activeProfileId).toBe('p2')

    apiStubs.getConnectionStatus.mockRejectedValueOnce(new Error('bridge down'))
    await store.syncStatus()
    expect(store.status.profile_id).toBe('p2')
  })

  it('testLatency 更新 latency_ms 并返回 rtt', async () => {
    const store = makeStore()
    const rtt = await store.testLatency()
    expect(rtt).toBe(42)
    expect(store.status.latency_ms).toBe(42)
  })

  it('restartPanelAndReconnect 与 updateBackendViaSSH 更新状态', async () => {
    const store = makeStore()
    const st = await store.restartPanelAndReconnect()
    expect(st?.latency_ms).toBe(9)
    const res = await store.updateBackendViaSSH()
    expect(res.success).toBe(true)
    expect(store.status.mode).toBe('ssh_tunnel')
  })
})

describe('useConnectionStore GeoData 缓存', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('同 profile 二次调用只发一次请求；force 强制刷新', async () => {
    const store = makeStore()
    store.status = {
      connected: true,
      profile_id: 'p1',
      profile_name: 'Node 1',
      mode: 'direct',
      latency_ms: 0
    }
    await store.getGeoData()
    await store.getGeoData()
    expect(apiStubs.getGeoData).toHaveBeenCalledTimes(1)
    await store.getGeoData(true)
    expect(apiStubs.getGeoData).toHaveBeenCalledTimes(2)
  })

  it('无 profile_id 时不缓存（每次都发请求）；cachedGeoData 为 undefined', async () => {
    const store = makeStore()
    expect(store.cachedGeoData).toBeUndefined()
    await store.getGeoData()
    await store.getGeoData()
    expect(apiStubs.getGeoData).toHaveBeenCalledTimes(2)
  })

  it('cachedGeoData 按当前 profile_id 取缓存', async () => {
    const store = makeStore()
    store.status = {
      connected: true,
      profile_id: 'p1',
      profile_name: 'Node 1',
      mode: 'direct',
      latency_ms: 0
    }
    await store.getGeoData()
    expect(store.cachedGeoData).toEqual({ geoip: 'ok' })
  })
})

describe('useConnectionStore 首次部署后端', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('部署成功：写入结果与连接状态，deploying 复位', async () => {
    const store = makeStore()
    const res = await store.deployBackend('p1', 'v0.1.9', false)
    expect(res?.success).toBe(true)
    expect(apiStubs.deployBackendViaSSH).toHaveBeenCalledWith('p1', 'v0.1.9', false)
    expect(store.deployResult?.success).toBe(true)
    expect(store.status.connected).toBe(true)
    expect(store.status.server_version).toBeUndefined()
    expect(store.deploying).toBe(false)
  })

  it('TOFU 挑战：返回 null 并记录指纹，确认后以 trustTOFU=true 重试', async () => {
    const store = makeStore()
    store.profiles = [profile1]
    apiStubs.deployBackendViaSSH.mockRejectedValueOnce(
      new Error('unknown SSH host key for 1.2.3.4 (fingerprint: SHA256:abc123)')
    )
    const res = await store.deployBackend('p1', 'latest', false)
    expect(res).toBeNull()
    expect(store.deployTofuChallenge?.fingerprint).toBe('SHA256:abc123')
    expect(store.deployTofuChallenge?.profileId).toBe('p1')
    expect(store.deploying).toBe(false)

    const res2 = await store.confirmDeployTOFU('latest')
    expect(apiStubs.deployBackendViaSSH).toHaveBeenLastCalledWith('p1', 'latest', true)
    expect(res2?.success).toBe(true)
    expect(store.deployTofuChallenge).toBeNull()
  })

  it('已装过：返回 already_installed 结果，不抛错', async () => {
    const store = makeStore()
    apiStubs.deployBackendViaSSH.mockResolvedValueOnce({
      success: false,
      exit_code: 0,
      output: 'XRAY_PANEL_ALREADY_INSTALLED=1',
      already_installed: true,
      error: '目标机已安装',
      status: { connected: false, profile_id: '', profile_name: '', mode: '', latency_ms: 0 }
    } satisfies BackendDeployResult)
    const res = await store.deployBackend('p1', 'latest', false)
    expect(res?.already_installed).toBe(true)
    expect(store.deployResult?.already_installed).toBe(true)
  })

  it('普通失败：原样抛出，deploying 复位', async () => {
    const store = makeStore()
    apiStubs.deployBackendViaSSH.mockRejectedValueOnce(new Error('ssh dial failed'))
    await expect(store.deployBackend('p1', 'latest', false)).rejects.toThrow('ssh dial failed')
    expect(store.deploying).toBe(false)
    expect(store.deployTofuChallenge).toBeNull()
  })

  it('无挑战时 confirmDeployTOFU 返回 null，不发请求', async () => {
    const store = makeStore()
    const res = await store.confirmDeployTOFU()
    expect(res).toBeNull()
    expect(apiStubs.deployBackendViaSSH).not.toHaveBeenCalled()
    store.cancelDeployTOFU()
    expect(store.deployTofuChallenge).toBeNull()
  })
})
