<template>
  <div class="space-y-4">
    <div class="flex items-center justify-between flex-wrap gap-2">
      <h2 class="text-xl font-semibold">域名与证书管理</h2>
      <div class="flex gap-2 flex-wrap">
        <n-button size="small" @click="load" :disabled="!conn.status.connected">刷新</n-button>
        <n-button size="small" secondary :disabled="!conn.status.connected" @click="openUploadModal">
          上传证书 (PEM)
        </n-button>
        <n-button size="small" type="info" secondary :disabled="!conn.status.connected" @click="openIssueModal">
          API 申请证书 (CF / LuaDNS)
        </n-button>
        <n-button size="small" type="primary" :disabled="!conn.status.connected" @click="openCreate">
          新增域名
        </n-button>
      </div>
    </div>

    <n-data-table :columns="columns" :data="domains" :loading="loading" size="small" />

    <n-card size="small" title="acme.sh 续期管理">
      <template #header-extra>
        <div class="flex gap-2 flex-wrap items-center">
          <n-select
            v-model:value="acmeAccountId"
            :options="acmeAccountOptions"
            size="small"
            class="w-52"
            placeholder="选择帐户"
            @update:value="loadAcmeCerts"
          />
          <n-button size="small" secondary :disabled="!conn.status.connected" @click="showAccountModal = true">
            新增帐户
          </n-button>
          <n-popconfirm
            v-if="currentAcmeAccount && !currentAcmeAccount.is_default"
            @positive-click="deleteAcmeAccount"
          >
            <template #trigger>
              <n-button size="small" type="error" quaternary :disabled="!conn.status.connected">删除帐户</n-button>
            </template>
            确认删除帐户 {{ currentAcmeAccount.name }}？须先移除其全部证书，帐户目录与 cron 条目一并删除。
          </n-popconfirm>
          <n-button size="small" :disabled="!conn.status.connected" @click="loadAcme">刷新</n-button>
        </div>
      </template>

      <div v-if="currentAcmeAccount" class="text-xs text-muted mb-2 break-all">
        {{ currentAcmeAccount.is_default ? '默认帐户（现有布局）' : '独立帐户' }} · slug
        <span class="mono">{{ currentAcmeAccount.slug }}</span> · CA {{ currentAcmeAccount.ca_server }}
        <template v-if="currentAcmeAccount.email">· {{ currentAcmeAccount.email }}</template>
        · 证书 {{ currentAcmeAccount.cert_count }} 张 · config-home
        <span class="mono">{{ currentAcmeAccount.config_home }}</span>
      </div>
      <n-alert v-for="(w, i) in acmeWarnings" :key="i" type="warning" size="small" class="mb-2">{{ w }}</n-alert>
      <n-data-table :columns="acmeColumns" :data="acmeCerts" :loading="acmeLoading" size="small" />
      <div class="text-xs text-muted mt-2">
        状态：已关联 = acme 续期与面板记录都有；仅 acme = 在续期但面板无记录；仅面板 = 面板有记录但不在 acme
        续期列表（手动/上传证书）。移除只停续期，证书文件默认保留。
      </div>
    </n-card>

    <n-modal v-model:show="showModal" preset="card" :title="editingId ? '编辑域名' : '新增域名'" class="w-[620px]">
      <n-form ref="formRef" :model="form" :rules="rules" label-placement="left" label-width="130" size="small">
        <n-form-item label="域名" path="domain" required>
          <n-input v-model:value="form.domain" placeholder="example.com 或 *.example.com" />
        </n-form-item>
        <n-form-item label="类型" required>
          <n-select
            v-model:value="form.type"
            :options="[
              { label: '直连（direct，灰云直达源站）', value: 'direct' },
              { label: 'CDN（cdn，橙云经 Cloudflare 回源）', value: 'cdn' }
            ]"
          />
        </n-form-item>
        <n-form-item label="通配符证书">
          <n-switch v-model:value="form.is_wildcard" />
          <span class="text-xs text-muted ml-2">包含 *.example.com 泛解析</span>
        </n-form-item>

        <n-form-item label="证书路径 (Cert)" path="cert_path" required>
          <div class="w-full space-y-1">
            <n-input
              v-model:value="form.cert_path"
              class="mono"
              placeholder="/etc/nginx/ssl/fullchain.pem"
            />
            <div class="text-xs text-muted">
              服务器上任意绝对路径均可（如 acme.sh --install-cert 安装到的目录），保存时校验证书与私钥配对
            </div>
          </div>
        </n-form-item>
        <n-form-item label="私钥路径 (Key)" path="key_path" required>
          <n-input
            v-model:value="form.key_path"
            class="mono"
            placeholder="/etc/nginx/ssl/privkey.pem"
          />
        </n-form-item>

        <n-form-item label="启用">
          <n-switch v-model:value="form.enabled" />
        </n-form-item>
      </n-form>

      <template #footer>
        <div class="flex justify-end gap-2">
          <n-button size="small" @click="showModal = false">取消</n-button>
          <n-button size="small" type="primary" :loading="saving" @click="save">保存</n-button>
        </div>
      </template>
    </n-modal>

    <n-modal v-model:show="showUploadModal" preset="card" title="上传 TLS 证书与私钥 (PEM)" class="w-[660px]">
      <n-form label-placement="left" label-width="120" size="small">
        <div class="grid grid-cols-2 gap-3">
          <n-form-item label="绑定域名" required>
            <n-input v-model:value="uploadForm.domain" class="mono" placeholder="example.com 或 *.example.com" />
          </n-form-item>
          <n-form-item label="域名类型">
            <n-select
              v-model:value="uploadForm.type"
              :options="[
                { label: '直连（direct，灰云直达源站）', value: 'direct' },
                { label: 'CDN（cdn，橙云经 Cloudflare 回源）', value: 'cdn' }
              ]"
            />
          </n-form-item>
        </div>

        <n-form-item label="证书内容 (PEM)" required>
          <div class="w-full space-y-1.5">
            <input
              type="file"
              accept=".pem,.cer,.crt,.txt"
              class="text-xs text-secondary"
              @change="(e) => onPickPEMFile(e, 'cert')"
            />
            <n-input
              v-model:value="uploadForm.cert_pem"
              type="textarea"
              :rows="5"
              class="mono text-xs"
              placeholder="-----BEGIN CERTIFICATE-----&#10;..."
            />
          </div>
        </n-form-item>

        <n-form-item label="私钥内容 (KEY)" required>
          <div class="w-full space-y-1.5">
            <input
              type="file"
              accept=".key,.pem,.txt"
              class="text-xs text-secondary"
              @change="(e) => onPickPEMFile(e, 'key')"
            />
            <n-input
              v-model:value="uploadForm.key_pem"
              type="textarea"
              :rows="4"
              class="mono text-xs"
              placeholder="-----BEGIN PRIVATE KEY----- / -----BEGIN EC PRIVATE KEY-----&#10;..."
            />
          </div>
        </n-form-item>
      </n-form>

      <template #footer>
        <div class="flex justify-end gap-2">
          <n-button size="small" @click="showUploadModal = false">取消</n-button>
          <n-button size="small" type="primary" :loading="uploading" @click="submitUpload">校验并上传保存</n-button>
        </div>
      </template>
    </n-modal>

    <n-modal v-model:show="showIssueModal" preset="card" title="通过 DNS API 自动申请 ACME 证书" class="w-[660px]">
      <n-form label-placement="left" label-width="135" size="small">
        <n-alert type="info" size="small" class="mb-3">
          服务端将通过 DNS-01 自动完成验证与签发（支持泛域名），并将凭据交由 acme.sh 本地托管用于后续自动续期（面板数据库不落盘您的 API 密钥）。每个帐户独立
          config-home，凭据互不覆盖。
        </n-alert>

        <div class="grid grid-cols-2 gap-3">
          <n-form-item label="ACME 帐户">
            <n-select v-model:value="issueForm.account_id" :options="acmeAccountOptions" placeholder="默认帐户" />
          </n-form-item>
          <n-form-item label="续期 reload 命令">
            <n-select
              v-model:value="issueReloadPreset"
              :options="[
                { label: 'reload nginx + restart xray（推荐）', value: 'nginx-xray' },
                { label: '仅 reload nginx', value: 'nginx' },
                { label: '自定义', value: 'custom' }
              ]"
            />
          </n-form-item>
        </div>
        <n-form-item v-if="issueReloadPreset === 'custom'" label="自定义 reload">
          <n-input v-model:value="issueReloadCustom" class="mono" placeholder="systemctl reload nginx; systemctl restart xray" />
        </n-form-item>
        <div class="text-xs text-muted -mt-1 mb-2">
          stream 模式 xray 自终结 TLS，续期后须重启 xray 才换新证书；http 模式 reload nginx 即可。
        </div>

        <div class="grid grid-cols-2 gap-3">
          <n-form-item label="申请域名" required>
            <n-input v-model:value="issueForm.domain" class="mono" placeholder="example.com 或 *.example.com" />
          </n-form-item>
          <n-form-item label="域名类型">
            <n-select
              v-model:value="issueForm.type"
              :options="[
                { label: '直连（direct，灰云直达源站）', value: 'direct' },
                { label: 'CDN（cdn，橙云经 Cloudflare 回源）', value: 'cdn' }
              ]"
            />
          </n-form-item>
        </div>

        <div class="grid grid-cols-2 gap-3">
          <n-form-item label="同时申请泛域名">
            <n-switch v-model:value="issueForm.include_wildcard" />
            <span class="text-xs text-muted ml-2">包含 *.域名</span>
          </n-form-item>
          <n-form-item label="强制重签">
            <n-switch v-model:value="issueForm.force" />
          </n-form-item>
        </div>

        <div class="grid grid-cols-2 gap-3">
          <n-form-item label="DNS 服务商" required>
            <n-select
              v-model:value="issueForm.provider"
              :options="[
                { label: 'Cloudflare (dns_cf)', value: 'cf' },
                { label: 'LuaDNS (dns_lua)', value: 'luadns' }
              ]"
            />
          </n-form-item>
          <n-form-item label="CA 机构">
            <n-select
              v-model:value="issueForm.ca_server"
              :options="[
                { label: 'Let\'s Encrypt (推荐，免 EAB)', value: 'letsencrypt' },
                { label: 'ZeroSSL (需填邮箱)', value: 'zerossl' }
              ]"
            />
          </n-form-item>
        </div>

        <n-form-item label="账户/续期邮箱" :required="issueForm.ca_server === 'zerossl'">
          <n-input v-model:value="issueForm.email" placeholder="Let's Encrypt 可选；ZeroSSL 必填" />
        </n-form-item>

        <template v-if="issueForm.provider === 'cf'">
          <n-form-item label="CF 鉴权方式">
            <n-radio-group v-model:value="cfAuthMode" size="small">
              <n-radio-button value="token">Scoped API Token (推荐)</n-radio-button>
              <n-radio-button value="key">Global API Key + Email</n-radio-button>
            </n-radio-group>
          </n-form-item>
          <n-form-item v-if="cfAuthMode === 'token'" label="CF_Token" required>
            <n-input
              v-model:value="issueForm.cf_token"
              type="password"
              show-password-on="click"
              class="mono"
              placeholder="需具备 Zone -> DNS -> Edit 权限"
            />
          </n-form-item>
          <template v-else>
            <n-form-item label="CF_Email" required>
              <n-input v-model:value="issueForm.cf_email" class="mono" placeholder="Cloudflare 登录邮箱" />
            </n-form-item>
            <n-form-item label="CF_Key" required>
              <n-input
                v-model:value="issueForm.cf_key"
                type="password"
                show-password-on="click"
                class="mono"
                placeholder="Cloudflare Global API Key"
              />
            </n-form-item>
          </template>
          <n-form-item label="CF_Zone_ID (可选)">
            <n-input v-model:value="issueForm.cf_zone_id" class="mono" placeholder="单域名 Token 若限制查询域列表可填" />
          </n-form-item>
        </template>

        <template v-else>
          <n-form-item label="LuaDNS 邮箱" required>
            <n-input v-model:value="issueForm.lua_email" class="mono" placeholder="LUA_Email" />
          </n-form-item>
          <n-form-item label="LuaDNS API Key" required>
            <n-input
              v-model:value="issueForm.lua_key"
              type="password"
              show-password-on="click"
              class="mono"
              placeholder="LUA_Key"
            />
          </n-form-item>
        </template>

        <div v-if="issueOutput" class="mt-2">
          <div class="text-xs text-muted mb-1">签发日志：</div>
          <pre class="p-2.5 rounded surface-code border border-subtle mono text-xs max-h-40 overflow-auto whitespace-pre-wrap">{{ issueOutput }}</pre>
        </div>
      </n-form>

      <template #footer>
        <div class="flex justify-end gap-2">
          <n-button size="small" @click="showIssueModal = false">关闭</n-button>
          <n-button size="small" type="primary" :loading="issuing" @click="submitIssue">立即申请并绑定</n-button>
        </div>
      </template>
    </n-modal>

    <n-modal v-model:show="showAccountModal" preset="card" title="新增 ACME 帐户" class="w-[560px]">
      <n-form label-placement="left" label-width="110" size="small">
        <n-alert type="info" size="small" class="mb-3">
          新帐户有独立的 config-home/cert-home（cert_dir/accounts/&lt;slug&gt;）与续期 cron，DNS
          凭据只存该帐户的 acme.sh account.conf，面板数据库不存凭据。
        </n-alert>
        <n-form-item label="帐户名称" required>
          <n-input v-model:value="accountForm.name" placeholder="如 CF 第二帐户" />
        </n-form-item>
        <n-form-item label="slug">
          <div class="w-full space-y-1">
            <n-input v-model:value="accountForm.slug" class="mono" placeholder="留空按名称派生，如 cf2" />
            <div class="text-xs text-muted">小写字母/数字/连字符，决定帐户目录名；中文名称请手填。</div>
          </div>
        </n-form-item>
        <div class="grid grid-cols-2 gap-3">
          <n-form-item label="默认 CA">
            <n-select
              v-model:value="accountForm.ca_server"
              :options="[
                { label: 'Let\'s Encrypt', value: 'letsencrypt' },
                { label: 'ZeroSSL', value: 'zerossl' }
              ]"
            />
          </n-form-item>
          <n-form-item label="邮箱备注">
            <n-input v-model:value="accountForm.email" placeholder="签发时默认带入" />
          </n-form-item>
        </div>
      </n-form>
      <template #footer>
        <div class="flex justify-end gap-2">
          <n-button size="small" @click="showAccountModal = false">取消</n-button>
          <n-button size="small" type="primary" :loading="accountSaving" @click="submitAccount">创建帐户</n-button>
        </div>
      </template>
    </n-modal>

    <n-modal v-model:show="showRemoveModal" preset="card" title="移除 acme 续期" class="w-[560px]">
      <div class="space-y-3 text-sm">
        <div>
          确认把 <span class="mono font-medium">{{ removeTarget?.domain }}</span> 从 acme.sh
          续期列表移除？过期不续费即此操作：cron 不再续期，证书文件默认保留，现网不受影响。
        </div>
        <n-checkbox v-model:checked="removeForm.delete_panel_record" :disabled="!removeTarget?.panel_domain_id">
          同时删除面板域名记录{{ removeTarget?.panel_domain ? `（${removeTarget.panel_domain}）` : '' }}（被入站/订阅/API
          反代引用时后端拒绝并点名）
        </n-checkbox>
        <div>
          <n-checkbox v-model:checked="removeForm.delete_files">
            同时删除证书文件（仅限该帐户 cert-home 内，cert-home 外的安装路径保留）
          </n-checkbox>
        </div>
      </div>
      <template #footer>
        <div class="flex justify-end gap-2">
          <n-button size="small" @click="showRemoveModal = false">取消</n-button>
          <n-button size="small" type="error" :loading="removing" @click="submitRemove">确认移除</n-button>
        </div>
      </template>
    </n-modal>

    <n-modal v-model:show="showReloadModal" preset="card" title="编辑续期 reload 命令" class="w-[600px]">
      <n-form label-placement="left" label-width="110" size="small">
        <n-alert type="warning" size="small" class="mb-3">
          保存走 acme.sh --install-cert：会把证书文件重新拷贝到现有安装路径，并立即执行一次该命令。
        </n-alert>
        <n-form-item label="域名">
          <span class="mono">{{ reloadTarget?.domain }}</span>
        </n-form-item>
        <n-form-item label="预设">
          <n-radio-group v-model:value="reloadPreset" size="small">
            <n-radio-button value="nginx-xray">reload nginx + restart xray</n-radio-button>
            <n-radio-button value="nginx">仅 reload nginx</n-radio-button>
            <n-radio-button value="custom">自定义</n-radio-button>
          </n-radio-group>
        </n-form-item>
        <n-form-item label="reload 命令">
          <n-input
            v-model:value="reloadCmdInput"
            class="mono"
            type="textarea"
            :rows="2"
            :readonly="reloadPreset !== 'custom'"
            placeholder="systemctl reload nginx; systemctl restart xray"
          />
        </n-form-item>
      </n-form>
      <template #footer>
        <div class="flex justify-end gap-2">
          <n-button size="small" @click="showReloadModal = false">取消</n-button>
          <n-button size="small" type="primary" :loading="reloadSaving" @click="submitReload">保存并立即执行一次</n-button>
        </div>
      </template>
    </n-modal>
  </div>
