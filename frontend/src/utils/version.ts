// 版本号展示归一化：服务端 server_version 自带 v 前缀（如 v0.3.9），
// 客户端注入的 Version 形态不一（tag 名 v0.3.9 / ci-<sha> / dev）。
// 展示层统一走这里，避免各处再拼 v 出现 vv0.3.9。
//
// 规则：
// - 空 / null / undefined / 纯空白 -> ''（调用方据此隐藏或降级文案）
// - semver 形态（可带任意个前导 v/V，如 0.3.9、v0.3.9、vv0.3.9、
//   v0.3.9-rc.1、git describe 的 v0.3.8-2-gabc1234-dirty）
//   -> 去掉全部前导 v 后只拼一个：v0.3.9
// - 非 semver 形态（dev、ci-abc123、裸 sha 等）-> 原样返回，不拼 v
const SEMVER_RE = /^\d+\.\d+(?:\.\d+)?(?:[-+][0-9A-Za-z.-]+)?$/

export function formatVersion(raw?: string | null): string {
  if (!raw) return ''
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const bare = trimmed.replace(/^[vV]+/, '')
  if (SEMVER_RE.test(bare)) return 'v' + bare
  return trimmed
}
