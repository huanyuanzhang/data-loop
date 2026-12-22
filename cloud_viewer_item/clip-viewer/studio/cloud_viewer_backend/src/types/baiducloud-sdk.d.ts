/**
 * @baiducloud/sdk 类型声明
 *
 * SDK 自带的类型定义不完整且 package.json 未声明 types 字段，
 * 此处提供最小可用的类型声明，供 TypeScript 编译使用。
 */

declare module '@baiducloud/sdk' {
  export interface BceConfig {
    endpoint: string
    credentials: {
      ak: string
      sk: string
      sessionToken?: string
    }
  }

  export class BosClient {
    constructor(options: BceConfig)

    listObjects(
      bucketName: string,
      options?: {
        prefix?: string
        marker?: string
        maxKeys?: number
        delimiter?: string
      },
    ): Promise<BosListResponse>

    getObjectToFile(
      bucketName: string,
      key: string,
      filename: string,
      range?: string,
      options?: Record<string, unknown>,
    ): Promise<unknown>
  }

  export interface BosListResponse {
    body: {
      contents: Array<{
        key: string
        size: string | number
        eTag: string
        lastModified: string
      }>
      commonPrefixes: Array<string | { prefix: string }>
      isTruncated: boolean
      nextMarker?: string
    }
  }
}
