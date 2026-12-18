<template>
  <div class="space-y-4">
    <!-- 顶部状态与操作栏 -->
    <div class="flex items-center justify-between flex-wrap gap-2">
      <div>
        <h2 class="text-xl font-semibold">系统设置与服务运维</h2>
        <div class="text-xs text-muted">管理面板基础参数、出站策略、Xray 运行状态、反代与维护工具</div>
      </div>
      <div class="flex gap-2">
        <n-button size="small" @click="load" :disabled="!conn.status.connected" :loading="loading">刷新</n-button>
        <n-button size="small" type="primary" :disabled="!conn.status.connected" :loading="saving" @click="save">
          保存基础设置
        </n-button>
      </div>
    </div>

    <!-- 功能模块分页 Tab -->
    <n-tabs v-model:value="activeTab" type="line" animated size="medium">
      <!-- Tab 1: 基础参数与策略 -->
      <n-tab-pane name="basic" tab="基础参数与策略">
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-2">
          <n-card title="系统核心参数" size="small">
            <n-form ref="basicFormRef" :model="form" :rules="basicRules" label-placement="left" label-width="140" size="small">
              <n-form-item label="面板显示名称" path="panel_title">
                <n-input v-model:value="form.panel_title" placeholder="Xray Panel" />
              </n-form-item>
              <n-form-item label="公网出口地址" path="server_public_host">
                <n-input
                  v-model:value="form.server_public_host"
                  class="mono"
                  placeholder="服务器公网 IP 或默认域名（用于订阅与 WG Endpoint）"
                />
              </n-form-item>
              <n-form-item label="订阅域名 (Sub)" path="sub_domain">
                <n-input v-model:value="form.sub_domain" class="mono" placeholder="sub.example.com（可留空回落公网地址）" />
              </n-form-item>
              <n-form-item label="订阅路径前缀" path="sub_path">
                <n-input v-model:value="form.sub_path" class="mono" placeholder="/d（保存后动态热生效）" />
              </n-form-item>
              <n-form-item label="API 直连域名" path="api_domain">
                <n-input v-model:value="form.api_domain" class="mono" placeholder="api.example.com（用于 HTTPS / CDN 直连控制面）" />
              </n-form-item>
              <div class="grid grid-cols-2 gap-3">
                <n-form-item label="默认用户流量 (GB)">
                  <n-input-number v-model:value="defaultLimitGB" :min="0" class="w-full" placeholder="0 = 无限" />
                </n-form-item>
                <n-form-item label="默认有效天数" path="default_expire_days">
                  <n-input-number v-model:value="form.default_expire_days" :min="0" class="w-full" placeholder="0 = 永不过期" />
                </n-form-item>
              </div>
            </n-form>
          </n-card>

          <div class="space-y-4">
            <n-card title="流量策略与日志" size="small">
              <n-form label-placement="left" label-width="140" size="small">
                <n-form-item label="Xray 日志级别">
                  <n-select
                    v-model:value="form.xray_log_level"
                    :options="[
                      { label: 'debug', value: 'debug' },
                      { label: 'info', value: 'info' },
                      { label: 'warning (推荐)', value: 'warning' },
                      { label: 'error', value: 'error' },
                      { label: 'none', value: 'none' }
                    ]"
                  />
                </n-form-item>
                <n-form-item label="直连出站域名策略">
                  <n-select
                    v-model:value="form.direct_domain_strategy"
                    :options="[
                      { label: 'UseIPv4 (优先 IPv4)', value: 'UseIPv4' },
                      { label: 'UseIP (解析后直连)', value: 'UseIP' },
                      { label: 'UseIPv6 (优先 IPv6)', value: 'UseIPv6' },
                      { label: 'AsIs (保持域名)', value: 'AsIs' }
                    ]"
                  />
                </n-form-item>
                <div class="grid grid-cols-2 gap-3">
                  <n-form-item label="流量统计 (Stats)">
                    <n-switch v-model:value="form.enable_traffic_stats" />
                  </n-form-item>
                  <n-form-item label="协议嗅探 (Sniffing)">
                    <n-switch v-model:value="form.enable_sniffing" />
                  </n-form-item>
                </div>
              </n-form>

              <div
                v-if="baselineInfo.month"
                class="mt-2 pt-2 border-t border-subtle text-xs text-muted flex flex-wrap gap-4"
              >
                <span>当月网卡基线月份：<span class="mono text-strong">{{ baselineInfo.month }}</span></span>
                <span>Rx Baseline：<span class="mono text-strong">{{ formatBytes(Number(baselineInfo.recv) || 0) }}</span></span>
                <span>Tx Baseline：<span class="mono text-strong">{{ formatBytes(Number(baselineInfo.sent) || 0) }}</span></span>
              </div>
            </n-card>

            <n-card title="客户端外观主题" size="small">
              <div class="flex items-center justify-between flex-wrap gap-2">
                <div class="text-xs text-muted">仅影响本机桌面客户端显示风格，配置本地持久化保存。</div>
                <n-radio-group :value="theme.mode" size="small" @update:value="(v: 'dark' | 'light') => theme.setMode(v)">
                  <n-radio-button value="dark">深色</n-radio-button>
                  <n-radio-button value="light">浅色</n-radio-button>
                </n-radio-group>
              </div>
            </n-card>
          </div>
        </div>
      </n-tab-pane>

      <!-- Tab 2: Xray 运维与实时配置 -->
      <n-tab-pane name="xray" tab="Xray 运维与实时配置">
        <div class="space-y-4 mt-2">
          <n-card title="Xray 进程控制与配置应用" size="small">
            <div class="space-y-4">
              <div class="flex items-center justify-between flex-wrap gap-2">
                <div class="flex items-center gap-3 flex-wrap text-sm">
                  <div class="flex items-center gap-1.5">
                    <span class="text-secondary">Xray 进程状态：</span>
                    <n-tag size="small" :type="xrayStatus?.active ? 'success' : 'error'">
                      {{ xrayStatus ? `${xrayStatus.active ? '运行中' : '未运行'} (${xrayStatus.status})` : '未知' }}
                    </n-tag>
                  </div>
                  <div class="flex items-center gap-1.5">
                    <span class="text-secondary">配置生效状态：</span>
                    <n-tag v-if="xrayDirty === true" type="warning" size="small">● 数据库有未应用更改</n-tag>
                    <n-tag v-else-if="xrayDirty === false" type="success" size="small">✔ 配置与运行中一致</n-tag>
                    <n-tag v-else size="small" type="default">未知</n-tag>
                  </div>
                </div>
                <div class="flex gap-2">
                  <n-button size="tiny" quaternary @click="refreshXrayStatus" :disabled="!conn.status.connected">
                    检查进程状态
                  </n-button>
                  <n-button size="tiny" quaternary @click="loadXrayConfig" :disabled="!conn.status.connected" :loading="loadingConfig">
                    刷新配置比对
                  </n-button>
                </div>
              </div>

              <div class="flex flex-wrap gap-2 pt-2 border-t border-subtle">
                <n-button
                  size="small"
                  type="primary"
                  :disabled="!conn.status.connected"
                  :loading="applying"
                  @click="applyConfig(false, false)"
                >
                  校验并应用 Xray 配置
                </n-button>

                <n-popconfirm @positive-click="applyConfig(false, true)">
                  <template #trigger>
                    <n-button
                      size="small"
                      type="warning"
                      secondary
                      :disabled="!conn.status.connected"
                      :loading="forceApplying"
                    >
                      强制应用并更新
                    </n-button>
                  </template>
                  强制重写 /usr/local/etc/xray/config.json 并重新校验、重启 Xray 进程，同时全量同步并重载 Nginx 反代配置（绕过无变更脏检查）。适用于入站 Tag/端口变更后 Nginx stream SNI 路由不同步或 502 等异常情况。确认执行？
                </n-popconfirm>

                <n-button
                  size="small"
                  type="info"
                  secondary
                  :disabled="!conn.status.connected"
                  :loading="hotReloading"
                  @click="applyConfig(true, false)"
                >
                  热重载配置 (Hot)
                </n-button>

                <n-button
                  size="small"
                  secondary
                  :disabled="!conn.status.connected"
                  :loading="restartingXray"
                  @click="restartXray"
                >
                  仅重启 Xray 进程
                </n-button>
              </div>

              <n-alert type="info" size="small">
                <div class="space-y-1">
                  <div><strong>说明：</strong></div>
                  <div>• <strong>校验并应用</strong>：校验通过后原子写入生产配置并重启 Xray，无变更时跳过（不碰磁盘与 Nginx）。</div>
                  <div>• <strong>强制应用并更新</strong>：跳过脏检查，强制重写 config.json、重启 Xray，并<strong>全量重新生成与重载 Nginx 反代配置</strong>（一键修复入站标签/端口修改后 stream SNI 路由不一致或 502 问题）。</div>
                  <div>• <strong>仅重启 Xray 进程</strong>：仅重启 systemd xray 单元，不重新从数据库生成配置。</div>
                </div>
              </n-alert>
            </div>
          </n-card>

          <n-card title="Xray config.json 实时预览" size="small">
            <template #header-extra>
              <div class="flex gap-2 items-center">
                <n-tag v-if="xrayDirty === true" type="warning" size="small">有未应用更改</n-tag>
                <n-tag v-else-if="xrayDirty === false" type="success" size="small">配置与运行中一致</n-tag>
                <n-button size="tiny" @click="loadXrayConfig" :disabled="!conn.status.connected" :loading="loadingConfig">
                  生成预览
                </n-button>
                <n-button size="tiny" :disabled="!xrayRaw" @click="copyConfig">复制</n-button>
                <n-button size="tiny" type="primary" secondary :disabled="!xrayRaw" @click="exportConfig">
                  导出 JSON
                </n-button>
              </div>
            </template>
            <pre
              v-if="xrayRaw"
              class="p-3 rounded surface-code border border-subtle mono text-xs overflow-auto max-h-[500px]"
            >{{ xrayRaw }}</pre>
            <div v-else class="text-xs text-muted py-6 text-center">
              点击右上角「生成预览」查看当前数据库状态生成的 Xray config.json
            </div>
          </n-card>
        </div>
      </n-tab-pane>

      <!-- Tab 3: 域名与 Nginx 反代 -->
      <n-tab-pane name="proxy" tab="域名与 Nginx 反代">
        <div class="space-y-4 mt-2">
          <!-- 全局前置模式：stream/http 切换走预检预览 + 事务 -->
          <FrontModeCard
            :active="activeTab === 'proxy'"
            :connected="conn.status.connected"
            @mode="(m: string) => (form.front_mode = m as FrontMode)"
            @switched="refreshSettingsAfterFrontModeSwitch"
          />

          <!-- stream 引用状态：未引用时 443 SNI 分流不加载，先于两卡暴露；
               http 模式改显 http 443 状态 -->
          <StreamIncludeCard
            :active="activeTab === 'proxy'"
            :connected="conn.status.connected"
            :front-mode="form.front_mode"
          />

          <!-- API Nginx 反代 -->
          <n-card title="控制面 API 域名反代 (HTTPS / CDN 直连)" size="small">
            <div class="space-y-3 text-xs">
              <div class="flex items-center justify-between flex-wrap gap-2">
                <div class="flex items-center gap-2 flex-wrap">
                  <n-tag size="small" :type="form.api_nginx_enabled ? 'success' : 'default'">
                    {{ form.api_nginx_enabled ? 'API Nginx 反代：已启用' : 'API Nginx 反代：未启用' }}
                  </n-tag>
                  <span class="text-secondary">
                    直连地址：
                    <span class="mono text-accent">{{ form.api_domain ? `https://${form.api_domain}` : '(未填写 api_domain)' }}</span>
                  </span>
                  <n-button
                    v-if="form.api_domain"
                    size="tiny"
                    quaternary
                    @click="copyText(`https://${form.api_domain}`, '直连 API URL')"
                  >
                    复制直连 URL
                  </n-button>
                </div>
                <div class="flex gap-2">
                  <n-button
                    size="small"
                    type="primary"
                    secondary
                    :disabled="!conn.status.connected"
                    :loading="applyingAPINginx"
                    @click="enableAPINginx"
                  >
                    开启 API 反代
                  </n-button>
                  <n-button
                    v-if="form.api_nginx_enabled"
                    size="small"
                    type="warning"
                    secondary
                    :disabled="!conn.status.connected"
                    :loading="disablingAPINginx"
                    @click="disableAPINginx"
                  >
                    停用 API 反代
                  </n-button>
                </div>
              </div>
              <n-form label-placement="left" label-width="110" size="small">
                <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <n-form-item label="API 域名" :show-feedback="false">
                    <n-input v-model:value="form.api_domain" class="mono" readonly placeholder="api.example.com（单值，在「基础参数」API 直连域名修改）" />
                  </n-form-item>
                  <n-form-item label="证书记录" :show-feedback="false">
                    <n-select
                      :value="apiSelectedCertId"
                      :options="certOptions"
                      :loading="certDomainsLoading"
                      placeholder="从现有证书记录选择"
                      @update:value="(id: string | null) => pickCertRecord('api', id)"
                    />
                  </n-form-item>
                </div>
              </n-form>
              <div class="flex items-center gap-2 flex-wrap">
                <n-tag size="small" :type="certMatchTagType(apiCertMatch)">
                  {{ certDomainsLoaded ? certMatchText(apiCertMatch, form.api_domain) : '证书记录未加载' }}
                </n-tag>
              </div>
              <n-alert type="info" size="small">
                前置条件：该域名须先在「域名证书」有精确或通配符匹配的证书记录（Nginx 终结 TLS 需要证书），没证书先去申请/上传/手填路径。生成仅放行 <span class="mono">/api/v1/</span> 的 Nginx HTTPS 反代（自动关闭 SSE 缓冲以支持实时日志，根路径 <span class="mono">/</span> 返回 404）；支持过 Cloudflare CDN（推荐上传 Cloudflare Origin CA 证书或签发 ACME 证书并设 SSL 为 <span class="mono">Full (Strict)</span>），开启后可在桌面端新增节点时选择「HTTPS / 本地直连」直接接入。<template v-if="form.front_mode === 'http'">http 模式下 nginx 终结 TLS 按 location 分流，该域名可与节点域名同域名共存（不同 location），也可与订阅域名共用。</template><template v-else>该域名由 Nginx 终结 TLS 反代（区别于节点域名由 Xray 终结）；可与订阅域名共用，但不得与节点域名相同——stream 按 SNI 分流，一个域名只能去一个上游。</template>
              </n-alert>
              <div v-if="apiNginxResult" class="p-2.5 rounded surface-code border border-subtle text-xs text-secondary">
                {{ apiNginxResult }}
              </div>
            </div>
          </n-card>

          <!-- 订阅域名 Nginx 反代 -->
          <n-card title="订阅服务 Nginx 反代配置" size="small">
            <div class="space-y-3 text-xs">
              <div class="flex items-center justify-between flex-wrap gap-2">
                <div class="flex items-center gap-2 flex-wrap">
                  <n-tag size="small" :type="form.sub_nginx_enabled ? 'success' : 'default'">
                    {{ form.sub_nginx_enabled ? '订阅 Nginx 反代：已启用' : '订阅 Nginx 反代：未启用' }}
                  </n-tag>
                  <span class="text-secondary">
                    当前目标：<span class="mono">{{ form.sub_domain || '(未填写 sub_domain)' }}</span> · 仅放行前缀
                    <span class="mono text-accent">{{ form.sub_path || '/d' }}/</span>
                  </span>
                </div>
                <div class="flex gap-2">
                  <n-button
                    size="small"
                    type="primary"
                    secondary
                    :disabled="!conn.status.connected"
                    :loading="applyingSubNginx"
                    @click="enableSubNginx"
                  >
                    开启订阅 Nginx 反代
                  </n-button>
                  <n-button
                    v-if="form.sub_nginx_enabled"
                    size="small"
                    type="warning"
                    secondary
                    :disabled="!conn.status.connected"
                    :loading="disablingSubNginx"
                    @click="disableSubNginx"
                  >
                    停用反代
                  </n-button>
                </div>
              </div>
              <n-form label-placement="left" label-width="110" size="small">
                <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <n-form-item label="订阅域名" :show-feedback="false">
                    <n-input v-model:value="form.sub_domain" class="mono" readonly placeholder="sub.example.com（单值，不支持多订阅地址，在「基础参数」订阅域名修改）" />
                  </n-form-item>
                  <n-form-item label="订阅路径前缀" :show-feedback="false">
                    <n-input v-model:value="form.sub_path" class="mono" placeholder="/d" />
                  </n-form-item>
                  <n-form-item label="证书记录" :show-feedback="false">
                    <n-select
                      :value="subSelectedCertId"
                      :options="certOptions"
                      :loading="certDomainsLoading"
                      placeholder="从现有证书记录选择"
                      @update:value="(id: string | null) => pickCertRecord('sub', id)"
                    />
                  </n-form-item>
                </div>
              </n-form>
              <div class="flex items-center gap-2 flex-wrap">
                <n-tag size="small" :type="certMatchTagType(subCertMatch)">
                  {{ certDomainsLoaded ? certMatchText(subCertMatch, form.sub_domain) : '证书记录未加载' }}
                </n-tag>
              </div>
              <n-alert type="info" size="small">
                前置条件：该域名须先在「域名证书」有精确或通配符匹配的证书记录（Nginx 终结 TLS 需要证书），没证书先去申请/上传/手填路径。仅代理 <span class="mono">{{ form.sub_path || '/d' }}/</span> 到面板回环地址（<span class="mono">/api/v1/*</span> 在公网访问返回 404）；开启时把上方下拉选中的证书记录传给后端按该记录生成配置，不再按域名重查。<template v-if="form.front_mode === 'http'">http 模式下 nginx 终结 TLS 按 location 分流，订阅域名可与节点域名同域名共存（不同 location），也可与 API 域名共用。</template><template v-else>订阅域名由 Nginx 终结 TLS 反代（区别于节点域名由 Xray 终结）；可与 API 域名共用，但不得与节点域名相同——stream 按 SNI 分流，一个域名只能去一个上游。</template>
              </n-alert>
              <div v-if="subNginxResult" class="p-2.5 rounded surface-code border border-subtle text-xs text-secondary">
                {{ subNginxResult }}
              </div>
            </div>
          </n-card>
        </div>
      </n-tab-pane>

      <!-- Tab 4: Cloudflare Tunnel -->
      <n-tab-pane name="tunnel" tab="Cloudflare Tunnel">
        <div class="space-y-4 mt-2">
          <n-card title="Cloudflare Zero Trust Tunnel (穿透模式，免开放 443 与证书)" size="small">
            <div class="space-y-3 text-xs">
              <div class="flex items-center justify-between flex-wrap gap-2">
                <div class="flex items-center gap-2 flex-wrap">
                  <n-tag size="small" :type="cfStatus?.installed ? 'success' : 'default'">
                    {{ cfStatus?.installed ? 'cloudflared 已安装' : '未安装 cloudflared' }}
                  </n-tag>
                  <n-tag size="small" :type="cfStatus?.active ? 'success' : 'warning'">
                    服务状态：{{ cfStatus?.status || '未知' }}
                  </n-tag>
                  <span v-if="cfStatus?.version" class="mono text-muted">{{ cfStatus.version }}</span>
                </div>
                <div class="flex gap-2 flex-wrap">
                  <n-button
                    size="small"
                    type="info"
                    secondary
                    :disabled="!conn.status.connected"
                    :loading="installingCF"
                    @click="installCF"
                  >
                    一键安装 cloudflared
                  </n-button>
                  <n-button size="small" quaternary :disabled="!conn.status.connected" @click="refreshCFStatus">
                    刷新状态
                  </n-button>
                </div>
              </div>

              <div class="flex items-center gap-2 flex-wrap">
                <n-input
                  v-model:value="cfToken"
                  type="password"
                  show-password-on="click"
                  size="small"
                  class="mono flex-1 min-w-[280px]"
                  placeholder="粘贴 Cloudflare Zero Trust Tunnel Token（或完整 cloudflared service install ... 命令）"
                />
                <n-button
                  size="small"
                  type="primary"
                  :disabled="!conn.status.connected"
                  :loading="settingUpCF"
                  @click="setupCF"
                >
                  配置并启动 Tunnel
                </n-button>
                <n-button
                  size="small"
                  :disabled="!conn.status.connected || !cfStatus?.service_installed"
                  :loading="cfActionLoading === 'restart'"
                  @click="cfAction('restart')"
                >
                  重启
                </n-button>
                <n-button
                  size="small"
                  type="warning"
                  secondary
                  :disabled="!conn.status.connected || !cfStatus?.service_installed"
                  :loading="cfActionLoading === 'stop'"
                  @click="cfAction('stop')"
                >
                  停止
                </n-button>
                <n-popconfirm @positive-click="cfAction('uninstall')">
                  <template #trigger>
                    <n-button
                      size="small"
                      type="error"
                      quaternary
                      :disabled="!conn.status.connected || !cfStatus?.service_installed"
                      :loading="cfActionLoading === 'uninstall'"
                    >
                      卸载服务
                    </n-button>
                  </template>
                  确认从服务端卸载 cloudflared 系统服务？
                </n-popconfirm>
              </div>

              <div v-if="cfStatus" class="p-3 rounded surface-code border border-subtle space-y-1.5 text-secondary">
                <div class="font-medium text-strong">Cloudflare Zero Trust 控制台 Public Hostname 推荐映射：</div>
                <div class="flex flex-wrap gap-4">
                  <span>Subdomain / Domain：<span class="mono text-accent">{{ form.sub_domain || 'sub.example.com' }}</span></span>
                  <span>
                    Path (强烈建议限制仅暴露订阅)：
                    <span class="mono text-accent">{{ cfStatus.recommended_path_rule }}</span>
                  </span>
                  <span>
                    Service：
                    <span class="mono text-accent">{{ cfStatus.recommended_service }}</span>
                  </span>
                </div>
                <div class="text-muted">
                  仅将 <span class="mono">{{ cfStatus.recommended_path_rule }}</span> 指向 <span class="mono">{{ cfStatus.recommended_service }}</span> 即可让客户端访问订阅链接，同时保证 <span class="mono">/api/v1/*</span> 不暴露在公网。
                </div>
              </div>
            </div>
          </n-card>
        </div>
      </n-tab-pane>

      <!-- Tab 5: 服务端维护与升级 -->
      <n-tab-pane name="maintenance" tab="服务端维护与升级">
        <div class="space-y-4 mt-2">
          <!-- 远程重启与 SSH 在线更新 -->
          <n-card title="服务端进程管理与在线更新" size="small">
            <div class="space-y-4">
              <div class="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <div class="text-sm font-medium">重启 xray-panel-server 服务</div>
                  <div class="text-xs text-muted">
                    远程重启服务端进程，客户端将自动等待并平滑重建 SSH / API 连接。
                  </div>
                </div>
                <n-popconfirm @positive-click="restartPanel">
                  <template #trigger>
                    <n-button
                      size="small"
                      type="error"
                      secondary
                      :disabled="!conn.status.connected"
                      :loading="conn.connecting"
                    >
                      重启服务端并重连
                    </n-button>
                  </template>
                  确认远程重启 xray-panel-server？当前连接将短暂中断并自动重连。
                </n-popconfirm>
              </div>

              <div class="pt-4 border-t border-subtle space-y-3">
                <div class="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <div class="text-sm font-medium">SSH 隧道在线更新后端 API</div>
                    <div class="text-xs text-muted">
                      经当前 SSH 隧道执行远端 <span class="mono">install.sh update</span> 在线拉取最新 Release 并重启（仅 SSH 隧道模式可用，非 root 需免密 sudo）。
                      <span v-if="clientVersion" class="ml-1 text-secondary font-medium">
                        当前客户端版本：<span class="mono text-accent">{{ formatVersion(clientVersion) }}</span>
                      </span>
                      <span v-if="conn.status.server_version" class="ml-1 text-secondary font-medium">
                        当前服务端版本：<span class="mono text-accent">{{ formatVersion(conn.status.server_version) }}</span>
                      </span>
                    </div>
                  </div>
                  <n-popconfirm @positive-click="updateBackendViaSSH">
                    <template #trigger>
                      <n-button
                        size="small"
                        type="primary"
                        secondary
                        :disabled="!conn.status.connected || conn.status.mode !== 'ssh_tunnel' || updatingBackend"
                        :loading="updatingBackend"
                      >
                        {{ conn.status.mode === 'ssh_tunnel' ? 'SSH 在线更新后端' : 'SSH 在线更新（需 SSH 隧道）' }}
                      </n-button>
                    </template>
                    确认通过当前 SSH 隧道在线下载安装最新 xray-panel-server Release 并重启服务？
                  </n-popconfirm>
                </div>

                <div v-if="backendUpdateLog" class="space-y-1">
                  <div class="flex items-center justify-between text-[11px] text-muted">
                    <span>远端 SSH 更新日志</span>
                    <n-button size="tiny" quaternary @click="backendUpdateLog = ''">收起</n-button>
                  </div>
                  <pre class="p-2.5 rounded surface-code border border-subtle mono text-xs overflow-auto max-h-56 whitespace-pre-wrap">{{ backendUpdateLog }}</pre>
                </div>
              </div>
            </div>
          </n-card>

          <!-- 测速源站 (优选 IP) -->
          <n-card title="测速源站配置 (用于优选 IP 节点)" size="small">
            <div class="space-y-3 text-xs">
              <div class="flex items-center justify-between flex-wrap gap-2">
                <div class="flex items-center gap-2 flex-wrap">
                  <n-tag size="small" :type="speedtestStatus?.enabled ? 'success' : 'default'">
                    {{ speedtestStatus?.enabled ? '测速源站已开启' : '测速源站已关闭' }}
                  </n-tag>
                  <span v-if="speedtestStatus?.file_exists" class="text-muted">
                    测试文件 50MB（{{ formatBytes(speedtestStatus.file_size) }}）
                  </span>
                </div>
                <div class="flex gap-2 flex-wrap">
                  <n-button
                    v-if="!speedtestStatus?.enabled"
                    size="small"
                    type="primary"
                    :disabled="!conn.status.connected || !speedtestForm.domain.trim()"
                    :loading="togglingSpeedtest"
                    @click="startSpeedtest"
                  >
                    启动测速源站
                  </n-button>
                  <n-button
                    v-else
                    size="small"
                    type="warning"
                    secondary
                    :disabled="!conn.status.connected"
                    :loading="togglingSpeedtest"
                    @click="stopSpeedtest"
                  >
                    停止测速源站
                  </n-button>
                  <n-button size="small" quaternary :disabled="!conn.status.connected" @click="refreshSpeedtest">
                    刷新状态
                  </n-button>
                </div>
              </div>

              <n-form ref="speedtestFormRef" :model="speedtestForm" :rules="speedtestRules">
                <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <n-form-item label="测速域名" path="domain">
                    <n-input v-model:value="speedtestForm.domain" placeholder="jp-speed.example.com" />
                  </n-form-item>
                  <n-form-item label="Subpath（可改，避免地址被猜到刷流量）" path="sub_path">
                    <n-input v-model:value="speedtestForm.sub_path" placeholder="/speedtest" />
                  </n-form-item>
                </div>
              </n-form>
              <div class="flex gap-2">
                <n-button size="small" type="primary" secondary :disabled="!conn.status.connected" :loading="savingSpeedtest" @click="saveSpeedtest">
                  保存域名与 Subpath
                </n-button>
              </div>

              <div v-if="speedtestStatus?.enabled && speedtestStatus.url" class="p-2.5 rounded surface-code border border-subtle text-secondary">
                <div>测速地址：<span class="mono text-accent">{{ speedtestStatus.url }}</span></div>
                <div class="text-muted">把这个地址填进客户端优选脚本的 TEST_URL；测完记得点「停止测速源站」，避免地址暴露后被人刷流量。</div>
              </div>
              <n-alert type="info" size="small">
                默认关闭：只在测速轮次里开启，测完即停。改 Subpath 会立即重写 nginx 配置并重载，旧地址随即失效。
              </n-alert>
            </div>
          </n-card>
        </div>
      </n-tab-pane>
    </n-tabs>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { type FormInst, type FormRules } from 'naive-ui'
import { useFeedback } from '@/utils/feedback'
import { copyToClipboard, desktopApi, fetchClientVersion, formatBytes, formatError } from '@/api/client'
import { formatVersion } from '@/utils/version'
import type { CFTunnelStatus, DirectDomainStrategy, DomainDTO, FrontMode, SpeedtestStatus, XrayLogLevel, XrayStatusResponse } from '@/api/types'
import { certMatchText, certRecordOptions, domainAfterPickingCert, isWildcardRecord, matchCertRecord, proxyDomainError, selectedCertRecordId, type CertMatch } from '@/utils/certMatch'
import { isDomain, isHost } from '@/utils/formValidators'
import FrontModeCard from '@/components/FrontModeCard.vue'
import StreamIncludeCard from '@/components/StreamIncludeCard.vue'
import { useConnectionStore } from '@/stores/connection'
import { useThemeStore } from '@/stores/theme'

const conn = useConnectionStore()
const theme = useThemeStore()
const message = useFeedback()

const activeTab = ref('basic')

const loading = ref(false)
const saving = ref(false)
const applying = ref(false)
const forceApplying = ref(false)
const hotReloading = ref(false)
const restartingXray = ref(false)
const updatingBackend = ref(false)
const clientVersion = ref('')
const backendUpdateLog = ref('')
const loadingConfig = ref(false)
const applyingSubNginx = ref(false)
const disablingSubNginx = ref(false)
const subNginxResult = ref('')
const applyingAPINginx = ref(false)
const disablingAPINginx = ref(false)
const apiNginxResult = ref('')
// 反代两卡的证书匹配状态：域名证书记录列表（与入站下拉同源）
const certDomains = ref<DomainDTO[]>([])
const certDomainsLoaded = ref(false)
const certDomainsLoading = ref(false)

const cfStatus = ref<CFTunnelStatus | null>(null)
const speedtestStatus = ref<SpeedtestStatus | null>(null)
const speedtestForm = reactive({ domain: '', sub_path: '/speedtest' })
const savingSpeedtest = ref(false)
const togglingSpeedtest = ref(false)
const cfToken = ref('')
const installingCF = ref(false)
const settingUpCF = ref(false)
const cfActionLoading = ref('')

const xrayStatus = ref<XrayStatusResponse | null>(null)
const xrayRaw = ref('')
// 脏状态：true=有未应用更改，false=与运行中一致，null=未知
const xrayDirty = ref<boolean | null>(null)
const defaultLimitGB = ref(0)

const baselineInfo = reactive({
  month: '',
  sent: '',
  recv: ''
})

const form = reactive({
  panel_title: 'Xray Panel',
  sub_domain: '',
  sub_path: '/d',
  sub_nginx_enabled: false,
  api_domain: '',
  api_nginx_enabled: false,
  server_public_host: '',
  xray_log_level: 'warning' as XrayLogLevel,
  direct_domain_strategy: 'UseIPv4' as DirectDomainStrategy,
  enable_traffic_stats: true,
  enable_sniffing: true,
  default_expire_days: 30,
  // 只读镜像：切换走 FrontModeCard 的预检/事务，普通保存不带 front_mode
  front_mode: 'stream' as FrontMode
})

const basicFormRef = ref<FormInst | null>(null)
const speedtestFormRef = ref<FormInst | null>(null)

const certOptions = computed(() => certRecordOptions(certDomains.value))
const apiCertMatch = computed(() => matchCertRecord(certDomains.value, form.api_domain))
const subCertMatch = computed(() => matchCertRecord(certDomains.value, form.sub_domain))
// 下拉选中状态由当前域名匹配到的记录派生（含基础设置同步过来的域名）
const apiSelectedCertId = computed(() => selectedCertRecordId(certDomains.value, form.api_domain))
const subSelectedCertId = computed(() => selectedCertRecordId(certDomains.value, form.sub_domain))

function certMatchTagType(match: CertMatch): 'success' | 'warning' | 'error' | 'default' {
  if (!certDomainsLoaded.value) return 'default'
  switch (match.kind) {
    case 'matched':
      return 'success'
    case 'disabled':
    case 'missing':
      return 'warning'
    case 'none':
    case 'invalid':
      return 'error'
    default:
      return 'default'
  }
}

async function loadCertDomains() {
  if (!conn.status.connected) return
  certDomainsLoading.value = true
  try {
    const res = await desktopApi.listDomains()
    certDomains.value = res.domains || []
    certDomainsLoaded.value = true
  } catch {
    // 证书列表加载失败不阻塞设置页；状态行显示未加载，开启时后端仍会分因报错
    certDomainsLoaded.value = false
  } finally {
    certDomainsLoading.value = false
  }
}

function pickCertRecord(target: 'api' | 'sub', id: string | null) {
  if (!id) return
  const record = certDomains.value.find((d) => d.id === id)
  if (!record) return
  // 选证书不改域名：已有具体域名被该证书覆盖时保持不变，
  // 只有为空/含 */不被覆盖时才填模板。
  const current = target === 'api' ? form.api_domain : form.sub_domain
  const domain = domainAfterPickingCert(record, current)
  if (target === 'api') form.api_domain = domain
  else form.sub_domain = domain
  if (domain === current.trim() && domain) {
    message.success(`域名 ${domain} 已由证书记录 ${record.domain} 覆盖，保持不变`)
  } else if (isWildcardRecord(record)) {
    message.info(`已填入 ${domain}，请把 * 换成子域名前缀（如 ${target}.${domain.slice(2)}）`)
  }
  if (!record.enabled) {
    message.warning(`记录 ${record.domain} 已禁用，请先在「域名证书」启用它`)
  }
}

