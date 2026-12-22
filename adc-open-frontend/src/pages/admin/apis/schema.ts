// API 出入参定义（JSON Schema 文本）的公共处理：
// 存库统一存紧凑 JSON 字符串，编辑时格式化展示；根节点必须是 JSON object。

export function prettySchema(raw?: string): string {
  if (!raw) return '';
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

export function compactSchema(raw?: string): string {
  const text = (raw ?? '').trim();
  if (!text) return '';
  try {
    return JSON.stringify(JSON.parse(text));
  } catch {
    return text;
  }
}

export function validateSchemaText(raw?: string): string | undefined {
  const text = (raw ?? '').trim();
  if (!text) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return '不是合法 JSON，请点击「格式化并校验」查看原因';
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return '必须是 JSON 对象（Schema 根节点），不能是数组或标量';
  }
  return undefined;
}

export function isSchemaRegistered(raw?: string): boolean {
  const text = (raw ?? '').trim();
  if (!text) return false;
  try {
    const parsed: unknown = JSON.parse(text);
    return (
      typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
    );
  } catch {
    return false;
  }
}
