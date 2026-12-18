<template>
  <div class="space-y-4">
    <div class="flex items-center justify-between">
      <div>
        <h2 class="text-xl font-semibold">节点连接管理</h2>
        <p class="text-xs text-muted mt-0.5">
          敏感凭据（API Token、SSH 密码与私钥口令）均保存在系统 Keyring 中，本地配置文件仅存连接元数据。
        </p>
      </div>
      <div class="flex gap-2">
        <n-button secondary :disabled="conn.status.connected || conn.deploying" @click="openDeployNew">部署节点</n-button>
        <n-button type="primary" @click="openCreate">新增节点 Profile</n-button>
      </div>
    </div>

    <n-grid :cols="2" :x-gap="12" :y-gap="12" responsive="screen" item-responsive>
      <n-grid-item v-for="p in conn.profiles" :key="p.id" span="2 m:1">
        <n-card size="small" :title="p.name">
          <template #header-extra>
            <n-tag
              v-if="conn.status.connected && conn.status.profile_id === p.id"
              type="success"
              size="small"
            >
              已连接 · {{ conn.status.latency_ms }} ms
            </n-tag>
            <n-tag v-else size="small" :bordered="false">
              {{ p.mode === 'ssh_tunnel' ? 'SSH 隧道' : 'HTTPS 直连' }}
            </n-tag>
          </template>

          <div class="space-y-1.5 text-xs text-secondary">
            <template v-if="p.mode === 'ssh_tunnel'">
              <div>SSH 目标：<span class="mono">{{ p.ssh_user }}@{{ p.ssh_host }}:{{ p.ssh_port }}</span></div>
              <div>远端服务：<span class="mono">{{ p.remote_bind_host }}:{{ p.remote_panel_port }}</span>（认证：{{ p.ssh_auth_type }}）</div>
              <div v-if="p.ssh_fingerprint" class="truncate">
                TOFU 指纹：<span class="mono text-muted">{{ p.ssh_fingerprint }}</span>
              </div>
            </template>
            <template v-else>
              <div>直连地址：<span class="mono">{{ p.direct_url }}</span></div>
            </template>
            <div class="flex gap-2 pt-1">
              <n-tag size="tiny" :type="p.has_api_token ? 'success' : 'warning'">
                {{ p.has_api_token ? 'API Token 已保存' : '缺少 Token' }}
              </n-tag>
            </div>
          </div>

          <template #action>
            <div class="flex justify-end gap-2">
              <n-button
                size="small"
                type="primary"
                :loading="conn.connecting"
                @click="connectNode(p.id)"
              >
                连接
              </n-button>
              <n-button
                v-if="p.mode === 'ssh_tunnel' && !(conn.status.connected && conn.status.profile_id === p.id)"
                size="small"
                secondary
                :disabled="conn.status.connected || (conn.deploying && deployProfileId === p.id)"
                :loading="conn.deploying && deployProfileId === p.id"
                @click="openDeploy(p)"
              >
                部署后端
              </n-button>
              <n-button size="small" secondary @click="openEdit(p)">编辑</n-button>
              <n-popconfirm @positive-click="removeNode(p.id)">
                <template #trigger>
                  <n-button size="small" type="error" quaternary>删除</n-button>
                </template>
                确定删除节点「{{ p.name }}」及其本地凭据？
              </n-popconfirm>
            </div>
          </template>
        </n-card>
      </n-grid-item>
    </n-grid>

    <n-empty v-if="conn.profiles.length === 0" description="暂无服务器节点，点击右上角新增" />

    <n-modal v-model:show="showModal" preset="card" :title="editingId ? '编辑节点 Profile' : '新增节点 Profile'" class="w-[620px]">
      <n-form ref="formRef" :model="form" :rules="rules" label-placement="left" label-width="130" size="small">
        <n-form-item label="节点名称" required>
          <n-input v-model:value="form.name" placeholder="例如：东京中转机 / 美西落地机" />
        </n-form-item>

        <n-form-item label="连接模式">
          <n-radio-group v-model:value="form.mode">
            <n-radio-button value="ssh_tunnel">内置 SSH 隧道（推荐）</n-radio-button>
            <n-radio-button value="direct">HTTPS / 本地直连</n-radio-button>
          </n-radio-group>
        </n-form-item>

        <template v-if="form.mode === 'ssh_tunnel'">
          <n-form-item label="SSH 主机" path="ssh_host" required>
            <n-input v-model:value="form.ssh_host" placeholder="VPS 公网 IP 或域名" />
          </n-form-item>
          <n-form-item label="SSH 端口" path="ssh_port" required>
            <n-input-number v-model:value="form.ssh_port" :min="1" :max="65535" class="w-32" />
          </n-form-item>
          <n-form-item label="SSH 用户" path="ssh_user" required>
            <n-input v-model:value="form.ssh_user" placeholder="root" />
          </n-form-item>
          <n-form-item label="SSH 认证方式">
            <n-select
              v-model:value="form.ssh_auth_type"
              :options="sshAuthOptions"
            />
          </n-form-item>
          <n-form-item v-if="form.ssh_auth_type === 'key_file'" label="私钥文件路径">
            <n-input v-model:value="form.ssh_key_path" placeholder="~/.ssh/id_ed25519（留空自动探测）" />
          </n-form-item>
          <n-form-item v-if="form.ssh_auth_type === 'key_pem'" label="私钥 PEM">
            <n-input
              v-model:value="secrets.ssh_key_pem"
              type="textarea"
              :rows="3"
              :placeholder="form.has_ssh_key_pem ? '已保存（留空保持不变）' : '-----BEGIN OPENSSH PRIVATE KEY-----'"
            />
          </n-form-item>
          <n-form-item v-if="form.ssh_auth_type === 'key_file' || form.ssh_auth_type === 'key_pem'" label="私钥口令 (可选)">
            <n-input
              v-model:value="secrets.ssh_key_passphrase"
              type="password"
              show-password-on="click"
              :placeholder="form.has_ssh_key_passphrase ? '已保存（留空保持不变）' : '无口令请留空'"
            />
          </n-form-item>
          <n-form-item v-if="form.ssh_auth_type === 'password' || form.ssh_auth_type === 'keyboard_interactive'" label="SSH 密码">
            <n-input
              v-model:value="secrets.ssh_password"
              type="password"
              show-password-on="click"
              :placeholder="form.has_ssh_password ? '已保存（留空保持不变）' : '输入 SSH 登录密码'"
            />
          </n-form-item>
          <n-form-item label="远端监听地址">
            <div class="flex gap-2 w-full">
              <n-input v-model:value="form.remote_bind_host" placeholder="127.0.0.1" class="flex-1" />
              <n-input-number v-model:value="form.remote_panel_port" :min="1" :max="65535" class="w-32" />
            </div>
          </n-form-item>
          <n-form-item v-if="form.ssh_fingerprint" label="TOFU 指纹">
            <div class="flex items-center gap-2 w-full">
              <n-input :value="form.ssh_fingerprint" readonly class="mono" />
              <n-button size="small" @click="form.ssh_fingerprint = ''">重置</n-button>
            </div>
          </n-form-item>
        </template>

        <template v-else>
          <n-form-item label="面板服务 URL" required>
            <n-input v-model:value="form.direct_url" placeholder="https://panel.example.com" />
          </n-form-item>
          <n-form-item label="允许明文 HTTP">
            <n-switch v-model:value="form.allow_insecure_http" />
            <span class="text-xs text-muted ml-2">仅建议测试环境开启，公网推荐 HTTPS 或 SSH 隧道</span>
          </n-form-item>
        </template>

        <n-form-item label="API Bearer Token" :required="form.mode === 'direct' && !form.has_api_token">
          <n-input
            v-model:value="secrets.api_token"
            type="password"
            show-password-on="click"
            :placeholder="form.has_api_token ? '已保存在 Keyring（留空保持不变）' : (form.mode === 'ssh_tunnel' ? '可留空，部署后端后自动填入' : 'xrp_...')"
          />
        </n-form-item>
      </n-form>

      <template #footer>
        <div class="flex justify-end gap-2">
          <n-button @click="showModal = false">取消</n-button>
          <n-button type="primary" :loading="saving" @click="save">保存</n-button>
        </div>
      </template>
    </n-modal>

    <n-modal
      v-model:show="showDeployModal"
      preset="card"
      title="部署后端 API"
      class="w-[640px]"
      @update:show="(v: boolean) => { if (!v) stopDeployTimer() }"
    >
      <div class="space-y-3 text-sm">
        <template v-if="deployMode === 'new' && !deployTarget">
          <div class="text-xs text-muted">
            填写 SSH 目标后开始部署：先新建一个 SSH 节点（不填 Token），再经 SSH 执行
            <span class="mono">install.sh install</span>：预检后从 GitHub Release 下载二进制并安装，需 root 或免密 sudo，耗时几分钟；装完自动保存初始 Token 并连接。
          </div>
          <n-form ref="deployFormRef" :model="deployForm" :rules="deployRules" label-placement="left" label-width="130" size="small">
            <n-form-item label="节点名称">
              <n-input v-model:value="deployForm.name" placeholder="留空自动用 用户@主机 生成" />
            </n-form-item>
            <n-form-item label="SSH 主机" path="ssh_host" required>
              <n-input v-model:value="deployForm.ssh_host" placeholder="VPS 公网 IP 或域名" />
            </n-form-item>
            <n-form-item label="SSH 端口" path="ssh_port" required>
              <n-input-number v-model:value="deployForm.ssh_port" :min="1" :max="65535" class="w-32" />
            </n-form-item>
            <n-form-item label="SSH 用户" path="ssh_user" required>
              <n-input v-model:value="deployForm.ssh_user" placeholder="root" />
            </n-form-item>
            <n-form-item label="SSH 认证方式">
              <n-select v-model:value="deployForm.ssh_auth_type" :options="sshAuthOptions" />
            </n-form-item>
            <n-form-item v-if="deployForm.ssh_auth_type === 'key_file'" label="私钥文件路径">
              <n-input v-model:value="deployForm.ssh_key_path" placeholder="~/.ssh/id_ed25519（留空自动探测）" />
            </n-form-item>
            <n-form-item v-if="deployForm.ssh_auth_type === 'key_pem'" label="私钥 PEM">
              <n-input
                v-model:value="deploySecrets.ssh_key_pem"
                type="textarea"
                :rows="3"
                placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
              />
            </n-form-item>
            <n-form-item v-if="deployForm.ssh_auth_type === 'key_file' || deployForm.ssh_auth_type === 'key_pem'" label="私钥口令 (可选)">
              <n-input
                v-model:value="deploySecrets.ssh_key_passphrase"
                type="password"
                show-password-on="click"
                placeholder="无口令请留空"
              />
            </n-form-item>
            <n-form-item v-if="deployForm.ssh_auth_type === 'password' || deployForm.ssh_auth_type === 'keyboard_interactive'" label="SSH 密码">
              <n-input
                v-model:value="deploySecrets.ssh_password"
                type="password"
                show-password-on="click"
                placeholder="输入 SSH 登录密码"
              />
            </n-form-item>
          </n-form>
        </template>
        <div v-else class="text-xs text-muted">
          在节点 <strong class="text-secondary">{{ deployTarget?.name }}</strong>（<span class="mono">{{ deployTarget?.ssh_user }}@{{ deployTarget?.ssh_host }}:{{ deployTarget?.ssh_port }}</span>）上经 SSH 执行
          <span class="mono">install.sh install</span>：预检后从 GitHub Release 下载二进制并安装，需 root 或免密 sudo，耗时几分钟；装完自动保存初始 Token 并连接。
        </div>
        <n-form-item label="目标版本" label-placement="left" label-width="80">
          <n-input v-model:value="deployVersion" placeholder="latest 或 v0.1.9" :disabled="conn.deploying" />
        </n-form-item>
        <div v-if="conn.deploying" class="text-xs text-secondary">
          正在部署，请勿关闭窗口… 已耗时 {{ deployElapsed }} 秒
        </div>
        <div v-if="conn.deployTofuChallenge" class="space-y-2 rounded border border-warning p-3 text-sm">
          <div>首次连接该主机，请核对 SSH 公钥 SHA-256 指纹：</div>
          <div class="mono break-all text-xs">{{ conn.deployTofuChallenge.fingerprint }}</div>
          <div class="flex gap-2">
            <n-button size="small" type="primary" :loading="conn.deploying" @click="confirmDeployTOFU">
              确认信任并继续部署
            </n-button>
            <n-button size="small" @click="conn.cancelDeployTOFU()">取消</n-button>
          </div>
        </div>
        <div v-if="conn.deployResult" class="space-y-1.5">
          <div class="text-xs font-medium">
            <span v-if="conn.deployResult.success" class="text-success">部署成功</span>
            <span v-else-if="conn.deployResult.already_installed" class="text-warning">已安装，无需重复部署</span>
            <span v-else class="text-error">部署失败{{ conn.deployResult.exit_code >= 0 ? `（exit=${conn.deployResult.exit_code}）` : '' }}</span>
            <span v-if="conn.deployResult.error" class="ml-1 text-secondary">{{ conn.deployResult.error }}</span>
          </div>
          <pre v-if="conn.deployResult.output" class="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-2 text-xs mono">{{ conn.deployResult.output }}</pre>
        </div>
      </div>
      <template #footer>
        <div class="flex justify-end gap-2">
          <n-button @click="showDeployModal = false">关闭</n-button>
          <n-button
            type="primary"
            :loading="conn.deploying"
            :disabled="conn.deploying || !!conn.deployTofuChallenge"
            @click="runDeploy"
          >
            开始部署
          </n-button>
        </div>
      </template>
    </n-modal>
  </div>
