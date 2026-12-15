<template>
  <!-- stream 引用状态：nginx.conf 未引用 stream.d 时，443 SNI 分流配置
       生成了也不会被加载。放在反代页签两卡上方，先于开启反代暴露。 -->
  <n-card
    :title="isHttp ? '443 前置（http 模式）' : '443 SNI 分流（nginx stream 引用）'"
    size="small"
  >
    <!-- http 模式：nginx http 443 终结 TLS 按 location 分流，stream
         include 不参与 443，不检测也不引导去修 stream 引用。 -->
    <div v-if="isHttp" class="space-y-3 text-xs">
      <n-alert type="success" size="small">
        <div class="font-medium">http 模式：nginx 在 443 终结 TLS，按 location 分流到回环 xray</div>
        <div class="mt-0.5">
          xhttp/grpc 走 grpc_pass（上游 h2c）、ws 走 proxy_pass + Upgrade；stream SNI
          分流不参与 443，无需引用 stream.d，也不用处理 stream include。证书续期后
          reload nginx 即可。
        </div>
      </n-alert>
    </div>
    <template v-else>
    <div class="space-y-3 text-xs">
      <n-alert :type="alertType" size="small">
        <div class="font-medium">{{ headline }}</div>
        <div v-if="detailText" class="mt-0.5">{{ detailText }}</div>
        <ul v-if="status?.conflicts?.length" class="mt-1 list-disc pl-4 space-y-0.5">
          <li v-for="(c, i) in status.conflicts" :key="i" class="mono">{{ c }}</li>
        </ul>
      </n-alert>

      <div v-if="status" class="flex flex-wrap gap-x-4 gap-y-1 text-secondary">
        <span v-if="status.main_config">
          主配置：<span class="mono">{{ status.main_config }}</span>
        </span>
        <span v-if="status.stream_dir">
          stream 目录：<span class="mono">{{ status.stream_dir }}</span>
        </span>
        <span v-if="status.status === 'ready'">
          引用方式：{{ status.managed ? '面板托管' : '手动引用' }}
        </span>
      </div>

      <ul v-if="status?.warnings?.length" class="list-disc pl-4 space-y-0.5 text-secondary">
        <li v-for="(w, i) in status.warnings" :key="i">警告：{{ w }}</li>
      </ul>

      <div class="flex gap-2 flex-wrap">
        <n-button
          v-if="status?.status === 'missing' || status?.status === 'conflict'"
          size="small"
          type="warning"
          secondary
          :disabled="!connected"
          :loading="previewLoading"
          @click="openPreview"
        >
          预览并修复 nginx.conf
        </n-button>
        <n-button
          size="small"
          quaternary
          :disabled="!connected"
          :loading="loading"
          @click="refresh"
        >
          刷新状态
        </n-button>
      </div>
    </div>

    <n-modal
      v-model:show="showPreview"
      preset="card"
      title="预览修复 nginx.conf（stream 引用）"
      class="w-[min(720px,92vw)]"
    >
      <div v-if="preview" class="space-y-3 text-xs min-w-0 break-words">
        <div v-if="preview.message" class="text-secondary">{{ preview.message }}</div>
        <div class="flex flex-wrap gap-x-4 gap-y-1 text-secondary">
          <span v-if="preview.main_config">
            主配置：<span class="mono">{{ preview.main_config }}</span>
          </span>
          <span>
            插入位置：<span class="mono">{{ insertPositionText }}</span>
          </span>
        </div>

        <n-alert v-if="preview.conflicts?.length" type="error" size="small">
          <div class="font-medium">存在冲突，已禁用自动修复，请按下列冲突手动处理 nginx.conf：</div>
          <ul class="mt-1 list-disc pl-4 space-y-0.5">
            <li v-for="(c, i) in preview.conflicts" :key="i" class="mono break-all">{{ c }}</li>
          </ul>
        </n-alert>

        <ul v-if="preview.warnings?.length" class="list-disc pl-4 space-y-0.5 text-secondary">
          <li v-for="(w, i) in preview.warnings" :key="i">警告：{{ w }}</li>
        </ul>

        <div>
          <div class="mb-1 text-secondary">{{ preview.diff ? '将应用的 diff：' : '将插入的片段：' }}</div>
          <pre
            class="p-3 rounded surface-code border border-subtle mono text-xs overflow-auto max-h-[320px] whitespace-pre"
          >{{ preview.diff || preview.snippet || '（无 diff）' }}</pre>
        </div>

        <n-alert type="info" size="small">
          确认后先把 nginx.conf 备份为 <span class="mono">nginx.conf.bak.&lt;时间戳&gt;</span>，再写入
          stream 引用并执行 <span class="mono">nginx -t</span> 校验；校验失败自动回滚到备份、不重载，
          校验通过后重载 nginx 使 443 SNI 分流生效。
        </n-alert>
      </div>

      <template #footer>
        <div class="flex flex-wrap justify-end gap-2">
          <n-button size="small" @click="showPreview = false">取消</n-button>
          <n-button
            size="small"
            type="primary"
            :disabled="!canApply"
            :loading="applying"
            @click="applyFix"
          >
            确认修复
          </n-button>
        </div>
      </template>
    </n-modal>
    </template>
  </n-card>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useFeedback } from '@/utils/feedback'
