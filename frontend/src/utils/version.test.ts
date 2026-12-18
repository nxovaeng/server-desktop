import { describe, expect, it } from 'vitest'
import { formatVersion } from './version'

// formatVersion：服务端版本自带 v 前缀，前端不得再拼出 vv；
// 非 semver 的构建标识（dev / ci-<sha>）原样展示，不拼 v。

describe('formatVersion', () => {
  it('自带 v 前缀的 semver 不重复拼 v', () => {
    expect(formatVersion('v0.3.9')).toBe('v0.3.9')
  })

  it('无前缀的 semver 补一个 v', () => {
    expect(formatVersion('0.3.9')).toBe('v0.3.9')
  })

  it('多余前导 v 归一化为一个', () => {
    expect(formatVersion('vv0.3.9')).toBe('v0.3.9')
    expect(formatVersion('vvv1.2.3')).toBe('v1.2.3')
  })

  it('空值返回空串', () => {
    expect(formatVersion('')).toBe('')
    expect(formatVersion('   ')).toBe('')
    expect(formatVersion(undefined)).toBe('')
    expect(formatVersion(null)).toBe('')
  })

  it('非 semver 形态原样返回不拼 v', () => {
    expect(formatVersion('dev')).toBe('dev')
    expect(formatVersion('ci-abc123')).toBe('ci-abc123')
  })

  it('预发布与 git describe 形态保留后缀', () => {
    expect(formatVersion('v0.3.9-rc.1')).toBe('v0.3.9-rc.1')
    expect(formatVersion('0.1.0-dev')).toBe('v0.1.0-dev')
    expect(formatVersion('v0.3.8-2-g4592f7f-dirty')).toBe('v0.3.8-2-g4592f7f-dirty')
  })

  it('首尾空白先裁剪', () => {
    expect(formatVersion('  v0.3.9  ')).toBe('v0.3.9')
    expect(formatVersion('  dev  ')).toBe('dev')
  })
})
