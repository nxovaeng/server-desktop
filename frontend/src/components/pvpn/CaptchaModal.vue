<template>
  <n-modal
    :show="show"
    preset="card"
    title="Proton 人机验证 (CAPTCHA)"
    size="small"
    style="max-width: 520px"
    @update:show="(v: boolean) => $emit('update:show', v)"
  >
    <div class="space-y-4">
      <n-alert type="warning" size="small">
        由于远程服务器使用的是数据中心/VPS 机房 IP，Proton 触发了官方防滥用人机验证 (Code 9001)。
      </n-alert>

      <div class="space-y-3 text-xs leading-relaxed">
        <div class="font-medium text-strong">处理方式一（在浏览器中打开验证链接并继续）：</div>
        <div class="text-muted">
          1. 请复制并在浏览器（如 Chrome / Edge / Firefox）中打开下方 Proton 官方人机验证页面完成拼图：
        </div>
        <div class="space-y-2">
          <n-input
            :value="captchaWebUrl"
            readonly
            type="textarea"
            :rows="2"
            placeholder="https://verify.proton.me/?..."
            class="font-mono text-xs w-full"
          />
          <div class="flex items-center gap-2">
            <n-button size="small" type="primary" @click="handleCopyCaptchaUrl">
              复制验证链接
            </n-button>
            <n-button size="small" secondary @click="openCaptchaUrl">
              在浏览器中打开 ↗
            </n-button>
          </div>
        </div>
        <div class="text-muted pt-2">
          2. 在浏览器中完成拼图/人机验证后，回到此处点击下方按钮完成登录：
        </div>
        <div>
          <n-button type="success" size="small" :loading="loggingIn" @click="$emit('continue')">
            我已完成验证，继续登录
          </n-button>
        </div>

        <div class="pt-3 border-t border-subtle font-medium text-strong">处理方式二（直接导入已有凭据）：</div>
        <div class="text-muted">
          如果您在其他设备上已有现成的 Proton session.json 或账户凭据，也可以直接导入：
        </div>
        <div>
          <n-button size="small" secondary @click="$emit('open-import')">
            打开 Session 导入窗口
          </n-button>
        </div>
      </div>

      <div class="flex justify-end pt-2">
        <n-button size="small" @click="$emit('update:show', false)">关闭</n-button>
      </div>
    </div>
  </n-modal>
</template>

<script setup lang="ts">
import { useFeedback } from '@/utils/feedback'
import { copyToClipboard, desktopApi, formatError } from '@/api/client'

const props = defineProps<{
  show: boolean
  captchaWebUrl: string
  loggingIn: boolean
}>()

defineEmits<{
  (e: 'update:show', value: boolean): void
  (e: 'continue'): void
  (e: 'open-import'): void
}>()

const message = useFeedback()

async function openCaptchaUrl() {
  if (!props.captchaWebUrl) return
  try {
    await desktopApi.openBrowserURL(props.captchaWebUrl)
  } catch {
    window.open(props.captchaWebUrl, '_blank')
  }
}

async function handleCopyCaptchaUrl() {
  if (!props.captchaWebUrl) return
  try {
    await copyToClipboard(props.captchaWebUrl)
    message.success('已复制验证链接，请在浏览器中打开完成拼图验证')
  } catch (err) {
    message.error('复制失败: ' + formatError(err))
  }
}
</script>