import { desktopApi, formatError } from '@/api/client'
import type { StreamIncludePreview, StreamIncludeStatus } from '@/api/types'

const props = withDefaults(
  defineProps<{
    // 所在页签是否激活：切到反代页签时拉一次状态
    active?: boolean
    connected?: boolean
    // 全局前置模式 front_mode；http 时改显 http 443 状态，未知按 stream
    frontMode?: string
  }>(),
  { active: false, connected: false, frontMode: 'stream' }
)

const message = useFeedback()

const isHttp = computed(() => props.frontMode === 'http')

const status = ref<StreamIncludeStatus | null>(null)
const loading = ref(false)
const loadError = ref('')

const showPreview = ref(false)
const preview = ref<StreamIncludePreview | null>(null)
const previewLoading = ref(false)
const applying = ref(false)

const alertType = computed<'success' | 'warning' | 'error' | 'default'>(() => {
  switch (status.value?.status) {
    case 'ready':
      return 'success'
    case 'missing':
      return 'warning'
    case 'conflict':
      return 'error'
    default:
      return 'default'
  }
})

const headline = computed(() => {
  if (!props.connected) return '未连接，无法检测 stream 引用状态'
  if (loading.value && !status.value) return '正在检测 stream 引用状态…'
  switch (status.value?.status) {
    case 'ready':
      return 'stream 引用已就绪'
    case 'missing':
      return 'nginx.conf 未引用 stream.d，443 SNI 分流未加载'
    case 'conflict':
      return 'nginx.conf stream 引用存在冲突，无法自动修复'
    default:
      return 'stream 引用状态未知'
  }
})

const detailText = computed(() => {
  if (loadError.value) return loadError.value
  // ready/missing 的标题已说明结论，后端 message 作为补充细节展示；
  // unknown 时 message 就是原因，必须显示。与标题相同则不重复。
  const msg = status.value?.message || ''
  return msg === headline.value ? '' : msg
})

const insertPositionText = computed(() => {
  const pos = preview.value?.insert_position
  if (pos === undefined || pos === null || pos === '') return '（后端未给出）'
  return String(pos)
})

// 只有 missing 且无冲突才允许一键修复；conflict/ready/unknown 一律禁用
const canApply = computed(
  () => preview.value?.status === 'missing' && !(preview.value?.conflicts?.length)
)

async function refresh() {
  if (!props.connected) return
  loading.value = true
  try {
    status.value = await desktopApi.getStreamIncludeStatus()
    loadError.value = ''
  } catch (err) {
    status.value = null
    loadError.value = formatError(err)
  } finally {
    loading.value = false
  }
}

async function openPreview() {
  previewLoading.value = true
  try {
    preview.value = await desktopApi.previewStreamIncludeFix()
    showPreview.value = true
  } catch (err) {
    message.error('获取修复预览失败: ' + formatError(err))
  } finally {
    previewLoading.value = false
  }
}

async function applyFix() {
  if (!canApply.value) return
  applying.value = true
  try {
    const res = await desktopApi.applyStreamIncludeFix()
    res.warnings?.forEach((w) => message.warning(w))
    const summary = `备份：${res.backup_path || '（未返回）'} · nginx ${res.reloaded ? '已重载' : '未重载'}`
    if (res.applied) {
      message.success(`stream 引用已修复 · ${summary}${res.message ? ' · ' + res.message : ''}`)
    } else {
      message.warning(`${res.message || '未做修改'} · ${summary}`)
    }
    showPreview.value = false
    await refresh()
  } catch (err) {
    // 失败透传后端原因，弹窗保留以便对照 diff 手动处理
    message.error('修复 stream 引用失败: ' + formatError(err))
  } finally {
    applying.value = false
  }
}

watch(
  () => [props.active, props.connected] as const,
  ([active, connected]) => {
    // http 模式不拉 stream 状态，避免拿 stream 引用问题误导
    if (active && connected && !isHttp.value) refresh()
  },
  { immediate: true }
)

watch(
  () => props.frontMode,
  (mode) => {
    if (mode !== 'http' && props.active && props.connected) refresh()
  }
)

defineExpose({ refresh })
</script>
