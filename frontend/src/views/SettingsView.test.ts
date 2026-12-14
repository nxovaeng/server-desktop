import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// 「域名与 Nginx 反代」页回归：按钮应为「开启…反代」，域名输入直接在卡内
// （与基础参数同一 form 字段），且明示证书前置条件。SettingsView 挂载依赖
// 多，这里按源码断言文案与绑定。
const src = readFileSync('src/views/SettingsView.vue', 'utf-8')
const proxyTab = src.slice(src.indexOf('name="proxy"'), src.indexOf('name="tunnel"'))

describe('域名与 Nginx 反代页签', () => {
  it('按钮为开启 API 反代 / 开启订阅 Nginx 反代，无旧文案', () => {
    expect(proxyTab).toContain('开启 API 反代')
    expect(proxyTab).toContain('开启订阅 Nginx 反代')
    expect(src).not.toContain('保存域名并开启 API 反代')
    expect(src).not.toContain('保存域名并应用订阅 Nginx')
  })

  it('两卡内直接有域名输入，绑定同一 form 字段', () => {
    expect(proxyTab).toContain('v-model:value="form.api_domain"')
    expect(proxyTab).toContain('v-model:value="form.sub_domain"')
    expect(proxyTab).toContain('v-model:value="form.sub_path"')
  })

  it('明示证书前置条件', () => {
    expect(proxyTab.match(/前置条件：该域名须先在「域名证书」有精确或通配符匹配的证书记录/g)).toHaveLength(2)
  })

  it('两卡有证书记录下拉与匹配状态，列表与入站下拉同源', () => {
    expect(proxyTab.match(/从现有证书记录选择/g)).toHaveLength(2)
    expect(proxyTab).toContain('certMatchText(apiCertMatch, form.api_domain)')
    expect(proxyTab).toContain('certMatchText(subCertMatch, form.sub_domain)')
    expect(src).toContain('desktopApi.listDomains()')
    expect(src).toContain('matchCertRecord(certDomains.value, form.api_domain)')
    expect(src).toContain('matchCertRecord(certDomains.value, form.sub_domain)')
  })

  it('证书下拉选中由匹配派生，不写死 null；选证书不无条件覆盖域名', () => {
    expect(proxyTab).toContain(':value="apiSelectedCertId"')
    expect(proxyTab).toContain(':value="subSelectedCertId"')
    expect(proxyTab).not.toContain(':value="null"')
    expect(src).toContain('domainAfterPickingCert(record, current)')
    expect(src).not.toContain('domainForCertRecord(record)')
  })

  it('开启前前端拦空/含 * 域名，不发请求吃 400', () => {
    expect(src).toContain("proxyDomainError(form.sub_domain, '订阅域名')")
    expect(src).toContain("proxyDomainError(form.api_domain, 'API 域名')")
  })

  it('订阅/API 域名单值只读，基础参数修改；路径仍可编辑', () => {
    expect(proxyTab).toMatch(/v-model:value="form\.sub_domain"[^>]*readonly/)
    expect(proxyTab).toMatch(/v-model:value="form\.api_domain"[^>]*readonly/)
    expect(proxyTab).toContain('不支持多订阅地址')
    expect(proxyTab).not.toMatch(/v-model:value="form\.sub_path"[^>]*readonly/)
  })

  it('开启时把下拉选中的证书记录 ID 传给后端，不按域名重查', () => {
    expect(src).toContain("applySubscriptionNginx(subSelectedCertId.value ?? '')")
    expect(src).toContain("applyAPINginx(apiSelectedCertId.value ?? '')")
  })

  it('开启成功显示 stream 路由与警告，不静默报成功', () => {
    expect(src.match(/stream 路由：\$\{res\.stream_route\}/g)).toHaveLength(2)
    expect(src.match(/res\.warnings\?\.forEach/g)).toHaveLength(2)
  })

  it('stream 引用状态卡在反代页签两卡上方，切页签激活拉取', () => {
    const cardAt = proxyTab.indexOf('<StreamIncludeCard')
    expect(cardAt).toBeGreaterThan(-1)
    expect(cardAt).toBeLessThan(proxyTab.indexOf('控制面 API 域名反代'))
    expect(proxyTab).toContain(':active="activeTab === \'proxy\'"')
    expect(proxyTab).toContain(':connected="conn.status.connected"')
  })

  it('前置模式卡在反代页签顶部，stream 卡按模式显隐', () => {
    const cardAt = proxyTab.indexOf('<FrontModeCard')
    expect(cardAt).toBeGreaterThan(-1)
    expect(cardAt).toBeLessThan(proxyTab.indexOf('<StreamIncludeCard'))
    expect(proxyTab).toContain(':front-mode="form.front_mode"')
    expect(proxyTab).toContain('@switched="refreshSettingsAfterFrontModeSwitch"')
    expect(src).toContain("front_mode: settings.front_mode || 'stream'")
  })

  it('普通保存不带 front_mode（不绕过预览触发事务切换）', () => {
    const start = src.indexOf('async function save()')
    const saveBody = src.slice(start, src.indexOf('async function refreshSettingsAfterFrontModeSwitch'))
    expect(saveBody).not.toContain('front_mode:')
  })

  it('开启失败透传后端具体原因', () => {
    expect(src).toContain('开启订阅 Nginx 反代失败（${step}）')
    expect(src).toContain('开启 API 反代失败（${step}）')
    expect(src).toContain("let step = '保存域名设置'")
    expect(src).toContain("step = '应用 Nginx 配置'")
  })
})
