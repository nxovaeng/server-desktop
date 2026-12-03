import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { flushPromises, naiveStubs } from '@/test-utils'
import SessionImportModal from './SessionImportModal.vue'

// SessionImportModal 的 parseSession 不导出，测提交路径：
// 合法 JSON（下划线/驼峰命名）→ emit submit；非法/缺字段 → 不 emit。

const validSession = JSON.stringify({
  access_token: 'acc-123',
  refresh_token: 'ref-456',
  uid: 'user-1',
  user_id: 'u-1'
})

function mountModal() {
  return mount(SessionImportModal, {
    props: { show: true, importing: false },
    global: { stubs: naiveStubs }
  })
}

async function fillSession(wrapper: ReturnType<typeof mountModal>, json: string) {
  await wrapper.find('.n-input-stub').setValue(json)
}

async function clickSubmit(wrapper: ReturnType<typeof mountModal>) {
  const btn = wrapper.findAll('button').find((b) => b.text().includes('导入并激活'))
  if (!btn) throw new Error('submit button not found')
  await btn.trigger('click')
  await flushPromises()
}

describe('SessionImportModal', () => {
  it('合法下划线命名 JSON 提交后 emit submit，字段原样透传', async () => {
    const wrapper = mountModal()
    await fillSession(wrapper, validSession)
    await clickSubmit(wrapper)
    expect(wrapper.emitted('submit')).toHaveLength(1)
    expect(wrapper.emitted('submit')![0]).toEqual([
      { access_token: 'acc-123', refresh_token: 'ref-456', uid: 'user-1', user_id: 'u-1' }
    ])
  })

  it('驼峰命名（AccessToken/RefreshToken/UID/UserID）同样能解析', async () => {
    const wrapper = mountModal()
    await fillSession(
      wrapper,
      JSON.stringify({ AccessToken: 'A', RefreshToken: 'R', UID: 'U', UserID: 'UID-9' })
    )
    await clickSubmit(wrapper)
    expect(wrapper.emitted('submit')![0]).toEqual([
      { access_token: 'A', refresh_token: 'R', uid: 'U', user_id: 'UID-9' }
    ])
  })

  it('缺 uid 时用 access_token 兜底，缺 user_id 时为空串', async () => {
    const wrapper = mountModal()
    await fillSession(wrapper, JSON.stringify({ access_token: 'ACC', refresh_token: 'REF' }))
    await clickSubmit(wrapper)
    expect(wrapper.emitted('submit')![0]).toEqual([
      { access_token: 'ACC', refresh_token: 'REF', uid: 'ACC', user_id: '' }
    ])
  })

  it('非法 JSON 不 emit submit', async () => {
    const wrapper = mountModal()
    await fillSession(wrapper, '{not json')
    await clickSubmit(wrapper)
    expect(wrapper.emitted('submit')).toBeUndefined()
  })

  it('缺 access_token 不 emit submit', async () => {
    const wrapper = mountModal()
    await fillSession(wrapper, JSON.stringify({ refresh_token: 'REF' }))
    await clickSubmit(wrapper)
    expect(wrapper.emitted('submit')).toBeUndefined()
  })

  it('缺 refresh_token 不 emit submit（续期必需）', async () => {
    const wrapper = mountModal()
    await fillSession(wrapper, JSON.stringify({ access_token: 'ACC' }))
    await clickSubmit(wrapper)
    expect(wrapper.emitted('submit')).toBeUndefined()
  })

  it('非对象 JSON（如数组/字符串）不 emit submit', async () => {
    const wrapper = mountModal()
    await fillSession(wrapper, '["a", "b"]')
    await clickSubmit(wrapper)
    expect(wrapper.emitted('submit')).toBeUndefined()
  })

  it('空输入不 emit submit', async () => {
    const wrapper = mountModal()
    await clickSubmit(wrapper)
    expect(wrapper.emitted('submit')).toBeUndefined()
  })

  it('取消按钮 emit update:show false', async () => {
    const wrapper = mountModal()
    const btn = wrapper.findAll('button').find((b) => b.text().includes('取消'))
    await btn!.trigger('click')
    expect(wrapper.emitted('update:show')).toEqual([[false]])
  })

  it('打开 helper 按钮 emit open-helper', async () => {
    const wrapper = mountModal()
    const btn = wrapper.findAll('button').find((b) => b.text().includes('打开 ProtonVPN-Next Web'))
    await btn!.trigger('click')
    expect(wrapper.emitted('open-helper')).toHaveLength(1)
  })

  it('clear() 清空输入（父组件导入成功后调用）', async () => {
    const wrapper = mountModal()
    await fillSession(wrapper, validSession)
    expect((wrapper.find('.n-input-stub').element as HTMLInputElement).value).toBe(validSession)
    ;(wrapper.vm as unknown as { clear: () => void }).clear()
    await flushPromises()
    expect((wrapper.find('.n-input-stub').element as HTMLInputElement).value).toBe('')
  })

  it('show 为 false 时不渲染表单内容', () => {
    const wrapper = mount(SessionImportModal, {
      props: { show: false, importing: false },
      global: { stubs: naiveStubs }
    })
    expect(wrapper.find('.n-input-stub').exists()).toBe(false)
  })
})

describe('SessionImportModal (sanity)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('importing 时提交按钮仍可点但父组件以 loading 展示（不阻塞本组件）', async () => {
    const wrapper = mount(SessionImportModal, {
      props: { show: true, importing: true },
      global: { stubs: naiveStubs }
    })
    await fillSession(wrapper, validSession)
    await clickSubmit(wrapper)
    expect(wrapper.emitted('submit')).toHaveLength(1)
  })
})
