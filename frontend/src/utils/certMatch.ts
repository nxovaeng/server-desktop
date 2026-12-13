import type { DomainDTO } from '@/api/types'

// 证书匹配口径与后端 findMatchingDomainCert 一致：精确域名优先，其次
// 一层通配。通配记录两种存法都认：domain="*.parent"，或 domain="parent"
// 且 is_wildcard=true（用户填基础域名、证书 SAN 是通配时就是后者）。
// 多级子域不被一层通配覆盖。

export type CertMatchVia = 'exact' | 'wildcard'

export interface CertMatch {
  kind: 'empty' | 'invalid' | 'matched' | 'disabled' | 'missing' | 'none'
  via?: CertMatchVia
  record?: DomainDTO
}

export function isWildcardRecord(d: DomainDTO): boolean {
  return d.is_wildcard || d.domain.trim().startsWith('*.')
}

// 选中证书记录后应填入的域名模板：精确记录填自身；通配记录填 *.parent，
// 由用户把 * 换成子域名前缀。仅在当前域名为空或不被该证书覆盖时使用，
// 已有具体域名被覆盖时绝不覆盖（见 domainAfterPickingCert）。
export function domainForCertRecord(d: DomainDTO): string {
  const name = d.domain.trim().toLowerCase()
  if (name.startsWith('*.')) return name
  if (d.is_wildcard) return '*.' + name
  return name
}

// 单条记录是否覆盖 host（精确或一层通配，两种通配存法都认）。
// host 含 * 不是具体域名，永不视为被覆盖。
export function recordCoversHost(d: DomainDTO, host: string): boolean {
  const target = host.trim().toLowerCase()
  if (!target || target.includes('*')) return false
  return candidates([d], target).length > 0
}

// 选证书后的域名：下拉选的是记录、不是改域名。已有具体域名且被所选
// 证书覆盖时保持不变；域名为空、含 * 或不被覆盖时才填模板。
export function domainAfterPickingCert(d: DomainDTO, current: string): string {
  const cur = current.trim()
  if (cur && recordCoversHost(d, cur)) return cur
  return domainForCertRecord(d)
}

// 下拉选中状态由当前域名匹配到的记录派生；未匹配/含 * 显示占位。
export function selectedCertRecordId(domains: DomainDTO[], host: string): string | null {
  return matchCertRecord(domains, host).record?.id ?? null
}

// 开启反代前的域名校验：空或含 * 在前端拦下，不发请求吃后端 400。
export function proxyDomainError(host: string, label: string): string | null {
  const target = host.trim()
  if (!target) return `请先填写${label}`
  if (target.includes('*')) return `${label}不能含 *，请把 * 换成具体子域名前缀（如 sub.${target.replace(/^\*\./, '')}）`
  return null
}

function candidates(domains: DomainDTO[], host: string): { record: DomainDTO; via: CertMatchVia }[] {
  const target = host.trim().toLowerCase()
  const out: { record: DomainDTO; via: CertMatchVia }[] = []
  for (const d of domains) {
    if (d.domain.trim().toLowerCase() === target) out.push({ record: d, via: 'exact' })
  }
  const dot = target.indexOf('.')
  if (dot > 0) {
    const parent = target.slice(dot + 1)
    for (const d of domains) {
      if (d.domain.trim().toLowerCase() === '*.' + parent) out.push({ record: d, via: 'wildcard' })
    }
    for (const d of domains) {
      if (d.is_wildcard && d.domain.trim().toLowerCase() === parent) out.push({ record: d, via: 'wildcard' })
    }
  }
  return out
}

export function matchCertRecord(domains: DomainDTO[], host: string): CertMatch {
  const target = host.trim().toLowerCase()
  if (!target) return { kind: 'empty' }
  // *.parent 是待填模板、不是具体域名，不能与通配记录「精确匹配」
  if (target.includes('*')) return { kind: 'invalid' }
  const cands = candidates(domains, target)
  for (const c of cands) {
    if (c.record.enabled && c.record.has_cert && c.record.cert_path && c.record.key_path) {
      return { kind: 'matched', via: c.via, record: c.record }
    }
  }
  for (const c of cands) {
    if (c.record.enabled) return { kind: 'missing', via: c.via, record: c.record }
  }
  for (const c of cands) {
    if (!c.record.enabled) return { kind: 'disabled', via: c.via, record: c.record }
  }
  return { kind: 'none' }
}

export function certMatchText(match: CertMatch, host: string): string {
  const target = host.trim().toLowerCase()
  switch (match.kind) {
    case 'empty':
      return '填写域名后显示证书匹配状态'
    case 'invalid':
      return `域名 ${target} 含 *，请把 * 换成具体子域名前缀后再开启反代`
    case 'matched':
      return match.via === 'exact'
        ? `已匹配证书记录 ${match.record!.domain}（精确匹配，文件以服务器校验为准）`
        : `已匹配通配符证书记录 ${match.record!.domain}（覆盖一层子域，文件以服务器校验为准）`
    case 'disabled':
      return `匹配记录 ${match.record!.domain} 已禁用，请先在「域名证书」启用它`
    case 'missing':
      return `匹配记录 ${match.record!.domain} 证书文件不可用，请检查证书/私钥路径`
    case 'none': {
      const dot = target.indexOf('.')
      const parent = dot > 0 ? target.slice(dot + 1) : ''
      const forms = parent ? `${target}、*.${parent} 或 ${parent}（通配符证书）` : target
      return `未匹配到证书记录：需要 ${forms}，请先在「域名证书」申请/上传，或从下拉选现有证书`
    }
  }
}

export function certRecordOptions(domains: DomainDTO[]): { label: string; value: string }[] {
  return domains.map((d) => ({
    label: `${d.domain}${isWildcardRecord(d) ? '（通配符）' : ''}${d.enabled ? '' : '（已禁用）'}`,
    value: d.id
  }))
}