</template>

<script setup lang="ts">
import { onUnmounted, reactive, ref } from 'vue'
import { type FormInst, type FormRules } from 'naive-ui'
import { useFeedback } from '@/utils/feedback'
import {
  desktopApi,
  formatError,
  type ProfileSecrets,
  type ServerProfile,
  type SSHAuthType
} from '@/api/client'
import { useConnectionStore } from '@/stores/connection'
import { formatVersion } from '@/utils/version'

// SSH 认证方式选项（新增节点表单与部署新建目标共用）
const sshAuthOptions = [
  { label: '本地私钥文件 (~/.ssh/id_ed25519)', value: 'key_file' },
  { label: '粘贴私钥 PEM 内容', value: 'key_pem' },
  { label: 'SSH 密码登录', value: 'password' },
  { label: 'SSH 密码登录 (keyboard-interactive，部分加固服务器)', value: 'keyboard_interactive' },
  { label: '系统 SSH Agent (SSH_AUTH_SOCK)', value: 'agent' }
]

const conn = useConnectionStore()
const message = useFeedback()

const showModal = ref(false)
const saving = ref(false)
const editingId = ref('')
const formRef = ref<FormInst | null>(null)

// 首次部署后端
const showDeployModal = ref(false)
const deployTarget = ref<ServerProfile | null>(null)
const deployProfileId = ref('')
const deployVersion = ref('latest')
const deployElapsed = ref(0)
let deployTimer: number | null = null

