import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { mount, type VueWrapper } from '@vue/test-utils'
import { clickButtonByText, flushPromises, naiveStubs } from '@/test-utils'
import StreamIncludeCard from './StreamIncludeCard.vue'
import type { StreamIncludePreview, StreamIncludeStatus } from '@/api/types'

// stream 引用状态卡：三态渲染、预览 diff、确认修复调用、冲突禁用。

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
  getStreamIncludeStatus: vi.fn(),
  previewStreamIncludeFix: vi.fn(),
  applyStreamIncludeFix: vi.fn()
}))

vi.mock('@/api/client', () => ({
  desktopApi: apiStubs,
  formatError: (e: unknown) => (e instanceof Error ? e.message : String(e))
}))

function statusOf(partial: Partial<StreamIncludeStatus>): StreamIncludeStatus {
  return {
    status: 'unknown',
    main_config: '/etc/nginx/nginx.conf',
    stream_dir: '/etc/nginx/stream.d',
    managed: false,
    conflicts: [],
    warnings: [],
    message: '',
    ...partial
  }
}

function previewOf(partial: Partial<StreamIncludePreview>): StreamIncludePreview {
  return {
    status: 'missing',
    main_config: '/etc/nginx/nginx.conf',
    diff: '',
    snippet: '',
    insert_position: '',
    conflicts: [],
    warnings: [],
    message: '',
    ...partial
  }
}

async function mountCard(active = true, frontMode = 'stream'): Promise<VueWrapper> {
  const wrapper = mount(StreamIncludeCard, {
    props: { active, connected: true, frontMode },
    global: { components: naiveStubs }
  })
  await flushPromises()
  await nextTick()
  return wrapper
}

function findButton(wrapper: VueWrapper, text: string) {
  const btn = wrapper.findAll('button').find((b) => b.text().includes(text))
  if (!btn) throw new Error(`button not found: ${text}`)
  return btn
}

