<template>
  <!-- 全局前置模式：stream 与 http 同机不能共存 443，切换走后端事务
       （预检 → 文件集替换 → 重启 nginx/xray，失败回滚）。点切换先拉
       precheck 预览，errors 存在禁用确认。 -->
  <n-card title="443 前置模式（front_mode）" size="small">
    <div class="space-y-3 text-xs">
      <div class="flex items-center gap-2 flex-wrap">
        <n-tag size="small" :type="status ? 'info' : 'default'">
          当前模式：{{ status ? status.front_mode : '未知' }}
        </n-tag>
        <n-tag v-if="status" size="small" :type="status.dirty ? 'warning' : 'success'">
          {{ status.dirty ? `已应用：${status.applied_front_mode}（与配置不一致，dirty）` : `已应用：${status.applied_front_mode}` }}
        </n-tag>
        <n-button
          size="tiny"
          quaternary
          :disabled="!connected"
          :loading="loading"
          @click="refresh"
        >
          刷新状态
        </n-button>
      </div>

      <n-alert v-if="loadError" type="warning" size="small">
        获取前置模式失败：{{ loadError }}（后端版本过旧时无此接口，按 stream 理解）
      </n-alert>
      <n-alert v-else-if="status?.dirty" type="warning" size="small">
        配置模式 {{ status.front_mode }} 与已应用模式 {{ status.applied_front_mode }} 不一致：
        可点「重新应用 {{ status.front_mode }}」跑事务对齐，或切换回 {{ status.applied_front_mode }}。
      </n-alert>

      <n-alert v-if="xrayUserFixable" :type="xrayUserAlertType" size="small">
        <div class="space-y-1.5">
          <div>{{ status?.xray_service_user?.message }}</div>
          <ul v-if="status?.xray_service_user?.unreadable_keys?.length" class="list-disc pl-4 mono break-all">
            <li v-for="(k, i) in status.xray_service_user.unreadable_keys" :key="i">{{ k }}</li>
          </ul>
          <n-button
            size="small"
            type="warning"
            secondary
            :disabled="!connected"
            :loading="fixingRoot"
            @click="showRootFix = true"
          >
            一键改 xray 为 root 运行
          </n-button>
        </div>
      </n-alert>
      <div v-if="rootFixResult" class="p-2.5 rounded surface-code border border-subtle text-secondary">
        {{ rootFixResult }}
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div
          v-for="m in MODES"
          :key="m.key"
          class="border border-subtle rounded p-3 space-y-2"
          :class="status?.front_mode === m.key ? 'surface-code' : ''"
        >
          <div class="flex items-center gap-2 flex-wrap">
            <span class="font-medium text-strong">{{ m.title }}</span>
            <n-tag v-if="status?.front_mode === m.key" size="tiny" type="info">当前配置</n-tag>
            <n-tag v-if="status && status.applied_front_mode === m.key" size="tiny" type="success">已应用</n-tag>
          </div>
          <div class="text-secondary leading-relaxed">{{ m.desc }}</div>
          <n-button
            size="small"
            :type="status?.front_mode === m.key ? 'warning' : 'primary'"
            secondary
            :disabled="!connected || !status || isSettled(m.key)"
            :loading="previewLoading === m.key"
            @click="openPreview(m.key)"
          >
            {{ buttonText(m.key) }}
          </n-button>
        </div>
      </div>

      <div v-if="switchResult" class="p-2.5 rounded surface-code border border-subtle text-secondary">
        {{ switchResult }}
      </div>
    </div>

    <n-modal
      v-model:show="showPreview"
      preset="card"
      :title="`迁移预览：切换到 ${preview?.target_mode || ''} 模式`"
      class="w-[min(720px,92vw)]"
    >
      <div v-if="preview" class="space-y-3 text-xs max-h-[70vh] overflow-auto pr-1 min-w-0 break-words">
        <div class="flex flex-wrap gap-x-4 gap-y-1 text-secondary">
          <span>当前配置：<span class="mono">{{ preview.current_mode }}</span></span>
          <span>已应用：<span class="mono">{{ preview.applied_mode }}</span></span>
          <span>目标：<span class="mono text-accent">{{ preview.target_mode }}</span></span>
          <n-tag size="tiny" :type="preview.ok ? 'success' : 'error'">
            {{ preview.already_in_mode ? '已在目标模式' : preview.ok ? '预检通过' : '预检未通过' }}
          </n-tag>
        </div>

        <div>
          <div class="font-medium text-strong mb-1">预检项</div>
          <ul class="space-y-1.5">
            <li v-for="c in preview.checks" :key="c.key" class="flex gap-2 min-w-0">
              <n-tag size="tiny" :type="checkTagType(c.status)" class="shrink-0">
                {{ checkLabel(c.status) }}
              </n-tag>
              <div>
                <div>{{ c.message }}</div>
                <ul v-if="c.details?.length" class="list-disc pl-4 text-secondary space-y-0.5">
                  <li v-for="(d, i) in c.details" :key="i" class="mono break-all">{{ d }}</li>
                </ul>
              </div>
            </li>
          </ul>
        </div>

        <n-alert v-if="preview.errors?.length" type="error" size="small">
          <div class="font-medium">存在错误，已禁用确认切换，请先处理：</div>
          <ul class="mt-1 list-disc pl-4 space-y-0.5">
            <li v-for="(e, i) in preview.errors" :key="i">{{ e }}</li>
          </ul>
        </n-alert>
        <n-alert v-if="preview.warnings?.length" type="warning" size="small">
          <div class="font-medium">警告（不阻止切换）：</div>
          <ul class="mt-1 list-disc pl-4 space-y-0.5">
            <li v-for="(w, i) in preview.warnings" :key="i">{{ w }}</li>
          </ul>
        </n-alert>

        <div v-if="preview.domains?.length">
          <div class="font-medium text-strong mb-1">域名与 location（目标模式形态）</div>
          <div class="space-y-2">
            <div
              v-for="d in preview.domains"
              :key="d.domain"
              class="border border-subtle rounded p-2 space-y-1"
            >
              <div class="flex flex-wrap gap-x-3 gap-y-0.5">
                <span class="mono font-medium">{{ d.domain }}</span>
                <span v-if="d.cert_domain" class="text-secondary">
                  证书：<span class="mono">{{ d.cert_domain }}</span>
                </span>
                <span v-if="d.cert_path" class="text-secondary mono break-all">{{ d.cert_path }}</span>
                <n-tag v-if="d.manual_locations" size="tiny" type="warning">含手动 location</n-tag>
              </div>
              <ul v-if="d.locations?.length" class="list-disc pl-4 text-secondary space-y-0.5">
                <li v-for="(loc, i) in d.locations" :key="i">
                  <span class="mono">{{ loc.prefix }}</span>
                  <span class="text-muted">（{{ loc.kind }}）</span>
                  <span v-if="loc.label"> {{ loc.label }}</span>
                </li>
              </ul>
              <div v-else class="text-muted">无 location</div>
            </div>
          </div>
        </div>

        <div>
          <div class="font-medium text-strong mb-1">受管文件变更</div>
          <div class="grid grid-cols-1 md:grid-cols-3 gap-2">
            <div v-for="g in fileGroups" :key="g.key" class="border border-subtle rounded p-2">
              <div class="text-secondary mb-1">{{ g.label }}（{{ g.files.length }}）</div>
              <ul v-if="g.files.length" class="space-y-0.5">
                <li v-for="(f, i) in g.files" :key="i" class="mono break-all">{{ f }}</li>
              </ul>
              <div v-else class="text-muted">无</div>
            </div>
          </div>
        </div>

        <n-alert type="info" size="small">
          确认后后端跑事务切换：预检 → 暂存 <span class="mono">nginx -t</span> → 原子替换受管文件集 →
          重启 nginx 与 xray；任一步失败回滚文件集、front_mode 与 xray 配置。
          切换期间 443 短暂中断，订阅链接不变。
        </n-alert>
      </div>

      <template #footer>
        <div class="flex flex-wrap justify-end gap-2">
          <n-button size="small" @click="showPreview = false">取消</n-button>
          <n-button
            size="small"
            type="primary"
            :disabled="!canSwitch"
            :loading="switching"
            @click="confirmSwitch"
          >
            确认切换
          </n-button>
        </div>
      </template>
    </n-modal>

    <n-modal
      v-model:show="showRootFix"
      preset="card"
      title="一键改 xray 为 root 运行"
      class="w-[min(560px,92vw)]"
    >
      <div class="space-y-2 text-xs leading-relaxed">
        <p>
          xray 当前服务用户为 <span class="mono">{{ status?.xray_service_user?.user }}</span>，
          stream 模式下 xray 自终结 TLS、需读证书私钥（通常 0600 root），非 root 启动会
          <span class="mono">permission denied</span>。面板按 xray 以 root 运行设计。
        </p>
        <p>确认后后端将：</p>
        <ul class="list-disc pl-4 space-y-0.5">
          <li>写 <span class="mono break-all">/etc/systemd/system/xray.service.d/override.conf</span>（<span class="mono">User=root</span> / <span class="mono">Group=root</span>，已有 override 合并保留其他段并备份）；</li>
          <li><span class="mono">systemctl daemon-reload</span> 后重启 xray 并验证 active；</li>
          <li>任一步失败回滚 override 并再次重启 xray。</li>
        </ul>
        <p class="text-secondary">重启期间节点短暂中断。不会改动证书文件权限。</p>
      </div>
      <template #footer>
        <div class="flex flex-wrap justify-end gap-2">
          <n-button size="small" @click="showRootFix = false">取消</n-button>
          <n-button
            size="small"
            type="primary"
            :disabled="!connected"
            :loading="fixingRoot"
            @click="confirmRootFix"
          >
            确认改 root 并重启 xray
          </n-button>
        </div>
      </template>
    </n-modal>
  </n-card>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useFeedback } from '@/utils/feedback'
