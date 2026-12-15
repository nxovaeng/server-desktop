import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// 窄窗口弹窗防溢出回归（2026-12-16 真机：迁移预览确认键跑到窗口外）：
// 全局封顶视口宽度 + 长串断行，预览弹窗宽度用 min() 响应式。
const css = readFileSync('src/style.css', 'utf-8')
const frontMode = readFileSync('src/components/FrontModeCard.vue', 'utf-8')
const streamInclude = readFileSync('src/components/StreamIncludeCard.vue', 'utf-8')

describe('弹窗窄窗口防溢出', () => {
  it('全局 n-modal 封顶 100vw-24px 且长串任意断行', () => {
    expect(css).toContain('.n-modal-container .n-modal')
    expect(css).toContain('max-width: calc(100vw - 24px)')
    expect(css).toContain('overflow-wrap: anywhere')
    expect(css).toContain('min-width: 0')
  })

  it('popconfirm/popover/dialog/notification 形态全局封顶（强制应用确认键不跑出窗口）', () => {
    // 强制应用并更新是 n-popconfirm（popover 形态），不在 n-modal 覆盖内
    expect(css).toContain('.n-popconfirm')
    expect(css).toContain('max-width: min(420px, calc(100vw - 24px))')
    expect(css).toContain('.n-popconfirm__body')
    expect(css).toContain('.n-popconfirm__action')
    expect(css).toContain('.n-popover')
    expect(css).toContain('.n-dialog')
    expect(css).toContain('.n-dialog__action')
    expect(css).toContain('.n-notification')
    expect(css).toContain('overflow-x: hidden')
  })

  it('迁移预览弹窗宽度 min(720px,92vw)，footer 可换行', () => {
    expect(frontMode).toContain('w-[min(720px,92vw)]')
    expect(frontMode).not.toContain('w-[760px]')
    expect(frontMode).toContain('flex flex-wrap justify-end gap-2')
    expect(streamInclude).toContain('w-[min(720px,92vw)]')
  })
})