</template>

<script setup lang="ts">
import { computed, h, onMounted, reactive, ref, watch } from 'vue'
import { NButton, NPopconfirm, NSpace, NTag, type DataTableColumns, type FormInst, type FormRules } from 'naive-ui'
import { useFeedback } from '@/utils/feedback'
import { desktopApi, formatError } from '@/api/client'
import type { AcmeAccountDTO, AcmeCertDTO, DomainDTO, DomainType } from '@/api/types'
import { useConnectionStore } from '@/stores/connection'

const conn = useConnectionStore()
const message = useFeedback()

const domains = ref<DomainDTO[]>([])
const loading = ref(false)
const saving = ref(false)

const showModal = ref(false)
const editingId = ref('')

const showUploadModal = ref(false)
const uploading = ref(false)
const uploadForm = reactive({
  domain: '',
  type: 'direct' as 'direct' | 'cdn',
  cert_pem: '',
  key_pem: ''
})

const showIssueModal = ref(false)
const issuing = ref(false)
const issueOutput = ref('')
const cfAuthMode = ref<'token' | 'key'>('token')
const issueReloadPreset = ref<'nginx-xray' | 'nginx' | 'custom'>('nginx-xray')
const issueReloadCustom = ref('')
const issueForm = reactive({
  account_id: '',
  domain: '',
  include_wildcard: true,
  type: 'direct' as 'direct' | 'cdn',
  provider: 'cf' as 'cf' | 'luadns',
  cf_token: '',
  cf_key: '',
  cf_email: '',
  cf_zone_id: '',
  lua_key: '',
  lua_email: '',
  ca_server: 'letsencrypt' as 'letsencrypt' | 'zerossl',
  email: '',
  force: false
})

