/**
 * ADC 开放平台统一响应结构 { code, msg, data }。
 * 成功约定 code = 0（兼容 200），其余视为业务失败。
 */
export function unwrapResult<T>(
  res: { code?: number; msg?: string; data?: T } | null | undefined,
): T {
  if (!res) {
    throw new Error('响应为空');
  }
  if (res.code !== 0 && res.code !== 200) {
    throw new Error(res.msg || `请求失败（code=${res.code}）`);
  }
  return res.data as T;
}
