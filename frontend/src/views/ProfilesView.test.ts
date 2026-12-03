import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { mount, type VueWrapper } from '@vue/test-utils'
import { clickButtonByText, flushPromises, naiveStubs } from '@/test-utils'
import { useConnectionStore } from '@/stores/connection'
import type {
  BackendDeployResult,
  ProfileListResult,
  ServerProfile
} from '@/api/client'
import ProfilesView from './ProfilesView.vue'

// ProfilesView 顶栏“部署节点”（新建目标模式）：不用先建节点，填 SSH 目标后
// 先保存 SSH 节点（不填 Token）再走同一套 deployBackend 流程；失败保留节点。
// mount + naiveStubs：NModal/NButton/NInput/NForm 均为桩，只测组件状态机与
// desktopApi 调用链；connection store 用真实 pinia。

const messageStub = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  info: vi.fn()
}))

vi.mock('naive-ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('naive-ui')>()
  return { ...actual, useMessage: () => messageStub }
})

const savedProfile: ServerProfile = {
  id: 'new-1',
  name: 'root@203.0.113.10',
  mode: 'ssh_tunnel',
  ssh_host: '203.0.113.10',
  ssh_port: 22,
  ssh_user: 'root',
  ssh_auth_type: 'key_file',
  ssh_key_path: '',
  remote_bind_host: '127.0.0.1',
  remote_panel_port: 8082,
  has_api_token: false,
  has_ssh_password: false,
  has_ssh_key_pem: false,
  has_ssh_key_passphrase: false,
  created_at: '',
  updated_at: ''
}

const savedWithToken: ServerProfile = { ...savedProfile, has_api_token: true }

const deploySuccess: BackendDeployResult = {
  success: true,
  exit_code: 0,
  output: 'installed',
  status: {
    connected: true,
    profile_id: 'new-1',
    profile_name: 'root@203.0.113.10',
    mode: 'ssh_tunnel',
    latency_ms: 8
  }
}

const apiStubs = vi.hoisted(() => ({
  listProfiles: vi.fn((): Promise<ProfileListResult> =>
    Promise.resolve({ profiles: [], active_profile_id: '' })
  ),
  getConnectionStatus: vi.fn(() =>
    Promise.resolve({ connected: false, profile_id: '', profile_name: '', mode: '', latency_ms: 0 })
  ),
  saveProfile: vi.fn((profile: Partial<ServerProfile>): Promise<ServerProfile> =>
    Promise.resolve({ ...savedProfile, ...profile, id: 'new-1' })
  ),
  deleteProfile: vi.fn((): Promise<void> => Promise.resolve()),
  connectProfile: vi.fn(() =>
    Promise.resolve({
      connected: true,
      profile_id: 'new-1',
      profile_name: 'root@203.0.113.10',
      mode: 'ssh_tunnel',
      latency_ms: 5
    })
  ),
  disconnect: vi.fn((): Promise<void> => Promise.resolve()),
  deployBackendViaSSH: vi.fn((): Promise<BackendDeployResult> => Promise.resolve(deploySuccess)),
  updateBackendViaSSH: vi.fn(() =>
    Promise.resolve({ success: true, exit_code: 0, output: 'ok' })
  ),
  testLatency: vi.fn(() => Promise.resolve(42)),
  getGeoData: vi.fn(() => Promise.resolve({ geoip: 'ok' }))
}))

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, desktopApi: apiStubs }
})

let pinia: Pinia

function mountView(): VueWrapper {
  return mount(ProfilesView, {
    global: { plugins: [pinia], stubs: naiveStubs }
  })
}

async function settle(): Promise<void> {
  await flushPromises()
  await flushPromises()
  await nextTick()
}

async function clickDeployNew(wrapper: VueWrapper): Promise<void> {
  await clickButtonByText(wrapper, '部署节点')
  await settle()
}

