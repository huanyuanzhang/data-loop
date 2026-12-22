// 门户 API 详情：JSON Schema → 文档展示的纯函数。
// 存储为紧凑 JSON 字符串；展示摊平成点号路径（嵌套对象 a.b，数组元素 a[].b），
// 并按 example / enum / 类型兜底生成请求与响应示例。

export type SchemaNode = {
  type?: string;
  description?: string;
  example?: unknown;
  enum?: unknown[];
  format?: string;
  required?: string[];
  properties?: Record<string, SchemaNode>;
  items?: SchemaNode;
};

export type FlatParam = {
  name: string;
  depth: number;
  type: string;
  required: boolean;
  description: string;
  example?: unknown;
  enumValues?: unknown[];
  format?: string;
};

export function parseSchemaJson(raw?: string | null): SchemaNode | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed) &&
      !('type' in parsed) &&
      !('properties' in parsed)
    ) {
      return inferSchemaFromExample(parsed as Record<string, unknown>);
    }
    return typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed)
      ? (parsed as SchemaNode)
      : null;
  } catch {
    return null;
  }
}

/** 兼容后台保存的“示例 JSON”格式（根对象直接列出返回字段）。 */
function inferSchemaFromExample(value: unknown): SchemaNode {
  if (Array.isArray(value)) {
    return { type: 'array', items: inferSchemaFromExample(value[0]) };
  }
  if (value !== null && typeof value === 'object') {
    return {
      type: 'object',
      properties: Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          key,
          { ...inferSchemaFromExample(item), example: item },
        ]),
      ),
    };
  }
  if (typeof value === 'boolean') return { type: 'boolean', example: value };
  if (typeof value === 'number') {
    return {
      type: Number.isInteger(value) ? 'integer' : 'number',
      example: value,
    };
  }
  return { type: 'string', example: value ?? '' };
}

export function typeText(node?: SchemaNode | null): string {
  if (!node) return '—';
  if (node.type === 'array') {
    return `array<${node.items?.type ?? 'object'}>`;
  }
  return node.type ?? 'object';
}

export function flattenSchema(
  schema: SchemaNode | null,
  prefix = '',
  depth = 0,
  out: FlatParam[] = [],
): FlatParam[] {
  const props = schema?.properties ?? {};
  const required = Array.isArray(schema?.required) ? schema?.required : [];
  for (const key of Object.keys(props)) {
    const node = props[key] ?? {};
    const name = prefix ? `${prefix}.${key}` : key;
    out.push({
      name,
      depth,
      type: typeText(node),
      required: required.includes(key),
      description: node.description ?? '',
      example: node.example,
      enumValues: node.enum,
      format: node.format,
    });
    if (node.type === 'object' || (!node.type && node.properties)) {
      flattenSchema(node, name, depth + 1, out);
    } else if (
      node.type === 'array' &&
      node.items &&
      (node.items.properties || node.items.type === 'object')
    ) {
      flattenSchema(node.items, `${name}[]`, depth + 1, out);
    }
  }
  return out;
}

// 示例值：优先 example，其次 enum 首项，最后按类型兜底
export function sampleValue(node?: SchemaNode | null): unknown {
  if (!node) return null;
  if (node.example !== undefined) return node.example;
  if (Array.isArray(node.enum) && node.enum.length > 0) return node.enum[0];
  if (node.type === 'integer' || node.type === 'number') return 0;
  if (node.type === 'boolean') return true;
  if (node.type === 'array') return [sampleValue(node.items)];
  if (node.type === 'object' || node.properties) return sampleObject(node);
  return '';
}

export function sampleObject(
  node?: SchemaNode | null,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const props = node?.properties ?? {};
  for (const key of Object.keys(props)) {
    out[key] = sampleValue(props[key]);
  }
  return out;
}

// GET 的 query 由调用方自行拼接并 percent-encode；签名覆盖编码后的完整「路径?查询串」原文
export function buildQuery(schema: SchemaNode | null): string {
  const props = schema?.properties ?? {};
  const pairs = Object.keys(props).map(
    (key) =>
      `${encodeURIComponent(key)}=${encodeURIComponent(
        String(sampleValue(props[key]) ?? ''),
      )}`,
  );
  return pairs.length === 0 ? '' : `?${pairs.join('&')}`;
}

export function buildCurl(
  api: { method?: string; path?: string; tenantCheck?: number },
  reqSchema: SchemaNode | null,
  host = 'open.example.com',
): string {
  const method = api.method ?? 'GET';
  const isGet = method === 'GET';
  const lines = [
    `curl -X ${method} 'https://${host}/open${api.path ?? ''}${isGet ? buildQuery(reqSchema) : ''}'`,
  ];
  if (!isGet) lines.push("  -H 'Content-Type: application/json'");
  lines.push("  -H 'X-App-Key: <你的 appKey>'");
  lines.push("  -H 'X-Timestamp: <毫秒级时间戳>'");
  lines.push("  -H 'X-Nonce: <随机字符串>'");
  lines.push("  -H 'X-Signature: <按签名规范计算>'");
  if (api.tenantCheck === 1)
    lines.push("  -H 'X-Tenant-Id: <已授权的租户 ID>'");
  // shell 单引号字符串允许跨行，格式化后的 body 复制进终端仍可直接执行
  if (!isGet)
    lines.push(`  -d '${JSON.stringify(sampleObject(reqSchema), null, 2)}'`);
  return lines.join(' \\\n');
}

// 出参定义只描述 data；code/msg 是平台统一外壳，示例里补全以免调用方误判响应结构
export function buildResponseExample(respSchema: SchemaNode | null): string {
  return JSON.stringify(
    {
      code: 0,
      msg: '',
      data: respSchema ? sampleObject(respSchema) : null,
    },
    null,
    2,
  );
}

export function exampleText(value: unknown): string {
  if (value === undefined) return '—';
  return typeof value === 'string' ? value : JSON.stringify(value);
}
