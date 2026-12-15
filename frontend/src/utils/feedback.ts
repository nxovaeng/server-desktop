import { h } from 'vue'
import { NButton, useMessage, useNotification } from 'naive-ui'

// 全站统一反馈封装（替代各文件直接 useMessage）：
// - success/info：短时 message，2.5s 自动消失；
// - error/warning：notification 常驻（duration=0），手动点关闭叉消失，
//   带「复制」按钮复制全文，长文本在框内滚动/换行不截断、不撑爆宽度。
// 调用形态与原 message 相同：feedback.error(text) 等，单字符串参数。
//
// 防堆积：同一 type+文本在屏期间重复触发直接忽略（轮询类错误刷屏时只留一条），
// 关闭（onAfterLeave）后同内容可再次弹出；同时条数由 App.vue 的
// n-notification-provider :max 限制。

export interface Feedback {
  error: (text: string) => void
  warning: (text: string) => void
  success: (text: string) => void
  info: (text: string) => void
}

const SHORT_DURATION_MS = 2500

// 当前在屏的反馈键（type + 文本），模块级共享，跨组件去重。
const activeKeys = new Set<string>()

function dedupKey(type: string, text: string): string {
  return `${type}\n${text}`
}

// 复制全文：优先 navigator.clipboard（Wails webview 可用，api/client 的
// copyToClipboard 已在用）；失败兜底临时 textarea + execCommand('copy')。
// 返回是否复制成功，失败时由调用方提示手动选中文本（文本本身可选中）。
export async function copyFeedbackText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // 落到兜底
  }
  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(textarea)
    return ok
  } catch {
    return false
  }
}

export function useFeedback(): Feedback {
  const message = useMessage()
  const notification = useNotification()

  function short(type: 'success' | 'info', text: string) {
    const key = dedupKey(type, text)
    if (activeKeys.has(key)) return
    activeKeys.add(key)
    message[type](text, {
      duration: SHORT_DURATION_MS,
      closable: true,
      onAfterLeave: () => activeKeys.delete(key)
    })
  }

  function persistent(type: 'error' | 'warning', text: string) {
    const key = dedupKey(type, text)
    if (activeKeys.has(key)) return
    activeKeys.add(key)
    notification[type]({
      // 不设 title：全文进 content，避免长文本被标题样式放大/截断。
      content: () =>
        h(
          'div',
          {
            style: {
              maxHeight: '40vh',
              overflowY: 'auto',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              userSelect: 'text'
            }
          },
          text
        ),
      action: () =>
        h(
          NButton,
          {
            size: 'small',
            text: true,
            type: 'primary',
            onClick: async () => {
              const ok = await copyFeedbackText(text)
              // 复制结果走短时 message 直接提示，不经 feedback 递归弹 notification。
              if (ok) {
                message.success('已复制', { duration: SHORT_DURATION_MS, closable: true })
              } else {
                message.warning('复制失败，请手动选中文本复制', {
                  duration: 4000,
                  closable: true
                })
              }
            }
          },
          { default: () => '复制' }
        ),
      duration: 0,
      closable: true,
      onAfterLeave: () => activeKeys.delete(key)
    })
  }

  return {
    error: (text) => persistent('error', text),
    warning: (text) => persistent('warning', text),
    success: (text) => short('success', text),
    info: (text) => short('info', text)
  }
}