const optionalDomain = (message: string) => ({
  validator: (_rule: unknown, value: unknown) => {
    const v = String(value || '').trim()
    if (!v) return true
    return isDomain(v) || new Error(message)
  },
  trigger: ['blur', 'input']
})

const basicRules: FormRules = {
  panel_title: [{ required: true, message: '请填写面板显示名称', trigger: ['blur', 'input'] }],
  server_public_host: {
    validator: (_rule, value) => {
      const v = String(value || '').trim()
      if (!v) return true
      return isHost(v) || new Error('公网出口地址须为 IP 或域名')
    },
    trigger: ['blur', 'input']
  },
  sub_domain: optionalDomain('订阅域名格式不正确'),
  sub_path: {
    validator: (_rule, value) => {
      const v = String(value || '').trim()
      if (!v) return true
      return v.startsWith('/') || new Error('订阅路径前缀须以 / 开头')
    },
    trigger: ['blur', 'input']
  },
  api_domain: optionalDomain('API 直连域名格式不正确'),
  default_expire_days: {
    validator: (_rule, value) => {
      const n = Number(value)
      return (Number.isInteger(n) && n >= 0) || new Error('默认有效天数需为不小于 0 的整数（0 表示永不过期）')
    },
    trigger: ['blur', 'change']
  }
}

