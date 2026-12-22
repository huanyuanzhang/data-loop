import { describe, expect, it } from 'vitest';
import {
  compactSchema,
  isSchemaRegistered,
  prettySchema,
  validateSchemaText,
} from './schema';

describe('prettySchema / compactSchema', () => {
  it('紧凑 → 格式化 → 紧凑可往返', () => {
    const compact = '{"type":"object","properties":{"a":{"type":"string"}}}';
    const pretty = prettySchema(compact);
    expect(pretty).toContain('\n');
    expect(compactSchema(pretty)).toBe(compact);
  });
  it('非法 JSON 原样返回', () => {
    expect(prettySchema('{bad')).toBe('{bad');
    expect(compactSchema('{bad')).toBe('{bad');
  });
  it('空值返回空串', () => {
    expect(prettySchema(undefined)).toBe('');
    expect(compactSchema('  ')).toBe('');
  });
});

describe('validateSchemaText', () => {
  it('空串放行（草稿允许缺省）', () => {
    expect(validateSchemaText('')).toBeUndefined();
    expect(validateSchemaText(undefined)).toBeUndefined();
  });
  it('非法 JSON 报错', () => {
    expect(validateSchemaText('{bad')).toContain('不是合法 JSON');
  });
  it('数组 / 标量根节点报错', () => {
    expect(validateSchemaText('[1,2]')).toContain('必须是 JSON 对象');
    expect(validateSchemaText('"str"')).toContain('必须是 JSON 对象');
    expect(validateSchemaText('null')).toContain('必须是 JSON 对象');
  });
  it('合法 object 放行', () => {
    expect(validateSchemaText('{"type":"object"}')).toBeUndefined();
  });
});

describe('isSchemaRegistered', () => {
  it('两态判断与后端约定一致', () => {
    expect(isSchemaRegistered('{"type":"object"}')).toBe(true);
    expect(isSchemaRegistered('')).toBe(false);
    expect(isSchemaRegistered(undefined)).toBe(false);
    expect(isSchemaRegistered('{bad')).toBe(false);
  });
});
