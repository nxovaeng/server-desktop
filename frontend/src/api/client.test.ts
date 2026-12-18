import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  desktopApi,
  fetchClientVersion,
  formatBytes,
  formatError,
  formatUptime,
  isUnauthorizedError,
  setUnauthorizedHandler
} from './client'

// 401 统一处理（P0-2 结构化错误码，P2-14）：isUnauthorizedError 按
// LastAPIError().code === 'UNAUTHORIZED' 判断，不再做文本匹配；
// desktopApi 的 Proxy 在任一（除 connectProfile 外）调用失败且为 401 时
// 触发一次已注册的 unauthorizedHandler，原始错误原样抛出。

type FakeApp = Record<string, (...args: unknown[]) => unknown>

function installBridge(methods: FakeApp = {}): FakeApp {
  const app: FakeApp = {
    LastAPIError: () => Promise.resolve({ code: '', http_status: 0, message: '' }),
    ...methods
  }
  ;(window as unknown as { go: unknown }).go = { main: { App: app } }
  return app
}

function removeBridge(): void {
  delete (window as unknown as { go?: unknown }).go
}

describe('isUnauthorizedError', () => {
  beforeEach(() => {
    installBridge()
  })

  afterEach(() => {
    removeBridge()
    setUnauthorizedHandler(null)
  })

  it('LastAPIError code 为 UNAUTHORIZED 时返回 true', async () => {
    installBridge({
      LastAPIError: () => Promise.resolve({ code: 'UNAUTHORIZED', http_status: 401, message: 'token expired' })
    })
    await expect(isUnauthorizedError()).resolves.toBe(true)
  })

  it('其他 code（如 FORBIDDEN）时返回 false', async () => {
    installBridge({
      LastAPIError: () => Promise.resolve({ code: 'FORBIDDEN', http_status: 403, message: 'forbidden' })
    })
    await expect(isUnauthorizedError()).resolves.toBe(false)
  })

  it('空 code（上次调用未失败）时返回 false', async () => {
    await expect(isUnauthorizedError()).resolves.toBe(false)
  })

  it('LastAPIError 本身抛错时返回 false 而不是继续抛', async () => {
    installBridge({ LastAPIError: () => Promise.reject(new Error('bridge down')) })
    await expect(isUnauthorizedError()).resolves.toBe(false)
  })

  it('LastAPIError 返回空值时返回 false', async () => {
    installBridge({ LastAPIError: () => Promise.resolve(undefined) })
    await expect(isUnauthorizedError()).resolves.toBe(false)
  })

  it('Wails 桥不存在时返回 false', async () => {
    removeBridge()
    await expect(isUnauthorizedError()).resolves.toBe(false)
  })

  it('不依赖错误文本：消息里含 401 字样但 code 不是 UNAUTHORIZED 时仍为 false', async () => {
    installBridge({
      LastAPIError: () =>
        Promise.resolve({ code: 'INTERNAL', http_status: 500, message: '[UNAUTHORIZED] (HTTP 401)' })
    })
    await expect(isUnauthorizedError()).resolves.toBe(false)
  })
})

describe('desktopApi 401 handler 触发', () => {
  afterEach(() => {
    removeBridge()
    setUnauthorizedHandler(null)
  })

  it('成功调用不触发 handler', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    installBridge({ GetDashboard: () => Promise.resolve({ ok: true }) })
    await expect(desktopApi.getDashboard()).resolves.toEqual({ ok: true })
    expect(handler).not.toHaveBeenCalled()
  })

  it('调用失败且 code 为 UNAUTHORIZED 时触发一次 handler，原始错误原样抛出', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    const boom = new Error('[UNAUTHORIZED] token expired (HTTP 401)')
    installBridge({
      GetDashboard: () => Promise.reject(boom),
      LastAPIError: () => Promise.resolve({ code: 'UNAUTHORIZED', http_status: 401, message: 'token expired' })
    })
    await expect(desktopApi.getDashboard()).rejects.toBe(boom)
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('调用失败但 code 不是 UNAUTHORIZED 时不触发 handler', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    installBridge({
      GetDashboard: () => Promise.reject(new Error('boom')),
      LastAPIError: () => Promise.resolve({ code: 'INTERNAL', http_status: 500, message: 'boom' })
    })
    await expect(desktopApi.getDashboard()).rejects.toThrow('boom')
    expect(handler).not.toHaveBeenCalled()
  })

  it('LastAPIError 查询失败时不触发 handler、不吞原始错误', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    installBridge({
      GetDashboard: () => Promise.reject(new Error('boom')),
      LastAPIError: () => Promise.reject(new Error('bridge down'))
    })
    await expect(desktopApi.getDashboard()).rejects.toThrow('boom')
    expect(handler).not.toHaveBeenCalled()
  })

  it('connectProfile 的 401 不触发 handler（连接流程自己展示失败）', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    installBridge({
      ConnectProfile: () => Promise.reject(new Error('[UNAUTHORIZED] token expired (HTTP 401)')),
      LastAPIError: () => Promise.resolve({ code: 'UNAUTHORIZED', http_status: 401, message: 'token expired' })
    })
    await expect(desktopApi.connectProfile('p1', false)).rejects.toThrow('token expired')
    expect(handler).not.toHaveBeenCalled()
  })

  it('未注册 handler 时 401 调用只抛错不抛额外异常', async () => {
    installBridge({
      GetDashboard: () => Promise.reject(new Error('boom')),
      LastAPIError: () => Promise.resolve({ code: 'UNAUTHORIZED', http_status: 401, message: 'x' })
    })
    await expect(desktopApi.getDashboard()).rejects.toThrow('boom')
  })

  it('后注册的 handler 替换前一个', async () => {
    const first = vi.fn()
    const second = vi.fn()
    setUnauthorizedHandler(first)
    setUnauthorizedHandler(second)
    installBridge({
      GetDashboard: () => Promise.reject(new Error('boom')),
      LastAPIError: () => Promise.resolve({ code: 'UNAUTHORIZED', http_status: 401, message: 'x' })
    })
    await expect(desktopApi.getDashboard()).rejects.toThrow('boom')
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
  })
})

