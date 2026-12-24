'use strict';

const MarkdownIt = require('markdown-it');

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
  typographer: false,
});

// 外链新窗口打开
md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  const href = token.attrGet('href') || '';
  if (/^https?:\/\//i.test(href) && !href.includes('yuhexuan.cn')) {
    token.attrSet('target', '_blank');
    token.attrSet('rel', 'noopener noreferrer');
  }
  return self.renderToken(tokens, idx, options);
};

// 代码块加标记，方便前端加语言标签 / 复制按钮
md.renderer.rules.fence = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  const info = token.info ? token.info.trim() : '';
  const lang = info.split(/\s+/)[0] || '';
  const escaped = md.utils.escapeHtml(token.content);
  const cls = lang ? ` class="language-${md.utils.escapeHtml(lang)}"` : '';
  const label = lang ? `<span class="code-lang">${md.utils.escapeHtml(lang)}</span>` : '';
  return `<div class="code-block">${label}<button class="code-copy" type="button" aria-label="复制代码">复制</button><pre><code${cls}>${escaped}</code></pre></div>\n`;
};

const headingSlug = (text, index) => {
  const ascii = String(text)
    .toLowerCase()
    .replace(/[^\w\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `h-${ascii || 'sec'}-${index}`;
};

/**
 * 渲染 Markdown，并抽取标题生成目录。
 * @returns {{html: string, toc: Array<{level:number,text:string,id:string}>}}
 */
function renderMarkdown(source = '') {
  const tokens = md.parse(String(source), {});
  const toc = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token.type === 'heading_open' && ['h1', 'h2', 'h3'].includes(token.tag)) {
      const inline = tokens[i + 1];
      const text = inline && inline.type === 'inline' ? inline.content.trim() : '';
      const id = headingSlug(text, toc.length);
      token.attrSet('id', id);
      toc.push({ level: Number(token.tag[1]), text, id });
    }
  }
  const html = md.renderer.render(tokens, md.options, {});
  return { html, toc };
}

module.exports = { renderMarkdown };
