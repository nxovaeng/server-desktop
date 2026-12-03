import { defineComponent, h, type Component } from 'vue'

// naive-ui 组件桩（P2-14 测试用）：只渲染 slot / 透传 v-model，不依赖
// naive-ui 真实的 DOM 行为（teleport、transition、表单校验实例等）。
// 注意：桩组件用 render 函数而不用 template 字符串，因为 vitest 下
// vue 是 runtime-only 构建，行内 template 无法编译。

function slotStub(name: string): Component {
  return defineComponent({
    name,
    setup(_, { slots }) {
      return () => h('div', { class: `${name.toLowerCase()}-stub` }, slots.default?.())
    }
  })
}

export const StubNModal = defineComponent({
  name: 'NModal',
  props: { show: { type: Boolean, default: false } },
  emits: ['update:show'],
  setup(props, { slots }) {
    return () =>
      props.show
        ? h('div', { class: 'n-modal-stub' }, [slots.default?.(), slots.footer?.()])
        : null
  }
})

export const StubNButton = defineComponent({
  name: 'NButton',
  emits: ['click'],
  setup(_, { slots, emit }) {
    return () =>
      h('button', { class: 'n-button-stub', onClick: (e: Event) => emit('click', e) }, slots.default?.())
  }
})

export const StubNInput = defineComponent({
  name: 'NInput',
  props: { value: { type: String, default: '' } },
  emits: ['update:value'],
  setup(props, { emit }) {
    return () =>
      h('input', {
        class: 'n-input-stub',
        value: props.value,
        onInput: (e: Event) => emit('update:value', (e.target as HTMLInputElement).value)
      })
  }
})

export const StubNForm = defineComponent({
  name: 'NForm',
  // 表单实例方法桩：组件 submit 时调 validate()、重开时调 restoreValidation()；
  // 桩不跑 Naive UI 真实 :rules（规则在组件内部、无法从外部调用），只保证
  // 流程能走到组件自身的提交守卫（如空代理地址拦截、Session 解析）。
  setup(_, { slots, expose }) {
    expose({
      validate: async () => {},
      restoreValidation: () => {}
    })
    return () => h('div', { class: 'nform-stub' }, slots.default?.())
  }
})

export const StubNCard = defineComponent({
  name: 'NCard',
  setup(_, { slots }) {
    // 卡片的操作区在 #action 插槽里（连接/部署/编辑/删除按钮），只渲染
    // default 会丢掉它；其余插槽仍不渲染。
    return () => h('div', { class: 'ncard-stub' }, [slots.default?.(), slots.action?.()])
  }
})

export const naiveStubs: Record<string, Component> = {
  NModal: StubNModal,
  NButton: StubNButton,
  NInput: StubNInput,
  NForm: StubNForm,
  NFormItem: slotStub('NFormItem'),
  NAlert: slotStub('NAlert'),
  NRadioGroup: slotStub('NRadioGroup'),
  NRadio: slotStub('NRadio'),
  NRadioButton: slotStub('NRadioButton'),
  NGrid: slotStub('NGrid'),
  NGridItem: slotStub('NGridItem'),
  NEmpty: slotStub('NEmpty'),
  NSpace: slotStub('NSpace'),
  NSelect: slotStub('NSelect'),
  NCard: StubNCard,
  NTag: slotStub('NTag'),
  NSwitch: slotStub('NSwitch'),
  NPopconfirm: slotStub('NPopconfirm'),
  NInputNumber: slotStub('NInputNumber')
}

/** 等待全部 pending 的 promise 回调跑完（组件内 async 流程收敛用）。 */
export async function flushPromises(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

/** 在挂载的 wrapper 上按按钮文案点一次按钮。 */
export async function clickButtonByText(
  wrapper: { findAll: (sel: string) => Array<{ text: () => string; trigger: (e: string) => Promise<void> }> },
  text: string
): Promise<void> {
  const btn = wrapper
    .findAll('button')
    .find((b) => b.text().includes(text))
  if (!btn) throw new Error(`button not found: ${text}`)
  await btn.trigger('click')
}
