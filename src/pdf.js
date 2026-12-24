'use strict';

/**
 * 轻量 PDF 生成器（零第三方依赖）
 * - A4 纸张，内置中文字体子集嵌入（public/fonts/travel-cn.ttf），任何 PDF 阅读器都能正确显示中文
 * - 把行程 Markdown 渲染成带标题层级、项目符号、表格与页码的可读 PDF
 * - 若字体文件缺失，自动回退到 Adobe 预定义中文字体（不嵌入）
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const FONT_FILE = path.join(__dirname, '..', 'public', 'fonts', 'travel-cn.ttf');
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

/* ------------------------- 图片（JPEG）支持 ------------------------- */

function jpegSize(buf) {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) { i += 1; continue; }
    let marker = buf[i + 1];
    while (marker === 0xff && i + 2 < buf.length) { i += 1; marker = buf[i + 1]; }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    if (marker === 0xd9) break;
    const len = buf.readUInt16BE(i + 2);
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
    }
    i += 2 + len;
  }
  return null;
}

const imageCache = new Map();

function loadImage(src) {
  if (typeof src !== 'string' || !/^\/(?:images|assets)\//.test(src)) return null;
  if (/[\\\x00]/.test(src)) return null;
  const file = path.resolve(PUBLIC_DIR, `.${src}`);
  const relative = path.relative(path.resolve(PUBLIC_DIR), file);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null;
  if (imageCache.has(src)) return imageCache.get(src);
  let result = null;
  try {
    const buf = fs.readFileSync(file);
    const size = jpegSize(buf);
    if (size && size.width > 0 && size.height > 0) {
      result = { src, buf, ...size, name: `Im${imageCache.size + 1}` };
    }
  } catch (err) {
    result = null;
  }
  imageCache.set(src, result);
  return result;
}

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_X = 52;
const MARGIN_TOP = 58;
const MARGIN_BOTTOM = 58;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

const FONT_SIZE = {
  title: 17,
  h2: 12.5,
  h3: 11,
  body: 10,
  bullet: 10,
  note: 9.5,
  table: 8.5,
  footer: 8,
};

const COLOR = {
  ink: '0.13 0.16 0.20',
  muted: '0.42 0.46 0.52',
  brand: '0.13 0.42 0.48',
  line: '0.82 0.85 0.88',
};

/* ------------------------- TrueType 字体解析 ------------------------- */

let fontCache;

function parseTtf(buffer) {
  const numTables = buffer.readUInt16BE(4);
  const tables = {};
  for (let i = 0; i < numTables; i += 1) {
    const offset = 12 + i * 16;
    const tag = buffer.toString('ascii', offset, offset + 4);
    tables[tag] = {
      offset: buffer.readUInt32BE(offset + 8),
      length: buffer.readUInt32BE(offset + 12),
    };
  }
  if (!tables.head || !tables.hhea || !tables.hmtx || !tables.cmap) return null;

  const unitsPerEm = buffer.readUInt16BE(tables.head.offset + 18) || 1000;
  const numMetrics = buffer.readUInt16BE(tables.hhea.offset + 34);
  const widths = new Map();
  const lastWidth = numMetrics ? buffer.readUInt16BE(tables.hmtx.offset + (numMetrics - 1) * 4) : 1000;
  for (let gid = 0; gid < numMetrics; gid += 1) {
    widths.set(gid, Math.round((buffer.readUInt16BE(tables.hmtx.offset + gid * 4) * 1000) / unitsPerEm));
  }
  // hmtx 剩余记录只带 lsb，继承最后一个 advanceWidth
  const glyphCount = Math.floor((tables.hmtx.length - numMetrics * 4) / 2) + numMetrics;
  for (let gid = numMetrics; gid < glyphCount; gid += 1) widths.set(gid, Math.round((lastWidth * 1000) / unitsPerEm));

  const cmap = {};
  const cmapStart = tables.cmap.offset;
  const subCount = buffer.readUInt16BE(cmapStart + 2);
  const candidates = [];
  for (let i = 0; i < subCount; i += 1) {
    const record = cmapStart + 4 + i * 8;
    const platform = buffer.readUInt16BE(record);
    const encoding = buffer.readUInt16BE(record + 2);
    const subOffset = cmapStart + buffer.readUInt32BE(record + 4);
    candidates.push({ platform, encoding, subOffset });
  }
  candidates.sort((a, b) => {
    const score = (item) =>
      item.platform === 3 && item.encoding === 1 ? 5 :
      item.platform === 3 && item.encoding === 10 ? 4 :
      item.platform === 0 ? 3 : item.platform === 3 ? 2 : 1;
    return score(b) - score(a);
  });

  for (const candidate of candidates) {
    const format = buffer.readUInt16BE(candidate.subOffset);
    if (format === 4) {
      const segCount = buffer.readUInt16BE(candidate.subOffset + 6) / 2;
      const endBase = candidate.subOffset + 14;
      const startBase = endBase + segCount * 2 + 2;
      const deltaBase = startBase + segCount * 2;
      const rangeBase = deltaBase + segCount * 2;
      for (let seg = 0; seg < segCount; seg += 1) {
        const end = buffer.readUInt16BE(endBase + seg * 2);
        const start = buffer.readUInt16BE(startBase + seg * 2);
        const delta = buffer.readUInt16BE(deltaBase + seg * 2);
        const rangeOffset = buffer.readUInt16BE(rangeBase + seg * 2);
        if (start === 0xffff) continue;
        for (let code = start; code <= end && code < 0xffff; code += 1) {
          let gid = 0;
          if (rangeOffset === 0) {
            gid = (code + delta) & 0xffff;
          } else {
            const pos = rangeBase + seg * 2 + rangeOffset + (code - start) * 2;
            if (pos + 1 >= buffer.length) continue;
            const raw = buffer.readUInt16BE(pos);
            if (raw) gid = (raw + delta) & 0xffff;
          }
          if (gid) cmap[code] = gid;
        }
      }
      if (Object.keys(cmap).length) break;
    } else if (format === 12) {
      const groupCount = buffer.readUInt32BE(candidate.subOffset + 12);
      for (let i = 0; i < groupCount; i += 1) {
        const pos = candidate.subOffset + 16 + i * 12;
        const start = buffer.readUInt32BE(pos);
        const end = buffer.readUInt32BE(pos + 4);
        const startGlyph = buffer.readUInt32BE(pos + 8);
        for (let code = start; code <= end && code - start < 0xffff; code += 1) {
          cmap[code] = startGlyph + (code - start);
        }
      }
      if (Object.keys(cmap).length) break;
    }
  }

  return { buffer, cmap, widths };
}

function loadFont() {
  if (fontCache !== undefined) return fontCache;
  try {
    fontCache = parseTtf(fs.readFileSync(FONT_FILE));
  } catch (err) {
    fontCache = null;
  }
  return fontCache;
}

const glyphOf = (char) => {
  const font = loadFont();
  if (!font) return null;
  const code = char.codePointAt(0);
  return font.cmap[code] || 0;
};

const charWidth = (char, fontSize) => {
  const font = loadFont();
  if (font) {
    const gid = glyphOf(char);
    const units = (gid && font.widths.get(gid)) || 1000;
    return (units * fontSize) / 1000;
  }
  return ((char.codePointAt(0) < 128 ? 500 : 1000) * fontSize) / 1000;
};

const toHexCode = (code) => Number(code).toString(16).toUpperCase().padStart(4, '0');

function hexText(value) {
  let out = '';
  const font = loadFont();
  for (const char of String(value == null ? '' : value)) {
    if (font) {
      out += toHexCode(glyphOf(char));
    } else {
      let cp = char.codePointAt(0);
      if (cp > 0xffff) {
        cp -= 0x10000;
        out += toHexCode(0xd800 + (cp >> 10)) + toHexCode(0xdc00 + (cp & 0x3ff));
      } else {
        out += toHexCode(cp);
      }
    }
  }
  return `<${out}>`;
}

function textWidth(text, fontSize) {
  let width = 0;
  for (const char of String(text)) width += charWidth(char, fontSize);
  return width;
}

function wrapText(text, fontSize, maxWidth) {
  const result = [];
  let line = '';
  let width = 0;
  for (const char of String(text)) {
    const w = charWidth(char, fontSize);
    if (width + w > maxWidth && line) {
      result.push(line);
      line = char;
      width = w;
    } else {
      line += char;
      width += w;
    }
  }
  if (line) result.push(line);
  return result.length ? result : [''];
}

function cleanInline(text) {
  return String(text || '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`{1,3}([^`]*)`{1,3}/g, '$1')
    .replace(/\*\*|__|~~/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/¥/g, '￥')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

function parseMarkdown(markdown) {
  const items = [];
  for (const rawLine of String(markdown || '').split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line.trim()) {
      items.push({ type: 'space' });
      continue;
    }
    // 独立图片行：![说明](路径) —— 作为图片 item，PDF 内嵌真实图像
    const imgMatch = /^\s*!\[([^\]]*)\]\(([^)\s]+)\)\s*$/.exec(line);
    if (imgMatch) {
      items.push({ type: 'image', text: imgMatch[1], src: imgMatch[2] });
      continue;
    }
    let match = /^(#{1,4})\s+(.*)$/.exec(line);
    if (match) {
      const level = match[1].length;
      items.push({ type: level === 1 ? 'title' : level === 2 ? 'h2' : 'h3', text: cleanInline(match[2]) });
      continue;
    }
    match = /^>\s?(.*)$/.exec(line);
    if (match) {
      items.push({ type: 'note', text: cleanInline(match[1]) });
      continue;
    }
    match = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (match) {
      items.push({ type: 'bullet', text: cleanInline(match[1]) });
      continue;
    }
    match = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (match) {
      items.push({ type: 'bullet', text: cleanInline(match[1]) });
      continue;
    }
    if (/^\|[\s:|-]+\|$/.test(line.trim())) continue;
    if (/^\|.*\|$/.test(line.trim())) {
      const cells = line.trim().slice(1, -1).split('|').map((cell) => cleanInline(cell));
      items.push({ type: 'table', text: cells.join('    ') });
      continue;
    }
    items.push({ type: 'body', text: cleanInline(line) });
  }
  return items;
}

function createWriter(meta) {
  const pages = [];
  const usedImages = new Map();
  let content = [];
  let y = PAGE_H - MARGIN_TOP;

  const caption = (text, x, baseline, maxWidth) => {
    const lines = wrapText(text, FONT_SIZE.note, maxWidth * 0.9);
    let by = baseline;
    lines.forEach((part) => {
      draw(part, x + (CONTENT_W - textWidth(part, FONT_SIZE.note)) / 2, by, FONT_SIZE.note, COLOR.muted);
      by -= FONT_SIZE.note * 1.4;
    });
    return lines.length;
  };

  const drawImage = (item) => {
    const img = loadImage(item.src);
    if (!img) return; // 图片缺失时静默跳过，不让整份 PDF 失败
    const maxW = CONTENT_W;
    const maxH = 230;
    const scale = Math.min(maxW / img.width, maxH / img.height, 1.4);
    const w = img.width * scale;
    const h = img.height * scale;
    ensureSpace(h + FONT_SIZE.note * 3);
    if (!usedImages.has(img.src)) usedImages.set(img.src, img);
    const x = MARGIN_X + (CONTENT_W - w) / 2;
    y -= h;
    content.push(`q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm /${img.name} Do Q`);
    y -= FONT_SIZE.note * 2;
    if (item.text) caption(item.text, MARGIN_X, y, CONTENT_W);
    y -= FONT_SIZE.note * 1.6;
  };

  const draw = (text, x, baseline, size, color) => {
    content.push(`${color} rg`);
    content.push(`BT /F1 ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${baseline.toFixed(2)} Tm ${hexText(text)} Tj ET`);
  };

  const line = (color = COLOR.line, thickness = 0.6) => {
    content.push(`${color} RG ${thickness} w`);
    content.push(`${MARGIN_X.toFixed(2)} ${y.toFixed(2)} m ${(PAGE_W - MARGIN_X).toFixed(2)} ${y.toFixed(2)} l S`);
  };

  const newPage = () => {
    pages.push({ stream: content.join('\n'), images: Array.from(usedImages.values()) });
    content = [];
    y = PAGE_H - MARGIN_TOP;
  };

  const header = () => {
    draw((meta && meta.header) || 'YUXUAN · TRAVEL PLAN', MARGIN_X, PAGE_H - 34, 8, COLOR.muted);
    const label = meta && meta.label ? String(meta.label) : '';
    if (label) {
      draw(label, PAGE_W - MARGIN_X - textWidth(label, 8), PAGE_H - 34, 8, COLOR.muted);
    }
    y = PAGE_H - MARGIN_TOP - 4;
    line();
    y -= 16;
  };

  header();

  const ensureSpace = (height) => {
    if (y - height < MARGIN_BOTTOM + 12) {
      newPage();
      header();
    }
  };

  const write = (item) => {
    if (item.type === 'space') {
      y -= FONT_SIZE.body * 0.55;
      return;
    }
    if (item.type === 'image') {
      drawImage(item);
      return;
    }
    const size = FONT_SIZE[item.type] || FONT_SIZE.body;
    const indent = item.type === 'bullet' ? 16 : item.type === 'note' ? 12 : 0;
    // 字体在部分阅读器中的实际字宽略大于 hmtx 预估值，留 12% 安全余量避免越界
    const lines = wrapText(item.text, size, (CONTENT_W - indent) * 0.88);
    const leading = size * (item.type === 'table' ? 1.3 : 1.52);

    if (item.type === 'title' || item.type === 'h2') {
      ensureSpace(leading * lines.length + 12);
      if (item.type === 'h2' && y > PAGE_H - MARGIN_TOP + 20) y -= 8;
    }

    for (const part of lines) {
      ensureSpace(leading + 4);
      const color =
        item.type === 'title' || item.type === 'h2' ? COLOR.brand :
        item.type === 'h3' ? COLOR.ink :
        item.type === 'note' || item.type === 'table' ? COLOR.muted :
        COLOR.ink;
      const x = MARGIN_X + indent;
      draw(part, x, y, size, color);
      if (item.type === 'bullet') draw('●', MARGIN_X + 3, y, size, COLOR.brand);
      if (item.type === 'note') {
        content.push(`${COLOR.line} RG 0.6 w ${MARGIN_X.toFixed(2)} ${(y - 3).toFixed(2)} m ${MARGIN_X.toFixed(2)} ${(y + size).toFixed(2)} l S`);
      }
      y -= leading;
    }

    if (item.type === 'title' || item.type === 'h2') {
      y -= 5;
      line();
      y -= 9;
    } else if (item.type === 'h3') {
      y -= 3;
    } else if (item.type === 'bullet') {
      y -= 1;
    }
  };

  for (const item of parseMarkdown(meta && meta.markdown)) write(item);
  pages.push({ stream: content.join('\n'), images: Array.from(usedImages.values()) });

  const total = pages.length;
  const rendered = pages.map((page, index) => {
    const footerY = 32;
    const pageNo = `第 ${index + 1} / ${total} 页`;
    const foot =
      `${COLOR.line} RG 0.6 w ${MARGIN_X.toFixed(2)} ${footerY + 12} m ${(PAGE_W - MARGIN_X).toFixed(2)} ${footerY + 12} l S\n` +
      `${COLOR.muted} rg BT /F1 8 Tf 1 0 0 1 ${MARGIN_X.toFixed(2)} ${footerY} Tm ${hexText((meta && meta.footer) || '雨弦轻站 · 旅行规划 · 仅供参考')} Tj ET\n` +
      `${COLOR.muted} rg BT /F1 8 Tf 1 0 0 1 ${(PAGE_W - MARGIN_X - textWidth(pageNo, 8)).toFixed(2)} ${footerY} Tm ${hexText(pageNo)} Tj ET\n`;
    return { stream: page.stream + '\n' + foot, images: page.images };
  });

  const allImages = [];
  const seen = new Set();
  rendered.forEach((page) => page.images.forEach((img) => {
    if (!seen.has(img.src)) { seen.add(img.src); allImages.push(img); }
  }));
  return { pages: rendered, images: allImages };
}

function buildPdf(pages, extraText, images) {
  const font = loadFont();
  const objects = [];
  const count = pages.length;
  const pageRefs = pages.map((_, index) => `${3 + index * 2} 0 R`).join(' ');
  const fontIndex = 3 + count * 2;
  const cidIndex = fontIndex + 1;
  const descriptorIndex = fontIndex + 2;
  const fontFileIndex = fontIndex + 3;
  const toUnicodeIndex = fontFileIndex + 1;
  const imageBase = (font ? toUnicodeIndex : cidIndex) + 1;
  const imageList = Array.isArray(images) ? images : [];
  const imageRefByName = new Map();
  imageList.forEach((img, i) => imageRefByName.set(img.name, imageBase + i));

  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageRefs}] /Count ${count} >>`;

  pages.forEach((page, index) => {
    const pageIndex = 3 + index * 2;
    const xobjects = (page.images || [])
      .filter((img) => imageRefByName.has(img.name))
      .map((img) => `/${img.name} ${imageRefByName.get(img.name)} 0 R`)
      .join(' ');
    const xobjectRes = xobjects ? ` /XObject << ${xobjects} >>` : '';
    objects[pageIndex] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
      `/Resources << /Font << /F1 ${fontIndex} 0 R >>${xobjectRes} >> /Contents ${pageIndex + 1} 0 R >>`;
    const stream = page.stream || '';
    objects[pageIndex + 1] =
      `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`;
  });

  // 图片 XObject（DCTDecode 直接嵌入原始 JPEG 字节）
  imageList.forEach((img, i) => {
    objects[imageBase + i] =
      `<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.buf.length} >>\n` +
      `stream\n${img.buf.toString('latin1')}\nendstream`;
  });

  if (font) {
    const used = new Set(String(extraText || '').split(''));
    const widthEntries = [];
    for (const char of used) {
      const gid = glyphOf(char);
      if (!gid || widthEntries.some((entry) => entry.gid === gid)) continue;
      widthEntries.push({ gid, width: font.widths.get(gid) || 1000 });
    }
    const wArray = widthEntries.map((entry) => `[${entry.gid} [${entry.width}]]`).join(' ');
    const compressed = zlib.deflateSync(font.buffer, { level: 9 });
    const unicodeMap = [];
    for (const char of used) {
      const gid = glyphOf(char);
      if (!gid || unicodeMap.some((entry) => entry.gid === gid)) continue;
      const code = char.codePointAt(0);
      unicodeMap.push({ gid, unicode: toHexCode(code <= 0xffff ? code : 0xfffd) });
    }
    const bfEntries = unicodeMap.map((entry) => `<${toHexCode(entry.gid)}> <${entry.unicode}>`).join('\n');
    const cmapStream =
      '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n' +
      '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n' +
      '/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n' +
      '1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n' +
      `${unicodeMap.length} beginbfchar\n${bfEntries}\nendbfchar\nendcmap\n` +
      'CMapName currentdict /CMap defineresource pop\nend\nend\n';

    objects[fontIndex] =
      `<< /Type /Font /Subtype /Type0 /BaseFont /TravelCN /Encoding /Identity-H ` +
      `/DescendantFonts [${cidIndex} 0 R] /ToUnicode ${toUnicodeIndex} 0 R >>`;
    objects[cidIndex] =
      `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /TravelCN ` +
      `/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> ` +
      `/DW 1000${wArray ? ` /W [${wArray}]` : ''} /FontDescriptor ${descriptorIndex} 0 R >>`;
    objects[descriptorIndex] =
      `<< /Type /FontDescriptor /FontName /TravelCN /Flags 4 ` +
      `/FontBBox [-100 -200 1100 900] /ItalicAngle 0 /Ascent 880 /Descent -120 ` +
      `/CapHeight 880 /StemV 80 /FontFile2 ${fontFileIndex} 0 R >>`;
    objects[fontFileIndex] =
      `<< /Length ${compressed.length} /Length1 ${font.buffer.length} /Filter /FlateDecode >>\n` +
      `stream\n${compressed.toString('latin1')}\nendstream`;
    objects[toUnicodeIndex] =
      `<< /Length ${Buffer.byteLength(cmapStream, 'latin1')} >>\nstream\n${cmapStream}\nendstream`;
  } else {
    const asciiWidths = Array(95).fill(500).join(' ');
    objects[fontIndex] =
      `<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H ` +
      `/DescendantFonts [${cidIndex} 0 R] >>`;
    objects[cidIndex] =
      `<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light ` +
      `/CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 2 >> ` +
      `/DW 1000 /W [32 [${asciiWidths}]] >>`;
  }

  let pdf = '%PDF-1.4\n%âãÏÓ\n';
  const offsets = [0];
  for (let i = 1; i < objects.length; i += 1) {
    offsets[i] = Buffer.byteLength(pdf, 'latin1');
    pdf += `${i} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

