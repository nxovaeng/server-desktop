<template>
  <div class="space-y-4">
    <div class="flex items-center justify-between">
      <h2 class="text-xl font-semibold">出站配置</h2>
      <div class="flex gap-2">
        <n-button size="small" @click="load" :disabled="!conn.status.connected">刷新</n-button>
        <n-button size="small" secondary :disabled="!conn.status.connected" @click="showImportModal = true">
          导入分享链接
        </n-button>
        <n-button size="small" type="primary" :disabled="!conn.status.connected" @click="openCreate">
          新增出站
        </n-button>
      </div>
    </div>

    <n-data-table :columns="columns" :data="outbounds" :loading="loading" size="small" />

    <n-modal v-model:show="showModal" preset="card" :title="editingId ? '编辑出站' : '新增出站'" class="w-[640px]">
      <n-form ref="formRef" :model="form" :rules="rules" label-placement="left" label-width="130" size="small">
        <n-form-item label="标签 (Tag)" path="tag">
          <n-input v-model:value="form.tag" placeholder="留空自动生成" />
        </n-form-item>
        <n-form-item label="协议类型" path="type" required>
          <n-select
            v-model:value="form.type"
            :options="[
              { label: 'SOCKS5 代理', value: 'socks5' },
              { label: 'WireGuard (WARP / 中转落地)', value: 'wireguard' },
              { label: 'Trojan', value: 'trojan' },
              { label: 'VLESS', value: 'vless' },
              { label: 'VMess', value: 'vmess' }
            ]"
          />
        </n-form-item>

        <n-form-item label="服务器地址 / 端口" path="server">
          <div class="flex gap-2 w-full">
            <n-input v-model:value="form.server" placeholder="IP 或域名" class="flex-1" />
            <n-input-number v-model:value="form.port" :min="1" :max="65535" class="w-32" />
          </div>
        </n-form-item>

        <template v-if="form.type === 'socks5'">
          <n-form-item label="用户名 (可选)">
            <n-input v-model:value="form.username" />
          </n-form-item>
          <n-form-item label="密码 (可选)">
            <n-input
              v-model:value="form.password"
              type="password"
              show-password-on="click"
              :placeholder="flags.has_password ? '已保存（留空保持不变）' : ''"
            />
          </n-form-item>
        </template>

        <template v-else-if="form.type === 'wireguard'">
          <n-form-item label="导入 .conf">
            <div class="w-full space-y-1.5">
              <n-input v-model:value="wgRawConf" type="textarea" :rows="3" placeholder="粘贴 WireGuard 客户端配置文件..." />
              <n-button size="tiny" secondary @click="parseWGConf">解析配置并填充</n-button>
            </div>
          </n-form-item>
          <n-form-item label="私钥 (SecretKey)" path="wg_secret_key">
            <div class="flex gap-2 w-full">
              <n-input
                v-model:value="form.wg_secret_key"
                type="password"
                show-password-on="click"
                :placeholder="flags.has_wg_secret_key ? '已保存（留空保持不变）' : '粘贴或生成'"
              />
              <n-button size="small" @click="genWGKeys">生成密钥对</n-button>
            </div>
          </n-form-item>
          <n-form-item label="本地公钥">
            <n-input v-model:value="form.wg_client_pub_key" class="mono" readonly />
          </n-form-item>
          <n-form-item label="对端服务器公钥" path="wg_public_key">
            <n-input v-model:value="form.wg_public_key" class="mono" />
          </n-form-item>
          <n-form-item label="本地 IPv4 / IPv6" path="wg_local_ipv4">
            <div class="flex gap-2 w-full">
              <n-input v-model:value="form.wg_local_ipv4" placeholder="172.16.0.2/32" />
              <n-input v-model:value="form.wg_local_ipv6" placeholder="可选 IPv6" />
            </div>
          </n-form-item>
          <n-form-item label="Reserved / MTU" path="wg_mtu">
            <div class="flex gap-2 w-full">
              <n-input v-model:value="form.wg_reserved" placeholder="[0,0,0]" />
              <n-input-number v-model:value="form.wg_mtu" :min="576" :max="1500" class="w-32" />
            </div>
          </n-form-item>
        </template>

        <template v-else-if="form.type === 'trojan'">
          <n-form-item label="Trojan 密码" path="trojan_password">
            <n-input
              v-model:value="form.trojan_password"
              type="password"
              show-password-on="click"
              :placeholder="flags.has_trojan_password ? '已保存（留空保持不变）' : ''"
            />
          </n-form-item>
          <n-form-item label="SNI / 传输" path="trojan_sni">
            <div class="flex gap-2 w-full">
              <n-input v-model:value="form.trojan_sni" placeholder="example.com" class="flex-1" />
              <n-select
                v-model:value="form.trojan_network"
                class="w-36"
                :options="[{ label: 'TCP', value: 'tcp' }, { label: 'WS', value: 'ws' }, { label: 'gRPC', value: 'grpc' }]"
              />
            </div>
          </n-form-item>
        </template>

        <template v-else>
          <n-form-item label="UUID" path="uuid">
            <n-input v-model:value="form.uuid" class="mono" />
          </n-form-item>
          <n-form-item label="传输 / Path" path="path">
            <div class="flex gap-2 w-full">
              <n-select
                v-model:value="form.network"
                class="w-32"
                :options="[{ label: 'TCP', value: 'tcp' }, { label: 'WS', value: 'ws' }, { label: 'gRPC', value: 'grpc' }, { label: 'XHTTP', value: 'xhttp' }]"
              />
              <n-input v-model:value="form.path" placeholder="/path" />
            </div>
          </n-form-item>
          <n-form-item label="TLS / SNI" path="tls_server_name">
            <div class="flex items-center gap-2 w-full">
              <n-switch v-model:value="form.tls" />
              <n-input v-model:value="form.tls_server_name" placeholder="TLS SNI" class="flex-1" />
            </div>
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

    <n-modal v-model:show="showImportModal" preset="card" title="导入代理分享链接" class="w-[520px]">
      <n-form ref="importFormRef" :model="importForm" :rules="importRules">
        <n-form-item path="shareLink" :show-label="false">
          <n-input
            v-model:value="importForm.shareLink"
            type="textarea"
            :rows="4"
            placeholder="粘贴 vless://, vmess:// 或 trojan:// 链接"
          />
        </n-form-item>
      </n-form>
      <div class="space-y-3">
        <div class="flex justify-end gap-2">
          <n-button @click="showImportModal = false">取消</n-button>
          <n-button type="primary" :loading="saving" @click="importLink">解析并导入</n-button>
        </div>
      </div>
    </n-modal>
  </div>
