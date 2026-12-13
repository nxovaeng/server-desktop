import { describe, expect, it } from 'vitest'
import type { DomainDTO } from '@/api/types'
import { certMatchText, certRecordOptions, domainAfterPickingCert, domainForCertRecord, matchCertRecord, proxyDomainError, selectedCertRecordId } from './certMatch'

function rec(partial: Partial<DomainDTO>): DomainDTO {
  return {
    id: partial.domain || 'x',
    domain: '',
    type: 'direct',
    is_wildcard: false,
    cert_path: '/etc/ssl/fullchain.pem',
    key_path: '/etc/ssl/key.pem',
    enabled: true,
    has_cert: true,
    cert_expiry_date: null,
    days_to_expiry: null,
    cert_issuer: '',
    created_at: '',
    updated_at: '',
    ...partial
  }
}

describe('matchCertRecord（与后端 findMatchingDomainCert 同口径）', () => {
  it('精确匹配', () => {
    const m = matchCertRecord([rec({ domain: 'sub.example.com' })], 'sub.example.com')
    expect(m.kind).toBe('matched')
    expect(m.via).toBe('exact')
  })

  it('*.parent 通配覆盖一层子域', () => {
    const m = matchCertRecord([rec({ domain: '*.example.com', is_wildcard: true })], 'sub.example.com')
    expect(m.kind).toBe('matched')
    expect(m.via).toBe('wildcard')
  })

  it('parent + is_wildcard 通配覆盖一层子域（入站下拉看得到、反代曾报没证书的形态）', () => {
    const m = matchCertRecord([rec({ domain: 'example.com', is_wildcard: true })], 'sub.example.com')
    expect(m.kind).toBe('matched')
    expect(m.via).toBe('wildcard')
    expect(certMatchText(m, 'sub.example.com')).toContain('已匹配通配符证书记录 example.com')
  })

  it('多级子域不被一层通配覆盖', () => {
    const domains = [rec({ domain: '*.example.com', is_wildcard: true }), rec({ domain: 'example.com', is_wildcard: true })]
    expect(matchCertRecord(domains, 'a.b.example.com').kind).toBe('none')
  })

  it('非通配父域不覆盖子域', () => {
    expect(matchCertRecord([rec({ domain: 'example.com' })], 'sub.example.com').kind).toBe('none')
  })

  it('禁用与证书文件不可用分因', () => {
    const disabled = matchCertRecord([rec({ domain: 'example.com', is_wildcard: true, enabled: false })], 'sub.example.com')
    expect(disabled.kind).toBe('disabled')
    expect(certMatchText(disabled, 'sub.example.com')).toContain('已禁用')
    const missing = matchCertRecord([rec({ domain: 'sub.example.com', has_cert: false })], 'sub.example.com')
    expect(missing.kind).toBe('missing')
  })

  it('未匹配文案列出三种可接受记录形式', () => {
    const text = certMatchText(matchCertRecord([], 'sub.example.com'), 'sub.example.com')
    expect(text).toContain('sub.example.com、*.example.com 或 example.com（通配符证书）')
  })
})

describe('domainForCertRecord / certRecordOptions', () => {
  it('精确记录填自身，通配记录填 *.parent 待改前缀', () => {
    expect(domainForCertRecord(rec({ domain: 'api.example.com' }))).toBe('api.example.com')
    expect(domainForCertRecord(rec({ domain: '*.example.com', is_wildcard: true }))).toBe('*.example.com')
    expect(domainForCertRecord(rec({ domain: 'example.com', is_wildcard: true }))).toBe('*.example.com')
  })

  it('已有具体子域名选通配证书不覆盖域名（v0.3.2 实测 bug）', () => {
    const wild = rec({ domain: 'example.com', is_wildcard: true })
    expect(domainAfterPickingCert(wild, 'sub.example.com')).toBe('sub.example.com')
    const wildStar = rec({ domain: '*.example.com', is_wildcard: true })
    expect(domainAfterPickingCert(wildStar, 'api.example.com')).toBe('api.example.com')
    const exact = rec({ domain: 'sub.example.com' })
    expect(domainAfterPickingCert(exact, 'sub.example.com')).toBe('sub.example.com')
  })

  it('空域名/不被覆盖/含 * 时选证书才填模板', () => {
    const wild = rec({ domain: 'example.com', is_wildcard: true })
    expect(domainAfterPickingCert(wild, '')).toBe('*.example.com')
    expect(domainAfterPickingCert(wild, 'other.org')).toBe('*.example.com')
    expect(domainAfterPickingCert(wild, '*.example.com')).toBe('*.example.com')
    expect(domainAfterPickingCert(rec({ domain: 'api.example.com' }), '')).toBe('api.example.com')
  })

  it('下拉选中由域名匹配派生，含 * 不选中且不误判匹配', () => {
    const domains = [rec({ id: 'w1', domain: 'example.com', is_wildcard: true })]
    expect(selectedCertRecordId(domains, 'sub.example.com')).toBe('w1')
    expect(selectedCertRecordId(domains, 'other.org')).toBeNull()
    expect(selectedCertRecordId(domains, '*.example.com')).toBeNull()
    expect(matchCertRecord(domains, '*.example.com').kind).toBe('invalid')
    expect(certMatchText(matchCertRecord(domains, '*.example.com'), '*.example.com')).toContain('含 *')
  })

  it('开启前校验拦空域名与含 * 域名', () => {
    expect(proxyDomainError('', '订阅域名')).toContain('请先填写订阅域名')
    expect(proxyDomainError('*.example.com', '订阅域名')).toContain('不能含 *')
    expect(proxyDomainError('sub.example.com', '订阅域名')).toBeNull()
  })

  it('下拉选项标注通配与禁用', () => {
    const opts = certRecordOptions([
      rec({ id: '1', domain: 'example.com', is_wildcard: true }),
      rec({ id: '2', domain: 'api.example.com', enabled: false })
    ])
    expect(opts[0].label).toContain('通配符')
    expect(opts[1].label).toContain('已禁用')
  })
})
