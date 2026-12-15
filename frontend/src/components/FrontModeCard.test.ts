import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { mount, type VueWrapper } from '@vue/test-utils'
import { clickButtonByText, flushPromises, naiveStubs } from '@/test-utils'
import FrontModeCard from './FrontModeCard.vue'
import type { FrontModePrecheckReport, FrontModeStatus, FrontModeSwitchResponse } from '@/api/types'

// 前置模式卡：模式/已应用/dirty 渲染、迁移预览分级与域名/文件、
// errors 禁用确认、switch 结果（applied/rolled_back/warnings）透传。

const messageStub = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  info: vi.fn()
}))

vi.mock('@/utils/feedback', () => ({ useFeedback: () => messageStub }))

const apiStubs = vi.hoisted(() => ({
  getFrontMode: vi.fn(),
  precheckFrontMode: vi.fn(),
  switchFrontMode: vi.fn(),
  applyXrayRootOverride: vi.fn()
}))

vi.mock('@/api/client', () => ({
  desktopApi: apiStubs,
  formatError: (e: unknown) => (e instanceof Error ? e.message : String(e))
}))

function statusOf(partial: Partial<FrontModeStatus>): FrontModeStatus {
  return {
    front_mode: 'stream',
    applied_front_mode: 'stream',
    dirty: false,
    precheck: null,
    ...partial
  }
}

function precheckOf(partial: Partial<FrontModePrecheckReport>): FrontModePrecheckReport {
  return {
    current_mode: 'stream',
    applied_mode: 'stream',
    target_mode: 'http',
    ok: true,
    already_in_mode: false,
    checks: [],
    warnings: [],
    errors: [],
    domains: [],
    files: { create: [], update: [], delete: [] },
    ...partial
  }
}

function switchOf(partial: Partial<FrontModeSwitchResponse>): FrontModeSwitchResponse {
  return {
    applied: true,
    rolled_back: false,
    current_mode: 'stream',
    target_mode: 'http',
    front_mode: 'http',
    nginx_restarted: true,
    xray_restarted: true,
    warnings: [],
    message: '已切换到 http 模式',
    preview: null,
    ...partial
  }
}