const speedtestRules: FormRules = {
  domain: [
    { required: true, message: '请填写测速域名', trigger: ['blur', 'input'] },
    {
      validator: (_rule, value) => {
        return isDomain(String(value || '')) || new Error('测速域名格式不正确')
      },
      trigger: ['blur', 'input']
    }
  ],
  sub_path: [
    { required: true, message: '请填写 Subpath', trigger: ['blur', 'input'] },
    {
      validator: (_rule, value) => {
        const v = String(value || '').trim()
        return v.startsWith('/') || new Error('Subpath 须以 / 开头')
      },
      trigger: ['blur', 'input']
    }
  ]
}

async function load() {
  if (!conn.status.connected) return
  loading.value = true
  try {
    const [settings, st, cfg, cf, sp] = await Promise.all([
      desktopApi.getSettings(),
      desktopApi.getXrayStatus(),
      desktopApi.getXrayConfig(),
      desktopApi.getCFTunnelStatus(),
      desktopApi.getSpeedtestStatus()
    ])
    Object.assign(form, {
      panel_title: settings.panel_title,
      sub_domain: settings.sub_domain,
      sub_path: settings.sub_path,
      sub_nginx_enabled: settings.sub_nginx_enabled,
      api_domain: settings.api_domain,
      api_nginx_enabled: settings.api_nginx_enabled,
      server_public_host: settings.server_public_host,
      xray_log_level: settings.xray_log_level,
      direct_domain_strategy: settings.direct_domain_strategy,
      enable_traffic_stats: settings.enable_traffic_stats,
      enable_sniffing: settings.enable_sniffing,
      default_expire_days: settings.default_expire_days,
      front_mode: settings.front_mode || 'stream'
    })
    defaultLimitGB.value = Math.round((settings.default_traffic_limit || 0) / (1024 * 1024 * 1024))
    baselineInfo.month = settings.monthly_net_baseline_month
    baselineInfo.sent = settings.monthly_net_baseline_sent
    baselineInfo.recv = settings.monthly_net_baseline_recv
    xrayStatus.value = st
    xrayRaw.value = cfg.raw
    xrayDirty.value = cfg.current_hash !== undefined ? !!cfg.dirty : null
    cfStatus.value = cf
    speedtestStatus.value = sp
    speedtestForm.domain = sp.domain
    speedtestForm.sub_path = sp.sub_path || '/speedtest'
    await loadCertDomains()
  } catch (err) {
    message.error('加载设置失败: ' + formatError(err))
  } finally {
    loading.value = false
  }
}

