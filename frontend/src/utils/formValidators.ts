// 前端表单共用校验器（P1-11）：各视图的 Naive UI :rules 复用同一批格式判断，
// 与 DomainsView / ProfilesView 已有的内联写法保持同一风格（返回 true 或 Error）。
// 注意：这里只做格式校验，不做 DNS 解析、不发请求。

// 域名：允许可选的 *. 泛域名前缀（与 DomainsView 的 domainPattern 一致）
export const domainPattern =
  /^(\*\.)?[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)*$/

export function isDomain(v: string): boolean {
  return domainPattern.test(v.trim())
}

const ipv4Pattern = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/

export function isIPv4(v: string): boolean {
  return ipv4Pattern.test(v.trim())
}

// IPv6 只做结构性检查（冒号分隔的十六进制段，允许 :: 压缩一次），不做全量 RFC 校验
export function isIPv6(v: string): boolean {
  const s = v.trim()
  if (!s.includes(':') || s.includes(':::') || !/^[0-9a-fA-F:]+$/.test(s)) return false
  const parts = s.split('::')
  if (parts.length > 2) return false
  const groups = s.replace('::', ':').split(':').filter(Boolean)
  if (groups.length > 8) return false
  return groups.every((g) => g.length <= 4)
}

export function isIP(v: string): boolean {
  return isIPv4(v) || isIPv6(v)
}

// 主机：域名或 IP
export function isHost(v: string): boolean {
  const s = v.trim()
  return !!s && (isDomain(s) || isIP(s))
}

// 单 IP 或 CIDR（如 192.168.0.0/16、10.0.0.1/32、2001:db8::/32）
export function isCIDR(v: string): boolean {
  const s = v.trim()
  if (!s) return false
  if (!s.includes('/')) return isIP(s)
  const [ip, prefix] = s.split('/')
  if (prefix === undefined || prefix === '' || !/^\d+$/.test(prefix)) return false
  const n = Number(prefix)
  if (isIPv4(ip)) return n >= 0 && n <= 32
  if (isIPv6(ip)) return n >= 0 && n <= 128
  return false
}

const uuidPattern = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/

export function isUUID(v: string): boolean {
  return uuidPattern.test(v.trim())
}

export function isHttpUrl(v: string): boolean {
  try {
    const u = new URL(v.trim())
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

// WireGuard 密钥：44 字符标准 base64（43 个字符 + = 结尾）
export const wgKeyPattern = /^[A-Za-z0-9+/]{43}=$/

export function isWGKey(v: string): boolean {
  return wgKeyPattern.test(v.trim())
}

export function isPort(n: unknown, min = 1, max = 65535): boolean {
  const v = Number(n)
  return Number.isInteger(v) && v >= min && v <= max
}

// 逗号分隔列表逐项校验，返回第一个不合法的项，无不合法项返回 null
export function firstInvalidCSVItem(value: string, check: (item: string) => boolean): string | null {
  const items = value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  for (const item of items) {
    if (!check(item)) return item
  }
  return null
}

// host:port（如 example.com:443、1.2.3.4:51820、[2001:db8::1]:51820）
export function isHostPort(v: string): boolean {
  const s = v.trim()
  if (!s) return false
  const m = s.match(/^(?:\[([0-9a-fA-F:]+)\]|([^:[\]]+)):(\d+)$/)
  if (!m) return false
  const host = m[1] || m[2]
  const port = Number(m[3])
  return (isDomain(host) || isIP(host)) && Number.isInteger(port) && port >= 1 && port <= 65535
}
