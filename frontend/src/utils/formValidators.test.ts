import { describe, expect, it } from 'vitest'
import {
  firstInvalidCSVItem,
  isCIDR,
  isDomain,
  isHost,
  isHostPort,
  isHttpUrl,
  isIP,
  isIPv4,
  isIPv6,
  isPort,
  isUUID,
  isWGKey
} from './formValidators'

// 前端表单共用校验器（P1-11 的 :rules 复用同一批判断）：只测格式，不发请求。

describe('isDomain / isHost', () => {
  it('合法域名与泛域名', () => {
    expect(isDomain('example.com')).toBe(true)
    expect(isDomain('*.example.com')).toBe(true)
    expect(isDomain('a-b.c-d.example')).toBe(true)
  })

  it('非法域名', () => {
    expect(isDomain('')).toBe(false)
    expect(isDomain('-bad.com')).toBe(false)
    expect(isDomain('bad-.com')).toBe(false)
    expect(isDomain('exa mple.com')).toBe(false)
    expect(isDomain('*.example.*.com')).toBe(false)
  })

  it('isHost 接受域名或 IP', () => {
    expect(isHost('example.com')).toBe(true)
    expect(isHost('1.2.3.4')).toBe(true)
    expect(isHost('2001:db8::1')).toBe(true)
    expect(isHost('')).toBe(false)
    expect(isHost('not a host!!')).toBe(false)
  })
})

describe('isIPv4 / isIPv6 / isIP', () => {
  it('IPv4 边界', () => {
    expect(isIPv4('0.0.0.0')).toBe(true)
    expect(isIPv4('255.255.255.255')).toBe(true)
    expect(isIPv4('256.1.1.1')).toBe(false)
    expect(isIPv4('1.2.3')).toBe(false)
    expect(isIPv4('1.2.3.4.5')).toBe(false)
  })

  it('IPv6 结构检查（含 :: 压缩）', () => {
    expect(isIPv6('2001:db8::1')).toBe(true)
    expect(isIPv6('::1')).toBe(true)
    expect(isIPv6('2001:0db8:0000:0000:0000:0000:0000:0001')).toBe(true)
    expect(isIPv6('2001:db8:::1')).toBe(false)
    expect(isIPv6('2001:db8::1::2')).toBe(false)
    expect(isIPv6('gggg::1')).toBe(false)
    expect(isIPv6('1.2.3.4')).toBe(false)
  })

  it('isIP 二者任一', () => {
    expect(isIP('8.8.8.8')).toBe(true)
    expect(isIP('::')).toBe(true)
    expect(isIP('example.com')).toBe(false)
  })
})

describe('isCIDR', () => {
  it('单 IP 视为合法（无前缀即主机）', () => {
    expect(isCIDR('192.168.0.1')).toBe(true)
    expect(isCIDR('2001:db8::1')).toBe(true)
  })

  it('v4/v6 前缀范围', () => {
    expect(isCIDR('192.168.0.0/16')).toBe(true)
    expect(isCIDR('10.0.0.1/32')).toBe(true)
    expect(isCIDR('192.168.0.0/33')).toBe(false)
    expect(isCIDR('2001:db8::/32')).toBe(true)
    expect(isCIDR('2001:db8::/129')).toBe(false)
  })

  it('非法形式', () => {
    expect(isCIDR('')).toBe(false)
    expect(isCIDR('192.168.0.0/')).toBe(false)
    expect(isCIDR('192.168.0.0/abc')).toBe(false)
    expect(isCIDR('example.com/24')).toBe(false)
  })
})

describe('isUUID / isWGKey / isHttpUrl', () => {
  it('UUID 格式', () => {
    expect(isUUID('123e4567-e89b-12d3-a456-426614174000')).toBe(true)
    expect(isUUID('123E4567-E89B-12D3-A456-426614174000')).toBe(true)
    expect(isUUID('not-a-uuid')).toBe(false)
    expect(isUUID('123e4567-e89b-12d3-a456')).toBe(false)
  })

  it('WireGuard 密钥为 43 字符 + = 结尾的 base64', () => {
    expect(isWGKey('A'.repeat(43) + '=')).toBe(true)
    expect(isWGKey('A'.repeat(44))).toBe(false)
    expect(isWGKey('short=')).toBe(false)
  })

  it('isHttpUrl 只认 http(s)', () => {
    expect(isHttpUrl('https://example.com/api')).toBe(true)
    expect(isHttpUrl('http://127.0.0.1:8080')).toBe(true)
    expect(isHttpUrl('ftp://example.com')).toBe(false)
    expect(isHttpUrl('not a url')).toBe(false)
    expect(isHttpUrl('')).toBe(false)
  })
})

describe('isPort / isHostPort / firstInvalidCSVItem', () => {
  it('isPort 整数范围校验', () => {
    expect(isPort(1)).toBe(true)
    expect(isPort(65535)).toBe(true)
    expect(isPort(0)).toBe(false)
    expect(isPort(65536)).toBe(false)
    expect(isPort(80.5)).toBe(false)
    expect(isPort('8080')).toBe(true)
    expect(isPort('abc')).toBe(false)
    expect(isPort(51820, 1024, 65535)).toBe(true)
    expect(isPort(80, 1024, 65535)).toBe(false)
  })

  it('isHostPort 域名/IP + 端口，v6 需方括号', () => {
    expect(isHostPort('example.com:443')).toBe(true)
    expect(isHostPort('1.2.3.4:51820')).toBe(true)
    expect(isHostPort('[2001:db8::1]:51820')).toBe(true)
    expect(isHostPort('2001:db8::1:51820')).toBe(false)
    expect(isHostPort('example.com:0')).toBe(false)
    expect(isHostPort('example.com:65536')).toBe(false)
    expect(isHostPort('example.com')).toBe(false)
    expect(isHostPort(':443')).toBe(false)
  })

  it('firstInvalidCSVItem 返回第一个不合法项，无则 null', () => {
    expect(firstInvalidCSVItem('a.com, b.com', isDomain)).toBeNull()
    expect(firstInvalidCSVItem('a.com, bad host, c.com', isDomain)).toBe('bad host')
    expect(firstInvalidCSVItem('', isDomain)).toBeNull()
    expect(firstInvalidCSVItem('  a.com  ,  ', isDomain)).toBeNull()
  })
})
