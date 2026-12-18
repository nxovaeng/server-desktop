import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// acme.sh 续期管理区回归：帐户切换/新增/删除、列表状态、移除确认、
// reload 编辑与签发表单帐户选择。挂载依赖多，按源码断言绑定与文案。
const src = readFileSync('src/views/DomainsView.vue', 'utf-8')

describe('acme.sh 续期管理', () => {
  it('管理区含帐户切换、新增/删除帐户与刷新', () => {
    expect(src).toContain('acme.sh 续期管理')
    expect(src).toContain('v-model:value="acmeAccountId"')
    expect(src).toContain('@update:value="loadAcmeCerts"')
    expect(src).toContain('新增帐户')
    expect(src).toContain('删除帐户')
    expect(src).toContain('desktopApi.listAcmeAccounts()')
    expect(src).toContain('desktopApi.listAcmeCerts(acmeAccountId.value)')
    expect(src).toContain('desktopApi.createAcmeAccount(')
    expect(src).toContain('desktopApi.deleteAcmeAccount(')
  })

  it('列表三态与 reload/安装路径列齐全', () => {
    expect(src).toContain("'已关联'")
    expect(src).toContain("'仅 acme'")
    expect(src).toContain("'仅面板'")
    expect(src).toContain("title: 'reload 命令'")
    expect(src).toContain("title: '安装路径'")
    expect(src).toContain("title: '下次续期'")
  })

  it('移除确认明示停续期、文件默认保留与可选删记录/删文件', () => {
    expect(src).toContain('过期不续费即此操作')
    expect(src).toContain('证书文件默认保留')
    expect(src).toContain('v-model:checked="removeForm.delete_panel_record"')
    expect(src).toContain('v-model:checked="removeForm.delete_files"')
    expect(src).toContain('desktopApi.removeAcmeCert(')
  })

  it('reload 编辑含三预设且明示保存立即执行一次', () => {
    expect(src).toContain('reload nginx + restart xray')
    expect(src).toContain('仅 reload nginx')
    expect(src).toContain('立即执行一次该命令')
    expect(src).toContain('desktopApi.updateAcmeReloadCmd(')
  })

  it('签发表单选帐户、默认 reload 第二档、警告透出', () => {
    expect(src).toContain('v-model:value="issueForm.account_id"')
    expect(src).toContain("ref<'nginx-xray' | 'nginx' | 'custom'>('nginx-xray')")
    expect(src).toContain('account_id: issueForm.account_id')
    expect(src).toContain('reload_cmd:')
    expect(src).toContain('for (const w of res.warnings || [])')
  })
})
