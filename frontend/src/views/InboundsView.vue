<template>
  <div class="space-y-4">
    <div class="flex items-center justify-between">
      <h2 class="text-xl font-semibold">入站配置</h2>
      <div class="flex gap-2">
        <n-button size="small" @click="load" :disabled="!conn.status.connected">刷新</n-button>
        <n-button size="small" type="primary" :disabled="!conn.status.connected" @click="openCreate">
          新增入站
        </n-button>
      </div>
    </div>

    <n-data-table :columns="columns" :data="inbounds" :loading="loading" size="small" />

    <n-modal v-model:show="showModal" preset="card" :title="editingId ? '编辑入站' : '新增入站'" class="w-[780px] max-w-[95vw]">
      <n-form ref="formRef" :model="form" :rules="rules" label-placement="left" label-width="120" size="small">
        <!-- 预设仅新建时显示：编辑时点选会覆盖现有 protocol/transport，易误触 -->
        <n-form-item v-if="!editingId" label="CDN 预设">
          <div class="flex flex-wrap gap-2">
            <n-button
              v-for="p in INBOUND_PRESETS"
              :key="p.key"
              size="small"
              :type="activePresetKey === p.key ? 'primary' : 'default'"
              @click="applyPreset(p)"
            >
              {{ p.label }}
            </n-button>
          </div>
        </n-form-item>
        <n-form-item label="标签 (Tag)" path="tag">
          <n-input v-model:value="form.tag" placeholder="留空自动生成" />
        </n-form-item>
        <n-form-item label="协议">
          <n-select
            v-model:value="form.protocol"
            :options="[
              { label: 'VLESS', value: 'vless' },
              { label: 'Trojan', value: 'trojan' },
              { label: 'WireGuard (中转入站)', value: 'wireguard' }
            ]"
          />
        </n-form-item>

        <template v-if="form.protocol !== 'wireguard'">
          <n-form-item label="TCP 端口" path="port">
            <div class="flex gap-2 w-full">
              <n-input-number
                v-model:value="form.port"
                :min="0"
                :max="65535"
                class="flex-1"
                placeholder="0 自动分配（回环 127.0.0.1 监听）"
              />
              <n-button size="small" @click="form.port = Math.floor(Math.random() * 50000) + 10000">随机</n-button>
            </div>
          </n-form-item>
          <n-form-item label="传输协议">
            <n-select
              v-model:value="form.transport"
              :options="[
                { label: 'XHTTP (推荐)', value: 'xhttp' },
                { label: 'gRPC', value: 'grpc' },
                { label: 'WebSocket', value: 'ws' }
              ]"
            />
          </n-form-item>
          <n-form-item v-if="form.transport !== 'grpc'" label="路径" path="path">
            <div class="flex gap-2 w-full">
              <n-input
              v-model:value="form.path"
              :placeholder="form.transport === 'xhttp' ? '/x/ 留空随机生成（固定前缀 /x/，填 abc 也会归一为 /x/abc）' : '留空自动生成随机路径'"
            />
              <n-button size="small" @click="randomPath">随机</n-button>
            </div>
          </n-form-item>
          <n-form-item v-if="form.transport !== 'grpc'" label="Host (可选)" path="host">
            <n-input v-model:value="form.host" />
          </n-form-item>
          <n-form-item v-if="form.transport === 'grpc'" label="gRPC ServiceName" path="service_name">
            <n-input v-model:value="form.service_name" placeholder="grpc-service" />
          </n-form-item>
          <n-form-item label="关联域名 (Nginx)">
            <n-select v-model:value="form.domain_id" :options="domainOptions" clearable placeholder="无（免 Nginx / 隧道模式）" />
          </n-form-item>
          <n-form-item v-if="selectedDomain?.type === 'cdn'" label="CDN 侧清单">
            <n-alert type="info" :show-icon="false" class="w-full">
              <ul class="list-disc pl-4 text-xs space-y-0.5">
                <li>域名开橙云（Proxied）</li>
                <li>开启 HTTP/2 to origin（回源 HTTP/2）</li>
                <li v-if="form.transport === 'grpc'">开启 gRPC（Network → gRPC）</li>
                <li v-if="form.transport === 'xhttp'">Cache Rules 按 /x/ 前缀匹配设为 Bypass 禁缓存（xhttp path 固定 /x/ 前缀）</li>
                <li v-else>路径前缀缓存规则设为 Bypass（Cache Rules）</li>
                <li>回源 Host / SNI 与下方端点条目一致</li>
              </ul>
            </n-alert>
          </n-form-item>
          <n-form-item v-if="!form.domain_id" label="自定义 SNI" path="custom_sni">
            <n-input v-model:value="form.custom_sni" placeholder="纯隧道模式（如 CF Tunnel）填写实际域名" />
          </n-form-item>
          <n-form-item label="连接端点">
            <div class="w-full space-y-2">
              <div class="text-xs text-muted">
                多优选域名/地址，订阅按启用条目逐条展开；不添加则按关联域名/SNI 生成单条（packet-up）。SNI/Host/路径留空=继承入站配置；xhttp 的 mode 按条目选，CDN 条目用 packet-up、直连条目可用 stream-up/stream-one。
              </div>
              <div
                v-for="(ep, i) in form.endpoints"
                :key="i"
                class="border border-subtle rounded p-2 space-y-2"
              >
                <div class="flex items-center gap-2">
                  <n-input v-model:value="ep.remark" placeholder="备注（可选）" class="flex-1" />
                  <n-switch v-model:value="ep.enabled" size="small" />
                  <span class="text-xs text-muted">{{ ep.enabled ? '启用' : '停用' }}</span>
                  <n-button size="tiny" type="error" quaternary @click="removeEndpoint(i)">删除</n-button>
                </div>
                <div class="flex gap-2">
                  <n-input
                    v-model:value="ep.address"
                    placeholder="连接地址（域名或 IP，必填）"
                    class="flex-1"
                    :status="endpointFieldStatus(i, 'address')"
                  />
                  <n-input-number
                    v-model:value="ep.port"
                    :min="1"
                    :max="65535"
                    placeholder="443"
                    class="w-[110px]"
                    :status="endpointFieldStatus(i, 'port')"
                  />
                </div>
                <div class="flex gap-2">
                  <n-input
                    v-model:value="ep.sni"
                    placeholder="SNI（空=继承）"
                    class="flex-1"
                    :status="endpointFieldStatus(i, 'sni')"
                  />
                  <n-input
                    v-model:value="ep.host"
                    placeholder="Host（空=继承）"
                    class="flex-1"
                    :status="endpointFieldStatus(i, 'host')"
                  />
                  <n-input
                    v-model:value="ep.path"
                    :disabled="form.transport === 'grpc'"
                    :placeholder="form.transport === 'grpc' ? 'gRPC 共用 ServiceName' : form.transport === 'xhttp' ? '路径 /x/ 前缀（空=继承）' : '路径（空=继承）'"
                    class="flex-1"
                    :status="endpointFieldStatus(i, 'path')"
                  />
                </div>
                <div v-if="form.transport === 'xhttp'" class="flex items-center gap-2">
                  <n-select v-model:value="ep.mode" :options="XHTTP_MODES" class="w-[220px]" />
                  <span class="text-xs text-muted">
                    {{ XHTTP_MODES.find((m) => m.value === ep.mode)?.hint }}
                  </span>
                </div>
                <div v-if="form.transport === 'grpc'" class="text-xs text-muted">
                  gRPC 端点不支持覆盖路径，多域名共用上方 ServiceName。
                </div>
                <div v-for="msg in endpointRowErrors(i)" :key="msg" class="text-xs text-red-500">{{ msg }}</div>
              </div>
              <n-button size="small" dashed class="w-full" @click="addEndpoint">+ 添加端点</n-button>
            </div>
          </n-form-item>
          <n-form-item label="排除出订阅">
            <n-switch v-model:value="form.exclude_from_sub" />
          </n-form-item>
        </template>

        <template v-else>
          <n-form-item label="UDP 监听端口" path="port">
            <div class="flex gap-2 w-full">
              <n-input-number v-model:value="form.port" :min="0" :max="65535" class="flex-1" placeholder="0 自动分配（双栈 UDP 监听）" />
              <n-button size="small" @click="form.port = Math.floor(Math.random() * 10000) + 51820">随机</n-button>
            </div>
          </n-form-item>
          <n-form-item label="本端虚拟 IP" path="wg_local_ip">
            <n-input v-model:value="form.wg_local_ip" placeholder="10.0.0.1/32" />
          </n-form-item>
          <n-form-item label="私钥 (SecretKey)" path="wg_secret_key" :required="!editingId">
            <div class="flex gap-2 w-full">
              <n-input
                v-model:value="form.wg_secret_key"
                type="password"
                show-password-on="click"
                :placeholder="hasExistingWGSecret ? '已保存（留空保持不变）' : '点击右侧生成'"
              />
              <n-button size="small" @click="genWGKeys">生成密钥对</n-button>
            </div>
          </n-form-item>
          <n-form-item label="公钥 (PublicKey)" path="wg_public_key">
            <n-input v-model:value="form.wg_public_key" class="mono" />
          </n-form-item>
          <n-form-item label="对端公钥 (可选)" path="wg_peer_pub_key">
            <n-input v-model:value="form.wg_peer_pub_key" class="mono" />
          </n-form-item>
          <n-form-item label="MTU" path="wg_mtu">
            <n-input-number v-model:value="form.wg_mtu" :min="576" :max="1500" class="w-full" />
          </n-form-item>
        </template>

        <n-form-item label="备注">
          <n-input v-model:value="form.remark" type="textarea" :rows="2" />
        </n-form-item>
      </n-form>

      <template #footer>
        <div class="flex justify-end gap-2">
          <n-button @click="showModal = false">取消</n-button>
          <n-button type="primary" :loading="saving" @click="save">保存</n-button>
        </div>
      </template>
    </n-modal>

    <n-modal v-model:show="showWGModal" preset="card" title="WireGuard 客户端配置参考" class="w-[560px]">
      <div v-if="wgClientCfg" class="space-y-3">
        <div class="text-xs text-muted">
          Endpoint：<span class="mono text-strong">{{ wgClientCfg.endpoint }}</span>
        </div>
        <pre class="p-3 rounded surface-code border border-subtle mono text-xs overflow-auto">{{ wgClientCfg.wg_conf }}</pre>
        <div class="flex justify-end">
          <n-button size="small" type="primary" @click="copyConf(wgClientCfg.wg_conf)">复制配置</n-button>
        </div>
      </div>
    </n-modal>
  </div>