const form = reactive({
  domain: '',
  type: 'direct' as DomainType,
  is_wildcard: false,
  cert_path: '',
  key_path: '',
  enabled: true
})

const formRef = ref<FormInst | null>(null)

// 域名仅做基本格式校验（允许可选的 *. 泛域名前缀），不做 DNS 解析
const domainPattern = /^(\*\.)?[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)*$/
const rules: FormRules = {
  domain: [
    { required: true, message: '请填写域名', trigger: ['blur', 'input'] },
    {
      validator: (_rule, value) => {
        const v = String(value || '').trim()
        return domainPattern.test(v) || new Error('域名格式不正确，如 example.com 或 *.example.com')
      },
      trigger: ['blur', 'input']
    }
  ],
  // direct/cdn 均须证书，xray 自终结 TLS（nginx stream 按 SNI 直通），必须有证书与私钥路径
  cert_path: {
    validator: (_rule, value) => {
      if (form.type !== 'direct' && form.type !== 'cdn') return true
      return !!String(value || '').trim() || new Error('请填写证书路径')
    },
    trigger: ['blur', 'input']
  },
  key_path: {
    validator: (_rule, value) => {
      if (form.type !== 'direct' && form.type !== 'cdn') return true
      return !!String(value || '').trim() || new Error('请填写私钥路径')
    },
    trigger: ['blur', 'input']
  }
}

