import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { flushPromises, naiveStubs } from '@/test-utils'
import SessionImportModal from './SessionImportModal.vue'

// SessionImportModal 现在是三字段表单（不再解析 JSON）：
// 填满三个字段 → emit submit；任一留空 → 不 emit。
// 注意：测试桩的 NForm.validate 是空实现，空字段靠组件 submit 里的守卫拦住。

type ModalWrapper = ReturnType<typeof mountModal>

function mountModal() {
  return mount(SessionImportModal, {
    props: { show: true, importing: false },
    global: { stubs: naiveStubs }
  })
}

async function fillForm(
  wrapper: ModalWrapper,
  access = 'acc-123',
  refresh = 'ref-456',
  uid = 'user-1'
) {
  const inputs = wrapper.findAll('.n-input-stub')
  expect(inputs).toHaveLength(3)
  await inputs[0].setValue(access)
  await inputs[1].setValue(refresh)
  await inputs[2].setValue(uid)
}

async function clickSubmit(wrapper: ModalWrapper) {
  const btn = wrapper.findAll('button').find((b) => b.text().includes('导入并激活'))
  if (!btn) throw new Error('submit button not found')
  await btn.trigger('click')
  await flushPromises()
}

describe('SessionImportModal', () => {
  it('填满三个字段提交后 emit submit，payload 形状不变（user_id 为空串）', async () => {
    const wrapper = mountModal()
    await fillForm(wrapper)
    await clickSubmit(wrapper)
    expect(wrapper.emitted('submit')).toHaveLength(1)
    expect(wrapper.emitted('submit')![0]).toEqual([
      { access_token: 'acc-123', refresh_token: 'ref-456', uid: 'user-1', user_id: '' }
    ])
  })

  it('字段首尾空格提交时自动去掉', async () => {
    const wrapper = mountModal()
    await fillForm(wrapper, '  acc-123  ', ' ref-456 ', '  user-1 ')
    await clickSubmit(wrapper)
    expect(wrapper.emitted('submit')![0]).toEqual([
      { access_token: 'acc-123', refresh_token: 'ref-456', uid: 'user-1', user_id: '' }
    ])
  })

  it('Access Token 为空不 emit submit', async () => {
    const wrapper = mountModal()
    await fillForm(wrapper, '', 'ref-456', 'user-1')
    await clickSubmit(wrapper)
    expect(wrapper.emitted('submit')).toBeUndefined()
  })

  it('Refresh Token 为空不 emit submit（续期必需）', async () => {
    const wrapper = mountModal()
    await fillForm(wrapper, 'acc-123', '', 'user-1')
    await clickSubmit(wrapper)
    expect(wrapper.emitted('submit')).toBeUndefined()
  })

  it('UID 为空不 emit submit', async () => {
    const wrapper = mountModal()
    await fillForm(wrapper, 'acc-123', 'ref-456', '')
    await clickSubmit(wrapper)
    expect(wrapper.emitted('submit')).toBeUndefined()
  })

  it('只填空格视为空，不 emit submit', async () => {
    const wrapper = mountModal()
    await fillForm(wrapper, '   ', 'ref-456', 'user-1')
    await clickSubmit(wrapper)
    expect(wrapper.emitted('submit')).toBeUndefined()
  })

  it('三个字段都空不 emit submit', async () => {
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

  it('clear() 清空三个字段（父组件导入成功后调用）', async () => {
    const wrapper = mountModal()
    await fillForm(wrapper)
    expect(
      (wrapper.findAll('.n-input-stub')[0].element as HTMLInputElement).value
    ).toBe('acc-123')
    ;(wrapper.vm as unknown as { clear: () => void }).clear()
    await flushPromises()
    for (const input of wrapper.findAll('.n-input-stub')) {
      expect((input.element as HTMLInputElement).value).toBe('')
    }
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
    await fillForm(wrapper)
    await clickSubmit(wrapper)
    expect(wrapper.emitted('submit')).toHaveLength(1)
  })
})