async function save() {
  try {
    await basicFormRef.value?.validate()
  } catch {
    return
  }
  saving.value = true
  try {
    const updated = await desktopApi.updateSettings({
      panel_title: form.panel_title.trim(),
      sub_domain: form.sub_domain.trim(),
      sub_path: form.sub_path.trim(),
      api_domain: form.api_domain.trim(),
      server_public_host: form.server_public_host.trim(),
      xray_log_level: form.xray_log_level,
      direct_domain_strategy: form.direct_domain_strategy,
      enable_traffic_stats: form.enable_traffic_stats,
      enable_sniffing: form.enable_sniffing,
      default_traffic_limit: Math.max(0, Math.round(defaultLimitGB.value || 0)) * 1024 * 1024 * 1024,
      default_expire_days: Math.max(0, Math.round(form.default_expire_days || 0))
    })
    conn.status.panel_title = updated.panel_title
    conn.status.sub_domain = updated.sub_domain
    conn.status.sub_path = updated.sub_path
    conn.status.server_public_host = updated.server_public_host
    message.success('系统设置已保存')
  } catch (err) {
    message.error('保存设置失败: ' + formatError(err))
  } finally {
    saving.value = false
  }
}

// front_mode 事务结束后刷新设置镜像（模式/反代启用态），不重置表单编辑
async function refreshSettingsAfterFrontModeSwitch() {
  try {
    const settings = await desktopApi.getSettings()
    form.front_mode = settings.front_mode || 'stream'
    form.sub_nginx_enabled = settings.sub_nginx_enabled
    form.api_nginx_enabled = settings.api_nginx_enabled
  } catch {
    // 模式卡已刷新自身状态；设置镜像刷新失败不阻塞，手动刷新可恢复
  }
}