function certStatusTag(d: DomainDTO) {
  if (!d.has_cert) {
    return h(NTag, { size: 'small', type: 'error' }, () => '未检测到有效证书')
  }
  const days = d.days_to_expiry ?? 0
  const dateStr = d.cert_expiry_date ? d.cert_expiry_date.slice(0, 10) : ''
  const tagType = days <= 0 ? 'error' : days <= 30 ? 'warning' : 'success'
  return h(NTag, { size: 'small', type: tagType }, () => `${dateStr} (剩 ${days} 天)`)
}

const columns: DataTableColumns<DomainDTO> = [
  {
    title: '域名',
    key: 'domain',
    width: 210,
    render: (r) =>
      h(NSpace, { size: 6, align: 'center' }, () => [
        h('span', { class: 'mono font-medium' }, r.domain),
        r.is_wildcard ? h(NTag, { size: 'tiny', type: 'info' }, () => '通配符') : null
      ])
  },
  {
    title: '类型',
    key: 'type',
    width: 90,
    render: (r) => {
      const label = r.type === 'direct' ? '直连' : 'CDN'
      return h(NTag, { size: 'small', bordered: false }, () => label)
    }
  },
  {
    title: '证书 / 到期状态',
    key: 'expiry',
    width: 200,
    render: (r) => certStatusTag(r)
  },
  {
    title: '证书路径 / 签发者',
    key: 'issuer',
    ellipsis: { tooltip: true },
    render: (r) => r.cert_issuer || r.cert_path || '-'
  },
  {
    title: '状态',
    key: 'enabled',
    width: 75,
    render: (r) => h(NTag, { size: 'small', type: r.enabled ? 'success' : 'default' }, () => (r.enabled ? '启用' : '停用'))
  },
  {
    title: '操作',
    key: 'actions',
    width: 210,
    render: (r) =>
      h(NSpace, { size: 'small' }, () => [
        h(NButton, { size: 'tiny', onClick: () => openEdit(r) }, () => '编辑'),
        h(NButton, { size: 'tiny', onClick: () => toggle(r) }, () => (r.enabled ? '停用' : '启用')),
        h(
          NPopconfirm,
          { onPositiveClick: () => remove(r.id) },
          {
            trigger: () => h(NButton, { size: 'tiny', type: 'error', quaternary: true }, () => '删除'),
            default: () => `确认删除域名 ${r.domain}？`
          }
        )
      ])
  }
]