// 顶栏“部署节点”：新建目标模式（不用先建节点）
const deployMode = ref<'existing' | 'new'>('existing')
const deployFormRef = ref<FormInst | null>(null)
const deployForm = reactive<{
  name: string
  ssh_host: string
  ssh_port: number
  ssh_user: string
  ssh_auth_type: SSHAuthType
  ssh_key_path: string
}>({
  name: '',
  ssh_host: '',
  ssh_port: 22,
  ssh_user: 'root',
  ssh_auth_type: 'key_file',
  ssh_key_path: ''
})
const deploySecrets = reactive<ProfileSecrets>({
  api_token: '',
  ssh_password: '',
  ssh_key_pem: '',
  ssh_key_passphrase: ''
})

// 部署新建目标只走 SSH，三个字段恒校验（与新增节点表单的 SSH 规则同款）
const deployRules: FormRules = {
  ssh_host: {
    validator: (_rule, value) => !!String(value || '').trim() || new Error('请填写 SSH 主机'),
    trigger: ['blur', 'input']
  },
  ssh_port: {
    validator: (_rule, value) => {
      if (value === null || value === undefined || value === '') return new Error('请填写 SSH 端口')
      const n = Number(value)
      return (Number.isInteger(n) && n >= 1 && n <= 65535) || new Error('SSH 端口需为 1-65535 的整数')
    },
    trigger: ['blur', 'change']
  },
  ssh_user: {
    validator: (_rule, value) => !!String(value || '').trim() || new Error('请填写 SSH 用户'),
    trigger: ['blur', 'input']
  }
}

