<template>
  <div class="space-y-4">
    <n-tabs v-model:value="tab" type="line" size="small" @update:value="onTabChange">
      <n-tab-pane name="logs" tab="服务日志">
        <div class="flex items-center justify-end flex-wrap gap-2">
          <n-select
            v-model:value="service"
            size="small"
            class="w-40"
            :options="[
              { label: 'Xray Core (xray)', value: 'xray' },
              { label: '控制面 (panel)', value: 'panel' },
              { label: 'WireGuard (wg0)', value: 'wireguard' },
              { label: 'Nginx', value: 'nginx' }
            ]"
            @update:value="startStream"
          />
          <n-select
            v-model:value="lines"
            size="small"
            class="w-28"
            :options="[
              { label: '100 行', value: 100 },
              { label: '300 行', value: 300 },
              { label: '500 行', value: 500 },
              { label: '1000 行', value: 1000 }
            ]"
            @update:value="startStream"
          />
          <n-select
            v-model:value="levelFilter"
            size="small"
            class="w-28"
            :options="[
              { label: '全部级别', value: 'ALL' },
              { label: 'ERROR', value: 'ERROR' },
              { label: 'WARN', value: 'WARN' },
              { label: 'INFO', value: 'INFO' }
            ]"
          />
          <n-input
            v-model:value="keyword"
            size="small"
            clearable
            class="w-48"
            placeholder="关键字过滤..."
          />
          <div
            class="flex items-center gap-1.5 px-2 text-xs"
            :title="streamError || undefined"
          >
            <span
              :class="
                streamState === 'live'
                  ? 'text-green-500'
                  : streamState === 'polling'
                    ? 'text-amber-500'
                    : 'text-secondary'
              "
              >●</span
            >
            <span class="text-secondary">{{ streamStatusText }}</span>
          </div>
          <n-button size="small" :disabled="!conn.status.connected" :loading="loading" @click="load">
            刷新
          </n-button>
          <n-button size="small" :disabled="!filteredText" @click="copyLogs">复制</n-button>
          <n-button size="small" type="primary" secondary :disabled="!filteredText" @click="exportLogs">
            导出日志
          </n-button>
        </div>

        <n-card size="small" class="mt-4">
          <div class="text-xs text-muted mb-2 flex items-center justify-between">
            <span>
              服务：<span class="mono text-strong">{{ service }}</span> · 显示
              <span class="mono text-strong">{{ filteredLines.length }}</span> /
              <span class="mono">{{ totalLines }}</span> 行
            </span>
            <span v-if="lastUpdated" class="mono">最近更新：{{ lastUpdated }}</span>
          </div>
          <pre
            class="p-3 rounded surface-code border border-subtle mono text-xs overflow-auto h-[520px] whitespace-pre-wrap break-all leading-relaxed"
          >{{ filteredText || (loading ? '正在拉取日志...' : '暂无匹配日志内容') }}</pre>
        </n-card>
      </n-tab-pane>

      <n-tab-pane name="audit" tab="操作审计">
        <div class="flex items-center justify-end flex-wrap gap-2">
          <n-select
            v-model:value="auditMethod"
            size="small"
            class="w-32"
            :options="[
              { label: '全部方法', value: '' },
              { label: 'POST', value: 'POST' },
              { label: 'PUT', value: 'PUT' },
              { label: 'DELETE', value: 'DELETE' }
            ]"
            @update:value="loadAudit"
          />
          <n-input
            v-model:value="auditQuery"
            size="small"
            clearable
            class="w-48"
            placeholder="Token 名称/前缀过滤..."
            @keyup.enter="loadAudit"
          />
          <n-button
            size="small"
            :disabled="!conn.status.connected"
            :loading="auditLoading"
            @click="loadAudit"
          >
            刷新
          </n-button>
        </div>

        <n-card size="small" class="mt-4">
          <div class="text-xs text-muted mb-2 flex items-center justify-between">
            <span>
              共 <span class="mono text-strong">{{ auditTotal }}</span> 条 · 显示最新
              <span class="mono text-strong">{{ auditLogs.length }}</span> 条（仅记录写操作，读操作不记）
            </span>
            <span v-if="auditUpdated" class="mono">最近拉取：{{ auditUpdated }}</span>
          </div>
          <n-data-table
            :columns="auditColumns"
            :data="auditLogs"
            :loading="auditLoading"
            size="small"
            :bordered="false"
            :max-height="520"
            :scroll-x="900"
          />
          <div v-if="auditError" class="text-xs text-red-500 mt-2">{{ auditError }}</div>
        </n-card>
      </n-tab-pane>
    </n-tabs>
  </div>
