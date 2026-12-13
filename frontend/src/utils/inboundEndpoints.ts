// 入站多端点（endpoints）与 CDN 预设的纯逻辑：校验、归一化、预设填充。
// 抽到 utils 是为了可测（InboundsView.vue 只负责渲染与调用）。
// 契约（与后端 apiserver 对齐）：
// - endpoints 整表替换；元素字段 remark/address/port(默认443)/sni/host/path/enabled/sort_order
// - sni/host/path 为空表示继承入站级配置
// - grpc 入站的 endpoint path 后端保存即拒（serviceName 不能按域名覆盖）
// - xhttp mode 只允许 packet-up（默认，CDN 稳定档）与 stream-up（低延迟档）
import type { InboundEndpointDTO, InboundProtocol, InboundTransport, XhttpMode } from '@/api/types'
import { isDomain, isHost, isPort } from './formValidators'

export const XHTTP_MODES: { value: XhttpMode; label: string; hint: string }[] = [
  {
    value: 'packet-up',
    label: 'packet-up（CDN 稳定档，默认）',
    hint: '多 POST 多路复用，CDN 兼容最好'
  },
  {
    value: 'stream-up',
    label: 'stream-up（低延迟档）',
    hint: '长流上传，延迟更低，对 CDN 长连接支持要求更高'
  }
]

// 后端回的 mode 可能是空串或历史值（抛掉历史包袱后只剩两档）；
// 非 stream-up 一律归一到默认档 packet-up，避免下拉无选中项。
export function normalizeXhttpMode(mode: string | null | undefined): XhttpMode {
  return mode === 'stream-up' ? 'stream-up' : 'packet-up'
}

// 保存 payload 的 mode：后端 validateModeAndEndpoints 要求 ws/grpc/WireGuard 入站
// mode 必须为空串，非空保存即拒；只有非 WG 的 xhttp 入站才发所选档位。
// form.mode 内部可保留 packet-up（预设填充/高亮用），只在 payload 层收敛。
export function payloadMode(
  protocol: InboundProtocol,
  transport: InboundTransport,
  mode: XhttpMode
): XhttpMode | '' {
  return protocol !== 'wireguard' && transport === 'xhttp' ? mode : ''
}

export interface InboundPreset {
  key: string
  label: string
  protocol: InboundProtocol
  transport: InboundTransport
  mode: XhttpMode
}

// CDN 预设：点选只填充 protocol/transport/mode，其余字段仍可改。
export const INBOUND_PRESETS: InboundPreset[] = [
  { key: 'cdn-xhttp-stable', label: 'CDN XHTTP 稳定档', protocol: 'vless', transport: 'xhttp', mode: 'packet-up' },
  { key: 'cdn-xhttp-lowlatency', label: 'CDN XHTTP 低延迟档', protocol: 'vless', transport: 'xhttp', mode: 'stream-up' },
  { key: 'cdn-grpc', label: 'CDN gRPC', protocol: 'vless', transport: 'grpc', mode: 'packet-up' },
  { key: 'cdn-ws', label: 'CDN WS 兼容', protocol: 'vless', transport: 'ws', mode: 'packet-up' }
]

export function applyInboundPreset(preset: InboundPreset): {
  protocol: InboundProtocol
  transport: InboundTransport
  mode: XhttpMode
} {
  return { protocol: preset.protocol, transport: preset.transport, mode: preset.mode }
}

export function emptyEndpoint(): InboundEndpointDTO {
  return { remark: '', address: '', port: 443, sni: '', host: '', path: '', enabled: true, sort_order: 0 }
}

// 编辑回填：容忍后端缺字段/旧数据，补默认值并按 sort_order 排序（深拷贝，不回写 DTO）。
export function endpointsFromDTO(list: InboundEndpointDTO[] | null | undefined): InboundEndpointDTO[] {
  if (!list?.length) return []
  return [...list]
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
    .map((e) => ({
      remark: e.remark ?? '',
      address: e.address ?? '',
      port: e.port || 443,
      sni: e.sni ?? '',
      host: e.host ?? '',
      path: e.path ?? '',
      enabled: e.enabled !== false,
      sort_order: e.sort_order ?? 0
    }))
}

export interface EndpointFieldError {
  index: number
  field: 'address' | 'port' | 'sni' | 'host' | 'path'
  message: string
}

function isPlainDomain(v: string): boolean {
  // SNI/Host 不接受泛域名（isDomain 允许 *. 前缀，这里排除）
  return isDomain(v) && !v.startsWith('*.')
}

// 多值版校验：错误定位到行（index）与字段，视图据此标红对应输入框。
export function validateEndpoints(
  endpoints: InboundEndpointDTO[],
  transport: InboundTransport
): EndpointFieldError[] {
  const errors: EndpointFieldError[] = []
  endpoints.forEach((e, index) => {
    const address = (e.address || '').trim()
    if (!address) {
      errors.push({ index, field: 'address', message: '连接地址必填' })
    } else if (!isHost(address)) {
      errors.push({ index, field: 'address', message: '连接地址须为域名或 IP' })
    }
    if (!isPort(e.port, 1, 65535)) {
      errors.push({ index, field: 'port', message: '端口须为 1-65535 的整数' })
    }
    const sni = (e.sni || '').trim()
    if (sni && !isPlainDomain(sni)) {
      errors.push({ index, field: 'sni', message: 'SNI 须为域名（留空继承）' })
    }
    const host = (e.host || '').trim()
    if (host && !isPlainDomain(host)) {
      errors.push({ index, field: 'host', message: 'Host 须为域名（留空继承）' })
    }
    const path = (e.path || '').trim()
    if (transport === 'grpc') {
      if (path) {
        errors.push({ index, field: 'path', message: 'gRPC 端点不支持覆盖路径，多域名共用 ServiceName' })
      }
    } else if (path && !path.startsWith('/')) {
      errors.push({ index, field: 'path', message: '路径须以 / 开头（留空继承）' })
    }
  })
  return errors
}

// 保存前归一化：trim、sort_order 按当前行序重排、grpc 强制清空 path（与后端拒绝规则对齐，
// 避免禁用框里残留旧值被提交）。
export function normalizeEndpointsForSave(
  endpoints: InboundEndpointDTO[],
  transport: InboundTransport
): InboundEndpointDTO[] {
  return endpoints.map((e, i) => ({
    remark: (e.remark || '').trim(),
    address: (e.address || '').trim(),
    port: e.port || 443,
    sni: (e.sni || '').trim(),
    host: (e.host || '').trim(),
    path: transport === 'grpc' ? '' : (e.path || '').trim(),
    enabled: e.enabled !== false,
    sort_order: i
  }))
}
