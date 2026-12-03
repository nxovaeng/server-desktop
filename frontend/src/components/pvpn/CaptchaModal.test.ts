import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { flushPromises, naiveStubs } from '@/test-utils'
import CaptchaModal from './CaptchaModal.vue'

// CaptchaModal：复制/浏览器打开走 desktopApi + 剪贴板，继续/导入/关闭只 emit。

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
  openBrowserURL: vi.fn(() => Promise.resolve(undefined)),
  copyToClipboard: vi.fn(() => Promise.resolve(undefined))
}))

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return {
    ...actual,
    desktopApi: { openBrowserURL: apiStubs.openBrowserURL },
    copyToClipboard: apiStubs.copyToClipboard
  }
})

const CAPTCHA_URL = 'https://verify.proton.me/?token=abc123'

function mountModal(props: { captchaWebUrl?: string } = {}) {
  return mount(CaptchaModal, {
    props: { show: true, captchaWebUrl: props.captchaWebUrl ?? CAPTCHA_URL, loggingIn: false },
    global: { stubs: naiveStubs }
  })
}

function clickButton(wrapper: ReturnType<typeof mountModal>, text: string) {
  const btn = wrapper.findAll('button').find((b) => b.text().includes(text))
  if (!btn) throw new Error(`button not found: ${text}`)
  return btn.trigger('click')
}

describe('CaptchaModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('点「我已完成验证，继续登录」emit continue（父组件用存的 token 续登）', async () => {
    const wrapper = mountModal()
    await clickButton(wrapper, '我已完成验证，继续登录')
    expect(wrapper.emitted('continue')).toHaveLength(1)
  })

  it('点「打开 Session 导入窗口」emit open-import', async () => {
    const wrapper = mountModal()
    await clickButton(wrapper, '打开 Session 导入窗口')
    expect(wrapper.emitted('open-import')).toHaveLength(1)
  })

  it('点「复制验证链接」调剪贴板并提示成功', async () => {
    const wrapper = mountModal()
    await clickButton(wrapper, '复制验证链接')
    await flushPromises()
    expect(apiStubs.copyToClipboard).toHaveBeenCalledWith(CAPTCHA_URL)
    expect(messageStub.success).toHaveBeenCalledWith('已复制验证链接，请在浏览器中打开完成拼图验证')
  })

  it('复制失败时报错提示', async () => {
    apiStubs.copyToClipboard.mockRejectedValueOnce(new Error('clipboard denied'))
    const wrapper = mountModal()
    await clickButton(wrapper, '复制验证链接')
    await flushPromises()
    expect(messageStub.error).toHaveBeenCalledWith('复制失败: clipboard denied')
  })

  it('点「在浏览器中打开」调 desktopApi.openBrowserURL', async () => {
    const wrapper = mountModal()
    await clickButton(wrapper, '在浏览器中打开')
    await flushPromises()
    expect(apiStubs.openBrowserURL).toHaveBeenCalledWith(CAPTCHA_URL)
  })

  it('openBrowserURL 失败时回退到 window.open', async () => {
    apiStubs.openBrowserURL.mockRejectedValueOnce(new Error('no browser bridge'))
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    try {
      const wrapper = mountModal()
      await clickButton(wrapper, '在浏览器中打开')
      await flushPromises()
      expect(openSpy).toHaveBeenCalledWith(CAPTCHA_URL, '_blank')
    } finally {
      openSpy.mockRestore()
    }
  })

  it('captchaWebUrl 为空时复制与打开都是 no-op', async () => {
    const wrapper = mountModal({ captchaWebUrl: '' })
    await clickButton(wrapper, '复制验证链接')
    await clickButton(wrapper, '在浏览器中打开')
    await flushPromises()
    expect(apiStubs.copyToClipboard).not.toHaveBeenCalled()
    expect(apiStubs.openBrowserURL).not.toHaveBeenCalled()
  })

  it('点「关闭」emit update:show false', async () => {
    const wrapper = mountModal()
    await clickButton(wrapper, '关闭')
    expect(wrapper.emitted('update:show')).toEqual([[false]])
  })

  it('show 为 false 时不渲染内容', () => {
    const wrapper = mount(CaptchaModal, {
      props: { show: false, captchaWebUrl: CAPTCHA_URL, loggingIn: false },
      global: { stubs: naiveStubs }
    })
    expect(wrapper.findAll('button')).toHaveLength(0)
  })
})