</template>

<script setup lang="ts">
import { computed, h, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { NTag, useMessage, type DataTableColumns } from 'naive-ui'
import { copyToClipboard, desktopApi, formatError } from '@/api/client'
import type { AuditLogDTO, LogsResponse } from '@/api/types'
import { useConnectionStore } from '@/stores/connection'

// Wails runtime 经 window.runtime 注入（与 client.ts 取 window.go.main.App
// 同一模式），不在这里 import wailsjs 生成代码。
function eventsOn(eventName: string, callback: (...data: any[]) => void): () => void {
  const runtime = (
    window as unknown as {
      runtime?: { EventsOn?: (name: string, cb: (...data: any[]) => void) => () => void }
    }
  ).runtime
  if (!runtime?.EventsOn) return () => {}
  return runtime.EventsOn(eventName, callback)
}

type LogService = 'xray' | 'panel' | 'wireguard' | 'nginx'
type LevelFilter = 'ALL' | 'ERROR' | 'WARN' | 'INFO'

const conn = useConnectionStore()
const message = useMessage()

const tab = ref<'logs' | 'audit'>('logs')
const service = ref<LogService>('xray')
const lines = ref(300)
const levelFilter = ref<LevelFilter>('ALL')
const keyword = ref('')
const rawContent = ref('')
const lastUpdated = ref('')
const loading = ref(false)
// SSE 实时流状态：live = 流推送中；polling = 流不可用，已回落到 3s 轮询；
// connecting = 正在建流（8s 内无首个事件也回落轮询）。
const streamState = ref<'connecting' | 'live' | 'polling'>('connecting')
const streamError = ref('')
let timer: ReturnType<typeof setInterval> | null = null
let streamWatchdog: ReturnType<typeof setTimeout> | null = null
let offStream: (() => void) | null = null
let offStreamError: (() => void) | null = null

const streamStatusText = computed(() => {
  if (streamState.value === 'live') return '实时流'
  if (streamState.value === 'polling') {
    return streamError.value ? '轮询 (3s) · 流断开' : '轮询 (3s)'
  }
  return '连接中…'
})

// ---- 操作审计 ----
const auditLogs = ref<AuditLogDTO[]>([])
const auditTotal = ref(0)
const auditMethod = ref('')
const auditQuery = ref('')
const auditLoading = ref(false)
const auditUpdated = ref('')
const auditError = ref('')

const auditColumns: DataTableColumns<AuditLogDTO> = [
  {
    title: '时间',
    key: 'created_at',
    width: 160,
    render: (row) => new Date(row.created_at).toLocaleString()
  },
  { title: 'Token', key: 'token_name', width: 130, ellipsis: { tooltip: true } },
  { title: '方法', key: 'method', width: 70 },
  { title: '路径', key: 'path', width: 260, ellipsis: { tooltip: true } },
  {
    title: '参数',
    key: 'params',
    width: 220,
    ellipsis: { tooltip: true },
    render: (row) => (row.params && row.params !== '{}' ? row.params : '—')
  },
  {
    title: '结果',
    key: 'status_code',
    width: 90,
    render: (row) =>
      h(NTag, { type: row.success ? 'success' : 'error', size: 'small' }, () => `${row.status_code}`)
  },
  { title: '来源 IP', key: 'client_ip', width: 130 }
]

async function loadAudit() {
  if (!conn.status.connected) return
  auditLoading.value = true
  auditError.value = ''
  try {
    const res = await desktopApi.getAuditLogs(100, 0, auditMethod.value, auditQuery.value.trim())
    auditLogs.value = res.logs || []
    auditTotal.value = res.total || 0
    auditUpdated.value = new Date().toLocaleTimeString()
  } catch (err) {
    auditError.value = '读取审计记录失败: ' + formatError(err)
  } finally {
    auditLoading.value = false
  }
}

function onTabChange(name: string) {
  if (name === 'audit') {
    // 切走即停流、停轮询，审计页只按需拉取，不受日志流影响。
    stopStream()
    stopTimer()
    loadAudit()
  } else {
    startStream()
  }
}

const allLines = computed(() => {
  if (!rawContent.value) return []
  return rawContent.value.split('\n')
})

const totalLines = computed(() => allLines.value.length)

const filteredLines = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  const lvl = levelFilter.value
  return allLines.value.filter((line) => {
    if (lvl !== 'ALL') {
      const upper = line.toUpperCase()
      if (lvl === 'WARN') {
        if (!upper.includes('WARN') && !upper.includes('[WARNING]')) return false
      } else if (!upper.includes(lvl)) {
        return false
      }
    }
    if (kw && !line.toLowerCase().includes(kw)) {
      return false
    }
    return true
  })
})