function startDeployTimer() {
  stopDeployTimer()
  deployElapsed.value = 0
  deployTimer = window.setInterval(() => {
    deployElapsed.value += 1
  }, 1000)
}

function stopDeployTimer() {
  if (deployTimer !== null) {
    window.clearInterval(deployTimer)
    deployTimer = null
  }
}

onUnmounted(() => {
  stopDeployTimer()
})

function openDeploy(p: ServerProfile) {
  deployMode.value = 'existing'
  deployTarget.value = p
  deployProfileId.value = p.id
  deployVersion.value = 'latest'
  conn.deployResult = null
  conn.deployTofuChallenge = null
  deployElapsed.value = 0
  showDeployModal.value = true
}

function openDeployNew() {
  deployMode.value = 'new'
  Object.assign(deployForm, {
    name: '',
    ssh_host: '',
    ssh_port: 22,
    ssh_user: 'root',
    ssh_auth_type: 'key_file',
    ssh_key_path: ''
  })
  Object.assign(deploySecrets, {
    api_token: '',
    ssh_password: '',
    ssh_key_pem: '',
    ssh_key_passphrase: ''
  })
  deployTarget.value = null
  deployProfileId.value = ''
  deployVersion.value = 'latest'
  conn.deployResult = null
  conn.deployTofuChallenge = null
  deployElapsed.value = 0
  showDeployModal.value = true
}