import { desktopApi, formatError } from '@/api/client'
import type { FrontMode, FrontModePrecheckReport, FrontModeStatus } from '@/api/types'

const props = withDefaults(
  defineProps<{
    // 所在页签是否激活：切到反代页签时拉一次状态
    active?: boolean
    connected?: boolean
  }>(),
  { active: false, connected: false }
)

const emit = defineEmits<{
  // 状态拉取/切换后把当前配置模式同步给设置页（stream 卡按模式显隐）
  (e: 'mode', mode: string): void
  // 切换事务结束（无论成败）后通知设置页刷新设置
  (e: 'switched'): void
}>()

const MODES: Array<{ key: FrontMode; title: string; desc: string }> = [
  {
    key: 'stream',
    title: 'stream 模式（默认）',
    desc: 'nginx stream 按 SNI 直通 443，xray 自终结 TLS，独占 443：同机不能再有 http 443 站点，节点域名与订阅/API/面板域名靠 SNI 分流、不能同域名。'
  },
  {
    key: 'http',
    title: 'http 模式',
    desc: 'nginx http 共用 443 并终结 TLS，按 location 分流：xhttp/grpc 走 grpc_pass（上游 h2c）、ws 走 proxy_pass + Upgrade，xray 入站回环明文；可与站点同域名共存，证书续期只需 reload nginx。'
  }
]

