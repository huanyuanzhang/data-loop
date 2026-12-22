import { describe, expect, it } from 'vitest';
import {
  buildCurl,
  buildQuery,
  buildResponseExample,
  exampleText,
  flattenSchema,
  parseSchemaJson,
  sampleObject,
  sampleValue,
} from './schema-doc';

const ORDER_DETAIL_REQUEST = JSON.stringify({
  type: 'object',
  required: ['orderId'],
  properties: {
    orderId: {
      type: 'string',
      description: '订单号',
      example: 'SO2026090100001',
    },
  },
});

const NESTED_SCHEMA = JSON.stringify({
  type: 'object',
  properties: {
    orderNo: { type: 'string' },
    customer: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        address: {
          type: 'object',
          properties: { city: { type: 'string', example: '北京市' } },
        },
      },
    },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          skuId: { type: 'string', example: 'SKU1' },
          qty: { type: 'integer', example: 40 },
        },
      },
    },
    status: { type: 'string', enum: ['CREATED', 'SIGNED'] },
  },
});

describe('parseSchemaJson', () => {
  it('解析紧凑 JSON 字符串', () => {
    expect(parseSchemaJson(ORDER_DETAIL_REQUEST)?.type).toBe('object');
  });
  it('兼容根对象直接作为示例值的格式', () => {
    const schema = parseSchemaJson('{"total":1,"tree":{"code":"demo"}}');
    expect(flattenSchema(schema).map((row) => row.name)).toEqual([
      'total',
      'tree',
      'tree.code',
    ]);
    expect(sampleObject(schema)).toEqual({ total: 1, tree: { code: 'demo' } });
  });
  it('空值 / 非法 JSON / 数组根节点返回 null', () => {
    expect(parseSchemaJson('')).toBeNull();
    expect(parseSchemaJson(undefined)).toBeNull();
    expect(parseSchemaJson('{bad json')).toBeNull();
    expect(parseSchemaJson('[1,2]')).toBeNull();
  });
});

describe('flattenSchema', () => {
  const schema = parseSchemaJson(NESTED_SCHEMA);
  const rows = flattenSchema(schema);
  it('嵌套对象摊平为点号路径并带缩进深度', () => {
    expect(rows.map((r) => r.name)).toEqual([
      'orderNo',
      'customer',
      'customer.name',
      'customer.address',
      'customer.address.city',
      'items',
      'items[].skuId',
      'items[].qty',
      'status',
    ]);
    expect(rows.find((r) => r.name === 'customer.address.city')?.depth).toBe(2);
  });
  it('数组类型显示元素类型', () => {
    expect(rows.find((r) => r.name === 'items')?.type).toBe('array<object>');
  });
  it('required 标记', () => {
    const req = flattenSchema(parseSchemaJson(ORDER_DETAIL_REQUEST));
    expect(req.find((r) => r.name === 'orderId')?.required).toBe(true);
  });
});

describe('sampleValue / sampleObject', () => {
  it('example 优先，其次 enum 首项，最后类型兜底', () => {
    const schema = parseSchemaJson(NESTED_SCHEMA);
    const sample = sampleObject(schema);
    expect(sample['customer']).toMatchObject({
      address: { city: '北京市' },
    });
    expect(sample['items']).toEqual([{ skuId: 'SKU1', qty: 40 }]);
    expect(sample['status']).toBe('CREATED');
    expect(sample['orderNo']).toBe('');
  });
  it('boolean / number 兜底', () => {
    expect(sampleValue({ type: 'boolean' })).toBe(true);
    expect(sampleValue({ type: 'number' })).toBe(0);
  });
});

describe('buildQuery / buildCurl', () => {
  const schema: Record<string, unknown> = {
    type: 'object',
    properties: {
      plateNo: { type: 'string', example: '京A12345' },
      withSpeed: { type: 'boolean', example: true },
    },
  };
  it('GET query 按 percent-encode 拼接', () => {
    const q = buildQuery(schema as never);
    expect(q).toContain('plateNo=%E4%BA%ACA12345');
    expect(q.startsWith('?')).toBe(true);
  });
  it('GET 示例不带 Content-Type 与 body', () => {
    const curl = buildCurl(
      { method: 'GET', path: '/vehicle/position', tenantCheck: 1 },
      schema as never,
    );
    expect(curl).toContain('/open/vehicle/position?plateNo=');
    expect(curl).not.toContain('Content-Type');
    expect(curl).toContain('X-Tenant-Id');
  });
  it('POST 示例带 JSON body 与租户头', () => {
    const curl = buildCurl(
      { method: 'POST', path: '/order/detail', tenantCheck: 1 },
      parseSchemaJson(ORDER_DETAIL_REQUEST),
    );
    expect(curl).toContain('Content-Type: application/json');
    expect(curl).toContain(`-d '{
  "orderId": "SO2026090100001"
}'`);
    expect(curl).toContain('X-Tenant-Id');
  });
});

describe('buildResponseExample', () => {
  it('补全 code/msg 外壳，data 为示例对象', () => {
    const text = buildResponseExample(parseSchemaJson(ORDER_DETAIL_REQUEST));
    const parsed = JSON.parse(text);
    expect(parsed.code).toBe(0);
    expect(parsed.data).toEqual({ orderId: 'SO2026090100001' });
  });
});

describe('exampleText', () => {
  it('字符串原样，对象序列化，undefined 显示破折号', () => {
    expect(exampleText('a')).toBe('a');
    expect(exampleText({ x: 1 })).toBe('{"x":1}');
    expect(exampleText(undefined)).toBe('—');
  });
});
