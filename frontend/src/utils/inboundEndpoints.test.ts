import { describe, expect, it } from 'vitest'
import {
  INBOUND_PRESETS,
  applyInboundPreset,
  emptyEndpoint,
  endpointsFromDTO,
  normalizeEndpointsForSave,
  normalizeXhttpMode,
  payloadMode,
  validateEndpoints
} from './inboundEndpoints'
import type { InboundEndpointDTO } from '@/api/types'

const ep = (patch: Partial<InboundEndpointDTO> = {}): InboundEndpointDTO => ({
  ...emptyEndpoint(),
  address: 'cdn.example.com',
  ...patch
})

describe('预设填充', () => {
  it('四档预设齐全且均为 vless', () => {
    expect(INBOUND_PRESETS.map((p) => p.key)).toEqual([
      'cdn-xhttp-stable',
      'cdn-xhttp-lowlatency',
      'cdn-grpc',
      'cdn-ws'
    ])
    expect(INBOUND_PRESETS.every((p) => p.protocol === 'vless')).toBe(true)
  })

  it('稳定档=packet-up、低延迟档=stream-up、gRPC/WS 传输正确', () => {
    const byKey = Object.fromEntries(INBOUND_PRESETS.map((p) => [p.key, applyInboundPreset(p)]))
    expect(byKey['cdn-xhttp-stable']).toEqual({ protocol: 'vless', transport: 'xhttp', mode: 'packet-up' })
    expect(byKey['cdn-xhttp-lowlatency']).toEqual({ protocol: 'vless', transport: 'xhttp', mode: 'stream-up' })
    expect(byKey['cdn-grpc'].transport).toBe('grpc')
    expect(byKey['cdn-ws'].transport).toBe('ws')
  })
})

describe('normalizeXhttpMode', () => {
  it('只保留两档，其余归一到默认 packet-up', () => {
    expect(normalizeXhttpMode('stream-up')).toBe('stream-up')
    expect(normalizeXhttpMode('packet-up')).toBe('packet-up')
    expect(normalizeXhttpMode('')).toBe('packet-up')
    expect(normalizeXhttpMode(undefined)).toBe('packet-up')
    expect(normalizeXhttpMode('stream-one')).toBe('packet-up')
  })
})

describe('payloadMode', () => {
  it('xhttp 两档原样发送', () => {
    expect(payloadMode('vless', 'xhttp', 'packet-up')).toBe('packet-up')
    expect(payloadMode('vless', 'xhttp', 'stream-up')).toBe('stream-up')
  })

  it('ws/grpc 发送空串（后端非空即拒）', () => {
    expect(payloadMode('vless', 'ws', 'packet-up')).toBe('')
    expect(payloadMode('vless', 'grpc', 'packet-up')).toBe('')
  })

  it('WireGuard 发送空串（即使 form.transport 残留 xhttp）', () => {
    expect(payloadMode('wireguard', 'raw', 'packet-up')).toBe('')
    expect(payloadMode('wireguard', 'xhttp', 'stream-up')).toBe('')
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

  it('path 非空须 / 开头；grpc 时 path 非空直接报错', () => {
    expect(validateEndpoints([ep({ path: 'abc' })], 'xhttp').map((e) => e.field)).toEqual(['path'])
    expect(validateEndpoints([ep({ path: '/abc' })], 'grpc').map((e) => e.field)).toEqual(['path'])
    expect(validateEndpoints([ep()], 'grpc')).toEqual([])
  })
})

describe('endpointsFromDTO / normalizeEndpointsForSave', () => {
  it('回填按 sort_order 排序并补默认值，不改原数组', () => {
    const dto = [ep({ address: 'b.example.com', sort_order: 1 }), ep({ address: 'a.example.com', sort_order: 0, port: 0 })]
    const out = endpointsFromDTO(dto)
    expect(out.map((e) => e.address)).toEqual(['a.example.com', 'b.example.com'])
    expect(out[0].port).toBe(443)
    expect(dto[0].address).toBe('b.example.com')
    expect(endpointsFromDTO(undefined)).toEqual([])
    expect(endpointsFromDTO(null)).toEqual([])
  })

  it('保存归一化：trim、sort_order 按行序、grpc 清空 path', () => {
    const out = normalizeEndpointsForSave(
      [ep({ address: ' a.example.com ', path: '/x', sort_order: 9 }), ep({ address: 'b.example.com', enabled: false })],
      'grpc'
    )
    expect(out[0]).toMatchObject({ address: 'a.example.com', path: '', sort_order: 0 })
    expect(out[1]).toMatchObject({ sort_order: 1, enabled: false })
  })
})