const message = useFeedback()

const status = ref<FrontModeStatus | null>(null)
const loading = ref(false)
const loadError = ref('')

const showPreview = ref(false)
const preview = ref<FrontModePrecheckReport | null>(null)
const previewLoading = ref('')
const switching = ref(false)
const switchResult = ref('')
const showRootFix = ref(false)
const fixingRoot = ref(false)
const rootFixResult = ref('')

const xrayUserFixable = computed(() => !!status.value?.xray_service_user?.fixable)
const xrayUserAlertType = computed(() =>
  status.value?.front_mode === 'stream' &&
  (status.value?.xray_service_user?.unreadable_keys?.length ?? 0) > 0
    ? 'error'
    : 'warning'
)

// 已配置且已应用该模式：无需切换
function isSettled(mode: FrontMode): boolean {
  return !!status.value && status.value.front_mode === mode && status.value.applied_front_mode === mode
}

function buttonText(mode: FrontMode): string {
  if (isSettled(mode)) return `已在 ${mode} 模式`
  if (status.value?.front_mode === mode) return `重新应用 ${mode} 模式`
  return `切换到 ${mode} 模式`
}

function checkTagType(s: string): 'success' | 'warning' | 'error' | 'default' {
  switch (s) {
    case 'ok':
      return 'success'
    case 'warning':
      return 'warning'
    case 'error':
      return 'error'
    default:
      return 'default'
  }
}

