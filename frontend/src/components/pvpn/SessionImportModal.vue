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
          <div>• 依次填写 <code class="mono font-semibold">Access Token</code>、<code class="mono font-semibold">Refresh Token</code> 与 <code class="mono font-semibold">UID</code>，三项均为必填。</div>
          <div>• <strong>无需提供证书</strong>：服务端会自动使用凭据向 Proton 签发 24 小时 WireGuard 证书，并在到期前使用 <code class="mono font-semibold">Refresh Token</code> 自动静默续期。</div>
        </div>
      </n-alert>

      <n-form-item label="Access Token（访问令牌）" path="accessToken">
        <n-input
          v-model:value="form.accessToken"
          type="password"
          show-password-on="click"
          placeholder="粘贴 Access Token"
          class="font-mono text-xs"
        />
      </n-form-item>

      <n-form-item label="Refresh Token（刷新令牌）" path="refreshToken">
        <n-input
          v-model:value="form.refreshToken"
          type="password"
          show-password-on="click"
          placeholder="粘贴 Refresh Token，用于静默自动刷新续期"
          class="font-mono text-xs"
        />
      </n-form-item>

      <n-form-item label="UID" path="uid">
        <n-input
          v-model:value="form.uid"
          placeholder="粘贴 UID"
          class="font-mono text-xs"
        />
      </n-form-item>

      <div class="flex items-center justify-between text-muted text-[11px] pt-1">
        <span>提示：三项均从 Proton 会话里复制，粘贴时多余空格会自动去掉</span>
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
import { type FormInst, type FormItemRule, type FormRules } from 'naive-ui'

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
const form = reactive({ accessToken: '', refreshToken: '', uid: '' })

function requiredRule(message: string): FormItemRule {
  return {
    validator: (_rule, value) => {
      return String(value || '').trim() ? true : new Error(message)
    },
    trigger: ['blur', 'input']
  }
}

const rules: FormRules = {
  accessToken: requiredRule('请输入 Access Token'),
  refreshToken: requiredRule('请输入 Refresh Token（用于自动刷新续期）'),
  uid: requiredRule('请输入 UID')
}

async function submit() {
  try {
    await formRef.value?.validate()
  } catch {
    return
  }
  // 再守一道：测试桩的 validate 是空实现，空字段靠这里拦住；生产环境
  // rules 已先拦过，走到这里三项都是去空格后非空。
  const accessToken = form.accessToken.trim()
  const refreshToken = form.refreshToken.trim()
  const uid = form.uid.trim()
  if (!accessToken || !refreshToken || !uid) return
  emit('submit', { access_token: accessToken, refresh_token: refreshToken, uid, user_id: '' })
}

// 导入成功后由父组件调用，清空已导入的凭据
function clear() {
  form.accessToken = ''
  form.refreshToken = ''
  form.uid = ''
  nextTick(() => formRef.value?.restoreValidation())
}

defineExpose({ clear })
</script>
