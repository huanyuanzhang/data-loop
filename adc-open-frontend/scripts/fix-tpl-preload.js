/**
 * 预加载脚本：拦截 fs.readFileSync 对 .tpl 文件的读取
 * Trae 环境会在文件系统层面对 .tpl 文件进行透明编码，导致 Mustache 渲染失败。
 * 此脚本从 JSON 文件中读取正确的模板内容（JSON 不被 Trae 编码）。
 *
 * 使用方式：NODE_OPTIONS=--require ./scripts/fix-tpl-preload.js
 */
const fs = require('fs');
const path = require('path');

// 加载模板 JSON
const tplJsonPath = path.join(__dirname, 'tpl-templates.json');
let templates = {};
try {
  const jsonContent = fs.readFileSync(tplJsonPath, 'utf-8');
  templates = JSON.parse(jsonContent);
  console.log('[fix-tpl-preload] Loaded', Object.keys(templates).length, 'templates from JSON');
} catch (e) {
  console.error('[fix-tpl-preload] Failed to load templates JSON:', e.message);
}

const originalReadFileSync = fs.readFileSync;

/**
 * 将文件路径映射到 JSON 中的模板 key
 * 例如: node_modules/.pnpm/@umijs+preset-umi@4.7.16_.../node_modules/@umijs/preset-umi/templates/umi.tpl
 * 映射到: @umijs/preset-umi/templates/umi.tpl
 */
function pathToTemplateKey(filePath) {
  // 标准化路径分隔符
  const normalized = filePath.replace(/\\/g, '/');

  // 查找 @umijs/ 包名部分
  const pluginsMatch = normalized.match(/@umijs\/plugins\/(.+\.tpl)$/);
  if (pluginsMatch) {
    return '@umijs/plugins/' + pluginsMatch[1];
  }

  const presetUmiMatch = normalized.match(/@umijs\/preset-umi\/(.+\.tpl)$/);
  if (presetUmiMatch) {
    return '@umijs/preset-umi/' + presetUmiMatch[1];
  }

  return null;
}

fs.readFileSync = function (p, options) {
  if (typeof p === 'string' && p.endsWith('.tpl')) {
    const key = pathToTemplateKey(p);
    if (key && templates[key]) {
      const content = templates[key];
      // console.log('[fix-tpl-preload] Redirect:', key);
      // 根据 options 返回字符串或 Buffer
      if (options === 'utf-8' || options === 'utf8' || (options && options.encoding === 'utf-8') || (options && options.encoding === 'utf8')) {
        return content;
      }
      return Buffer.from(content, 'utf-8');
    }
  }
  return originalReadFileSync.call(fs, p, options);
};

console.log('[fix-tpl-preload] Patched fs.readFileSync');