describe('ProfilesView 顶栏“部署节点”', () => {
  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    vi.clearAllMocks()
    apiStubs.listProfiles.mockResolvedValue({ profiles: [], active_profile_id: '' })
    apiStubs.deployBackendViaSSH.mockResolvedValue(deploySuccess)
  })

  it('顶栏“部署节点”与“新增节点 Profile”并排，点击打开新建目标弹窗', async () => {
    const wrapper = mountView()
    const texts = wrapper.findAll('button').map((b) => b.text())
    expect(texts).toContain('部署节点')
    expect(texts).toContain('新增节点 Profile')

    await clickDeployNew(wrapper)
    const vm = wrapper.vm as unknown as Record<string, unknown>
    expect(vm.showDeployModal).toBe(true)
    expect(vm.deployMode).toBe('new')
    expect(vm.deployTarget).toBeNull()
    const form = vm.deployForm as { ssh_port: number; ssh_user: string; ssh_auth_type: string }
    expect(form.ssh_port).toBe(22)
    expect(form.ssh_user).toBe('root')
    expect(form.ssh_auth_type).toBe('key_file')
  })

  it('新建目标部署成功：先建节点（名为空用 用户@主机），再调 deployBackend，成功后新卡片显示 Token 已保存', async () => {
    apiStubs.listProfiles.mockResolvedValue({
      profiles: [savedWithToken],
      active_profile_id: 'new-1'
    })
    const wrapper = mountView()
    await clickDeployNew(wrapper)

    const vm = wrapper.vm as unknown as Record<string, unknown>
    const form = vm.deployForm as { name: string; ssh_host: string }
    form.name = ''
    form.ssh_host = '203.0.113.10'
    await clickButtonByText(wrapper, '开始部署')
    await settle()

    expect(apiStubs.saveProfile).toHaveBeenCalledTimes(1)
    expect(apiStubs.saveProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'root@203.0.113.10',
        mode: 'ssh_tunnel',
        ssh_host: '203.0.113.10',
        ssh_port: 22,
        ssh_user: 'root',
        ssh_auth_type: 'key_file',
        remote_bind_host: '127.0.0.1',
        remote_panel_port: 8082
      }),
      expect.objectContaining({ api_token: '' })
    )
    expect(apiStubs.deployBackendViaSSH).toHaveBeenCalledWith('new-1', 'latest', false)
    expect(messageStub.success).toHaveBeenCalledWith(expect.stringContaining('部署完成'))
    const store = useConnectionStore()
    expect(store.profiles.some((p) => p.id === 'new-1' && p.has_api_token)).toBe(true)
  })

  it('节点名称填了就用填的值', async () => {
    const wrapper = mountView()
    await clickDeployNew(wrapper)
    const vm = wrapper.vm as unknown as Record<string, unknown>
    const form = vm.deployForm as { name: string; ssh_host: string }
    form.name = '东京 VPS'
    form.ssh_host = '203.0.113.10'
    await clickButtonByText(wrapper, '开始部署')
    await settle()
    expect(apiStubs.saveProfile).toHaveBeenCalledWith(
      expect.objectContaining({ name: '东京 VPS' }),
      expect.anything()
    )
  })

  it('部署失败：节点保留在列表中，点开始部署可重试且不再新建节点', async () => {
    apiStubs.listProfiles.mockResolvedValue({
      profiles: [savedProfile],
      active_profile_id: 'new-1'
    })
    apiStubs.deployBackendViaSSH.mockResolvedValueOnce({
      success: false,
      exit_code: 1,
      output: 'install failed',
      error: 'install failed',
      status: { connected: false, profile_id: '', profile_name: '', mode: '', latency_ms: 0 }
    })
    const wrapper = mountView()
    await clickDeployNew(wrapper)
    const vm = wrapper.vm as unknown as Record<string, unknown>
    ;(vm.deployForm as { ssh_host: string }).ssh_host = '203.0.113.10'
    await clickButtonByText(wrapper, '开始部署')
    await settle()

    expect(apiStubs.saveProfile).toHaveBeenCalledTimes(1)
    expect(apiStubs.deployBackendViaSSH).toHaveBeenCalledTimes(1)
    expect(messageStub.error).toHaveBeenCalledWith('install failed')
    const store = useConnectionStore()
    expect(store.profiles.some((p) => p.id === 'new-1')).toBe(true)

    // 重试：不再建节点，直接用已建的 id 再部署一次
    await clickButtonByText(wrapper, '开始部署')
    await settle()
    expect(apiStubs.saveProfile).toHaveBeenCalledTimes(1)
    expect(apiStubs.deployBackendViaSSH).toHaveBeenCalledTimes(2)
    expect(apiStubs.deployBackendViaSSH).toHaveBeenNthCalledWith(2, 'new-1', 'latest', false)
  })

  it('新建目标 TOFU：首次挑战后确认，信任后用新建 id 重调', async () => {
    apiStubs.deployBackendViaSSH.mockRejectedValueOnce(
      new Error('unknown SSH host key for 203.0.113.10 (fingerprint: SHA256:abc123)')
    )
    const wrapper = mountView()
    await clickDeployNew(wrapper)
    const vm = wrapper.vm as unknown as Record<string, unknown>
    ;(vm.deployForm as { ssh_host: string }).ssh_host = '203.0.113.10'
    await clickButtonByText(wrapper, '开始部署')
    await settle()

    const store = useConnectionStore()
    expect(store.deployTofuChallenge?.profileId).toBe('new-1')
    expect(store.deployTofuChallenge?.fingerprint).toBe('SHA256:abc123')
    expect(wrapper.text()).toContain('SHA256:abc123')

    await clickButtonByText(wrapper, '确认信任并继续部署')
    await settle()
    expect(apiStubs.deployBackendViaSSH).toHaveBeenCalledTimes(2)
    expect(apiStubs.deployBackendViaSSH).toHaveBeenNthCalledWith(2, 'new-1', 'latest', true)
    expect(messageStub.success).toHaveBeenCalledWith(expect.stringContaining('部署完成'))
  })

  it('回归：卡片“部署后端”仍走现有流程，不新建节点', async () => {
    const existing: ServerProfile = {
      ...savedProfile,
      id: 'p1',
      name: 'Node 1',
      ssh_host: '192.0.2.1'
    }
    apiStubs.listProfiles.mockResolvedValue({ profiles: [existing], active_profile_id: '' })
    const store = useConnectionStore()
    store.profiles = [existing]
    const wrapper = mountView()
    await nextTick()

    await clickButtonByText(wrapper, '部署后端')
    await settle()
    const vm = wrapper.vm as unknown as Record<string, unknown>
    expect(vm.deployMode).toBe('existing')
    expect((vm.deployTarget as ServerProfile).id).toBe('p1')

    await clickButtonByText(wrapper, '开始部署')
    await settle()
    expect(apiStubs.saveProfile).not.toHaveBeenCalled()
    expect(apiStubs.deployBackendViaSSH).toHaveBeenCalledWith('p1', 'latest', false)
  })
})