describe('StreamIncludeCard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('ready：绿色已就绪，显示主配置与 stream 目录，无修复按钮', async () => {
    apiStubs.getStreamIncludeStatus.mockResolvedValue(
      statusOf({ status: 'ready', managed: true, message: '已引用 stream.d' })
    )
    const wrapper = await mountCard()
    expect(wrapper.find('.nalert-stub').attributes('type')).toBe('success')
    expect(wrapper.text()).toContain('stream 引用已就绪')
    expect(wrapper.text()).toContain('/etc/nginx/nginx.conf')
    expect(wrapper.text()).toContain('/etc/nginx/stream.d')
    expect(wrapper.text()).toContain('面板托管')
    expect(wrapper.text()).not.toContain('预览并修复 nginx.conf')
  })

  it('missing：黄色未引用提示 + warnings 逐条 + 预览按钮', async () => {
    apiStubs.getStreamIncludeStatus.mockResolvedValue(
      statusOf({ status: 'missing', warnings: ['警告甲', '警告乙'] })
    )
    const wrapper = await mountCard()
    expect(wrapper.find('.nalert-stub').attributes('type')).toBe('warning')
    expect(wrapper.text()).toContain('nginx.conf 未引用 stream.d，443 SNI 分流未加载')
    expect(wrapper.text()).toContain('警告：警告甲')
    expect(wrapper.text()).toContain('警告：警告乙')
    expect(wrapper.text()).toContain('预览并修复 nginx.conf')
  })

  it('conflict：红色列冲突；预览弹窗显示冲突且确认修复禁用、不发 apply', async () => {
    apiStubs.getStreamIncludeStatus.mockResolvedValue(
      statusOf({ status: 'conflict', conflicts: ['已有手写 stream 块', 'listen 443 冲突'] })
    )
    apiStubs.previewStreamIncludeFix.mockResolvedValue(
      previewOf({ status: 'conflict', conflicts: ['已有手写 stream 块', 'listen 443 冲突'] })
    )
    const wrapper = await mountCard()
    expect(wrapper.find('.nalert-stub').attributes('type')).toBe('error')
    expect(wrapper.text()).toContain('已有手写 stream 块')
    expect(wrapper.text()).toContain('listen 443 冲突')

    await clickButtonByText(wrapper, '预览并修复 nginx.conf')
    await flushPromises()
    await nextTick()
    expect(wrapper.text()).toContain('已禁用自动修复')
    const confirm = findButton(wrapper, '确认修复')
    expect(confirm.attributes('disabled')).toBeDefined()
    await confirm.trigger('click')
    await flushPromises()
    expect(apiStubs.applyStreamIncludeFix).not.toHaveBeenCalled()
  })

  it('unknown：灰色显示后端原因', async () => {
    apiStubs.getStreamIncludeStatus.mockResolvedValue(
      statusOf({ status: 'unknown', message: 'nginx 二进制不存在，无法检测' })
    )
    const wrapper = await mountCard()
    expect(wrapper.find('.nalert-stub').attributes('type')).toBe('default')
    expect(wrapper.text()).toContain('stream 引用状态未知')
    expect(wrapper.text()).toContain('nginx 二进制不存在，无法检测')
    expect(wrapper.text()).not.toContain('预览并修复 nginx.conf')
  })

  it('状态拉取失败按 unknown 灰色透传原因', async () => {
    apiStubs.getStreamIncludeStatus.mockRejectedValue(new Error('连接已断开'))
    const wrapper = await mountCard()
    expect(wrapper.find('.nalert-stub').attributes('type')).toBe('default')
    expect(wrapper.text()).toContain('连接已断开')
  })

  it('预览弹窗展示 diff/插入位置/备份回滚说明；确认调用 apply，成功提示含备份与重载并刷新状态', async () => {
    apiStubs.getStreamIncludeStatus
      .mockResolvedValueOnce(statusOf({ status: 'missing' }))
      .mockResolvedValueOnce(statusOf({ status: 'ready', managed: true }))
    apiStubs.previewStreamIncludeFix.mockResolvedValue(
      previewOf({
        diff: '+stream {\n+    include /etc/nginx/stream.d/*.conf;\n+}',
        insert_position: '文件末尾',
        warnings: ['预览警告']
      })
    )
    apiStubs.applyStreamIncludeFix.mockResolvedValue({
      status: 'ready',
      applied: true,
      main_config: '/etc/nginx/nginx.conf',
      backup_path: '/etc/nginx/nginx.conf.bak.20261213-233000',
      reloaded: true,
      warnings: [],
      message: '已写入 stream 引用'
    })
    const wrapper = await mountCard()

    await clickButtonByText(wrapper, '预览并修复 nginx.conf')
    await flushPromises()
    await nextTick()
    expect(apiStubs.previewStreamIncludeFix).toHaveBeenCalledTimes(1)
    expect(wrapper.find('pre').text()).toContain('include /etc/nginx/stream.d/*.conf;')
    expect(wrapper.text()).toContain('插入位置')
    expect(wrapper.text()).toContain('文件末尾')
    expect(wrapper.text()).toContain('警告：预览警告')
    expect(wrapper.text()).toContain('nginx.conf.bak.<时间戳>')
    expect(wrapper.text()).toContain('校验失败自动回滚到备份')
    expect(findButton(wrapper, '确认修复').attributes('disabled')).toBeUndefined()

    await clickButtonByText(wrapper, '确认修复')
    await flushPromises()
    await nextTick()
    expect(apiStubs.applyStreamIncludeFix).toHaveBeenCalledTimes(1)
    expect(messageStub.success).toHaveBeenCalledTimes(1)
    const successText = String(messageStub.success.mock.calls[0][0])
    expect(successText).toContain('/etc/nginx/nginx.conf.bak.20261213-233000')
    expect(successText).toContain('已重载')
    // 成功后刷新状态：第二次拉取返回 ready，弹窗关闭
    expect(apiStubs.getStreamIncludeStatus).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('stream 引用已就绪')
    expect(wrapper.find('pre').exists()).toBe(false)
  })

  it('apply 失败透传后端错误，弹窗保留', async () => {
    apiStubs.getStreamIncludeStatus.mockResolvedValue(statusOf({ status: 'missing' }))
    apiStubs.previewStreamIncludeFix.mockResolvedValue(
      previewOf({ diff: '+stream {}', insert_position: 42 })
    )
    apiStubs.applyStreamIncludeFix.mockRejectedValue(
      new Error('nginx -t 校验失败，已回滚: unknown directive')
    )
    const wrapper = await mountCard()
    await clickButtonByText(wrapper, '预览并修复 nginx.conf')
    await flushPromises()
    await nextTick()
    expect(wrapper.text()).toContain('42')

    await clickButtonByText(wrapper, '确认修复')
    await flushPromises()
    await nextTick()
    expect(messageStub.error).toHaveBeenCalledTimes(1)
    expect(String(messageStub.error.mock.calls[0][0])).toContain(
      'nginx -t 校验失败，已回滚: unknown directive'
    )
    expect(wrapper.find('pre').exists()).toBe(true)
    expect(messageStub.success).not.toHaveBeenCalled()
  })

  it('http 模式：改显 http 443 状态，不拉 stream 状态、不引导修 include', async () => {
    const wrapper = await mountCard(true, 'http')
    expect(apiStubs.getStreamIncludeStatus).not.toHaveBeenCalled()
    const text = wrapper.text()
    expect(text).toContain('http 模式：nginx 在 443 终结 TLS，按 location 分流')
    expect(text).toContain('grpc_pass')
    expect(text).toContain('无需引用 stream.d')
    expect(text).not.toContain('预览并修复 nginx.conf')
    expect(text).not.toContain('443 SNI 分流未加载')
    // 切回 stream 后补拉 stream 状态
    apiStubs.getStreamIncludeStatus.mockResolvedValue(statusOf({ status: 'ready', managed: true }))
    await wrapper.setProps({ frontMode: 'stream' })
    await flushPromises()
    await nextTick()
    expect(apiStubs.getStreamIncludeStatus).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain('stream 引用已就绪')
  })

  it('页签未激活不拉状态，切到反代页签（active 变 true）才拉', async () => {
    apiStubs.getStreamIncludeStatus.mockResolvedValue(statusOf({ status: 'ready', managed: true }))
    const wrapper = await mountCard(false)
    expect(apiStubs.getStreamIncludeStatus).not.toHaveBeenCalled()
    await wrapper.setProps({ active: true })
    await flushPromises()
    await nextTick()
    expect(apiStubs.getStreamIncludeStatus).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain('stream 引用已就绪')
  })
})