function checkLabel(s: string): string {
  switch (s) {
    case 'ok':
      return '通过'
    case 'warning':
      return '警告'
    case 'error':
      return '错误'
    default:
      return s
  }
}

const fileGroups = computed(() => {
  const files = preview.value?.files
  return [
    { key: 'create', label: '新建', files: files?.create || [] },
    { key: 'update', label: '更新', files: files?.update || [] },
    { key: 'delete', label: '删除', files: files?.delete || [] }
  ]
})

// errors 存在（或预检未过/已在目标模式）禁用确认
const canSwitch = computed(
  () =>
    !!preview.value &&
    preview.value.ok &&
    !preview.value.already_in_mode &&
    !(preview.value.errors?.length)
)

async function refresh() {
  if (!props.connected) return
  loading.value = true
  try {
    status.value = await desktopApi.getFrontMode()
    loadError.value = ''
    emit('mode', status.value.front_mode)
  } catch (err) {
    status.value = null
    loadError.value = formatError(err)
  } finally {
    loading.value = false
  }
}

async function openPreview(target: FrontMode) {
  previewLoading.value = target
  try {
    preview.value = await desktopApi.precheckFrontMode(target)
    showPreview.value = true
  } catch (err) {
    message.error('获取迁移预览失败: ' + formatError(err))
  } finally {
    previewLoading.value = ''
  }
}

async function confirmSwitch() {
  if (!canSwitch.value || !preview.value) return
  const target = preview.value.target_mode as FrontMode
  switching.value = true
  try {
    const res = await desktopApi.switchFrontMode(target)
    res.warnings?.forEach((w) => message.warning(w))
    const parts = [
      res.message || (res.applied ? `已切换到 ${res.front_mode} 模式` : '未切换'),
      `当前模式：${res.front_mode}`,
      `nginx ${res.nginx_restarted ? '已重启' : '未重启'}`,
      `xray ${res.xray_restarted ? '已重启' : '未重启'}`
    ]
    if (res.rolled_back) parts.push('已回滚到切换前状态')
    if (res.warnings?.length) parts.push('警告：' + res.warnings.join('；'))
    switchResult.value = parts.join(' · ')
    if (res.applied) {
      message.success(switchResult.value)
    } else if (res.rolled_back) {
      message.error(switchResult.value)
    } else {
      message.warning(switchResult.value)
    }
    showPreview.value = false
    await refresh()
    emit('switched')
  } catch (err) {
    // 非法模式等 400 才走这里；域结果（预检未过/回滚）恒 200 在上方透传
    message.error('切换前置模式失败: ' + formatError(err))
  } finally {
    switching.value = false
  }
}

async function confirmRootFix() {
  fixingRoot.value = true
  try {
    const res = await desktopApi.applyXrayRootOverride()
    res.warnings?.forEach((w) => message.warning(w))
    rootFixResult.value = res.message
    if (res.applied || res.already_root) {
      message.success(res.message)
    } else if (res.rolled_back) {
      message.error(res.message)
    } else {
      message.warning(res.message)
    }
    showRootFix.value = false
    await refresh()
    emit('switched')
  } catch (err) {
    message.error('一键改 xray 为 root 失败: ' + formatError(err))
  } finally {
    fixingRoot.value = false
  }
}

watch(
  () => [props.active, props.connected] as const,
  ([active, connected]) => {
    if (active && connected) refresh()
  },
  { immediate: true }
)

defineExpose({ refresh })
</script>