</template>

<script setup lang="ts">
import { computed, h, onMounted, reactive, ref } from 'vue'
import { NButton, NPopconfirm, NSpace, NTag, useMessage, type DataTableColumns, type FormInst, type FormRules } from 'naive-ui'
import { copyToClipboard, desktopApi, formatError } from '@/api/client'
import type {
  DomainDTO,
  InboundDTO,
  InboundEndpointDTO,
  InboundProtocol,
  InboundTransport,
  InboundWGClientConfigResponse
} from '@/api/types'
import { isCIDR, isDomain, isPort, isWGKey } from '@/utils/formValidators'
import {
  INBOUND_PRESETS,
  XHTTP_MODES,
  XHTTP_PATH_PREFIX,
  applyInboundPreset,
  emptyEndpoint,
  endpointsFromDTO,
  normalizeEndpointsForSave,
  validateEndpoints,
  type EndpointFieldError,
  type InboundPreset
} from '@/utils/inboundEndpoints'
import { useConnectionStore } from '@/stores/connection'

const conn = useConnectionStore()
const message = useMessage()

const inbounds = ref<InboundDTO[]>([])
const domains = ref<DomainDTO[]>([])
const loading = ref(false)
const saving = ref(false)
const showModal = ref(false)
const editingId = ref('')
const hasExistingWGSecret = ref(false)