async function load() {
  if (!conn.status.connected) return
  loading.value = true
  try {
    const res = await desktopApi.listDomains()
    domains.value = res.domains
  } catch (err) {
    message.error('加载域名列表失败: ' + formatError(err))
  } finally {
    loading.value = false
  }
  await loadAcme()
}

// ===== acme.sh 续期管理 =====
const RELOAD_NGINX = 'systemctl reload nginx'
const RELOAD_NGINX_XRAY = 'systemctl reload nginx; systemctl restart xray'

const acmeAccounts = ref<AcmeAccountDTO[]>([])
const acmeAccountId = ref('')
const acmeCerts = ref<AcmeCertDTO[]>([])
const acmeWarnings = ref<string[]>([])
const acmeLoading = ref(false)

const acmeAccountOptions = computed(() =>
  acmeAccounts.value.map((a) => ({
    label: `${a.name}（${a.slug}${a.is_default ? '，默认' : ''}，${a.cert_count} 张）`,
    value: a.id
  }))
)
const currentAcmeAccount = computed(() => acmeAccounts.value.find((a) => a.id === acmeAccountId.value) || null)

function acmeStatusTag(c: AcmeCertDTO) {
  if (c.status === 'linked') return h(NTag, { size: 'small', type: 'success' }, () => '已关联')
  if (c.status === 'acme_only') return h(NTag, { size: 'small', type: 'warning' }, () => '仅 acme')
  return h(NTag, { size: 'small' }, () => '仅面板')
}

