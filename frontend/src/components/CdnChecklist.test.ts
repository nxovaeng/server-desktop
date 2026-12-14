import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { naiveStubs } from '@/test-utils'
import CdnChecklist from './CdnChecklist.vue'

// CDN 清单按前置模式切换文案；stream 保持原清单，http 含
// HTTP/2 to origin 位置、同域名挂站点只 Bypass 节点 path、
// 证书续期 reload nginx。

function mountList(transport: string, frontMode: string) {
  return mount(CdnChecklist, {
    props: { transport, frontMode },
    global: { components: naiveStubs }
  })
}

describe('CdnChecklist', () => {
  it('stream + xhttp：原清单不变', () => {
    const text = mountList('xhttp', 'stream').text()
    expect(text).toContain('域名开橙云（Proxied）')
    expect(text).toContain('开启 HTTP/2 to origin（回源 HTTP/2）')
    expect(text).not.toContain('Protocol Optimization')
    expect(text).toContain('Cache Rules 按 /x/ 前缀匹配设为 Bypass 禁缓存（xhttp path 固定 /x/ 前缀）')
    expect(text).not.toContain('同域名可挂站点')
    expect(text).not.toContain('reload nginx')
    expect(text).toContain('回源 SNI / Host 用上方关联域名')
  })

  it('stream + grpc：含开启 gRPC 与路径前缀 Bypass', () => {
    const text = mountList('grpc', 'stream').text()
    expect(text).toContain('开启 gRPC（Network → gRPC）')
    expect(text).toContain('路径前缀缓存规则设为 Bypass（Cache Rules）')
  })

  it('http + xhttp：HTTP/2 位置、同域名挂站点只 Bypass 节点 path、续期 reload nginx', () => {
    const text = mountList('xhttp', 'http').text()
    expect(text).toContain('Speed > Settings > Protocol Optimization')
    expect(text).toContain('免费版默认开')
    expect(text).toContain('只按节点 path（/x/ 前缀）')
    expect(text).toContain('同域名可挂站点')
    expect(text).toContain('不用 Bypass')
    expect(text).toContain('证书续期后 reload nginx 即可生效，不用重启 xray')
    expect(text).not.toContain('xhttp path 固定 /x/ 前缀')
  })

  it('http + ws：只按节点 path 前缀 Bypass', () => {
    const text = mountList('ws', 'http').text()
    expect(text).toContain('只按节点 path 前缀设为 Bypass')
    expect(text).toContain('同域名可挂站点')
    expect(text).not.toContain('开启 gRPC')
  })

  it('未知模式按 stream 清单', () => {
    const text = mountList('xhttp', '').text()
    expect(text).toContain('Cache Rules 按 /x/ 前缀匹配设为 Bypass')
    expect(text).not.toContain('Protocol Optimization')
  })
})
