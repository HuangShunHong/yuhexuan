/* 图片修复 / 去水印：本地涂抹，服务端 OpenCV 修复 */
(function () {
  'use strict';

  const fileInput = document.getElementById('wmFile');
  const drop = document.getElementById('wmDrop');
  const choose = document.getElementById('wmChoose');
  const editor = document.getElementById('wmEditor');
  const imageCanvas = document.getElementById('wmImage');
  const maskCanvas = document.getElementById('wmMask');
  const brush = document.getElementById('wmBrush');
  const undoBtn = document.getElementById('wmUndo');
  const clearBtn = document.getElementById('wmClear');
  const confirmBox = document.getElementById('wmConfirm');
  const processBtn = document.getElementById('wmProcess');
  const statusEl = document.getElementById('wmStatus');
  const resultEl = document.getElementById('wmResult');
  const resultImg = document.getElementById('wmResultImg');
  const resultMeta = document.getElementById('wmResultMeta');
  const download = document.getElementById('wmDownload');
  const again = document.getElementById('wmAgain');

  if (!fileInput || !drop) return;

  const MAX_DIM = 1800;
  const imgCtx = imageCanvas.getContext('2d');
  const maskCtx = maskCanvas.getContext('2d');
  let strokes = [];
  let current = null;

  function setStatus(text, error) {
    if (!statusEl) return;
    statusEl.textContent = text || '';
    statusEl.classList.toggle('is-error', Boolean(error));
  }

  function resetMask() {
    maskCtx.save();
    maskCtx.globalCompositeOperation = 'source-over';
    maskCtx.fillStyle = '#000000';
    maskCtx.fillRect(0, 0, maskCanvas.width, maskCanvas.height);
    maskCtx.restore();
  }

  function drawDot(point, size) {
    maskCtx.beginPath();
    maskCtx.fillStyle = '#ffffff';
    maskCtx.arc(point.x, point.y, size / 2, 0, Math.PI * 2);
    maskCtx.fill();
  }

  function drawSegment(from, to, size) {
    maskCtx.beginPath();
    maskCtx.strokeStyle = '#ffffff';
    maskCtx.lineWidth = size;
    maskCtx.lineCap = 'round';
    maskCtx.lineJoin = 'round';
    maskCtx.moveTo(from.x, from.y);
    maskCtx.lineTo(to.x, to.y);
    maskCtx.stroke();
  }

  function redrawMask() {
    resetMask();
    strokes.forEach((stroke) => {
      if (!stroke.points.length) return;
      drawDot(stroke.points[0], stroke.size);
      for (let i = 1; i < stroke.points.length; i += 1) {
        drawSegment(stroke.points[i - 1], stroke.points[i], stroke.size);
      }
    });
    if (current && current.points.length) {
      drawDot(current.points[0], current.size);
      for (let i = 1; i < current.points.length; i += 1) {
        drawSegment(current.points[i - 1], current.points[i], current.size);
      }
    }
  }

  function brushPixels() {
    const rect = maskCanvas.getBoundingClientRect();
    const shown = rect.width || maskCanvas.width;
    return Math.max(2, (Number(brush.value) || 28) * (maskCanvas.width / shown));
  }

  function pointOf(event) {
    const rect = maskCanvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * (maskCanvas.width / (rect.width || maskCanvas.width)),
      y: (event.clientY - rect.top) * (maskCanvas.height / (rect.height || maskCanvas.height)),
    };
  }

  function resetResult() {
    resultEl.hidden = true;
    resultImg.removeAttribute('src');
    download.removeAttribute('href');
    resultMeta.textContent = '';
  }

  function loadFile(file) {
    if (!file) return;
    if (!file.type || !file.type.startsWith('image/')) {
      setStatus('请选择 JPG、PNG 或 WebP 图片。', true);
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setStatus('图片太大了，请控制在 8MB 以内。', true);
      return;
    }

    setStatus('正在读取图片…');
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const ratio = Math.min(1, MAX_DIM / Math.max(img.naturalWidth, img.naturalHeight));
      const width = Math.max(1, Math.round(img.naturalWidth * ratio));
      const height = Math.max(1, Math.round(img.naturalHeight * ratio));
      imageCanvas.width = width;
      imageCanvas.height = height;
      imgCtx.clearRect(0, 0, width, height);
      imgCtx.drawImage(img, 0, 0, width, height);
      maskCanvas.width = width;
      maskCanvas.height = height;
      strokes = [];
      current = null;
      resetMask();
      resetResult();
      editor.hidden = false;
      drop.hidden = true;
      setStatus('');
      URL.revokeObjectURL(url);
      editor.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    img.onerror = () => {
      setStatus('图片读取失败，换一张试试。', true);
      URL.revokeObjectURL(url);
    };
    img.src = url;
  }

  choose.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => loadFile(fileInput.files && fileInput.files[0]));

  ['dragenter', 'dragover'].forEach((name) => {
    drop.addEventListener(name, (event) => {
      event.preventDefault();
      drop.classList.add('is-dragover');
    });
  });
  ['dragleave', 'drop'].forEach((name) => {
    drop.addEventListener(name, (event) => {
      event.preventDefault();
      drop.classList.remove('is-dragover');
    });
  });
  drop.addEventListener('drop', (event) => {
    const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
    if (file) loadFile(file);
  });

  maskCanvas.addEventListener('pointerdown', (event) => {
    if (event.button != null && event.button !== 0) return;
    event.preventDefault();
    maskCanvas.setPointerCapture(event.pointerId);
    const point = pointOf(event);
    current = { points: [point], size: brushPixels() };
    drawDot(point, current.size);
  });

  maskCanvas.addEventListener('pointermove', (event) => {
    if (!current) return;
    event.preventDefault();
    const point = pointOf(event);
    const last = current.points[current.points.length - 1];
    if (Math.hypot(point.x - last.x, point.y - last.y) < 1) return;
    drawSegment(last, point, current.size);
    current.points.push(point);
    if (current.points.length > 2000) current.points.shift();
  });

  function endStroke() {
    if (!current) return;
    if (current.points.length) strokes.push(current);
    current = null;
    if (strokes.length > 200) strokes.shift();
  }
  maskCanvas.addEventListener('pointerup', endStroke);
  maskCanvas.addEventListener('pointercancel', endStroke);

  undoBtn.addEventListener('click', () => {
    if (current) current = null;
    else strokes.pop();
    redrawMask();
  });

  clearBtn.addEventListener('click', () => {
    strokes = [];
    current = null;
    resetMask();
    setStatus('');
  });

  again.addEventListener('click', () => {
    fileInput.value = '';
    editor.hidden = true;
    drop.hidden = false;
    resetResult();
    setStatus('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  processBtn.addEventListener('click', async () => {
    if (!confirmBox.checked) {
      setStatus('请先勾选“我确认拥有版权或已获授权”。', true);
      confirmBox.focus();
      return;
    }
    if (!strokes.length && !current) {
      setStatus('先用画笔涂一下水印位置。', true);
      return;
    }
    const mode = document.querySelector('input[name="wmMode"]:checked');
    const enhance = mode && mode.value === 'enhance';
    const csrf = document.querySelector('meta[name="csrf-token"]');
    const token = csrf ? csrf.getAttribute('content') : '';

    processBtn.disabled = true;
    setStatus(enhance ? '正在去水印并做高清增强，可能需要几秒…' : '正在去水印，请稍等…');

    try {
      const response = await fetch('/tools/watermark/process', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': token,
        },
        body: JSON.stringify({
          image: imageCanvas.toDataURL('image/jpeg', 0.92),
          mask: maskCanvas.toDataURL('image/png'),
          enhance: enhance ? '1' : '0',
          confirm: '1',
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data || !data.ok) {
        throw new Error((data && data.message) || '处理失败，请稍后重试。');
      }
      resultImg.src = data.image;
      download.href = data.image;
      download.download = 'watermark-' + (enhance ? 'enhanced' : 'clean') + '-' + Date.now() + '.jpg';
      resultMeta.textContent = Math.round((data.bytes || 0) / 1024) + ' KB · ' + (enhance ? '已高清增强' : '仅去水印');
      resultEl.hidden = false;
      editor.hidden = true;
      setStatus('');
      resultEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      setStatus(err.message || '处理失败，请稍后重试。', true);
    } finally {
      processBtn.disabled = false;
    }
  });
})();
