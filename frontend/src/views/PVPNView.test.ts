import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { shallowMount, type VueWrapper } from '@vue/test-utils'
import { flushPromises } from '@/test-utils'
import type {
  OutboundDTO,
  PVPNActionResponse,
  PVPNConfigResponse,
  PVPNConnectResponse,
  PVPNCountriesResponse,
  PVPNLoginResponse,
  PVPNServersResponse,
  PVPNStatusResponse
} from '@/api/types'
import PVPNView from './PVPNView.vue'
import { useConnectionStore } from '@/stores/connection'

// PVPNView 父组件流程（P2-14）：访客登录 → captcha 续登 → 会话导入。
// 用 shallowMount：三个 Modal 子组件与 naive-ui 全部自动桩化，只测父组件
// 的状态机与 desktopApi 调用参数；connection store 用真实 pinia（默认未连接，
// onMounted 的 loadData 直接返回，不发任何请求）。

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

const apiStubs = vi.hoisted(() => ({
  getPVPNStatus: vi.fn((): Promise<PVPNStatusResponse> => Promise.resolve({} as PVPNStatusResponse)),
  getPVPNCountries: vi.fn((): Promise<PVPNCountriesResponse> =>
    Promise.resolve({ countries: [] })
  ),
  getPVPNServers: vi.fn((): Promise<PVPNServersResponse> => Promise.resolve({ servers: [] })),
  connectPVPN: vi.fn((): Promise<PVPNConnectResponse> =>
    Promise.resolve({ success: true, server: '', message: 'ok' })
  ),
  disconnectPVPN: vi.fn((): Promise<PVPNActionResponse> =>
    Promise.resolve({ success: true, message: 'ok' })
  ),
  ensurePVPNOutbound: vi.fn((): Promise<OutboundDTO> => Promise.resolve({} as OutboundDTO)),
  getPVPNConfig: vi.fn((): Promise<PVPNConfigResponse> =>
    Promise.resolve({
      socks_port: 1080,
      socks_host: '127.0.0.1',
      data_dir: '',
      session_path: '',
      api_proxy_url: ''
    })
  ),
  updatePVPNConfig: vi.fn((): Promise<PVPNConfigResponse> =>
    Promise.resolve({
      socks_port: 1080,
      socks_host: '127.0.0.1',
      data_dir: '',
      session_path: '',
      message: 'ok'
    })
  ),
  loginPVPN: vi.fn((): Promise<PVPNLoginResponse> =>
    Promise.resolve({ success: true, message: '', human_verification_needed: false })
  ),
  importPVPNsession: vi.fn((): Promise<PVPNLoginResponse> =>
    Promise.resolve({ success: true, message: '' })
  ),
  pvpnServiceAction: vi.fn((): Promise<PVPNActionResponse> =>
    Promise.resolve({ success: true, message: 'ok' })
  ),
  installPVPN: vi.fn((): Promise<PVPNActionResponse> =>
    Promise.resolve({ success: true, message: 'ok' })
  ),
  openBrowserURL: vi.fn((): Promise<void> => Promise.resolve())
}))

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, desktopApi: apiStubs }
})

type ViewWrapper = VueWrapper

function mountView(): ViewWrapper {
  return shallowMount(PVPNView, {
    global: { plugins: [createPinia()] }
  })
}

function modal(wrapper: ViewWrapper, name: string) {
  const m = wrapper.findComponent({ name })
  if (!m.exists()) throw new Error(`modal not found: ${name}`)
  return m
}

/** 点 PVPNView 顶栏的按钮打开对应 Modal：测试环境未全局注册 naive-ui，
 * <n-button> 是未解析的原生自定义元素，@click 即原生监听，直接 trigger 即可。 */
async function clickViewButton(wrapper: ViewWrapper, text: string) {
  const btn = wrapper.findAll('n-button').find((b) => b.text().includes(text))
  if (!btn) throw new Error(`view button not found: ${text}`)
  await btn.trigger('click')
  await flushPromises()
  await nextTick()
}

async function emitSubmit(wrapper: ViewWrapper, modalName: string, payload: unknown) {
  await modal(wrapper, modalName).vm.$emit('submit', payload)
  await flushPromises()
  await nextTick()
}