</template>

<script setup lang="ts">
import { h, onMounted, reactive, ref } from 'vue'
import { NButton, NPopconfirm, NSpace, NTag, type DataTableColumns, type FormInst, type FormRules } from 'naive-ui'
import { useFeedback } from '@/utils/feedback'
import { desktopApi, formatError } from '@/api/client'
import type { OutboundDTO, OutboundType } from '@/api/types'
import { isCIDR, isDomain, isHost, isPort, isUUID, isWGKey } from '@/utils/formValidators'
import { useConnectionStore } from '@/stores/connection'

const conn = useConnectionStore()
const message = useFeedback()

const outbounds = ref<OutboundDTO[]>([])
const loading = ref(false)
const saving = ref(false)
const testingId = ref('')
const showModal = ref(false)
const showImportModal = ref(false)
const editingId = ref('')
const importForm = reactive({ shareLink: '' })
const wgRawConf = ref('')

const flags = reactive({
  has_password: false,
  has_wg_secret_key: false,
  has_trojan_password: false
})

const form = reactive({
  tag: '',
  type: 'socks5' as OutboundType,
  server: '',
  port: 1080,
  username: '',
  password: '',
  wg_secret_key: '',
  wg_client_pub_key: '',
  wg_public_key: '',
  wg_reserved: '',
  wg_local_ipv4: '',
  wg_local_ipv6: '',
  wg_mtu: 1420,
  trojan_password: '',
  trojan_sni: '',
  trojan_network: 'tcp',
  uuid: '',
  network: 'tcp',
  path: '',
  tls: false,
  tls_server_name: '',
  remark: ''
})

