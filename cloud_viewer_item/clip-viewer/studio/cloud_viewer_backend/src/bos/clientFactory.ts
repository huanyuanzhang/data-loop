/**
 * BOS 客户端工厂
 *
 * 从 config 读取 AK/SK 创建 BosClient 实例。
 * 使用工厂模式，便于测试时注入 mock 客户端。
 */

import { BosClient } from '@baiducloud/sdk'
import { config } from '../config/index.js'
import { BosNotConfiguredError } from '../types/index.js'

/** 创建 BOS 客户端（从环境变量读取 AK/SK） */
export function createBosClient(): BosClient {
  if (!config.bos.isConfigured) {
    throw new BosNotConfiguredError()
  }
  return new BosClient({
    endpoint: `https://${config.bos.endpoint}`,
    credentials: {
      ak: config.bos.ak!,
      sk: config.bos.sk!,
    },
  })
}
