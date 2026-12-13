import { describe, expect, it } from 'vitest'
import {
  INBOUND_PRESETS,
  XHTTP_PATH_PREFIX,
  applyInboundPreset,
  emptyEndpoint,
  endpointsFromDTO,
  normalizeEndpointsForSave,
  normalizeXhttpMode,
  validateEndpoints
} from './inboundEndpoints'
import type { InboundEndpointDTO } from '@/api/types'

const ep = (patch: Partial<InboundEndpointDTO> = {}): InboundEndpointDTO => ({
  ...emptyEndpoint(),
  address: 'cdn.example.com',
  ...patch
})

describe('预设填充', () => {
  it('三档预设齐全且均为 vless，不带 mode（mode 按 endpoint 选）', () => {
    expect(INBOUND_PRESETS.map((p) => p.key)).toEqual(['cdn-xhttp', 'cdn-grpc', 'cdn-ws'])
    expect(INBOUND_PRESETS.every((p) => p.protocol === 'vless')).toBe(true)
  })

  it('预设只填充 protocol/transport', () => {
    const byKey = Object.fromEntries(INBOUND_PRESETS.map((p) => [p.key, applyInboundPreset(p)]))
    expect(byKey['cdn-xhttp']).toEqual({ protocol: 'vless', transport: 'xhttp' })
    expect(byKey['cdn-grpc']).toEqual({ protocol: 'vless', transport: 'grpc' })
    expect(byKey['cdn-ws']).toEqual({ protocol: 'vless', transport: 'ws' })
  })
})

describe('normalizeXhttpMode', () => {
  it('三值原样保留，其余归一到默认 packet-up', () => {
    expect(normalizeXhttpMode('packet-up')).toBe('packet-up')
    expect(normalizeXhttpMode('stream-up')).toBe('stream-up')
    expect(normalizeXhttpMode('stream-one')).toBe('stream-one')
    expect(normalizeXhttpMode('')).toBe('packet-up')
    expect(normalizeXhttpMode(undefined)).toBe('packet-up')
    expect(normalizeXhttpMode('auto')).toBe('packet-up')
  })
})

describe('validateEndpoints', () => {
  it('合法条目（含 IP 地址、空 sni/host/path 继承）无错误', () => {
    expect(validateEndpoints([ep(), ep({ address: '1.2.3.4', sni: 'a.example.com', host: 'b.example.com', path: '/x' })], 'xhttp')).toEqual([])
    expect(validateEndpoints([], 'xhttp')).toEqual([])
  })

  it('address 必填且须域名或 IP，错误定位到行', () => {
    const errs = validateEndpoints([ep(), ep({ address: '  ' }), ep({ address: 'not a host!!' })], 'ws')
    expect(errs).toEqual([
      { index: 1, field: 'address', message: '连接地址必填' },
      { index: 2, field: 'address', message: '连接地址须为域名或 IP' }
    ])
  })

  it('port 须 1-65535 整数', () => {
    for (const port of [0, 65536, 443.5, Number.NaN]) {
      const errs = validateEndpoints([ep({ port })], 'xhttp')
      expect(errs.map((e) => e.field)).toEqual(['port'])
    }
    expect(validateEndpoints([ep({ port: 8443 })], 'xhttp')).toEqual([])
  })

  it('sni/host 非空须域名且不接受泛域名', () => {
    const errs = validateEndpoints([ep({ sni: '*.example.com', host: 'bad host' })], 'xhttp')
    expect(errs.map((e) => e.field)).toEqual(['sni', 'host'])
  })

  it('ws path 非空须 / 开头；xhttp 允许不带 /（后端归一 /x/）；grpc 时 path 非空直接报错', () => {
    expect(validateEndpoints([ep({ path: 'abc' })], 'ws').map((e) => e.field)).toEqual(['path'])
    expect(validateEndpoints([ep({ path: 'abc' })], 'xhttp')).toEqual([])
    expect(validateEndpoints([ep({ path: '/abc' })], 'grpc').map((e) => e.field)).toEqual(['path'])
    expect(validateEndpoints([ep({ path: '', mode: '' })], 'grpc')).toEqual([])
  })

  it('mode 仅 xhttp 端点可填且须三值之一', () => {
    expect(validateEndpoints([ep({ mode: 'stream-one' })], 'xhttp')).toEqual([])
    expect(validateEndpoints([ep({ mode: 'auto' as never })], 'xhttp').map((e) => e.field)).toEqual(['mode'])
    // 非 xhttp 残留 mode 不报错，保存归一化时清空（见下方 normalize 用例）
    expect(validateEndpoints([ep({ mode: 'packet-up' })], 'ws')).toEqual([])
  })
})

describe('endpointsFromDTO / normalizeEndpointsForSave', () => {
  it('回填按 sort_order 排序并补默认值，不改原数组', () => {
    const dto = [ep({ address: 'b.example.com', sort_order: 1 }), ep({ address: 'a.example.com', sort_order: 0, port: 0 })]
    const out = endpointsFromDTO(dto)
    expect(out.map((e) => e.address)).toEqual(['a.example.com', 'b.example.com'])
    expect(out[0].port).toBe(443)
    expect(out[0].mode).toBe('packet-up')
    expect(dto[0].address).toBe('b.example.com')
    expect(endpointsFromDTO(undefined)).toEqual([])
    expect(endpointsFromDTO(null)).toEqual([])
  })

  it('保存归一化：trim、sort_order 按行序、grpc 清空 path 与 mode', () => {
    const out = normalizeEndpointsForSave(
      [ep({ address: ' a.example.com ', path: '/x', mode: 'stream-up', sort_order: 9 }), ep({ address: 'b.example.com', enabled: false })],
      'grpc'
    )
    expect(out[0]).toMatchObject({ address: 'a.example.com', path: '', mode: '', sort_order: 0 })
    expect(out[1]).toMatchObject({ sort_order: 1, enabled: false, mode: '' })
  })

  it('xhttp 保存保留逐条 mode，空归一 packet-up', () => {
    const out = normalizeEndpointsForSave(
      [ep({ mode: 'stream-one' }), ep({ address: 'b.example.com', mode: '' })],
      'xhttp'
    )
    expect(out.map((e) => e.mode)).toEqual(['stream-one', 'packet-up'])
  })
})

describe('xhttp path 固定前缀 /x/', () => {
  it('前缀常量与后端镜像同值', () => {
    expect(XHTTP_PATH_PREFIX).toBe('/x/')
  })
  it('xhttp endpoint path 允许不带 / 输入（后端归一），非法字符仍拦', () => {
    expect(validateEndpoints([ep({ path: 'abc' })], 'xhttp')).toEqual([])
    expect(validateEndpoints([ep({ path: '/x/abc' })], 'xhttp')).toEqual([])
    expect(validateEndpoints([ep({ path: 'a b' })], 'xhttp').some((e) => e.field === 'path')).toBe(true)
  })
  it('ws endpoint path 仍须 / 开头', () => {
    expect(validateEndpoints([ep({ path: 'abc' })], 'ws').some((e) => e.field === 'path')).toBe(true)
    expect(validateEndpoints([ep({ path: '/abc' })], 'ws')).toEqual([])
  })
})