const acmeColumns: DataTableColumns<AcmeCertDTO> = [
  {
    title: '域名',
    key: 'domain',
    width: 200,
    render: (r) =>
      h('div', { class: 'space-y-0.5' }, [
        h('div', { class: 'mono font-medium break-all' }, r.domain),
        r.san_domains ? h('div', { class: 'text-xs text-muted break-all' }, r.san_domains) : null
      ])
  },
  { title: '状态', key: 'status', width: 85, render: (r) => acmeStatusTag(r) },
  {
    title: 'CA / 密钥',
    key: 'ca',
    width: 130,
    render: (r) => [r.ca, r.key_length].filter(Boolean).join(' / ') || '-'
  },
  {
    title: '到期',
    key: 'expiry',
    width: 150,
    render: (r) => {
      if (!r.cert_expiry_date) return '-'
      const days = r.days_to_expiry ?? 0
      const type = days <= 0 ? 'error' : days <= 30 ? 'warning' : 'success'
      return h(NTag, { size: 'small', type }, () => `${r.cert_expiry_date!.slice(0, 10)} (剩 ${days} 天)`)
    }
  },
  {
    title: '下次续期',
    key: 'next_renew',
    width: 110,
    render: (r) => (r.next_renew_at ? r.next_renew_at.slice(0, 10) : '-')
  },
  {
    title: 'reload 命令',
    key: 'reload_cmd',
    ellipsis: { tooltip: true },
    render: (r) => h('span', { class: 'mono text-xs' }, r.reload_cmd || '-')
  },
  {
    title: '安装路径',
    key: 'install_path',
    ellipsis: { tooltip: true },
    render: (r) => h('span', { class: 'mono text-xs' }, r.real_fullchain_path || r.cert_dir || '-')
  },
  {
    title: '操作',
    key: 'actions',
    width: 150,
    render: (r) =>
      r.status === 'panel_only'
        ? h('span', { class: 'text-xs text-muted' }, '不在续期列表')
        : h(NSpace, { size: 'small' }, () => [
            h(NButton, { size: 'tiny', onClick: () => openReload(r) }, () => 'reload'),
            h(NButton, { size: 'tiny', type: 'error', quaternary: true, onClick: () => openRemove(r) }, () => '移除')
          ])
  }
]

async function loadAcme() {
  if (!conn.status.connected) return
  try {
    const res = await desktopApi.listAcmeAccounts()
    acmeAccounts.value = res.accounts
    if (!acmeAccounts.value.some((a) => a.id === acmeAccountId.value)) {
      acmeAccountId.value = acmeAccounts.value.find((a) => a.is_default)?.id || acmeAccounts.value[0]?.id || ''
    }
    if (!issueForm.account_id) {
      issueForm.account_id = acmeAccounts.value.find((a) => a.is_default)?.id || ''
    }
  } catch (err) {
    message.error('加载 ACME 帐户失败: ' + formatError(err))
    return
  }
  await loadAcmeCerts()
}

async function loadAcmeCerts() {
  if (!conn.status.connected || !acmeAccountId.value) return
  acmeLoading.value = true
  try {
    const res = await desktopApi.listAcmeCerts(acmeAccountId.value)
    acmeCerts.value = res.certs
    acmeWarnings.value = res.warnings || []
  } catch (err) {
    message.error('加载 acme 续期列表失败: ' + formatError(err))
  } finally {
    acmeLoading.value = false
  }
}