/** 生成行程 PDF；plan 为行程记录对象 */
function generateTravelPdf(plan) {
  const label = [plan.origin, plan.destination].filter(Boolean).join(' → ') + ` · ${plan.days || ''} 天`;
  const markdown = [
    `# ${plan.destination || '旅行'} 行程`,
    '',
    `> ${label}${plan.startDate ? ' · ' + plan.startDate + ' 出发' : ''}` +
      `${plan.travelers ? ' · ' + plan.travelers + ' 人' : ''}` +
      `${plan.pace ? ' · ' + plan.pace + '节奏' : ''}`,
    '',
    plan.plan || '',
  ].join('\n');
  const { pages, images } = createWriter({ label, markdown });
  const extraText = markdown + label + 'YUXUAN · TRAVEL PLAN雨弦轻站 · 旅行规划 · 仅供参考第  /  页0123456789';
  return buildPdf(pages, extraText, images);
}

/** 生成生活账本 PDF */
function generateLedgerPdf({ user, month, summary, transactions }) {
  const name = (user && (user.displayName || user.username)) || '用户';
  const label = `${month} · ${name}`;
  const income = Number(summary && summary.income) || 0;
  const expense = Number(summary && summary.expense) || 0;
  const balance = Number(summary && summary.balance) || 0;
  const lines = [
    `# 生活账本 · ${month}`,
    '',
    `> ${name} · 导出时间：${new Date().toLocaleString('zh-CN')}`,
    '',
    '## 本月汇总',
    '',
    `- 收入：¥ ${(income / 100).toFixed(2)}（${(summary && summary.incomeCount) || 0} 笔）`,
    `- 支出：¥ ${(expense / 100).toFixed(2)}（${(summary && summary.expenseCount) || 0} 笔）`,
    `- 结余：¥ ${(balance / 100).toFixed(2)}`,
    '',
    '## 账单明细',
    '',
  ];
  const list = Array.isArray(transactions) ? transactions : [];
  if (!list.length) {
    lines.push('本月还没有记录。');
  } else {
    for (const tx of list) {
      const amount = (Number(tx.amount) || 0) / 100;
      lines.push(
        `- ${tx.date} · ${tx.type === 'income' ? '收入' : '支出'} · ${tx.category || '其他'} · ¥ ${amount.toFixed(2)}` +
        (tx.note ? ` · ${tx.note}` : '')
      );
    }
  }
  lines.push('', '> 本 PDF 由雨弦轻站生成，数据来自站内账本。');
  const markdown = lines.join('\n');
  const meta = {
    label,
    markdown,
    header: 'YUXUAN · LEDGER',
    footer: '雨弦轻站 · 生活账本 · 数据来自站内记录',
  };
  const { pages, images } = createWriter(meta);
  const extraText = markdown + label + meta.header + meta.footer + '第 / 页0123456789';
  return buildPdf(pages, extraText, images);
}

module.exports = { generateTravelPdf, generateLedgerPdf, buildPdf, hexText, textWidth, wrapText };
