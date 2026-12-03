<template>
  <n-modal
    :show="show"
    preset="card"
    title="导入 Proton 会话凭据"
    size="small"
    style="max-width: 580px"
    @update:show="(v: boolean) => $emit('update:show', v)"
  >
    <n-form ref="formRef" :model="form" :rules="rules" class="space-y-4 text-xs">
      <n-alert type="info" :show-icon="false">
        <div class="space-y-1">
          <div class="font-medium text-strong">凭据导入与自动续期说明：</div>
          <div>• 必须包含 <code class="mono font-semibold">access_token</code> 与 <code class="mono font-semibold">refresh_token</code>。</div>
          <div>• <strong>会话中无需包含证书</strong>：服务端会自动使用凭据向 Proton 签发 24 小时 WireGuard 证书，并在到期前使用 <code class="mono font-semibold">refresh_token</code> 自动静默续期。</div>
        </div>
      </n-alert>

      <n-form-item label="Session JSON 凭据内容" path="sessionJson" :show-feedback="false">
        <n-input
          v-model:value="form.sessionJson"
          type="textarea"
          :rows="7"
          placeholder='{
  "access_token": "...",
  "refresh_token": "...",
  "uid": "..."
}'
          class="font-mono text-xs"
        />
      </n-form-item>

      <div class="flex items-center justify-between text-muted text-[11px] pt-1">
        <span>提示：支持兼容标准 JSON（大小写驼峰或下划线命名均可）</span>
        <n-button text size="tiny" type="primary" @click="$emit('open-helper')">
          打开 ProtonVPN-Next Web 获取 Token ↗
        </n-button>
      </div>

      <div class="flex justify-end gap-2 pt-2 border-t border-subtle">
        <n-button size="small" @click="$emit('update:show', false)">取消</n-button>
        <n-button size="small" type="primary" :loading="importing" @click="submit">
          导入并激活
        </n-button>
      </div>
    </n-form>
  </n-modal>
</template>

<script setup lang="ts">
import { nextTick, reactive, ref } from 'vue'
import { type FormInst, type FormRules } from 'naive-ui'

defineProps<{
  show: boolean
  importing: boolean
}>()

const emit = defineEmits<{
  (e: 'update:show', value: boolean): void
  (e: 'submit', payload: { access_token: string; refresh_token: string; uid: string; user_id: string }): void
  (e: 'open-helper'): void
}>()

const formRef = ref<FormInst | null>(null)
const form = reactive({ sessionJson: '' })

// 解析 Session JSON（兼容驼峰和下划线命名），返回解析结果或错误信息
function parseSession(raw: string): { ok: true; data: Record<string, any> } | { ok: false; error: string } {
  let parsed: any
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { ok: false, error: 'Session 格式必须为合法 JSON' }
  }
  if (!parsed || typeof parsed !== 'object') return { ok: false, error: 'Session 须为 JSON 对象' }
  const accessToken = String(parsed.access_token || parsed.AccessToken || '').trim()
  const refreshToken = String(parsed.refresh_token || parsed.RefreshToken || '').trim()
  if (!accessToken) return { ok: false, error: 'JSON 中必须包含 access_token 字段' }
  if (!refreshToken) return { ok: false, error: 'JSON 中必须包含 refresh_token 字段（用于自动刷新续期）' }
  return { ok: true, data: parsed }
}

const rules: FormRules = {
  sessionJson: {
    validator: (_rule, value) => {
      const raw = String(value || '').trim()
      if (!raw) return new Error('请输入或粘贴 Session JSON 凭据')
      const res = parseSession(raw)
      return res.ok || new Error(res.error)
    },
    trigger: ['blur', 'input']
  }
}

async function submit() {
  try {
    await formRef.value?.validate()
  } catch {
    return
  }
  const res = parseSession(form.sessionJson.trim())
  if (!res.ok) return
  const parsed = res.data
  const accessToken = String(parsed.access_token || parsed.AccessToken || '').trim()
  const refreshToken = String(parsed.refresh_token || parsed.RefreshToken || '').trim()
  const uid = String(parsed.uid || parsed.UID || accessToken).trim()
  const userId = String(parsed.user_id || parsed.UserID || '').trim()
  emit('submit', { access_token: accessToken, refresh_token: refreshToken, uid, user_id: userId })
}

// 导入成功后由父组件调用，清空已导入的凭据
function clear() {
  form.sessionJson = ''
  nextTick(() => formRef.value?.restoreValidation())
}

defineExpose({ clear })
</script>