async function refreshXrayStatus() {
  try {
    xrayStatus.value = await desktopApi.getXrayStatus()
  } catch (err) {
    message.error('获取 Xray 状态失败: ' + formatError(err))
  }
}

async function loadXrayConfig() {
  loadingConfig.value = true
  try {
    const res = await desktopApi.getXrayConfig()
    xrayRaw.value = res.raw
    xrayDirty.value = res.current_hash !== undefined ? !!res.dirty : null
  } catch (err) {
    message.error('生成 Xray 配置失败: ' + formatError(err))
  } finally {
    loadingConfig.value = false
  }
}

async function applyConfig(hot: boolean, force = false) {
  if (force) {
    forceApplying.value = true
  } else if (hot) {
    hotReloading.value = true
  } else {
    applying.value = true
  }
  try {
    const res = await desktopApi.applyXrayConfig(hot, force)
    message.success(res.message || (force ? '已强制应用并更新配置' : hot ? '热重载成功' : '已校验并应用 Xray 配置'))
    await Promise.all([refreshXrayStatus(), loadXrayConfig()])
  } catch (err) {
    message.error((force ? '强制应用失败: ' : '应用配置失败: ') + formatError(err))
  } finally {
    applying.value = false
    hotReloading.value = false
    forceApplying.value = false
  }
}

