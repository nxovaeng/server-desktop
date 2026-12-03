import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { flushPromises, naiveStubs } from '@/test-utils'
import GuestLoginModal from './GuestLoginModal.vue'

// GuestLoginModal 的表单校验由 Naive UI form 实例执行；测试用桩 NForm
// 不提供 validate（await undefined 直接通过），因此这里测组件自身的
// 提交守卫：proxy 模式缺代理地址 → 警告且不 emit；其余情况 emit submit。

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

function mountModal(props: { initialMode?: 'proxy' | 'direct'; initialProxyUrl?: string } = {}) {
  return mount(GuestLoginModal, {
    props: {
      show: true,
      loggingIn: false,
      initialMode: props.initialMode ?? 'proxy',
      initialProxyUrl: props.initialProxyUrl ?? 'https://yeahnot.smh01.net.eu.org/api'
    },
    global: { stubs: naiveStubs }
  })
}

async function clickSubmit(wrapper: ReturnType<typeof mountModal>) {
  const btn = wrapper.findAll('button').find((b) => b.text().includes('一键登录并激活'))
  if (!btn) throw new Error('submit button not found')
  await btn.trigger('click')
  await flushPromises()
}

describe('GuestLoginModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('proxy 模式 + 默认代理地址提交 emit submit，proxyUrl 去掉首尾空格', async () => {
    const wrapper = mountModal({ initialProxyUrl: '  https://proxy.example/api  ' })
    await clickSubmit(wrapper)
    expect(wrapper.emitted('submit')).toEqual([
      [{ mode: 'proxy', proxyUrl: 'https://proxy.example/api' }]
    ])
  })

  it('proxy 模式缺代理地址时警告且不 emit submit', async () => {
    const wrapper = mountModal({ initialProxyUrl: '' })
    await clickSubmit(wrapper)
    expect(messageStub.warning).toHaveBeenCalledWith('请填写 API 代理地址')
    expect(wrapper.emitted('submit')).toBeUndefined()
  })

  it('proxy 模式代理地址全是空格时同样拦截', async () => {
    const wrapper = mountModal({ initialProxyUrl: '   ' })
    await clickSubmit(wrapper)
    expect(wrapper.emitted('submit')).toBeUndefined()
    expect(messageStub.warning).toHaveBeenCalled()
  })

  it('direct 模式无代理地址也能提交（proxyUrl 为空串）', async () => {
    const wrapper = mountModal({ initialMode: 'direct', initialProxyUrl: '' })
    await clickSubmit(wrapper)
    expect(wrapper.emitted('submit')).toEqual([[{ mode: 'direct', proxyUrl: '' }]])
  })

  it('输入框改代理地址后提交用新值', async () => {
    const wrapper = mountModal()
    await wrapper.find('.n-input-stub').setValue('https://new-proxy.example/api')
    await clickSubmit(wrapper)
    expect(wrapper.emitted('submit')).toEqual([
      [{ mode: 'proxy', proxyUrl: 'https://new-proxy.example/api' }]
    ])
  })

  it('取消按钮 emit update:show false', async () => {
    const wrapper = mountModal()
    const btn = wrapper.findAll('button').find((b) => b.text().includes('取消'))
    await btn!.trigger('click')
    expect(wrapper.emitted('update:show')).toEqual([[false]])
  })

  it('重新打开时用最新 props 同步表单（父组件打开前会读服务端配置覆盖）', async () => {
    const wrapper = mountModal({ initialProxyUrl: 'https://old.example/api' })
    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true, initialProxyUrl: 'https://fresh.example/api' })
    await flushPromises()
    expect((wrapper.find('.n-input-stub').element as HTMLInputElement).value).toBe(
      'https://fresh.example/api'
    )
  })

  it('show 为 false 时不渲染表单内容', () => {
    const wrapper = mount(GuestLoginModal, {
      props: { show: false, loggingIn: false, initialMode: 'proxy', initialProxyUrl: '' },
      global: { stubs: naiveStubs }
    })
    expect(wrapper.find('.n-input-stub').exists()).toBe(false)
  })
})