async function mountCard(active = true): Promise<VueWrapper> {
  const wrapper = mount(FrontModeCard, {
    props: { active, connected: true },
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

describe('FrontModeCard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('stream 已应用：两模式说明、当前/已应用标记，stream 按钮禁用、http 可切换，并 emit mode', async () => {
    apiStubs.getFrontMode.mockResolvedValue(statusOf({}))
    const wrapper = await mountCard()
    const text = wrapper.text()
    expect(text).toContain('当前模式：stream')
    expect(text).toContain('已应用：stream')
    expect(text).not.toContain('dirty')
    // 两模式说明
    expect(text).toContain('独占 443')
    expect(text).toContain('xray 自终结 TLS')
    expect(text).toContain('共用 443')
    expect(text).toContain('grpc_pass')
    expect(findButton(wrapper, '已在 stream 模式').attributes('disabled')).toBeDefined()
    expect(findButton(wrapper, '切换到 http 模式').attributes('disabled')).toBeUndefined()
    expect(wrapper.emitted('mode')).toEqual([['stream']])
  })

  it('dirty：显示配置与已应用不一致，提供重新应用与切回', async () => {
    apiStubs.getFrontMode.mockResolvedValue(
      statusOf({ front_mode: 'http', applied_front_mode: 'stream', dirty: true })
    )
    const wrapper = await mountCard()
    const text = wrapper.text()
    expect(text).toContain('当前模式：http')
    expect(text).toContain('已应用：stream（与配置不一致，dirty）')
    expect(findButton(wrapper, '重新应用 http 模式').attributes('disabled')).toBeUndefined()
    expect(findButton(wrapper, '切换到 stream 模式').attributes('disabled')).toBeUndefined()
  })

  it('状态拉取失败透传原因（旧后端）', async () => {
    apiStubs.getFrontMode.mockRejectedValue(new Error('404 not found'))
    const wrapper = await mountCard()
    expect(wrapper.text()).toContain('获取前置模式失败：404 not found')
    expect(wrapper.text()).toContain('当前模式：未知')
  })

  it('预览弹窗：checks 分级、warnings、domains/locations、files 增删改；确认调 switch 并刷新', async () => {
    apiStubs.getFrontMode
      .mockResolvedValueOnce(statusOf({}))
      .mockResolvedValueOnce(statusOf({ front_mode: 'http', applied_front_mode: 'http' }))
    apiStubs.precheckFrontMode.mockResolvedValue(
      precheckOf({
        checks: [
          { key: 'target_mode', status: 'ok', message: '将从 stream 切换到 http', details: [] },
          { key: 'manual', status: 'warning', message: '手动 location 将保留', details: ['example.com /blog'] }
        ],
        warnings: ['手动 location 将保留'],
        domains: [
          {
            domain: 'node.example.com',
            cert_domain: '*.example.com',
            cert_path: '/etc/ssl/fullchain.pem',
            locations: [
              { prefix: '/x/', kind: 'xhttp', label: '入站 node-in' },
              { prefix: '/d/', kind: 'subscription', label: '订阅' }
            ],
            manual_locations: true
          }
        ],
        files: {
          create: ['/etc/nginx/conf.d/node.example.com.conf'],
          update: ['/etc/nginx/conf.d/sub.example.com.conf'],
          delete: ['/etc/nginx/stream.d/xray-panel-stream.conf']
        }
      })
    )
    apiStubs.switchFrontMode.mockResolvedValue(
      switchOf({ warnings: ['nginx 已重启一次'] })
    )
    const wrapper = await mountCard()

    await clickButtonByText(wrapper, '切换到 http 模式')
    await flushPromises()
    await nextTick()
    expect(apiStubs.precheckFrontMode).toHaveBeenCalledWith('http')
    const text = wrapper.text()
    // 弹窗标题是 n-modal title prop（桩不渲染），正文目标模式为准
    expect(wrapper.find('.n-modal-stub').exists()).toBe(true)
    expect(text).toContain('目标：http')
    expect(text).toContain('预检通过')
    expect(text).toContain('通过')
    expect(text).toContain('警告')
    expect(text).toContain('将从 stream 切换到 http')
    expect(text).toContain('example.com /blog')
    expect(text).toContain('node.example.com')
    expect(text).toContain('*.example.com')
    expect(text).toContain('/etc/ssl/fullchain.pem')
    expect(text).toContain('/x/')
    expect(text).toContain('xhttp')
    expect(text).toContain('含手动 location')
    expect(text).toContain('新建（1）')
    expect(text).toContain('/etc/nginx/conf.d/node.example.com.conf')
    expect(text).toContain('更新（1）')
    expect(text).toContain('删除（1）')
    expect(text).toContain('/etc/nginx/stream.d/xray-panel-stream.conf')
    expect(findButton(wrapper, '确认切换').attributes('disabled')).toBeUndefined()

    await clickButtonByText(wrapper, '确认切换')
    await flushPromises()
    await nextTick()
    expect(apiStubs.switchFrontMode).toHaveBeenCalledWith('http')
    expect(messageStub.warning).toHaveBeenCalledWith('nginx 已重启一次')
    expect(messageStub.success).toHaveBeenCalledTimes(1)
    const successText = String(messageStub.success.mock.calls[0][0])
    expect(successText).toContain('已切换到 http 模式')
    expect(successText).toContain('nginx 已重启')
    expect(successText).toContain('xray 已重启')
    // 结果透传到卡内 + 刷新状态 + emit switched/mode
    expect(wrapper.text()).toContain('当前模式：http')
    expect(apiStubs.getFrontMode).toHaveBeenCalledTimes(2)
    expect(wrapper.emitted('switched')).toHaveLength(1)
    expect(wrapper.emitted('mode')).toEqual([['stream'], ['http']])
  })

  it('errors 存在：预览标红列错误，确认禁用且不发 switch', async () => {
    apiStubs.getFrontMode.mockResolvedValue(statusOf({}))
    apiStubs.precheckFrontMode.mockResolvedValue(
      precheckOf({
        ok: false,
        checks: [
          { key: 'cert', status: 'error', message: 'node.example.com 无可用证书', details: ['证书文件不存在'] }
        ],
        errors: ['node.example.com 无可用证书', '证书文件不存在']
      })
    )
    const wrapper = await mountCard()
    await clickButtonByText(wrapper, '切换到 http 模式')
    await flushPromises()
    await nextTick()
    expect(wrapper.text()).toContain('预检未通过')
    expect(wrapper.text()).toContain('错误')
    expect(wrapper.text()).toContain('存在错误，已禁用确认切换')
    expect(wrapper.text()).toContain('node.example.com 无可用证书')
    const confirm = findButton(wrapper, '确认切换')
    expect(confirm.attributes('disabled')).toBeDefined()
    await confirm.trigger('click')
    await flushPromises()
    expect(apiStubs.switchFrontMode).not.toHaveBeenCalled()
  })

  it('switch 回滚结果透传：applied=false + rolled_back 显示回滚与 message，不报成功', async () => {
    apiStubs.getFrontMode.mockResolvedValue(statusOf({}))
    apiStubs.precheckFrontMode.mockResolvedValue(precheckOf({}))
    apiStubs.switchFrontMode.mockResolvedValue(
      switchOf({
        applied: false,
        rolled_back: true,
        front_mode: 'stream',
        nginx_restarted: true,
        xray_restarted: false,
        message: 'xray 重启失败，已回滚'
      })
    )
    const wrapper = await mountCard()
    await clickButtonByText(wrapper, '切换到 http 模式')
    await flushPromises()
    await nextTick()
    await clickButtonByText(wrapper, '确认切换')
    await flushPromises()
    await nextTick()
    expect(messageStub.success).not.toHaveBeenCalled()
    expect(messageStub.error).toHaveBeenCalledTimes(1)
    const errText = String(messageStub.error.mock.calls[0][0])
    expect(errText).toContain('xray 重启失败，已回滚')
    expect(errText).toContain('已回滚到切换前状态')
    expect(errText).toContain('xray 未重启')
    expect(wrapper.text()).toContain('已回滚到切换前状态')
    expect(wrapper.emitted('switched')).toHaveLength(1)
  })

  it('switch 预检未过（未回滚）按 warning 透传 message', async () => {
    apiStubs.getFrontMode.mockResolvedValue(statusOf({}))
    apiStubs.precheckFrontMode.mockResolvedValue(precheckOf({}))
    apiStubs.switchFrontMode.mockResolvedValue(
      switchOf({
        applied: false,
        rolled_back: false,
        front_mode: 'stream',
        nginx_restarted: false,
        xray_restarted: false,
        message: '预检未通过，未做任何改动：证书缺失'
      })
    )
    const wrapper = await mountCard()
    await clickButtonByText(wrapper, '切换到 http 模式')
    await flushPromises()
    await nextTick()
    await clickButtonByText(wrapper, '确认切换')
    await flushPromises()
    await nextTick()
    expect(messageStub.warning).toHaveBeenCalledTimes(1)
    expect(String(messageStub.warning.mock.calls[0][0])).toContain('预检未通过，未做任何改动：证书缺失')
    expect(messageStub.success).not.toHaveBeenCalled()
  })

  it('xray 非 root 且私钥不可读：stream 红色警告 + 一键改 root，确认后调用并刷新', async () => {
    const fixable = {
      known: true,
      skipped: false,
      user: 'nobody',
      group: 'nogroup',
      dynamic_user: false,
      is_root: false,
      fixable: true,
      unreadable_keys: ['/etc/cert/node.key（入站 xhttp-in）'],
      message: 'xray 服务用户为 nobody，读不了证书私钥，stream 模式启动会 permission denied'
    }
    apiStubs.getFrontMode
      .mockResolvedValueOnce(statusOf({ xray_service_user: fixable }))
      .mockResolvedValueOnce(
        statusOf({
          xray_service_user: { ...fixable, user: 'root', is_root: true, fixable: false, unreadable_keys: [], message: 'xray 以 root 运行' }
        })
      )
    apiStubs.applyXrayRootOverride.mockResolvedValue({
      applied: true,
      already_root: false,
      rolled_back: false,
      override_path: '/etc/systemd/system/xray.service.d/override.conf',
      backup_path: '',
      xray_restarted: true,
      active: true,
      warnings: [],
      message: '已写入 override 并重启 xray 成功'
    })
    const wrapper = await mountCard()
    expect(wrapper.text()).toContain('nobody')
    expect(wrapper.text()).toContain('/etc/cert/node.key')
    await clickButtonByText(wrapper, '一键改 xray 为 root 运行')
    await flushPromises()
    await nextTick()
    // 确认弹窗说明改 unit 动作，未确认前不调用
    expect(wrapper.text()).toContain('/etc/systemd/system/xray.service.d/override.conf')
    expect(wrapper.text()).toContain('daemon-reload')
    expect(apiStubs.applyXrayRootOverride).not.toHaveBeenCalled()
    await clickButtonByText(wrapper, '确认改 root 并重启 xray')
    await flushPromises()
    await nextTick()
    expect(apiStubs.applyXrayRootOverride).toHaveBeenCalledTimes(1)
    expect(messageStub.success).toHaveBeenCalledWith('已写入 override 并重启 xray 成功')
    expect(wrapper.text()).toContain('已写入 override 并重启 xray 成功')
    expect(apiStubs.getFrontMode).toHaveBeenCalledTimes(2)
    // 刷新后已 root，修复按钮消失
    expect(wrapper.findAll('button').some((b) => b.text().includes('一键改 xray 为 root'))).toBe(false)
  })

  it('xray 已 root：不显示修复按钮', async () => {
    apiStubs.getFrontMode.mockResolvedValue(
      statusOf({
        xray_service_user: {
          known: true,
          skipped: false,
          user: 'root',
          group: '',
          dynamic_user: false,
          is_root: true,
          fixable: false,
          unreadable_keys: [],
          message: 'xray 以 root 运行，可读取证书私钥'
        }
      })
    )
    const wrapper = await mountCard()
    expect(wrapper.findAll('button').some((b) => b.text().includes('一键改 xray 为 root'))).toBe(false)
  })

  it('页签未激活不拉状态，激活后才拉', async () => {
    apiStubs.getFrontMode.mockResolvedValue(statusOf({}))
    const wrapper = await mountCard(false)
    expect(apiStubs.getFrontMode).not.toHaveBeenCalled()
    await wrapper.setProps({ active: true })
    await flushPromises()
    await nextTick()
    expect(apiStubs.getFrontMode).toHaveBeenCalledTimes(1)
  })
})
