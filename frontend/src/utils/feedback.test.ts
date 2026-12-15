import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { VNode } from 'vue'
import { useFeedback } from './feedback'

// feedback 封装：error/warning 走 notification 常驻+复制按钮，
// success/info 走 message 短时消失；同内容在屏期间去重。

const messageStub = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  info: vi.fn()
}))
const notificationStub = vi.hoisted(() => ({
  error: vi.fn(),
  warning: vi.fn()
}))

vi.mock('naive-ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('naive-ui')>()
  return {
    ...actual,
    useMessage: () => messageStub,
    useNotification: () => notificationStub
  }
})

type NotificationOptions = {
  content: () => VNode
  action: () => VNode
  duration: number
  closable: boolean
  onAfterLeave: () => void
}

function lastNotificationOptions(type: 'error' | 'warning'): NotificationOptions {
  const calls = notificationStub[type].mock.calls
  return calls[calls.length - 1][0] as NotificationOptions
}

function stubClipboard(writeText: ReturnType<typeof vi.fn>) {
  Object.defineProperty(window.navigator, 'clipboard', {
    value: { writeText },
    configurable: true
  })
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('useFeedback', () => {
  it('error 走 notification：duration=0 常驻、closable、长文本可滚动换行可选中', () => {
    const feedback = useFeedback()
    const longText = '部署失败：' + 'x'.repeat(500)
    feedback.error(longText)

    expect(notificationStub.error).toHaveBeenCalledTimes(1)
    expect(messageStub.error).not.toHaveBeenCalled()
    const options = lastNotificationOptions('error')
    expect(options.duration).toBe(0)
    expect(options.closable).toBe(true)

    const content = options.content()
    expect(content.children).toBe(longText)
    const style = (content.props as { style: Record<string, string> }).style
    expect(style.maxHeight).toBe('40vh')
    expect(style.overflowY).toBe('auto')
    expect(style.whiteSpace).toBe('pre-wrap')
    expect(style.wordBreak).toBe('break-word')
    expect(style.userSelect).toBe('text')
    options.onAfterLeave()
  })

  it('warning 同样常驻带关闭按钮', () => {
    const feedback = useFeedback()
    feedback.warning('警告文本-warning-case')

    expect(notificationStub.warning).toHaveBeenCalledTimes(1)
    const options = lastNotificationOptions('warning')
    expect(options.duration).toBe(0)
    expect(options.closable).toBe(true)
    expect(options.content().children).toBe('警告文本-warning-case')
    options.onAfterLeave()
  })

  it('success/info 走 message 短时自动消失', () => {
    const feedback = useFeedback()
    feedback.success('保存成功-success-case')
    feedback.info('提示-info-case')

    expect(messageStub.success).toHaveBeenCalledWith(
      '保存成功-success-case',
      expect.objectContaining({ duration: 2500, closable: true })
    )
    expect(messageStub.info).toHaveBeenCalledWith(
      '提示-info-case',
      expect.objectContaining({ duration: 2500, closable: true })
    )
    expect(notificationStub.error).not.toHaveBeenCalled()
    expect(notificationStub.warning).not.toHaveBeenCalled()
  })

  it('相同错误在屏期间去重，关闭后可再次弹出；不同文本不互相影响', () => {
    const feedback = useFeedback()
    feedback.error('轮询失败-dedup-case')
    feedback.error('轮询失败-dedup-case')
    feedback.error('另一条错误-dedup-case')
    expect(notificationStub.error).toHaveBeenCalledTimes(2)

    // 第一条关闭后同内容可再弹
    const first = notificationStub.error.mock.calls[0][0] as NotificationOptions
    first.onAfterLeave()
    feedback.error('轮询失败-dedup-case')
    expect(notificationStub.error).toHaveBeenCalledTimes(3)

    // 清理在屏键，避免影响其他用例
    for (const call of notificationStub.error.mock.calls) {
      ;(call[0] as NotificationOptions).onAfterLeave()
    }
  })

  it('复制按钮：clipboard 成功复制全文并短提示', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    stubClipboard(writeText)
    const feedback = useFeedback()
    feedback.error('可复制的错误-copy-ok-case')
    const options = lastNotificationOptions('error')

    const button = options.action()
    const slots = button.children as { default: () => string }
    expect(slots.default()).toBe('复制')
    await (button.props as { onClick: () => Promise<void> }).onClick()

    expect(writeText).toHaveBeenCalledWith('可复制的错误-copy-ok-case')
    expect(messageStub.success).toHaveBeenCalledWith(
      '已复制',
      expect.objectContaining({ duration: 2500 })
    )
    options.onAfterLeave()
  })

  it('复制兜底：clipboard 失败时走 execCommand', async () => {
    stubClipboard(vi.fn(() => Promise.reject(new Error('denied'))))
    document.execCommand = vi.fn(() => true)
    const feedback = useFeedback()
    feedback.warning('兜底复制-copy-fallback-case')
    const options = lastNotificationOptions('warning')

    const button = options.action()
    await (button.props as { onClick: () => Promise<void> }).onClick()

    expect(document.execCommand).toHaveBeenCalledWith('copy')
    expect(messageStub.success).toHaveBeenCalledWith('已复制', expect.anything())
    options.onAfterLeave()
  })

  it('复制全失败：提示手动选中，不递归弹 notification', async () => {
    stubClipboard(vi.fn(() => Promise.reject(new Error('denied'))))
    document.execCommand = vi.fn(() => false)
    const feedback = useFeedback()
    feedback.error('复制全失败-copy-fail-case')
    const options = lastNotificationOptions('error')
    notificationStub.error.mockClear()

    const button = options.action()
    await (button.props as { onClick: () => Promise<void> }).onClick()

    expect(messageStub.warning).toHaveBeenCalledWith(
      '复制失败，请手动选中文本复制',
      expect.objectContaining({ closable: true })
    )
    expect(notificationStub.error).not.toHaveBeenCalled()
    expect(notificationStub.warning).not.toHaveBeenCalled()
    options.onAfterLeave()
  })
})
