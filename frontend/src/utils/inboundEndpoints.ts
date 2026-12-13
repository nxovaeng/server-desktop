// 入站多端点（endpoints）与 CDN 预设的纯逻辑：校验、归一化、预设填充。
// 抽到 utils 是为了可测（InboundsView.vue 只负责渲染与调用）。
// 契约（与后端 apiserver 对齐）：
// - endpoints 整表替换；元素字段 remark/address/port(默认443)/sni/host/path/mode/enabled/sort_order
// - sni/host/path 为空表示继承入站级配置
// - grpc 入站的 endpoint path 后端保存即拒（serviceName 不能按域名覆盖）
// - xhttp path 固定前缀 /x/（后端归一化：abc 与 /abc 都存 /x/abc，留空随机 /x/<8位hex>），
//   前端校验放宽允许不带前缀输入；ws path 不加前缀、仍须 / 开头
// - mode 是客户端侧 xhttp 模式，按 endpoint 选择：packet-up（默认）/stream-up/stream-one；
//   非 xhttp 端点带 mode 后端保存即拒；服务端入站恒 mode=auto 三种全接受
import type { InboundEndpointDTO, InboundProtocol, InboundTransport, XhttpMode } from '@/api/types'
import { isDomain, isHost, isPort } from './formValidators'

// 与后端 models.XHTTPPathPrefix 镜像同值。
export const XHTTP_PATH_PREFIX = '/x/'

export const XHTTP_MODES: { value: XhttpMode; label: string; hint: string }[] = [
  {
    value: 'packet-up',
    label: 'packet-up（默认）',
    hint: 'CDN 用：多 POST 多路复用，兼容最好'
  },
  {
    value: 'stream-up',
    label: 'stream-up',
    hint: '直连可用：长流上传，延迟更低'
  },
  {
    value: 'stream-one',
    label: 'stream-one',
    hint: '直连可用：单请求双向流'
  }
]

// 后端回的 endpoint mode 可能是空串；合法三值原样保留，其余归一到默认 packet-up。
export function normalizeXhttpMode(mode: string | null | undefined): XhttpMode {
  return mode === 'stream-up' || mode === 'stream-one' ? mode : 'packet-up'
}

export interface InboundPreset {
  key: string
  label: string
  protocol: InboundProtocol
  transport: InboundTransport
}

// CDN 预设：点选只填充 protocol/transport，其余字段仍可改。
// xhttp 的 mode 不在预设里——它按 endpoint 逐条选（CDN 条目 packet-up、直连条目 stream-*）。
export const INBOUND_PRESETS: InboundPreset[] = [
  { key: 'cdn-xhttp', label: 'CDN XHTTP', protocol: 'vless', transport: 'xhttp' },
  { key: 'cdn-grpc', label: 'CDN gRPC', protocol: 'vless', transport: 'grpc' },
  { key: 'cdn-ws', label: 'CDN WS 兼容', protocol: 'vless', transport: 'ws' }
]

export function applyInboundPreset(preset: InboundPreset): {
  protocol: InboundProtocol
  transport: InboundTransport
} {
  return { protocol: preset.protocol, transport: preset.transport }
}

export function emptyEndpoint(): InboundEndpointDTO {
  return { remark: '', address: '', port: 443, sni: '', host: '', path: '', mode: 'packet-up', enabled: true, sort_order: 0 }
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
      mode: normalizeXhttpMode(e.mode),
      enabled: e.enabled !== false,
      sort_order: e.sort_order ?? 0
    }))
}

export interface EndpointFieldError {
  index: number
  field: 'address' | 'port' | 'sni' | 'host' | 'path' | 'mode'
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
    } else if (transport === 'xhttp') {
      // 后端归一化到 /x/ 前缀下，允许不带 / 输入；只拦非法字符。
      if (path && /[\s#\\]/.test(path)) {
        errors.push({ index, field: 'path', message: '路径含非法字符（留空继承）' })
      }
    } else if (path && !path.startsWith('/')) {
      errors.push({ index, field: 'path', message: '路径须以 / 开头（留空继承）' })
    }
    // mode 仅 xhttp 显示/发送；切到非 xhttp 后残留值由
    // normalizeEndpointsForSave 清空，不在这里报错（无 UI 可清）。
    const mode = (e.mode || '').trim()
    if (transport === 'xhttp' && mode && !XHTTP_MODES.some((m) => m.value === mode)) {
      errors.push({ index, field: 'mode', message: 'mode 只允许 packet-up / stream-up / stream-one' })
    }
  })
  return errors
}

// 保存前归一化：trim、sort_order 按当前行序重排、grpc 强制清空 path、
// 非 xhttp 强制清空 mode（与后端拒绝规则对齐，避免残留旧值被提交）。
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
    mode: transport === 'xhttp' ? normalizeXhttpMode(e.mode) : '',
    enabled: e.enabled !== false,
    sort_order: i
  }))
}