const filteredText = computed(() => filteredLines.value.join('\n'))

async function load() {
  if (!conn.status.connected) return
  loading.value = true
  try {
    const res = await desktopApi.getLogs(service.value, lines.value)
    rawContent.value = res.content || ''
    lastUpdated.value = new Date().toLocaleTimeString()
  } catch (err) {
    message.error('读取日志失败: ' + formatError(err))
  } finally {
    loading.value = false
  }
}

async function copyLogs() {
  await copyToClipboard(filteredText.value)
  message.success('日志已复制到剪贴板')
}

async function exportLogs() {
  try {
    const filename = `${service.value}-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.log`
    const saved = await desktopApi.saveTextFile(filename, filteredText.value)
    if (saved) {
      message.success(`已保存至 ${saved}`)
    }
  } catch (err) {
    message.error('导出日志失败: ' + formatError(err))
  }
}

function stopTimer() {
  if (timer !== null) {
    clearInterval(timer)
    timer = null
  }
}

function clearWatchdog() {
  if (streamWatchdog !== null) {
    clearTimeout(streamWatchdog)
    streamWatchdog = null
  }
}

function stopStream() {
  clearWatchdog()
  desktopApi.stopLogsStream().catch(() => {
    // 流本就没在跑或桥不可用时静默即可，轮询兜底不受影响。
  })
}

// SSE 建流失败或断开时回落到 3s 轮询（仍用同一 load() 拉取）。
function startPolling() {
  streamState.value = 'polling'
  stopTimer()
  load()
  timer = setInterval(() => {
    if (conn.status.connected && !loading.value) {
      load()
    }
  }, 3000)
}

function startStream() {
  if (!conn.status.connected || tab.value !== 'logs') return
  stopTimer()
  streamState.value = 'connecting'
  streamError.value = ''
  clearWatchdog()
  // 8s 内既无事件也无报错（如建流挂起），视为流不可用，回落轮询。
  streamWatchdog = setTimeout(() => {
    if (streamState.value === 'connecting') startPolling()
  }, 8000)
  desktopApi.startLogsStream(service.value, lines.value).catch(() => {
    if (tab.value === 'logs' && conn.status.connected) startPolling()
  })
}

watch(
  () => conn.status.connected,
  (connected) => {
    if (!connected) {
      stopStream()
      stopTimer()
      streamState.value = 'connecting'
    } else if (tab.value === 'logs') {
      startStream()
    }
  }
)

watch(
  () => conn.status.profile_id,
  (id) => {
    if (id && conn.status.connected) {
      startStream()
    }
  }
)

onMounted(() => {
  offStream = eventsOn('logs:stream', (payload: LogsResponse) => {
    clearWatchdog()
    // 切换服务/行数后旧流的在途事件可能晚到，按服务过滤掉。
    if (payload.service !== service.value) return
    stopTimer()
    streamState.value = 'live'
    streamError.value = ''
    rawContent.value = payload.content || ''
    lastUpdated.value = new Date().toLocaleTimeString()
  })
  offStreamError = eventsOn('logs:stream-error', (payload: { message?: string }) => {
    streamError.value = payload?.message || '日志流断开'
    if (tab.value === 'logs' && conn.status.connected) startPolling()
  })
  startStream()
})

onBeforeUnmount(() => {
  stopStream()
  stopTimer()
  offStream?.()
  offStreamError?.()
  offStream = null
  offStreamError = null
})
</script>
