<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:output method="html" version="1.0" encoding="UTF-8" doctype-system="about:legacy-compat"/>
  <xsl:template match="/rss">
    <html lang="zh-CN">
      <head>
        <meta charset="utf-8"/>
        <meta name="viewport" content="width=device-width, initial-scale=1"/>
        <title><xsl:value-of select="channel/title"/> · RSS 订阅</title>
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
            display: block; background: var(--card); border: 1px solid var(--line); border-radius: 16px;
            padding: 18px 20px; margin-bottom: 14px; text-decoration: none; color: inherit;
            transition: transform .15s ease, box-shadow .15s ease;
          }
          .card:hover { transform: translateY(-2px); box-shadow: 0 14px 30px -18px rgba(78, 38, 118, .45); }
          .card h2 { margin: 0 0 6px; font-size: 16.5px; color: var(--ink); }
          .card p { margin: 0 0 10px; font-size: 13px; color: var(--muted); }
          .card time { font-size: 12px; color: var(--brand); }
          .foot { text-align: center; font-size: 12px; color: var(--muted); margin-top: 30px; }
          .foot a { color: var(--brand); text-decoration: none; }
          @media (prefers-color-scheme: dark) {
            :root { --ink: #f0e9f7; --muted: #9c8dac; --line: rgba(255,255,255,.09); --bg: #100d16; --card: #191422; --ok: #4cc79a; }
          }
        </style>
      </head>
      <body>
        <div class="wrap">
          <header class="hero">
            <span class="tag">RSS 订阅源</span>
            <h1><xsl:value-of select="channel/title"/></h1>
            <p><xsl:value-of select="channel/description"/></p>
          </header>
          <div class="tip">
            这是一份标准的 RSS 2.0 订阅源：把它复制到任何订阅工具（如 Follow、Feedly、NetNewsWire）就能自动收到更新。
            <strong>数据正常，页面已美化展示。</strong>
          </div>
          <p class="count">共 <xsl:value-of select="count(channel/item)"/> 篇文章</p>
          <xsl:for-each select="channel/item">
            <a class="card" href="{link}">
              <h2><xsl:value-of select="title"/></h2>
              <p><xsl:value-of select="description"/></p>
              <time><xsl:value-of select="pubDate"/></time>
            </a>
          </xsl:for-each>
          <p class="foot">
            <a href="/"><xsl:value-of select="channel/title"/></a> · 手写于自家服务器 · 不追踪、无广告
          </p>
        </div>
      </body>
    </html>
  </xsl:template>
</xsl:stylesheet>
