---
title: 消息路径语法
---

# 消息路径语法

在 Lichtblick 中，可以使用 **message path syntax** 精确访问 Message 中的指定数据。

## Topic 与字段

假设 `/my_models` Topic 发布了以下 Message：

```json
{
  "total": 4,
  "objects": [
    { "width": 10, "height": 20 },
    { "width": 15, "height": 30 },
    { "width": 20, "height": 40 },
    { "width": 25, "height": 50 }
  ]
}
```

要显示这个 Topic 的完整 Message，直接使用 Topic 名称即可：

```javascript
/my_models =>
{
  total: 4,
  objects: [
    { width: 10, height: 20 },
    { width: 15, height: 30 },
    { width: 20, height: 40 },
    { width: 25, height: 50 }
  ]
}
```

要访问嵌套字段，在 Topic 后使用点号记法追加字段名称：

```javascript
/my_models.total => 4
```

在 message path 输入框中输入内容时，会出现自动补全列表，其中包含名称或嵌套字段中包含输入文本的 Topic。

### 数组索引

要访问数组中的指定元素，使用方括号记法填写索引：

```javascript
/my_models.objects[1].width => 15
/my_models.objects[-1].width => 25
```

## Slice（切片）

假设 `/my_options` Topic 发布了以下 Message：

```json
{
  "colors": [
    { "r": 10, "g": 20, "b": 100 },
    { "r": 15, "g": 30, "b": 50 },
    { "r": 20, "g": 40, "b": 20 },
    { "r": 25, "g": 50, "b": 70 },
    { "r": 30, "g": 60, "b": 90 }
  ],
  "numbers": [3, 5, 7, 9, 10]
}
```

Slice 可以获取数组中的一部分值：

```javascript
/my_options.colors[1:3] => [{ r: 15, g: 30, b: 50 }, { r: 20, g: 40, b: 20 }]
/my_options.numbers[-2:] => [9, 10]
```

在对象数组后使用点号记法，可以获取所有元素中的指定字段：

```javascript
/my_options.colors[1:3].r => [15, 20]
/my_options.colors[:].g => [20, 30, 40, 50, 60]
```

### 在 Slice 中使用变量

要使用变量指定 Slice 的范围，在变量名前加 `$` 前缀。例如，将 `start` 设置为 `3`、`end` 设置为 `5`：

```javascript
/my_options.colors[$start:$end] => [{ r: 25, g: 50, b: 70 }, { r: 30, g: 60, b: 90 }]
/my_options.colors[$start:$end].b => [70, 90]
/my_options.numbers[$start:$end] => [9, 10]
```

## Filter（过滤器）

假设 `/my_books` Topic 发布了以下 Message：

**Message 1：**

```json
{
  "stats": {
    "pages": 100,
    "author": "Beatrice Potter"
  },
  "readers": [
    { "id": 1, "name": "John", "currentlyReading": true },
    { "id": 2, "name": "Mary", "currentlyReading": false },
    { "id": 3, "name": "Scott", "currentlyReading": true }
  ]
}
```

**Message 2：**

```json
{
  "stats": {
    "pages": 210,
    "author": "Tommy \"Two Gun\" Simon"
  },
  "readers": [
    { "id": 4, "name": "Anna", "currentlyReading": true },
    { "id": 5, "name": "Patrick", "currentlyReading": false },
    { "id": 6, "name": "Richard", "currentlyReading": false }
  ]
}
```

要根据字段值（布尔值、数字或字符串）过滤 Message，可以使用 `==`、`!=`、`<`、`<=`、`>` 和 `>=` 等比较运算符。

将过滤条件写在花括号 `{}` 中，只选择符合条件的 Message：

```javascript
/my_books{stats.pages>200} =>
{
  stats: {
    pages: 210,
    author: "Tommy \"Two Gun\" Simon"
  }
}
```

### 根据嵌套字段过滤

可以使用嵌套字段作为过滤条件：

```javascript
/my_books{stats.pages>200} =>
{
  stats: {
    pages: 210,
    author: "Tommy \"Two Gun\" Simon"
  }
}
```

### 使用变量过滤

可以使用变量动态生成过滤条件。例如，将 `minPages` 设置为 `150`：

```javascript
/my_books{stats.pages>$minPages} =>
{
  stats: {
    pages: 210,
    author: "Tommy \"Two Gun\" Simon"
  }
}
```

### 使用多个过滤条件

可以连续应用多个条件：

```javascript
/my_books.readers[:]{id==1}{currentlyReading==true}.name =>
  "John" // Message 1
  // Message 2 没有返回值

/my_books.readers[:]{id==1}{currentlyReading==false}.name =>
  // Message 1 没有返回值
  // Message 2 没有返回值

/my_books.readers[:]{id==5}{currentlyReading==false}.name =>
  // Message 1 没有返回值
  "Patrick" // Message 2
```

### 其他注意事项

- 如果过滤条件引用了不存在的字段，该 Message 会被忽略。
- Filter 可以动态缩小查询范围，减少无关数据的处理。
- 方括号 `[ ]` 用于引用数组中的指定元素，花括号 `{ }` 用于设置 Message 选择条件。
- 字符串中的引号不会自动转义，但大多数值可以使用单引号或双引号表示：

```javascript
/my_books{stats.author=='Tommy "Two Gun" Simon'}.readers[:].name =>
  // Message 1 没有返回值
  ["Anna", "Patrick", "Richard"] // Message 2
```

- 变量只能用于 message path 中的 Slice 和 Filter，不能用于其他位置。