const formRef = ref<FormInst | null>(null)
const importFormRef = ref<FormInst | null>(null)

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
  type: [{ required: true, message: '请选择协议类型', trigger: ['blur', 'change'] }],
  server: [
    {
      validator: (_rule, value) => {
        const v = String(value || '').trim()
        if (!v) return new Error('请填写服务器地址')
        return isHost(v) || new Error('服务器地址须为 IP 或域名')
      },
      trigger: ['blur', 'input']
    },
    {
      // 与 server 同一个 form-item 内校验端口
      validator: () => {
        return isPort(form.port, 1, 65535) || new Error('端口需为 1-65535 的整数')
      },
      trigger: ['blur', 'change']
    }
  ],
  wg_secret_key: {
    validator: (_rule, value) => {
      if (form.type !== 'wireguard') return true
      const v = String(value || '').trim()
      if (!v) {
        if (!editingId.value && !flags.has_wg_secret_key) return new Error('请粘贴、导入或生成 WireGuard 私钥')
        return true
      }
      return isWGKey(v) || new Error('WireGuard 私钥应为 44 字符 base64（以 = 结尾）')
    },
    trigger: ['blur', 'input']
  },
  wg_public_key: optionalWGKey,
  wg_local_ipv4: {
    validator: (_rule, value) => {
      if (form.type !== 'wireguard') return true
      const v = String(value || '').trim()
      if (!v) return true
      if (!isCIDR(v)) return new Error('本地 IPv4 格式不正确，如 172.16.0.2/32')
      const v6 = form.wg_local_ipv6.trim()
      if (v6 && !isCIDR(v6)) return new Error('本地 IPv6 格式不正确，如 fd00::2/128')
      return true
    },
    trigger: ['blur', 'input']
  },
  wg_mtu: {
    validator: (_rule, value) => {
      if (form.type !== 'wireguard') return true
      return isPort(value, 576, 1500) || new Error('MTU 需为 576-1500 的整数')
    },
    trigger: ['blur', 'change']
  },
  trojan_password: {
    validator: (_rule, value) => {
      if (form.type !== 'trojan') return true
      const v = String(value || '').trim()
      if (!v && !editingId.value && !flags.has_trojan_password) return new Error('请填写 Trojan 密码')
      return true
    },
    trigger: ['blur', 'input']
  },
  trojan_sni: {
    validator: (_rule, value) => {
      if (form.type !== 'trojan') return true
      const v = String(value || '').trim()
      if (!v) return true
      return isDomain(v) || new Error('SNI 格式不正确，须为域名')
    },
    trigger: ['blur', 'input']
  },
  uuid: {
    validator: (_rule, value) => {
      if (form.type !== 'vless' && form.type !== 'vmess') return true
      const v = String(value || '').trim()
      if (!v) return new Error('请填写 UUID')
      return isUUID(v) || new Error('UUID 格式不正确')
    },
    trigger: ['blur', 'input']
  },
  path: {
    validator: (_rule, value) => {
      if (form.type !== 'vless' && form.type !== 'vmess') return true
      if (form.network === 'grpc') return true
      const v = String(value || '').trim()
      if (!v) return true
      return v.startsWith('/') || new Error('Path 须以 / 开头')
    },
    trigger: ['blur', 'input']
  },
  tls_server_name: {
    validator: (_rule, value) => {
      if (form.type !== 'vless' && form.type !== 'vmess') return true
      const v = String(value || '').trim()
      if (!v) return true
      return isDomain(v) || new Error('TLS SNI 格式不正确，须为域名')
    },
    trigger: ['blur', 'input']
  }
}

const importRules: FormRules = {
  shareLink: [
    { required: true, message: '请粘贴分享链接', trigger: ['blur', 'input'] },
    {
      validator: (_rule, value) => {
        const v = String(value || '').trim()
        return (
          v.startsWith('vless://') || v.startsWith('vmess://') || v.startsWith('trojan://') ||
          new Error('仅支持 vless://、vmess:// 或 trojan:// 分享链接')
        )
      },
      trigger: ['blur', 'input']
    }
  ]
}

const columns: DataTableColumns<OutboundDTO> = [
  { title: '标签', key: 'tag', width: 160 },
  { title: '类型', key: 'type', width: 110, render: (r) => r.type.toUpperCase() },
  { title: '节点地址', key: 'endpoint', render: (r) => (r.server ? `${r.server}:${r.port}` : '-') },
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
        h(
          NButton,
          { size: 'tiny', type: 'info', secondary: true, loading: testingId.value === r.id, onClick: () => testDial(r.id) },
          () => '真拨测'
        ),
        h(NButton, { size: 'tiny', onClick: () => openEdit(r) }, () => '编辑'),
        h(NButton, { size: 'tiny', onClick: () => toggle(r.id) }, () => (r.enabled ? '停用' : '启用')),
        h(
          NPopconfirm,
          { onPositiveClick: () => remove(r.id) },
          {
            trigger: () => h(NButton, { size: 'tiny', type: 'error', quaternary: true }, () => '删除'),
            default: () => `确认删除出站 ${r.tag}？`
          }
        )
      ])
  }
]