const showAccountModal = ref(false)
const accountSaving = ref(false)
const accountForm = reactive({
  name: '',
  slug: '',
  ca_server: 'letsencrypt' as 'letsencrypt' | 'zerossl',
  email: ''
})

async function submitAccount() {
  if (!accountForm.name.trim()) {
    message.warning('请填写帐户名称')
    return
  }
  accountSaving.value = true
  try {
    const acct = await desktopApi.createAcmeAccount({
      name: accountForm.name.trim(),
      slug: accountForm.slug.trim(),
      ca_server: accountForm.ca_server,
      email: accountForm.email.trim()
    })
    showAccountModal.value = false
    Object.assign(accountForm, { name: '', slug: '', ca_server: 'letsencrypt', email: '' })
    message.success(`帐户 ${acct.name} 已创建，签发时选择该帐户即可`)
    acmeAccountId.value = acct.id
    await loadAcme()
  } catch (err) {
    message.error('创建帐户失败: ' + formatError(err))
  } finally {
    accountSaving.value = false
  }
}

async function deleteAcmeAccount() {
  if (!currentAcmeAccount.value) return
  try {
    await desktopApi.deleteAcmeAccount(currentAcmeAccount.value.id)
    message.success('帐户已删除')
    acmeAccountId.value = ''
    await loadAcme()
  } catch (err) {
    message.error('删除帐户失败: ' + formatError(err))
  }
}

const showRemoveModal = ref(false)
const removing = ref(false)
const removeTarget = ref<AcmeCertDTO | null>(null)
const removeForm = reactive({ delete_panel_record: false, delete_files: false })

function openRemove(c: AcmeCertDTO) {
  removeTarget.value = c
  Object.assign(removeForm, { delete_panel_record: false, delete_files: false })
  showRemoveModal.value = true
}

async function submitRemove() {
  if (!removeTarget.value) return
  removing.value = true
  try {
    const res = await desktopApi.removeAcmeCert({
      account_id: acmeAccountId.value,
      domain: removeTarget.value.domain,
      delete_panel_record: removeForm.delete_panel_record,
      delete_files: removeForm.delete_files
    })
    showRemoveModal.value = false
    message.success(
      `${res.domain} 已移出续期列表${res.panel_record_deleted ? '，面板记录已删' : ''}${res.files_deleted ? '，证书文件已删' : ''}`
    )
    await load()
  } catch (err) {
    message.error('移除失败: ' + formatError(err))
  } finally {
    removing.value = false
  }
}

const showReloadModal = ref(false)
const reloadSaving = ref(false)
const reloadTarget = ref<AcmeCertDTO | null>(null)
const reloadPreset = ref<'nginx-xray' | 'nginx' | 'custom'>('nginx-xray')
const reloadCmdInput = ref('')

watch(reloadPreset, (preset) => {
  if (preset === 'nginx') reloadCmdInput.value = RELOAD_NGINX
  if (preset === 'nginx-xray') reloadCmdInput.value = RELOAD_NGINX_XRAY
})

function openReload(c: AcmeCertDTO) {
  reloadTarget.value = c
  reloadCmdInput.value = c.reload_cmd || RELOAD_NGINX_XRAY
  reloadPreset.value =
    reloadCmdInput.value === RELOAD_NGINX ? 'nginx' : reloadCmdInput.value === RELOAD_NGINX_XRAY ? 'nginx-xray' : 'custom'
  showReloadModal.value = true
}

async function submitReload() {
  if (!reloadTarget.value) return
  if (!reloadCmdInput.value.trim()) {
    message.warning('reload 命令不能为空')
    return
  }
  reloadSaving.value = true
  try {
    await desktopApi.updateAcmeReloadCmd({
      account_id: acmeAccountId.value,
      domain: reloadTarget.value.domain,
      reload_cmd: reloadCmdInput.value.trim()
    })
    showReloadModal.value = false
    message.success('reload 命令已保存并执行一次')
    await loadAcmeCerts()
  } catch (err) {
    message.error('保存 reload 命令失败: ' + formatError(err))
  } finally {
    reloadSaving.value = false
  }
}

function openCreate() {
  editingId.value = ''
  Object.assign(form, {
    domain: '',
    type: 'direct' as DomainType,
    is_wildcard: false,
    cert_path: '',
    key_path: '',
    enabled: true
  })
  showModal.value = true
}

function openEdit(d: DomainDTO) {
  editingId.value = d.id
  Object.assign(form, {
    domain: d.domain,
    type: d.type,
    is_wildcard: d.is_wildcard,
    cert_path: d.cert_path,
    key_path: d.key_path,
    enabled: d.enabled
  })
  showModal.value = true
}

