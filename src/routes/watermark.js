'use strict';

/**
 * 图片修复 / 去水印
 * - 用户手动涂抹需要修复的区域，服务端用 OpenCV inpaint 填充；
 * - 可选 2x 高清增强（Lanczos + 锐化 + 轻量 CLAHE）；
 * - 只处理自己的图片：页面确认 + 服务端二次校验；
 * - 临时文件处理完立即删除。
 */

const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const auth = require('../auth');

const router = express.Router();
const SCRIPT = path.join(__dirname, '..', '..', 'scripts', 'watermark_remove.py');

const rate = new Map();
function allow(userId) {
  const now = Date.now();
  const rec = rate.get(userId) || { count: 0, reset: now + 60000 };
  if (now > rec.reset) {
    rec.count = 0;
    rec.reset = now + 60000;
  }
  rec.count += 1;
  rate.set(userId, rec);
  return rec.count <= 8;
}

function parseImage(value, types) {
  const match = String(value || '').match(/^data:image\/([a-z]+);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const type = match[1].toLowerCase();
  if (!types.includes(type)) return null;
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length || buffer.length > 8 * 1024 * 1024) return null;
  return { type, buffer };
}

router.get('/tools/watermark', auth.requireLogin, (req, res) => {
  res.render('tools-watermark', {
    title: '图片修复 · 去水印',
    description: '手动涂抹去除图片中的水印或杂物，可选高清增强。仅处理自己拥有版权或已获授权的图片。',
    pageStyles: '/css/watermark.css?v=1.0.0',
    pageScript: '/js/watermark.js',
  });
});

router.post('/tools/watermark/process', auth.requireLogin, async (req, res) => {
  if (!allow(req.user.id)) {
    return res.status(429).json({ ok: false, message: '处理得太快啦，歇一分钟再来。' });
  }
  if (String(req.body.confirm || '') !== '1') {
    return res.status(400).json({ ok: false, message: '请先确认你拥有这张图片的版权或已获得授权。' });
  }

  const image = parseImage(req.body.image, ['jpeg', 'jpg', 'png', 'webp']);
  const mask = parseImage(req.body.mask, ['png']);
  if (!image || !mask) {
    return res.status(400).json({ ok: false, message: '图片或涂抹数据无效，请重新上传。' });
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yxwm-'));
  const inputPath = path.join(dir, 'input.' + (image.type === 'jpeg' ? 'jpg' : image.type));
  const maskPath = path.join(dir, 'mask.png');
  const outputPath = path.join(dir, 'output.jpg');
  const enhance = String(req.body.enhance || '') === '1';

  try {
    fs.writeFileSync(inputPath, image.buffer);
    fs.writeFileSync(maskPath, mask.buffer);

    const result = await new Promise((resolve, reject) => {
      const pythonBin = process.platform === 'win32' ? 'python' : 'python3';
      const child = spawn(pythonBin, [SCRIPT, inputPath, maskPath, outputPath, enhance ? '1' : '0'], {
        timeout: 45000,
        killSignal: 'SIGKILL',
        env: {
          PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
          PYTHONIOENCODING: 'utf-8',
          LANG: process.env.LANG || 'C.UTF-8',
        },
      });
      let err = '';
      child.stderr.on('data', (chunk) => {
        err += chunk.toString();
        if (err.length > 4000) err = err.slice(-4000);
      });
      child.on('error', reject);
      child.on('close', (code, signal) => resolve({ code, signal, err }));
    });

    if (result.code !== 0 || !fs.existsSync(outputPath)) {
      const message = result.code === 3
        ? '还没有涂抹要修复的区域，先用画笔涂一下水印位置。'
        : result.signal
          ? '处理超时，换一张小一点的图片试试。'
          : '图片处理失败，换一张图片或重新涂抹再试。';
      return res.status(result.code === 3 ? 400 : 500).json({ ok: false, message });
    }

    const output = fs.readFileSync(outputPath);
    return res.json({
      ok: true,
      image: 'data:image/jpeg;base64,' + output.toString('base64'),
      bytes: output.length,
      enhanced: enhance,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, message: '处理服务暂时不可用，请稍后再试。' });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

module.exports = router;