async function restartXray() {
  restartingXray.value = true
  try {
    const res = await desktopApi.restartXray()
    xrayStatus.value = { active: res.active, status: res.status }
    message.success(`Xray 服务已重启 (${res.status})`)
  } catch (err) {
    message.error('重启 Xray 失败: ' + formatError(err))
  } finally {
    restartingXray.value = false
  }
}

async function restartPanel() {
  try {
    const st = await conn.restartPanelAndReconnect()
    message.success(`面板已重启并重新连接 (${st.latency_ms} ms)`)
    await load()
  } catch (err) {
    message.error('重启或重连失败: ' + formatError(err))
  }
}

async function updateBackendViaSSH() {
  updatingBackend.value = true
  backendUpdateLog.value = ''
  try {
    const res = await conn.updateBackendViaSSH()
    backendUpdateLog.value = res.output || ''
    if (!res.success) {
      message.error(res.error || 'SSH 在线更新失败')
      return
    }
    if (res.error) {
      message.warning(res.error)
    } else {
      const ver = formatVersion(res.status?.server_version) || '已刷新'
      message.success(`后端 API 在线更新完成 (${ver} · ${res.status?.latency_ms ?? 0} ms)`)
    }
    if (res.status?.connected) {
      await load()
    }
  } catch (err) {
    message.error('SSH 在线更新失败: ' + formatError(err))
  } finally {
    updatingBackend.value = false
  }
}

