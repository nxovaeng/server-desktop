import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useThemeStore } from './theme'
import { THEME_STORAGE_KEY } from '@/theme'

function makeStore() {
  setActivePinia(createPinia())
  return useThemeStore()
}

describe('useThemeStore', () => {
  beforeEach(() => {
    window.localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
  })

  it('未存偏好时默认深色', () => {
    const store = makeStore()
    expect(store.mode).toBe('dark')
    expect(store.isDark).toBe(true)
  })

  it('localStorage 存 light 时初始为浅色', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'light')
    const store = makeStore()
    expect(store.mode).toBe('light')
    expect(store.isDark).toBe(false)
  })

  it('localStorage 存非法值时回落深色', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'blue')
    expect(makeStore().mode).toBe('dark')
  })

  it('setMode 持久化并同步到 <html data-theme>', () => {
    const store = makeStore()
    store.setMode('light')
    expect(store.mode).toBe('light')
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light')
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('toggle 在深浅之间切换并持久化', () => {
    const store = makeStore()
    store.toggle()
    expect(store.mode).toBe('light')
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light')
    store.toggle()
    expect(store.mode).toBe('dark')
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')
  })

  it('applyStored 把已持久化的模式同步到 <html>（避免首屏闪烁后才换色）', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'light')
    const store = makeStore()
    store.applyStored()
    expect(document.documentElement.dataset.theme).toBe('light')
  })
})
