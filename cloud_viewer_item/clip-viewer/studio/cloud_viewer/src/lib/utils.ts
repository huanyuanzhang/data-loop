import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

/**
 * 合并 Tailwind CSS 类名
 * - clsx：处理条件类名（如 cn('base', condition && 'active')）
 * - tailwind-merge：解决冲突（如 cn('px-2', 'px-4') → 'px-4'）
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