describe('stream 引用绑定转发', () => {
  afterEach(() => {
    removeBridge()
    setUnauthorizedHandler(null)
  })

  it('getStreamIncludeStatus / previewStreamIncludeFix / applyStreamIncludeFix 转发到同名绑定', async () => {
    const get = vi.fn(() => Promise.resolve({ status: 'missing' }))
    const preview = vi.fn(() => Promise.resolve({ status: 'missing', diff: '+stream {}' }))
    const apply = vi.fn(() => Promise.resolve({ status: 'ready', applied: true }))
    installBridge({
      GetStreamIncludeStatus: get,
      PreviewStreamIncludeFix: preview,
      ApplyStreamIncludeFix: apply
    })
    await expect(desktopApi.getStreamIncludeStatus()).resolves.toEqual({ status: 'missing' })
    await expect(desktopApi.previewStreamIncludeFix()).resolves.toEqual({
      status: 'missing',
      diff: '+stream {}'
    })
    await expect(desktopApi.applyStreamIncludeFix()).resolves.toEqual({
      status: 'ready',
      applied: true
    })
    expect(get).toHaveBeenCalledTimes(1)
    expect(preview).toHaveBeenCalledTimes(1)
    expect(apply).toHaveBeenCalledTimes(1)
  })
})

describe('front-mode 绑定转发', () => {
  afterEach(() => {
    removeBridge()
    setUnauthorizedHandler(null)
  })

  it('getFrontMode / precheckFrontMode / switchFrontMode / applyXrayRootOverride 转发到同名绑定并透传参数', async () => {
    const get = vi.fn(() => Promise.resolve({ front_mode: 'stream', applied_front_mode: 'stream', dirty: false }))
    const precheck = vi.fn(() => Promise.resolve({ target_mode: 'http', ok: true }))
    const sw = vi.fn(() => Promise.resolve({ applied: true, front_mode: 'http' }))
    const rootFix = vi.fn(() => Promise.resolve({ applied: true, active: true }))
    installBridge({ GetFrontMode: get, PrecheckFrontMode: precheck, SwitchFrontMode: sw, ApplyXrayRootOverride: rootFix })
    await expect(desktopApi.getFrontMode()).resolves.toMatchObject({ front_mode: 'stream' })
    await expect(desktopApi.precheckFrontMode('http')).resolves.toMatchObject({ target_mode: 'http' })
    await expect(desktopApi.switchFrontMode('http')).resolves.toMatchObject({ applied: true })
    await expect(desktopApi.applyXrayRootOverride()).resolves.toMatchObject({ applied: true, active: true })
    expect(rootFix).toHaveBeenCalledTimes(1)
    expect(precheck).toHaveBeenCalledWith('http')
    expect(sw).toHaveBeenCalledWith('http')
  })
})

describe('formatError / formatBytes / formatUptime', () => {
  it('formatError 透传 Error message、字符串与任意值', () => {
    expect(formatError(new Error('oops'))).toBe('oops')
    expect(formatError('plain')).toBe('plain')
    expect(formatError(42)).toBe('42')
  })

  it('formatBytes 按 1024 进制换算', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1024)).toBe('1.00 KB')
    expect(formatBytes(1536)).toBe('1.50 KB')
    expect(formatBytes(1024 * 1024)).toBe('1.00 MB')
  })

  it('formatUptime 分段展示秒/分钟/小时/天', () => {
    expect(formatUptime(0)).toBe('0 秒')
    expect(formatUptime(45)).toBe('45 秒')
    expect(formatUptime(90)).toBe('1 分钟')
    expect(formatUptime(3600)).toBe('1 小时 0 分钟')
    expect(formatUptime(90000)).toBe('1 天 1 小时')
  })
})

describe('fetchClientVersion', () => {
  afterEach(() => {
    removeBridge()
    setUnauthorizedHandler(null)
  })

  it('转发 GetClientVersion 并原样返回注入值', async () => {
    const get = vi.fn(() => Promise.resolve('v0.3.9'))
    installBridge({ GetClientVersion: get })
    await expect(fetchClientVersion()).resolves.toBe('v0.3.9')
    expect(get).toHaveBeenCalledTimes(1)
  })

  it('绑定抛错时降级为空串不报错、不触发 401 handler', async () => {
    const handler = vi.fn()
    setUnauthorizedHandler(handler)
    installBridge({
      GetClientVersion: () => Promise.reject(new Error('bridge down')),
      LastAPIError: () => Promise.resolve({ code: 'UNAUTHORIZED', http_status: 401, message: 'x' })
    })
    await expect(fetchClientVersion()).resolves.toBe('')
    expect(handler).not.toHaveBeenCalled()
  })

  it('Wails 桥不存在时降级为空串', async () => {
    removeBridge()
    await expect(fetchClientVersion()).resolves.toBe('')
  })
})