describe('PVPNView 访客登录流程', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('挂载时未连接不发请求（onMounted loadData 直接返回）', async () => {
    mountView()
    await flushPromises()
    expect(apiStubs.getPVPNStatus).not.toHaveBeenCalled()
    expect(apiStubs.getPVPNCountries).not.toHaveBeenCalled()
  })

  it('proxy 模式访客登录成功：loginPVPN 用空 token + 代理地址，关闭登录窗并提示', async () => {
    const wrapper = mountView()
    await emitSubmit(wrapper, 'GuestLoginModal', {
      mode: 'proxy',
      proxyUrl: 'https://proxy.example/api'
    })
    expect(apiStubs.loginPVPN).toHaveBeenCalledWith('', 'https://proxy.example/api')
    expect(modal(wrapper, 'GuestLoginModal').props('show')).toBe(false)
    expect(messageStub.success).toHaveBeenCalledWith(expect.stringContaining('登录成功'))
  })

  it('direct 模式访客登录：loginPVPN 的代理参数为空串', async () => {
    const wrapper = mountView()
    await emitSubmit(wrapper, 'GuestLoginModal', { mode: 'direct', proxyUrl: '' })
    expect(apiStubs.loginPVPN).toHaveBeenCalledWith('', '')
  })

  it('访客登录失败时报错提示，登录窗保持打开', async () => {
    apiStubs.loginPVPN.mockRejectedValueOnce(new Error('network down'))
    const wrapper = mountView()
    await clickViewButton(wrapper, '访客登录')
    expect(modal(wrapper, 'GuestLoginModal').props('show')).toBe(true)
    await emitSubmit(wrapper, 'GuestLoginModal', { mode: 'proxy', proxyUrl: 'https://p.example/api' })
    expect(messageStub.error).toHaveBeenCalledWith('访客登录失败: network down')
    expect(modal(wrapper, 'GuestLoginModal').props('show')).toBe(true)
  })

  it('登录返回 human_verification_needed 时切到 Captcha 窗并记录 token 供续登', async () => {
    apiStubs.loginPVPN.mockResolvedValueOnce({
      success: true,
      message: '',
      human_verification_needed: true,
      captcha_web_url: 'https://verify.proton.me/?token=x',
      captcha_token: 'tok-123'
    })
    const wrapper = mountView()
    await emitSubmit(wrapper, 'GuestLoginModal', { mode: 'proxy', proxyUrl: 'https://p.example/api' })
    expect(modal(wrapper, 'GuestLoginModal').props('show')).toBe(false)
    expect(modal(wrapper, 'CaptchaModal').props('show')).toBe(true)
    expect(modal(wrapper, 'CaptchaModal').props('captchaWebUrl')).toBe(
      'https://verify.proton.me/?token=x'
    )
    expect(messageStub.warning).toHaveBeenCalledWith('Proton 触发人机验证，请在弹出窗口中完成验证')
  })

  it('Captcha 窗点继续：用存的 token + 同一代理续登，成功后关闭 Captcha 窗', async () => {
    apiStubs.loginPVPN
      .mockResolvedValueOnce({
        success: true,
        message: '',
        human_verification_needed: true,
        captcha_web_url: 'https://verify.proton.me/?token=x',
        captcha_token: 'tok-123'
      })
      .mockResolvedValueOnce({ success: true, message: '验证通过', human_verification_needed: false })
    const wrapper = mountView()
    await emitSubmit(wrapper, 'GuestLoginModal', { mode: 'proxy', proxyUrl: 'https://p.example/api' })
    await modal(wrapper, 'CaptchaModal').vm.$emit('continue')
    await flushPromises()
    await nextTick()
    expect(apiStubs.loginPVPN).toHaveBeenNthCalledWith(2, 'tok-123', 'https://p.example/api')
    expect(modal(wrapper, 'CaptchaModal').props('show')).toBe(false)
    expect(messageStub.success).toHaveBeenCalledWith('验证通过')
  })

  it('Captcha 续登仍需验证时提示重新验证，Captcha 窗保持打开', async () => {
    apiStubs.loginPVPN
      .mockResolvedValueOnce({
        success: true,
        message: '',
        human_verification_needed: true,
        captcha_web_url: 'https://verify.proton.me/?token=x',
        captcha_token: 'tok-123'
      })
      .mockResolvedValueOnce({ success: true, message: '', human_verification_needed: true })
    const wrapper = mountView()
    await emitSubmit(wrapper, 'GuestLoginModal', { mode: 'proxy', proxyUrl: 'https://p.example/api' })
    await modal(wrapper, 'CaptchaModal').vm.$emit('continue')
    await flushPromises()
    await nextTick()
    expect(modal(wrapper, 'CaptchaModal').props('show')).toBe(true)
    expect(messageStub.warning).toHaveBeenCalledWith('验证尚未通过或已失效，请重新在浏览器完成验证后点击')
  })

  it('无 captcha token 时点继续直接报错（不调 loginPVPN）', async () => {
    const wrapper = mountView()
    await modal(wrapper, 'CaptchaModal').vm.$emit('continue')
    await flushPromises()
    expect(messageStub.error).toHaveBeenCalledWith('未找到有效的验证 Token')
    expect(apiStubs.loginPVPN).not.toHaveBeenCalled()
  })
})

