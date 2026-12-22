/**
 * 图片加载器
 *
 * 职责：
 *   1. 提供单张图片加载函数（Promise 封装）
 *   2. （阶段3扩展）提供预加载窗口策略
 *
 * @module services/imageLoader
 */

/**
 * 加载单张图片
 *
 * @param url 图片URL
 * @returns Promise<HTMLImageElement>，加载完成后 resolve
 *
 * @example
 * const img = await loadImage('/api/data/.../xxx.jpg')
 * ctx.drawImage(img, 0, 0)
 */
export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`图片加载失败: ${url}`))
    img.src = url
  })
}
