# 数据字典 — 实现细节

## dictStore

```typescript
// store/modules/dict.ts
export const useDictStore = defineStore('dict', {
  state: () => ({ dictMap: {} as Record<string, DictData[]> }),
  actions: {
    async getDict(dictType: string) {
      if (this.dictMap[dictType]) return this.dictMap[dictType]
      const res = await getDictDataByType(dictType)
      this.dictMap[dictType] = res
      return res
    }
  }
})
```

## DictTag 组件

基于 Element Plus el-tag 封装：
- 传入 `dictType` + `value`
- 从 dictStore 获取字典数据
- 找到匹配值对应的 label 和 tag type（success/warning/info/danger）
- 支持自定义 type 映射

## CRUD 页面中的字典集成

`useCrudSchemas` hook 支持在 Form schema 中直接配置字典：
```typescript
{
  field: 'sex',
  label: '性别',
  dict: 'system_user_sex',  // 自动渲染为 DictTag 或下拉选择
}
```