async function copyConfig() {
  await copyToClipboard(xrayRaw.value)
  message.success('config.json 已复制到剪贴板')
}

async function exportConfig() {
  try {
    const path = await desktopApi.saveTextFile('config.json', xrayRaw.value)
    if (path) {
      message.success(`已保存至 ${path}`)
    }
  } catch (err) {
    message.error('导出失败: ' + formatError(err))
  }
}

async function enableSubNginx() {
  const domainErr = proxyDomainError(form.sub_domain, '订阅域名')
  if (domainErr) {
    message.warning(domainErr)
    return
  }
  applyingSubNginx.value = true
  subNginxResult.value = ''
  let step = '保存域名设置'
  try {
    const updated = await desktopApi.updateSettings({
      sub_domain: form.sub_domain.trim(),
      sub_path: form.sub_path.trim()
    })
    conn.status.sub_domain = updated.sub_domain
    conn.status.sub_path = updated.sub_path
    step = '应用 Nginx 配置'
    const res = await desktopApi.applySubscriptionNginx(subSelectedCertId.value ?? '')
    form.sub_nginx_enabled = res.enabled
    subNginxResult.value = `${res.message} · 匹配证书：${res.matched_cert_domain} · 配置文件：${res.config_path} · stream 路由：${res.stream_route}（${res.stream_config_path}）${res.warnings?.length ? ' · 警告：' + res.warnings.join('；') : ''}`
    res.warnings?.forEach((w) => message.warning(w))
    message.success(res.message)
  } catch (err) {
    message.error(`开启订阅 Nginx 反代失败（${step}）: ` + formatError(err))
  } finally {
    applyingSubNginx.value = false
  }
}