const showWGModal = ref(false)
const wgClientCfg = ref<InboundWGClientConfigResponse | null>(null)

const form = reactive({
  tag: '',
  protocol: 'vless' as InboundProtocol,
  transport: 'xhttp' as InboundTransport,
  port: 0,
  path: '',
  host: '',
  service_name: '',
  domain_id: '' as string | null,
  custom_sni: '',
  endpoints: [] as InboundEndpointDTO[],
  exclude_from_sub: false,
  wg_secret_key: '',
  wg_public_key: '',
  wg_peer_pub_key: '',
  wg_local_ip: '10.0.0.1/32',
  wg_mtu: 1420,
  remark: ''
})

const domainOptions = computed(() =>
  domains.value.map((d) => ({ label: `${d.domain}（${d.type === 'cdn' ? 'CDN' : '直连'}）`, value: d.id }))
)

const selectedDomain = computed(() => domains.value.find((d) => d.id === form.domain_id) || null)

// 当前 protocol/transport 恰好命中某档预设时高亮（手动改字段后自动取消高亮）
const activePresetKey = computed(
  () => INBOUND_PRESETS.find((p) => p.protocol === form.protocol && p.transport === form.transport)?.key || ''
)

function applyPreset(p: InboundPreset) {
  Object.assign(form, applyInboundPreset(p))
}