async function runDeploy() {
  // 新建目标模式：先保存一个 SSH 节点（不填 Token），拿到 id 再走同一套部署流程；
  // 建好的节点即使部署失败也保留，可从卡片上重试或改配置。
  if (deployMode.value === 'new' && !deployTarget.value) {
    try {
      await deployFormRef.value?.validate()
    } catch {
      return
    }
    const host = deployForm.ssh_host.trim()
    const user = deployForm.ssh_user.trim() || 'root'
    const name = deployForm.name.trim() || `${user}@${host}`
    try {
      const saved = await desktopApi.saveProfile(
        {
          name,
          mode: 'ssh_tunnel',
          ssh_host: host,
          ssh_port: deployForm.ssh_port,
          ssh_user: user,
          ssh_auth_type: deployForm.ssh_auth_type,
          ssh_key_path: deployForm.ssh_key_path,
          remote_bind_host: '127.0.0.1',
          remote_panel_port: 8082,
          has_api_token: false
        },
        { ...deploySecrets }
      )
      deployTarget.value = saved
      deployProfileId.value = saved.id
      await conn.loadProfiles()
    } catch (err) {
      message.error('保存节点失败: ' + formatError(err))
      return
    }
  }
  if (!deployTarget.value) return
  const version = deployVersion.value.trim() || 'latest'
  startDeployTimer()
  try {
    const res = await conn.deployBackend(deployTarget.value.id, version, false)
    if (!res) return // TOFU 挑战：弹窗内显示指纹确认区
    if (res.success) {
      message.success(
        `后端部署完成 (${formatVersion(res.status?.server_version) || '已连接'} · ${res.status?.latency_ms ?? 0} ms)`
      )
    } else if (res.already_installed) {
      message.warning('目标机已安装后端，无需重复部署；升级请用设置页的 SSH 在线更新')
    } else {
      message.error(res.error || '部署失败')
    }
  } catch (err) {
    message.error('部署失败: ' + formatError(err))
  } finally {
    stopDeployTimer()
  }
}