async function disableSubNginx() {
  disablingSubNginx.value = true
  try {
    const res = await desktopApi.disableSubscriptionNginx()
    form.sub_nginx_enabled = res.enabled
    subNginxResult.value = res.message
    message.success(res.message)
  } catch (err) {
    message.error('停用失败: ' + formatError(err))
  } finally {
    disablingSubNginx.value = false
  }
}

async function copyText(text: string, label: string) {
  await copyToClipboard(text)
  message.success(`${label}已复制到剪贴板`)
}

async function enableAPINginx() {
  const domainErr = proxyDomainError(form.api_domain, 'API 域名')
  if (domainErr) {
    message.warning(domainErr)
    return
  }
  applyingAPINginx.value = true
  apiNginxResult.value = ''
  let step = '保存域名设置'
  try {
    await desktopApi.updateSettings({
      api_domain: form.api_domain.trim()
    })
    step = '应用 Nginx 配置'
    const res = await desktopApi.applyAPINginx(apiSelectedCertId.value ?? '')
    form.api_nginx_enabled = res.enabled
    apiNginxResult.value = `${res.message} · 直连 URL：${res.direct_url} · 匹配证书：${res.matched_cert_domain} · 配置文件：${res.config_path} · stream 路由：${res.stream_route}（${res.stream_config_path}）${res.warnings?.length ? ' · 警告：' + res.warnings.join('；') : ''}`
    res.warnings?.forEach((w) => message.warning(w))
    message.success(res.message)
  } catch (err) {
    message.error(`开启 API 反代失败（${step}）: ` + formatError(err))
  } finally {
    applyingAPINginx.value = false
  }
}

async function disableAPINginx() {
  disablingAPINginx.value = true
  try {
    const res = await desktopApi.disableAPINginx()
    form.api_nginx_enabled = res.enabled
    apiNginxResult.value = res.message
    message.success(res.message)
  } catch (err) {
    message.error('停用失败: ' + formatError(err))
  } finally {
    disablingAPINginx.value = false
  }
}

async function refreshCFStatus() {
  try {
    cfStatus.value = await desktopApi.getCFTunnelStatus()
  } catch (err) {
    message.error('查询 cloudflared 状态失败: ' + formatError(err))
  }
}

async function refreshSpeedtest() {
  try {
    speedtestStatus.value = await desktopApi.getSpeedtestStatus()
    speedtestForm.domain = speedtestStatus.value.domain
    speedtestForm.sub_path = speedtestStatus.value.sub_path || '/speedtest'
  } catch (err) {
    message.error('查询测速源站状态失败: ' + formatError(err))
  }
}

async function saveSpeedtest() {
  try {
    await speedtestFormRef.value?.validate()
  } catch {
    return
  }
  savingSpeedtest.value = true
  try {
    speedtestStatus.value = await desktopApi.updateSpeedtest({
      domain: speedtestForm.domain.trim(),
      sub_path: speedtestForm.sub_path.trim()
    })
    message.success('测速域名与 Subpath 已保存')
  } catch (err) {
    message.error('保存测速设置失败: ' + formatError(err))
  } finally {
    savingSpeedtest.value = false
  }
}

async function startSpeedtest() {
  togglingSpeedtest.value = true
  try {
    speedtestStatus.value = await desktopApi.startSpeedtest()
    message.success('测速源站已启动：' + (speedtestStatus.value.url || ''))
  } catch (err) {
    message.error('启动测速源站失败: ' + formatError(err))
  } finally {
    togglingSpeedtest.value = false
  }
}

async function stopSpeedtest() {
  togglingSpeedtest.value = true
  try {
    speedtestStatus.value = await desktopApi.stopSpeedtest()
    message.success('测速源站已停止')
  } catch (err) {
    message.error('停止测速源站失败: ' + formatError(err))
  } finally {
    togglingSpeedtest.value = false
  }
}

async function installCF() {
  installingCF.value = true
  try {
    const res = await desktopApi.installCFTunnel()
    message.success(`${res.message} (${res.binary_path})`)
    await refreshCFStatus()
  } catch (err) {
    message.error('安装 cloudflared 失败: ' + formatError(err))
  } finally {
    installingCF.value = false
  }
}

async function setupCF() {
  if (!cfToken.value.trim()) {
    message.warning('请粘贴 Cloudflare Tunnel Token')
    return
  }
  settingUpCF.value = true
  try {
    const res = await desktopApi.setupCFTunnel(cfToken.value.trim())
    cfStatus.value = res.status
    cfToken.value = ''
    message.success(res.message)
  } catch (err) {
    message.error('配置 Tunnel 失败: ' + formatError(err))
  } finally {
    settingUpCF.value = false
  }
}

async function cfAction(action: 'start' | 'stop' | 'restart' | 'uninstall') {
  cfActionLoading.value = action
  try {
    const res = await desktopApi.cfTunnelServiceAction(action)
    cfStatus.value = res.status
    message.success(res.message)
  } catch (err) {
    message.error(`执行 ${action} 失败: ` + formatError(err))
  } finally {
    cfActionLoading.value = ''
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

// 切到反代页签时刷新证书记录，用户刚在「域名证书」加的证书立刻可见
watch(activeTab, (tab) => {
  if (tab === 'proxy') loadCertDomains()
})

onMounted(() => {
  // 客户端版本取不到时降级为空串隐藏，不阻塞设置页加载
  fetchClientVersion().then((ver) => {
    clientVersion.value = ver
  })
  load()
})
</script>