function addEndpoint() {
  form.endpoints.push(emptyEndpoint())
}

function removeEndpoint(i: number) {
  form.endpoints.splice(i, 1)
}

// 端点校验错误只在点过保存后展示，避免刚加的空行立刻满屏标红；展示后随输入实时更新
const endpointValidationAttempted = ref(false)
const endpointErrors = computed<EndpointFieldError[]>(() =>
  endpointValidationAttempted.value && form.protocol !== 'wireguard'
    ? validateEndpoints(form.endpoints, form.transport)
    : []
)

function endpointFieldStatus(i: number, field: EndpointFieldError['field']) {
  return endpointErrors.value.some((e) => e.index === i && e.field === field) ? 'error' : undefined
}

function endpointRowErrors(i: number): string[] {
  return endpointErrors.value.filter((e) => e.index === i).map((e) => e.message)
}

const formRef = ref<FormInst | null>(null)

const optionalDomain = (message: string) => ({
  validator: (_rule: unknown, value: unknown) => {
    const v = String(value || '').trim()
    if (!v) return true
    return isDomain(v) || new Error(message)
  },
  trigger: ['blur', 'input']
})

const optionalWGKey = {
  validator: (_rule: unknown, value: unknown) => {
    const v = String(value || '').trim()
    if (!v) return true
    return isWGKey(v) || new Error('WireGuard 密钥应为 44 字符 base64（以 = 结尾）')
  },
  trigger: ['blur', 'input']
}

