import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { shallowMount, type VueWrapper } from '@vue/test-utils'
import { flushPromises } from '@/test-utils'
import LogsView from './LogsView.vue'
import { useConnectionStore } from '@/stores/connection'

// 回归：操作审计页签点「刷新」曾误触导出/下载 xray 日志。
// shallowMount 下 naive-ui 未全局注册，n-button 是原生自定义元素，
// @click 即原生监听；页签状态经 vm.tab 驱动，测 handler guard 与接线。

const messageStub = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  info: vi.fn()
}))
const dialogStub = vi.hoisted(() => ({ warning: vi.fn() }))

vi.mock('naive-ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('naive-ui')>()
  return { ...actual, useDialog: () => dialogStub }
})

vi.mock('@/utils/feedback', () => ({ useFeedback: () => messageStub }))

const apiStubs = vi.hoisted(() => ({
  getLogs: vi.fn(() => Promise.resolve({ service: 'xray', lines: 300, content: 'log line' })),
  startLogsStream: vi.fn(() => Promise.resolve()),
  stopLogsStream: vi.fn(() => Promise.resolve()),
  getAuditLogs: vi.fn(() => Promise.resolve({ logs: [], total: 0 })),
  saveTextFile: vi.fn(() => Promise.resolve('/tmp/xray.log')),
  clearLogs: vi.fn(() =>
    Promise.resolve({
      service: 'xray',
      truncated_files: ['/var/log/xray/error.log'],
      journal_cleared: true,
      warnings: []
    })
  )
}))

vi.mock('@/api/client', () => ({
  desktopApi: apiStubs,
  copyToClipboard: vi.fn(() => Promise.resolve()),
  formatError: (e: unknown) => String(e),
  setUnauthorizedHandler: vi.fn()
}))

type LogsVM = {
  tab: string
  exportLogs: () => Promise<void>
  confirmClearLogs: () => void
  onTabChange: (name: string) => void
}

function mountView(): VueWrapper {
  const pinia = createPinia()
  setActivePinia(pinia)
  const conn = useConnectionStore()
  conn.status.connected = true
  conn.status.profile_id = 'p1'
  return shallowMount(LogsView, { global: { plugins: [pinia] } })
}

async function clickButton(wrapper: VueWrapper, text: string, occurrence = 0) {
  const btns = wrapper.findAll('n-button').filter((b) => b.text().includes(text))
  const btn = btns[occurrence]
  if (!btn) throw new Error(`button ${text}[${occurrence}] not found`)
  await btn.trigger('click')
  await flushPromises()
  await nextTick()
}

describe('LogsView 页签 handler guard 与日志清理', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('审计页签点刷新只拉审计记录，不导出日志', async () => {
    const wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as unknown as LogsVM
    vm.onTabChange('audit')
    await flushPromises()
    expect(apiStubs.getAuditLogs).toHaveBeenCalledTimes(1)

    // 两个页签的「刷新」都在 DOM 里（shallow 不卸载 pane），审计的是最后一个
    await clickButton(wrapper, '刷新', 1)
    expect(apiStubs.getAuditLogs).toHaveBeenCalledTimes(2)
    expect(apiStubs.getAuditLogs).toHaveBeenLastCalledWith(100, 0, '', '')
    expect(apiStubs.saveTextFile).not.toHaveBeenCalled()
  })

  it('审计页签下误触 exportLogs/confirmClearLogs 均被 guard 拦截', async () => {
    const wrapper = mountView()
    await flushPromises()
    const vm = wrapper.vm as unknown as LogsVM
    vm.onTabChange('audit')
    await flushPromises()

    await vm.exportLogs()
    vm.confirmClearLogs()
    expect(apiStubs.saveTextFile).not.toHaveBeenCalled()
    expect(dialogStub.warning).not.toHaveBeenCalled()
    expect(apiStubs.clearLogs).not.toHaveBeenCalled()
  })

  it('服务日志页签清理：确认框明说 journal 只清 7 天以前，确认后调用并刷新', async () => {
    const wrapper = mountView()
    await flushPromises()

    await clickButton(wrapper, '清理日志')
    expect(dialogStub.warning).toHaveBeenCalledTimes(1)
    const opts = dialogStub.warning.mock.calls[0][0] as {
      content: string
      onPositiveClick: () => void
    }
    expect(opts.content).toContain('systemd journal 中 7 天以前')
    expect(opts.content).toContain('其他服务 7 天以前')
    expect(opts.content).toContain('最近 7 天保留')
    expect(opts.content).toContain('操作审计记录不在清理范围')
    expect(apiStubs.clearLogs).not.toHaveBeenCalled()

    opts.onPositiveClick()
    await flushPromises()
    await nextTick()
    expect(apiStubs.clearLogs).toHaveBeenCalledWith('xray')
    expect(messageStub.success).toHaveBeenCalled()
    // 清理后重拉当前日志
    expect(apiStubs.getLogs).toHaveBeenCalled()
  })
})
