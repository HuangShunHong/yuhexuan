<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:output method="html" version="1.0" encoding="UTF-8" doctype-system="about:legacy-compat"/>
  <xsl:template match="/urlset">
    <html lang="zh-CN">
      <head>
        <meta charset="utf-8"/>
        <meta name="viewport" content="width=device-width, initial-scale=1"/>
        <title>站点地图</title>
        <style>
          :root { --brand: #8b5cf6; --ink: #2a2333; --muted: #6f6480; --line: #e8e1f0; --bg: #faf6fb; --card: #ffffff; --ok: #2f9e75; }
          * { box-sizing: border-box; }
          body {
            margin: 0; padding: 32px 18px 60px; background: var(--bg); color: var(--ink);
            font-family: "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif;
            line-height: 1.7;
          }
          .wrap { max-width: 760px; margin: 0 auto; }
          .hero {
            background: linear-gradient(120deg, #8b5cf6 0%, #c86dd7 48%, #f472b6 100%);
            border-radius: 20px; padding: 30px 28px; color: #fff; margin-bottom: 26px;
          }
          .hero .tag {
            display: inline-block; font-size: 12px; letter-spacing: 2px; opacity: .85;
            border: 1px solid rgba(255,255,255,.45); border-radius: 999px; padding: 3px 12px; margin-bottom: 12px;
          }
          .hero h1 { margin: 0 0 8px; font-size: 26px; }
          .hero p { margin: 0; font-size: 13.5px; opacity: .92; }
          .tip {
            background: var(--card); border: 1px solid var(--line); border-radius: 14px;
            padding: 12px 16px; font-size: 12.5px; color: var(--muted); margin-bottom: 22px;
          }
          .tip strong { color: var(--ok); }
          .count { font-size: 13px; color: var(--muted); margin: 0 0 14px; }
          .card {
            display: flex; align-items: center; gap: 12px; background: var(--card);
            border: 1px solid var(--line); border-radius: 14px; padding: 14px 18px; margin-bottom: 10px;
            text-decoration: none; color: inherit; transition: transform .15s ease, box-shadow .15s ease;
          }
          .card:hover { transform: translateY(-2px); box-shadow: 0 14px 30px -18px rgba(78, 38, 118, .45); }
          .card .loc { flex: 1 1 auto; min-width: 0; }
          .card .path { font-size: 14.5px; color: var(--ink); word-break: break-all; }
          .card .go { font-size: 12px; color: var(--brand); flex: 0 0 auto; }
          .card .mod { font-size: 12px; color: var(--muted); flex: 0 0 auto; }
          .foot { text-align: center; font-size: 12px; color: var(--muted); margin-top: 30px; }
          @media (prefers-color-scheme: dark) {
            :root { --ink: #f0e9f7; --muted: #9c8dac; --line: rgba(255,255,255,.09); --bg: #100d16; --card: #191422; --ok: #4cc79a; }
          }
        </style>
      </head>
      <body>
        <div class="wrap">
          <header class="hero">
            <span class="tag">SITEMAP</span>
            <h1>站点地图</h1>
            <p>这份文件写给搜索引擎，让爬虫更快发现站点的全部页面。数据正常，页面已美化展示。</p>
          </header>
          <div class="tip">
            标准 <strong>sitemap 0.9</strong> 格式，供 Google / Bing / 百度等搜索引擎抓取使用。
          </div>
          <p class="count">共 <xsl:value-of select="count(url)"/> 个页面</p>
          <xsl:for-each select="url">
            <a class="card" href="{loc}">
              <span class="loc">
                <span class="path"><xsl:value-of select="loc"/></span>
              </span>
              <xsl:if test="lastmod">
                <span class="mod">更新于 <xsl:value-of select="lastmod"/></span>
              </xsl:if>
              <span class="go">前往 →</span>
            </a>
          </xsl:for-each>
          <p class="foot">雨弦轻站 · 手写于自家服务器 · 不追踪、无广告</p>
        </div>
      </body>
    </html>
  </xsl:template>
</xsl:stylesheet>