const rules: FormRules = {
  tag: {
    validator: (_rule, value) => {
      const v = String(value || '').trim()
      if (!v) return true
      return /^[A-Za-z0-9_-]+$/.test(v) || new Error('Tag 只能包含字母、数字、下划线与连字符')
    },
    trigger: ['blur', 'input']
  },
  port: {
    validator: (_rule, value) => {
      const n = Number(value)
      // 0 表示自动分配（后端避开已有入站与 api_port）；手动端口与已有入站重复会被后端拒绝
      if (form.protocol === 'wireguard') {
        return isPort(n, 0, 65535) || new Error('WireGuard UDP 监听端口需为 0-65535 的整数（0 表示自动分配）')
      }
      return isPort(n, 0, 65535) || new Error('TCP 端口需为 0-65535 的整数（0 表示自动分配）')
    },
    trigger: ['blur', 'change']
  },
  path: {
    validator: (_rule, value) => {
      if (form.protocol === 'wireguard' || form.transport === 'grpc') return true
      const v = String(value || '').trim()
      if (!v) return true
      // xhttp 后端归一化到固定 /x/ 前缀，允许不带 / 输入。
      if (form.transport === 'xhttp') return !/[\s#\\]/.test(v) || new Error('路径含非法字符')
      return v.startsWith('/') || new Error('路径须以 / 开头')
    },
    trigger: ['blur', 'input']
  },
  host: optionalDomain('Host 格式不正确，须为域名'),
  service_name: {
    validator: (_rule, value) => {
      if (form.protocol === 'wireguard' || form.transport !== 'grpc') return true
      return !!String(value || '').trim() || new Error('gRPC 传输须填写 ServiceName')
    },
    trigger: ['blur', 'input']
  },
  custom_sni: optionalDomain('SNI 格式不正确，须为域名'),
  wg_local_ip: {
    validator: (_rule, value) => {
      if (form.protocol !== 'wireguard') return true
      const v = String(value || '').trim()
      if (!v) return new Error('请填写本端虚拟 IP（如 10.0.0.1/32）')
      return isCIDR(v) || new Error('本端虚拟 IP 格式不正确，如 10.0.0.1/32')
    },
    trigger: ['blur', 'input']
  },
  wg_secret_key: {
    validator: (_rule, value) => {
      if (form.protocol !== 'wireguard') return true
      const v = String(value || '').trim()
      if (!v) {
        // 新建且服务端无已保存私钥时必填；编辑且已有私钥时留空表示保持不变
        if (!editingId.value && !hasExistingWGSecret.value) return new Error('请生成或填写 WireGuard 私钥')
        return true
      }
      return isWGKey(v) || new Error('WireGuard 私钥应为 44 字符 base64（以 = 结尾）')
    },
    trigger: ['blur', 'input']
  },
  wg_public_key: optionalWGKey,
  wg_peer_pub_key: optionalWGKey,
  wg_mtu: {
    validator: (_rule, value) => {
      if (form.protocol !== 'wireguard') return true
      return isPort(value, 576, 1500) || new Error('MTU 需为 576-1500 的整数')
    },
    trigger: ['blur', 'change']
  }
}

const columns: DataTableColumns<InboundDTO> = [
  { title: '标签', key: 'tag', width: 150 },
  {
    title: '协议 / 传输',
    key: 'proto',
    width: 140,
    render: (r) => `${r.protocol.toUpperCase()} / ${r.transport.toUpperCase()}`
  },
  {
    title: '监听目标',
    key: 'listen',
    render: (r) => (r.protocol === 'wireguard' ? `UDP [::]:${r.port}` : `127.0.0.1:${r.port}`)
  },
  {
    title: '域名 / SNI',
    key: 'sni',
    render: (r) => r.actual_domain || r.custom_sni || (r.protocol === 'wireguard' ? '内部中转' : '-')
  },
  {
    title: '端点',
    key: 'endpoints',
    width: 90,
    render: (r) => {
      const list = r.endpoints || []
      if (!list.length) return '-'
      const on = list.filter((e) => e.enabled).length
      return `${on}/${list.length} 启用`
    }
  },
  {
    title: '状态',
    key: 'enabled',
    width: 80,
    render: (r) => h(NTag, { size: 'small', type: r.enabled ? 'success' : 'default' }, () => (r.enabled ? '启用' : '停用'))
  },
  {
    title: '操作',
    key: 'actions',
    width: 260,
    render: (r) =>
      h(NSpace, { size: 'small' }, () => [
        r.protocol === 'wireguard'
          ? h(NButton, { size: 'tiny', type: 'info', secondary: true, onClick: () => openWGClient(r.id) }, () => '客户端配置')
          : null,
        h(NButton, { size: 'tiny', onClick: () => openEdit(r) }, () => '编辑'),
        h(NButton, { size: 'tiny', onClick: () => toggle(r.id) }, () => (r.enabled ? '停用' : '启用')),
        h(
          NPopconfirm,
          { onPositiveClick: () => remove(r.id) },
          {
            trigger: () => h(NButton, { size: 'tiny', type: 'error', quaternary: true }, () => '删除'),
            default: () => `确认删除入站 ${r.tag}？（关联的受控 Nginx 配置将同步清理）`
          }
        )
      ])
  }
]

async function load() {
  if (!conn.status.connected) return
  loading.value = true
  try {
    const [inbRes, domRes] = await Promise.all([desktopApi.listInbounds(), desktopApi.listDomains()])
    inbounds.value = inbRes.inbounds
    domains.value = domRes.domains
  } catch (err) {
    message.error('加载入站失败: ' + formatError(err))
  } finally {
    loading.value = false
  }
}

function openCreate() {
  editingId.value = ''
  hasExistingWGSecret.value = false
  endpointValidationAttempted.value = false
  Object.assign(form, {
    tag: '',
    protocol: 'vless',
    transport: 'xhttp',
    port: 0,
    path: '',
    host: '',
    service_name: '',
    domain_id: null,
    custom_sni: '',
    endpoints: [],
    exclude_from_sub: false,
    wg_secret_key: '',
    wg_public_key: '',
    wg_peer_pub_key: '',
    wg_local_ip: '10.0.0.1/32',
    wg_mtu: 1420,
    remark: ''
  })
  showModal.value = true
}

function openEdit(r: InboundDTO) {
  editingId.value = r.id
  hasExistingWGSecret.value = r.has_wg_secret_key
  endpointValidationAttempted.value = false
  Object.assign(form, {
    tag: r.tag,
    protocol: r.protocol,
    transport: r.transport,
    port: r.port,
    path: r.path,
    host: r.host,
    service_name: r.service_name,
    domain_id: r.domain_id || null,
    custom_sni: r.custom_sni,
    endpoints: endpointsFromDTO(r.endpoints),
    exclude_from_sub: r.exclude_from_sub,
    wg_secret_key: '',
    wg_public_key: r.wg_public_key,
    wg_peer_pub_key: r.wg_peer_pub_key,
    wg_local_ip: r.wg_local_ip || '10.0.0.1/32',
    wg_mtu: r.wg_mtu || 1420,
    remark: r.remark
  })
  showModal.value = true
}

function randomPath() {
  if (form.transport === 'xhttp') {
    const bytes = new Uint8Array(4)
    crypto.getRandomValues(bytes)
    form.path = XHTTP_PATH_PREFIX + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
    return
  }
  const bytes = new Uint8Array(8)
  crypto.getRandomValues(bytes)
  form.path = '/' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

async function genWGKeys() {
  const kp = await desktopApi.generateLocalWGKeys()
  form.wg_secret_key = kp.private_key
  form.wg_public_key = kp.public_key
}

async function save() {
  try {
    await formRef.value?.validate()
  } catch {
    return
  }
  if (form.protocol !== 'wireguard') {
    endpointValidationAttempted.value = true
    const errs = validateEndpoints(form.endpoints, form.transport)
    if (errs.length) {
      message.error(`端点第 ${errs[0].index + 1} 行：${errs[0].message}`)
      return
    }
  }
  saving.value = true
  try {
    const payload = {
      tag: form.tag,
      protocol: form.protocol,
      transport: form.protocol === 'wireguard' ? 'raw' : form.transport,
      port: form.port,
      path: form.path,
      host: form.host,
      service_name: form.service_name,
      domain_id: form.domain_id || '',
      custom_sni: form.custom_sni,
      endpoints:
        form.protocol === 'wireguard' ? [] : normalizeEndpointsForSave(form.endpoints, form.transport),
      exclude_from_sub: form.exclude_from_sub,
      wg_secret_key: form.wg_secret_key,
      wg_public_key: form.wg_public_key,
      wg_peer_pub_key: form.wg_peer_pub_key,
      wg_local_ip: form.wg_local_ip,
      wg_mtu: form.wg_mtu,
      remark: form.remark
    }
    if (editingId.value) {
      await desktopApi.updateInbound(editingId.value, payload)
    } else {
      await desktopApi.createInbound(payload)
    }
    showModal.value = false
    message.success('入站已保存')
    await load()
  } catch (err) {
    message.error('保存失败: ' + formatError(err))
  } finally {
    saving.value = false
  }
}

async function toggle(id: string) {
  await desktopApi.toggleInbound(id)
  await load()
}

async function remove(id: string) {
  await desktopApi.deleteInbound(id)
  message.success('已删除入站')
  await load()
}

async function openWGClient(id: string) {
  wgClientCfg.value = await desktopApi.getInboundWGClient(id)
  showWGModal.value = true
}

async function copyConf(text: string) {
  await copyToClipboard(text)
  message.success('配置已复制')
}

onMounted(load)
</script>