async function confirmDeployTOFU() {
  const version = deployVersion.value.trim() || 'latest'
  startDeployTimer()
  try {
    const res = await conn.confirmDeployTOFU(version)
    if (!res) return
    if (res.success) {
      message.success(
        `后端部署完成 (${formatVersion(res.status?.server_version) || '已连接'} · ${res.status?.latency_ms ?? 0} ms)`
      )
    } else if (res.already_installed) {
      message.warning('目标机已安装后端，无需重复部署；升级请用设置页的 SSH 在线更新')
    } else {
      message.error(res.error || '部署失败')
    }
  } catch (err) {
    message.error('部署失败: ' + formatError(err))
  } finally {
    stopDeployTimer()
  }
}

// SSH 相关规则只在隧道模式下生效（直连模式不校验这些字段）
const rules: FormRules = {
  ssh_host: {
    validator: (_rule, value) => {
      if (form.mode !== 'ssh_tunnel') return true
      return !!String(value || '').trim() || new Error('请填写 SSH 主机')
    },
    trigger: ['blur', 'input']
  },
  ssh_port: {
    validator: (_rule, value) => {
      if (form.mode !== 'ssh_tunnel') return true
      if (value === null || value === undefined || value === '') return new Error('请填写 SSH 端口')
      const n = Number(value)
      return (Number.isInteger(n) && n >= 1 && n <= 65535) || new Error('SSH 端口需为 1-65535 的整数')
    },
    trigger: ['blur', 'change']
  },
  ssh_user: {
    validator: (_rule, value) => {
      if (form.mode !== 'ssh_tunnel') return true
      return !!String(value || '').trim() || new Error('请填写 SSH 用户')
    },
    trigger: ['blur', 'input']
  }
}

const form = reactive<Partial<ServerProfile>>({
  name: '',
  mode: 'ssh_tunnel',
  direct_url: '',
  allow_insecure_http: false,
  ssh_host: '',
  ssh_port: 22,
  ssh_user: 'root',
  ssh_auth_type: 'key_file',
  ssh_key_path: '',
  ssh_fingerprint: '',
  remote_bind_host: '127.0.0.1',
  remote_panel_port: 8082,
  has_api_token: false,
  has_ssh_password: false,
  has_ssh_key_pem: false,
  has_ssh_key_passphrase: false
})

const secrets = reactive<ProfileSecrets>({
  api_token: '',
  ssh_password: '',
  ssh_key_pem: '',
  ssh_key_passphrase: ''
})

function resetForm() {
  editingId.value = ''
  Object.assign(form, {
    id: '',
    name: '',
    mode: 'ssh_tunnel',
    direct_url: '',
    allow_insecure_http: false,
    ssh_host: '',
    ssh_port: 22,
    ssh_user: 'root',
    ssh_auth_type: 'key_file',
    ssh_key_path: '',
    ssh_fingerprint: '',
    remote_bind_host: '127.0.0.1',
    remote_panel_port: 8082,
    has_api_token: false,
    has_ssh_password: false,
    has_ssh_key_pem: false,
    has_ssh_key_passphrase: false
  })
  Object.assign(secrets, {
    api_token: '',
    ssh_password: '',
    ssh_key_pem: '',
    ssh_key_passphrase: ''
  })
}

function openCreate() {
  resetForm()
  showModal.value = true
}

function openEdit(p: ServerProfile) {
  resetForm()
  editingId.value = p.id
  Object.assign(form, { ...p })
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
    await desktopApi.saveProfile({ ...form }, { ...secrets })
    await conn.loadProfiles()
    showModal.value = false
    message.success('节点配置已保存')
  } catch (err) {
    message.error('保存失败: ' + formatError(err))
  } finally {
    saving.value = false
  }
}

async function removeNode(id: string) {
  try {
    await desktopApi.deleteProfile(id)
    await conn.loadProfiles()
    await conn.syncStatus()
    message.success('已删除节点')
  } catch (err) {
    message.error('删除失败: ' + formatError(err))
  }
}

async function connectNode(id: string) {
  try {
    const st = await conn.connect(id, false)
    if (st) {
      message.success(`已连接 ${st.profile_name} (${st.latency_ms} ms)`)
    }
  } catch (err) {
    message.error('连接失败: ' + formatError(err))
  }
}
</script>