describe('PVPNView 会话导入流程', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('导入成功：调 importPVPNsession，关闭导入窗并提示', async () => {
    const wrapper = mountView()
    const payload = { access_token: 'ACC', refresh_token: 'REF', uid: 'U', user_id: '' }
    await emitSubmit(wrapper, 'SessionImportModal', payload)
    expect(apiStubs.importPVPNsession).toHaveBeenCalledWith(payload)
    expect(modal(wrapper, 'SessionImportModal').props('show')).toBe(false)
    expect(messageStub.success).toHaveBeenCalledWith(expect.stringContaining('导入成功'))
  })

  it('导入失败时报错提示，导入窗保持打开', async () => {
    apiStubs.importPVPNsession.mockRejectedValueOnce(new Error('invalid refresh_token'))
    const wrapper = mountView()
    await clickViewButton(wrapper, '导入会话')
    expect(modal(wrapper, 'SessionImportModal').props('show')).toBe(true)
    await emitSubmit(wrapper, 'SessionImportModal', {
      access_token: 'ACC',
      refresh_token: 'BAD',
      uid: 'U',
      user_id: ''
    })
    expect(messageStub.error).toHaveBeenCalledWith('导入失败: invalid refresh_token')
    expect(modal(wrapper, 'SessionImportModal').props('show')).toBe(true)
  })
})

describe('PVPNView 加载失败提示', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // 这组测的是已登录后的列表加载失败：状态先桩成已登录，否则
    // loadData 不会调 loadCountries（opt-in 登录）。
    apiStubs.getPVPNStatus.mockResolvedValue({ logged_in: true } as PVPNStatusResponse)
  })

  /** 已连接挂载：onMounted 的 loadData 会跑完 状态 → 国家 → 节点 整条链。 */
  function mountConnectedView() {
    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useConnectionStore(pinia)
    store.status = {
      connected: true,
      profile_id: 'p1',
      profile_name: '',
      mode: 'ssh_tunnel',
      latency_ms: 0
    }
    return shallowMount(PVPNView, { global: { plugins: [pinia] } })
  }

  async function settle(wrapper: ViewWrapper) {
    await flushPromises()
    await nextTick()
    await wrapper.vm.$forceUpdate()
    await nextTick()
  }

  it('国家列表加载失败：报错提示 + 错误卡片，点重试可恢复', async () => {
    apiStubs.getPVPNCountries.mockRejectedValueOnce(new Error('boom'))
    const wrapper = mountConnectedView()
    await settle(wrapper)
    expect(messageStub.error).toHaveBeenCalledWith('加载国家列表失败: boom')
    expect(wrapper.text()).toContain('国家列表加载失败：boom')
    // 重试后恢复：第二次拉取成功，错误卡片消失
    apiStubs.getPVPNCountries.mockResolvedValueOnce({ countries: [] })
    await clickViewButton(wrapper, '重试')
    await settle(wrapper)
    expect(apiStubs.getPVPNCountries).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).not.toContain('国家列表加载失败')
  })

  it('节点列表加载失败：报错提示 + 错误卡片，国家列表本身不受影响', async () => {
    apiStubs.getPVPNCountries.mockResolvedValueOnce({
      countries: [{ code: 'US', name: 'United States', count: 10, avg_load: 20 }]
    })
    apiStubs.getPVPNServers.mockRejectedValueOnce(new Error('srv down'))
    const wrapper = mountConnectedView()
    await settle(wrapper)
    expect(messageStub.error).toHaveBeenCalledWith('加载节点列表失败: srv down')
    expect(wrapper.text()).toContain('节点列表加载失败：srv down')
    expect(wrapper.text()).not.toContain('国家列表加载失败')
  })

  it('手动模式下节点为空时显示空态提示，而不是空白下拉框', async () => {
    const wrapper = mountConnectedView()
    await settle(wrapper)
    ;(wrapper.vm as unknown as { connectMode: string }).connectMode = 'manual'
    await nextTick()
    expect(wrapper.text()).toContain('该地区暂无可用节点')
  })

  it('国家列表加载完后，快捷地区只保留真实有免费节点的国家（GB/DE 消失）', async () => {
    apiStubs.getPVPNCountries.mockResolvedValueOnce({
      countries: [
        { code: 'US', name: 'United States', count: 100, avg_load: 20 },
        { code: 'JP', name: 'Japan', count: 50, avg_load: 30 },
        { code: 'NL', name: 'Netherlands', count: 40, avg_load: 25 },
        { code: 'CH', name: 'Switzerland', count: 30, avg_load: 15 },
        { code: 'SG', name: 'Singapore', count: 20, avg_load: 10 },
        { code: 'CA', name: 'Canada', count: 15, avg_load: 12 }
      ]
    })
    const wrapper = mountConnectedView()
    await settle(wrapper)
    const text = wrapper.text()
    for (const label of ['美国', '日本', '荷兰', '瑞士', '新加坡']) {
      expect(text).toContain(label)
    }
    expect(text).not.toContain('英国')
    expect(text).not.toContain('德国')
  })

  it('国家列表为空（未加载或加载失败）时快捷地区回落到静态列表', async () => {
    const wrapper = mountConnectedView()
    await settle(wrapper)
    const text = wrapper.text()
    expect(text).toContain('英国')
    expect(text).toContain('德国')
  })
})

