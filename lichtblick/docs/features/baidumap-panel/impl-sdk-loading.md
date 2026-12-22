# SDK 加载机制

> 技术实现总览见 [README.md](./README.md)

---

## 问题背景

百度地图 WebGL SDK 的入口 URL（`/api?v=1.0&type=webgl`）返回的不是 SDK 本体，而是一段包含 `document.write` 调用的 JS：

```js
(function(){
  window.BMAP_PROTOCOL = "https";
  document.write('<script src="https://proxy.deepway.com/_BMapService/getscript?type=webgl&v=1.0&..."></script>');
  document.write('<link rel="stylesheet" href="https://proxy.deepway.com/_BMapService/res/webgl/10/bmap.css"/>');
})();
```

在 SPA 中，页面 `readyState` 已经是 `complete`，**`document.write` 会被浏览器丢弃**，导致 SDK 本体（getscript）永远不会加载，`window.BMapGL` 始终是 `undefined`。

---

## 失败方案记录

| 方案 | 失败原因 |
|---|---|
| 在 HTML 模板中用 `<script src="...api">` 注入 | 同样是 `document.write`，SPA 页面 complete 后无效 |
| fetch 第一层 api 拿到 getscript URL | `proxy.deepway.com` 没有 CORS 头，浏览器拒绝 fetch |
| webpack HtmlWebpackPlugin 注入后依赖热更新 | HTML 只在 webpack 启动时生成，热更新不重建 HTML |

---

## 最终方案：document.write 拦截

在注入第一层 api script **之前**，临时替换 `document.write`，拦截它写出的内容，手动插入真正的 script/link 标签。

```
1. 替换 document.write → 收集 captured[]
2. 注入 api script（同步执行，调用被拦截的 document.write）
3. api script onload 回调：
   a. 还原 document.write
   b. 从 captured[] 提取 CSS URL，插入 <link>
   c. 从 captured[] 提取 getscript URL，插入 <script>
4. getscript onload 回调：
   轮询 window.BMapGL 直到就绪（最多 5s）
```

### 核心代码（`BMapPanel.tsx: ensureBMapSDK`）

```typescript
const captured: string[] = [];
const origWrite = document.write.bind(document);
document.write = (content: string) => { captured.push(content); };

const apiScript = document.createElement("script");
apiScript.src = `https:${BMAP_SERVICE_HOST}api?v=1.0&type=webgl`;
apiScript.onload = () => {
  document.write = origWrite;               // 还原
  // 注入 CSS
  for (const chunk of captured) {
    const cssUrl = extractAttr(chunk, "href");
    if (cssUrl) { /* 插入 <link> */ }
  }
  // 注入真实 SDK
  const sdkUrl = captured.map(c => extractAttr(c, "src")).find(Boolean);
  // 插入 <script src=sdkUrl>，onload 后轮询 window.BMapGL
};
document.head.appendChild(apiScript);
```

---

## publicPath 污染问题

**现象**：加载百度地图 api script 后，所有 webpack dynamic import chunk 请求路径变为 `http://proxy.deepway.com/_BMapService/xxx.js`，导致 `ChunkLoadError`。

**根因**：webpack dev 模式默认 `publicPath: "auto"`，会从最后加载的 script 标签 URL 推断 publicPath。百度地图 api script 的 onload 期间动态插入了 getscript 标签，webpack runtime 误将其 origin 作为 publicPath。

**修复**（`webpackConfigs.ts`）：

```typescript
output: {
  publicPath: params.publicPath ?? (isDev ? "/" : "auto"),
  // ...
}
```

dev 模式强制 `"/"` 即可，不影响生产构建。

---

## SDK 加载状态管理

- `sdkLoadPromise`：模块级单例，避免多个面板实例并发加载
- `sdkReady` state：控制面板渲染分支（loading / error / map）
- 失败后 `sdkLoadPromise = undefined`，允许重试

---

## 已知局限

- **坐标系转换已修复**：数据源为 GCJ-02，百度地图使用 BD-09，converter 层使用标准 `X_PI = Math.PI * 3000 / 180` 做 GCJ-02 → BD-09 转换。
- **SDK URL 时效性**：getscript URL 中的 `t=` 参数是时间戳，百度地图服务端可能会过期（目前观察到有效期 ≥ 24h）。