async function load() {
  if (!conn.status.connected) return
  loading.value = true
  try {
    const res = await desktopApi.listOutbounds()
    outbounds.value = res.outbounds
  } catch (err) {
    message.error('加载出站失败: ' + formatError(err))
  } finally {
    loading.value = false
  }
}

function openCreate() {
  editingId.value = ''
  Object.assign(flags, { has_password: false, has_wg_secret_key: false, has_trojan_password: false })
  Object.assign(form, {
    tag: '',
    type: 'socks5',
    server: '',
    port: 1080,
    username: '',
    password: '',
    wg_secret_key: '',
    wg_client_pub_key: '',
    wg_public_key: '',
    wg_reserved: '',
    wg_local_ipv4: '',
    wg_local_ipv6: '',
    wg_mtu: 1420,
    trojan_password: '',
    trojan_sni: '',
    trojan_network: 'tcp',
    uuid: '',
    network: 'tcp',
    path: '',
    tls: false,
    tls_server_name: '',
    remark: ''
  })
  showModal.value = true
}

function openEdit(o: OutboundDTO) {
  editingId.value = o.id
  flags.has_password = o.has_password
  flags.has_wg_secret_key = o.has_wg_secret_key
  flags.has_trojan_password = o.has_trojan_password
  Object.assign(form, {
    ...o,
    password: '',
    wg_secret_key: '',
    trojan_password: ''
  })
  showModal.value = true
}

async function parseWGConf() {
  if (!wgRawConf.value.trim()) return
  try {
    const parsed = await desktopApi.parseWireGuardOutbound(wgRawConf.value)
    form.wg_secret_key = parsed.private_key
    form.wg_client_pub_key = parsed.client_public_key
    form.wg_public_key = parsed.public_key
    form.server = parsed.server
    if (parsed.port > 0) form.port = parsed.port
    form.wg_local_ipv4 = parsed.local_ipv4
    form.wg_local_ipv6 = parsed.local_ipv6
    if (parsed.mtu > 0) form.wg_mtu = parsed.mtu
    message.success('WireGuard 配置解析成功')
  } catch (err) {
    message.error('解析失败: ' + formatError(err))
  }
}

async function genWGKeys() {
  const kp = await desktopApi.generateLocalWGKeys()
  form.wg_secret_key = kp.private_key
  form.wg_client_pub_key = kp.public_key
}

async function save() {
  try {
    await formRef.value?.validate()
  } catch {
    return
  }
  saving.value = true
  try {
    if (editingId.value) {
      await desktopApi.updateOutbound(editingId.value, { ...form })
    } else {
      await desktopApi.createOutbound({ ...form })
    }
    showModal.value = false
    message.success('出站已保存')
    await load()
  } catch (err) {
    message.error('保存失败: ' + formatError(err))
  } finally {
    saving.value = false
  }
}

async function importLink() {
  try {
    await importFormRef.value?.validate()
  } catch {
    return
  }
  saving.value = true
  try {
    await desktopApi.importOutbound(importForm.shareLink)
    showImportModal.value = false
    importForm.shareLink = ''
    message.success('导入成功')
    await load()
  } catch (err) {
    message.error('导入失败: ' + formatError(err))
  } finally {
    saving.value = false
  }
}

async function testDial(id: string) {
  testingId.value = id
  try {
    const res = await desktopApi.testOutbound(id)
    if (res.success) {
      message.success(`拨测成功 · ${res.latency_ms ?? 0} ms · 出口 IP: ${res.outbound_ip || '-'} (${res.location || '-'})`)
    } else {
      message.error(`拨测失败: ${res.message}`)
    }
  } catch (err) {
    message.error('拨测异常: ' + formatError(err))
  } finally {
    testingId.value = ''
  }
}

async function toggle(id: string) {
  await desktopApi.toggleOutbound(id)
  await load()
}

async function remove(id: string) {
  await desktopApi.deleteOutbound(id)
  message.success('已删除出站')
  await load()
}

onMounted(load)
</script>