describe('PVPNView 未登录时不自动拉列表', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    apiStubs.getPVPNStatus.mockResolvedValue({ logged_in: false } as PVPNStatusResponse)
  })

  function mountConnectedView() {
    const pinia = createPinia()
    setActivePinia(pinia)
    const store = useConnectionStore(pinia)
    store.status = {
      connected: true,
      profile_id: 'p1',
      profile_name: '',
      mode: 'ssh_tunnel',
      latency_ms: 0
    }
    return shallowMount(PVPNView, { global: { plugins: [pinia] } })
  }

  async function settle(wrapper: ViewWrapper) {
    await flushPromises()
    await nextTick()
    await wrapper.vm.$forceUpdate()
    await nextTick()
  }

  it('未登录挂载：只拉状态，不拉国家/节点列表，也不报错，显示未登录提示', async () => {
    const wrapper = mountConnectedView()
    await settle(wrapper)
    expect(apiStubs.getPVPNStatus).toHaveBeenCalled()
    expect(apiStubs.getPVPNCountries).not.toHaveBeenCalled()
    expect(apiStubs.getPVPNServers).not.toHaveBeenCalled()
    expect(messageStub.error).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('尚未登录 Proton')
  })

  it('已登录挂载：自动拉国家列表，未登录提示消失', async () => {
    apiStubs.getPVPNStatus.mockResolvedValue({ logged_in: true } as PVPNStatusResponse)
    const wrapper = mountConnectedView()
    await settle(wrapper)
    expect(apiStubs.getPVPNCountries).toHaveBeenCalled()
    expect(wrapper.text()).not.toContain('尚未登录 Proton')
  })

  it('访客登录成功后自动加载列表（登录前不拉，登录后拉）', async () => {
    const wrapper = mountConnectedView()
    await settle(wrapper)
    expect(apiStubs.getPVPNCountries).not.toHaveBeenCalled()
    // 登录成功后的 loadData 拿到已登录状态
    apiStubs.getPVPNStatus.mockResolvedValueOnce({ logged_in: true } as PVPNStatusResponse)
    await emitSubmit(wrapper, 'GuestLoginModal', {
      mode: 'proxy',
      proxyUrl: 'https://proxy.example/api'
    })
    expect(apiStubs.getPVPNCountries).toHaveBeenCalledTimes(1)
  })
})
