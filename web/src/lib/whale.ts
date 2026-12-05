/**
 * 鲸鱼娘桌宠的全局调用入口。
 * 组件挂载后注册真实调用器；页面里任何地方都可以 import { whaleCall } 使用，
 * 组件还没就绪时调用会先排队，等 iframe 加载完再补发。
 */
type Caller = (fn: string, ...args: unknown[]) => boolean

let caller: Caller | null = null
const queue: Array<{ fn: string; args: unknown[] }> = []

export function registerWhale(c: Caller | null) {
  caller = c
  if (!c) return
  queue.splice(0).forEach((item) => c(item.fn, ...item.args))
}

export function whaleCall(fn: string, ...args: unknown[]) {
  if (!caller) {
    queue.push({ fn, args })
    return
  }
  caller(fn, ...args)
}
