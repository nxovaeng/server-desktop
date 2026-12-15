<template>
  <n-modal
    :show="show"
    preset="card"
    title="Proton 匿名访客登录"
    size="small"
    style="max-width: 520px"
    @update:show="(v: boolean) => $emit('update:show', v)"
  >
    <n-form ref="formRef" :model="form" :rules="rules" class="space-y-4 text-xs">
      <n-alert type="info" :show-icon="false">
        <div class="leading-relaxed">
          由于 VPS 云机房 IP 会触发 Proton 防刷人机验证（Code 9001），推荐<strong>启用 API 边缘代理</strong>进行注册。边缘代理节点（如 Deno Deploy）出口 IP 为全球 CDN 边缘，可免验证码直接获取凭据并自动签发 24 小时 WireGuard 证书。
        </div>
      </n-alert>

      <n-form-item label="注册路由模式" path="mode" :show-feedback="false">
        <n-radio-group v-model:value="form.mode">
          <n-space>
            <n-radio value="proxy">通过 API 代理注册（推荐，免验证码）</n-radio>
            <n-radio value="direct">直连官方 API（若 VPS IP 干净）</n-radio>
          </n-space>
        </n-radio-group>
      </n-form-item>

      <n-form-item
        v-if="form.mode === 'proxy'"
        label="API 代理地址 (Deno / Cloudflare Proxy)"
        path="proxyUrl"
        :show-feedback="false"
      >
        <n-input
          v-model:value="form.proxyUrl"
          placeholder="https://yeahnot.smh01.net.eu.org/api"
          class="font-mono text-xs w-full"
        />
      </n-form-item>

      <div class="text-muted text-[11px] leading-relaxed">
        • 注册成功后，底层 WireGuard 流量直连 Proton 节点，无需过代理。<br />
        • 支持自建或使用社区 Deno Deploy 独立代理。
      </div>

      <div class="flex justify-end gap-2 pt-2 border-t border-subtle">
        <n-button size="small" @click="$emit('update:show', false)">取消</n-button>
        <n-button size="small" type="primary" :loading="loggingIn" @click="submit">
          一键登录并激活
        </n-button>
      </div>
    </n-form>
  </n-modal>
</template>

<script setup lang="ts">
import { nextTick, reactive, ref, watch } from 'vue'
import { NButton, type FormInst, type FormRules } from 'naive-ui'
import { useFeedback } from '@/utils/feedback'
import { isHttpUrl } from '@/utils/formValidators'

const props = defineProps<{
  show: boolean
  loggingIn: boolean
  initialMode: 'proxy' | 'direct'
  initialProxyUrl: string
}>()

const emit = defineEmits<{
  (e: 'update:show', value: boolean): void
  (e: 'submit', payload: { mode: 'proxy' | 'direct'; proxyUrl: string }): void
}>()

const message = useFeedback()
const formRef = ref<FormInst | null>(null)

const form = reactive({
  mode: props.initialMode,
  proxyUrl: props.initialProxyUrl
})

const rules: FormRules = {
  mode: [{ required: true, message: '请选择注册路由模式', trigger: ['blur', 'change'] }],
  proxyUrl: {
    validator: (_rule, value) => {
      if (form.mode !== 'proxy') return true
      const v = String(value || '').trim()
      if (!v) return new Error('请填写 API 代理地址')
      return isHttpUrl(v) || new Error('API 代理地址须为 http(s) URL，如 https://example.com/api')
    },
    trigger: ['blur', 'input']
  }
}

// 每次打开时用父组件传入的最新值同步表单（父组件打开前会读服务端配置覆盖默认值）
watch(
  () => props.show,
  (visible) => {
    if (!visible) return
    form.mode = props.initialMode
    form.proxyUrl = props.initialProxyUrl
    nextTick(() => formRef.value?.restoreValidation())
  }
)

async function submit() {
  try {
    await formRef.value?.validate()
  } catch {
    return
  }
  if (!form.proxyUrl.trim() && form.mode === 'proxy') {
    message.warning('请填写 API 代理地址')
    return
  }
  emit('submit', { mode: form.mode, proxyUrl: form.proxyUrl.trim() })
}
</script>