async function save() {
  try {
    await formRef.value?.validate()
  } catch {
    return
  }
  saving.value = true
  try {
    const payload = {
      domain: form.domain.trim(),
      type: form.type,
      is_wildcard: form.is_wildcard,
      cert_path: form.cert_path.trim(),
      key_path: form.key_path.trim(),
      enabled: form.enabled
    }
    if (editingId.value) {
      await desktopApi.updateDomain(editingId.value, payload)
    } else {
      await desktopApi.createDomain(payload)
    }
    showModal.value = false
    message.success('域名已保存')
    await load()
  } catch (err) {
    message.error('保存失败: ' + formatError(err))
  } finally {
    saving.value = false
  }
}

async function toggle(d: DomainDTO) {
  try {
    await desktopApi.updateDomain(d.id, {
      domain: d.domain,
      type: d.type,
      is_wildcard: d.is_wildcard,
      cert_path: d.cert_path,
      key_path: d.key_path,
      enabled: !d.enabled
    })
    await load()
  } catch (err) {
    message.error('切换状态失败: ' + formatError(err))
  }
}

async function remove(id: string) {
  try {
    await desktopApi.deleteDomain(id)
    message.success('域名已删除')
    await load()
  } catch (err) {
    message.error('删除失败: ' + formatError(err))
  }
}

function openUploadModal() {
  Object.assign(uploadForm, {
    domain: '',
    type: 'direct' as 'direct' | 'cdn',
    cert_pem: '',
    key_pem: ''
  })
  showUploadModal.value = true
}

async function onPickPEMFile(ev: Event, target: 'cert' | 'key') {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  const text = await file.text()
  if (target === 'cert') {
    uploadForm.cert_pem = text
  } else {
    uploadForm.key_pem = text
  }
}

async function submitUpload() {
  if (!uploadForm.domain.trim() || !uploadForm.cert_pem.trim() || !uploadForm.key_pem.trim()) {
    message.warning('请填写域名并上传/粘贴证书和私钥内容')
    return
  }
  uploading.value = true
  try {
    const dom = await desktopApi.uploadDomainCert({
      domain: uploadForm.domain.trim(),
      type: uploadForm.type,
      cert_pem: uploadForm.cert_pem,
      key_pem: uploadForm.key_pem
    })
    showUploadModal.value = false
    message.success(`证书 ${dom.domain} 上传并校验通过`)
    await load()
  } catch (err) {
    message.error('上传证书失败: ' + formatError(err))
  } finally {
    uploading.value = false
  }
}

function openIssueModal() {
  issueOutput.value = ''
  showIssueModal.value = true
}

async function submitIssue() {
  if (!issueForm.domain.trim()) {
    message.warning('请填写待申请证书的域名')
    return
  }
  issuing.value = true
  issueOutput.value = ''
  try {
    const res = await desktopApi.issueDomainCert({
      account_id: issueForm.account_id,
      reload_cmd:
        issueReloadPreset.value === 'nginx'
          ? RELOAD_NGINX
          : issueReloadPreset.value === 'custom'
            ? issueReloadCustom.value.trim()
            : RELOAD_NGINX_XRAY,
      domain: issueForm.domain.trim(),
      include_wildcard: issueForm.include_wildcard,
      type: issueForm.type,
      provider: issueForm.provider,
      cf_token: issueForm.provider === 'cf' && cfAuthMode.value === 'token' ? issueForm.cf_token.trim() : '',
      cf_key: issueForm.provider === 'cf' && cfAuthMode.value === 'key' ? issueForm.cf_key.trim() : '',
      cf_email: issueForm.provider === 'cf' && cfAuthMode.value === 'key' ? issueForm.cf_email.trim() : '',
      cf_zone_id: issueForm.provider === 'cf' ? issueForm.cf_zone_id.trim() : '',
      lua_key: issueForm.provider === 'luadns' ? issueForm.lua_key.trim() : '',
      lua_email: issueForm.provider === 'luadns' ? issueForm.lua_email.trim() : '',
      ca_server: issueForm.ca_server,
      email: issueForm.email.trim(),
      force: issueForm.force
    })
    issueOutput.value = res.output || '签发成功'
    for (const w of res.warnings || []) {
      message.warning(w)
    }
    message.success(
      res.reused_existing
        ? `域名 ${res.domain.domain} 已有有效证书，已同步导入`
        : `域名 ${res.domain.domain} 证书申请并配置成功`
    )
    await load()
  } catch (err) {
    const msg = formatError(err)
    issueOutput.value = msg
    message.error('申请证书失败: ' + msg)
  } finally {
    issuing.value = false
  }
}

watch(
  () => conn.status.profile_id,
  (id) => {
    if (id && conn.status.connected) {
      load()
    }
  }
)

onMounted(load)
</script>
