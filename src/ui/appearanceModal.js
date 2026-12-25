/**
 * 全站壁纸美化与毛玻璃外观设置弹窗
 * 支持 3 套内置渐变预设、本地图片上传压缩存储、遮罩暗度与卡片透明度实时调节
 */
import { escapeHtml, showToast } from './toast.js';

export const WALLPAPER_PRESETS = {
  aurora: {
    label: '极光蓝紫',
    css: 'linear-gradient(135deg, #0f172a 0%, #1e3a8a 42%, #312e81 74%, #0d9488 100%)'
  },
  sunset: {
    label: '暖阳暮霞',
    css: 'linear-gradient(135deg, #431407 0%, #9a3412 38%, #db2777 72%, #f59e0b 100%)'
  },
  pine: {
    label: '薄雾青松',
    css: 'linear-gradient(135deg, #064e3b 0%, #0f766e 48%, #155e75 78%, #1e293b 100%)'
  }
};

function estimateDataUrlKB(dataUrl) {
  if (!dataUrl) return 0;
  const base64Len = dataUrl.split(',')[1]?.length || 0;
  return Math.round((base64Len * 3) / 4 / 1024);
}

/**
 * 浏览器端 Canvas 压缩壁纸图片，控制体积以便稳定存入 localStorage
 */
async function compressWallpaperFile(file, maxEdge = 1600, quality = 0.78) {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('壁纸图片读取失败'));
      el.src = objectUrl;
    });
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function openAppearanceDialog({ state, actions }) {
  const dialog = document.getElementById('appearance-dialog');
  const body = document.getElementById('appearance-body');
  if (!dialog || !body) return;

  function render() {
    const wp = state.wallpaper || {
      type: 'none',
      presetId: 'aurora',
      dataUrl: '',
      overlayOpacity: 0.25,
      cardOpacity: 0.88,
      blurPx: 12
    };
    const sizeKB = wp.type === 'image' ? estimateDataUrlKB(wp.dataUrl) : 0;

    body.innerHTML = `
      <div class="card-header" style="margin-bottom:8px;">
        <div>
          <h3 style="margin:0;">外观与全站壁纸</h3>
          <p class="card-sub">自定义背景与毛玻璃质感，数据仅保存在当前浏览器本地</p>
        </div>
        <button class="icon-btn" id="wp-close-btn" type="button" aria-label="关闭">✕</button>
      </div>

      <div class="status-banner status-banner-info" style="margin-bottom:12px;">
        说明：本地壁纸会自动压缩至 ≤1600px 并保存于浏览器 <code>localStorage</code>，不会上传至任何服务器。
        ${wp.type === 'image' && sizeKB > 0 ? `当前壁纸约 <strong>${sizeKB} KB</strong>。` : ''}
      </div>

      <div class="field" style="margin-bottom:12px;">
        <label>选择壁纸风格</label>
        <div class="wp-preset-grid">
          <button class="wp-preset-card ${wp.type === 'none' ? 'active' : ''}" data-wp-preset="none" type="button">
            <span class="wp-swatch wp-swatch-none">纯色</span>
            <span class="wp-name">默认极简</span>
          </button>
          ${Object.entries(WALLPAPER_PRESETS).map(([id, preset]) => `
            <button class="wp-preset-card ${wp.type === 'preset' && wp.presetId === id ? 'active' : ''}" data-wp-preset="${escapeHtml(id)}" type="button">
              <span class="wp-swatch" style="background:${preset.css};"></span>
              <span class="wp-name">${escapeHtml(preset.label)}</span>
            </button>
          `).join('')}
        </div>
      </div>

      <div class="row-actions" style="margin-bottom:14px;">
        <label class="btn btn-primary" for="wp-file-input" style="display:inline-flex;align-items:center;gap:6px;">
          上传本地壁纸
          <input id="wp-file-input" type="file" accept="image/*" style="display:none;">
        </label>
        <button class="btn" id="wp-reset-btn" type="button">恢复默认</button>
      </div>

      <div class="view-stack" style="gap:10px;">
        <div class="field">
          <label for="wp-overlay-range">遮罩暗度：<strong>${Math.round(Number(wp.overlayOpacity ?? 0.25) * 100)}%</strong>（调高更易读）</label>
          <input id="wp-overlay-range" type="range" min="0" max="70" step="5" value="${Math.round(Number(wp.overlayOpacity ?? 0.25) * 100)}">
        </div>
        <div class="field">
          <label for="wp-card-range">卡片不透明度：<strong>${Math.round(Number(wp.cardOpacity ?? 0.88) * 100)}%</strong></label>
          <input id="wp-card-range" type="range" min="65" max="98" step="1" value="${Math.round(Number(wp.cardOpacity ?? 0.88) * 100)}">
        </div>
        <div class="field">
          <label for="wp-blur-range">毛玻璃模糊：<strong>${Math.round(Number(wp.blurPx ?? 12))}px</strong></label>
          <input id="wp-blur-range" type="range" min="0" max="20" step="1" value="${Math.round(Number(wp.blurPx ?? 12))}">
        </div>
      </div>
    `;

    bindEvents();
  }

  function patchWallpaper(patch) {
    actions.updateState((draft) => {
      draft.wallpaper = { ...(draft.wallpaper || {}), ...patch };
    });
    state = { ...state, wallpaper: { ...(state.wallpaper || {}), ...patch } };
  }

  function bindEvents() {
    body.querySelector('#wp-close-btn')?.addEventListener('click', () => dialog.close());

    body.querySelectorAll('[data-wp-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.wpPreset;
        if (key === 'none') {
          patchWallpaper({ type: 'none' });
          showToast('已切回默认纯色背景', 'info');
        } else {
          patchWallpaper({ type: 'preset', presetId: key });
          showToast(`已应用壁纸：${WALLPAPER_PRESETS[key].label}`, 'success');
        }
        render();
      });
    });

    body.querySelector('#wp-file-input')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file || !file.type.startsWith('image/')) {
        showToast('请选择图片文件（JPG / PNG / WebP）', 'warning');
        return;
      }
      try {
        let dataUrl = await compressWallpaperFile(file, 1600, 0.78);
        if (estimateDataUrlKB(dataUrl) > 1500) {
          dataUrl = await compressWallpaperFile(file, 1280, 0.65);
        }
        patchWallpaper({ type: 'image', dataUrl });
        const kb = estimateDataUrlKB(dataUrl);
        showToast(`壁纸已导入（压缩后约 ${kb} KB，仅存本机）`, 'success');
        render();
      } catch (err) {
        showToast(err.message || '壁纸导入失败', 'error');
      }
    });

    body.querySelector('#wp-reset-btn')?.addEventListener('click', () => {
      patchWallpaper({
        type: 'none',
        presetId: 'aurora',
        dataUrl: '',
        overlayOpacity: 0.25,
        cardOpacity: 0.88,
        blurPx: 12
      });
      showToast('已恢复默认外观', 'info');
      render();
    });

    body.querySelector('#wp-overlay-range')?.addEventListener('input', (e) => {
      const val = Number(e.target.value) / 100;
      patchWallpaper({ overlayOpacity: val });
      const label = e.target.previousElementSibling;
      if (label) label.innerHTML = `遮罩暗度：<strong>${e.target.value}%</strong>（调高更易读）`;
    });

    body.querySelector('#wp-card-range')?.addEventListener('input', (e) => {
      const val = Number(e.target.value) / 100;
      patchWallpaper({ cardOpacity: val });
      const label = e.target.previousElementSibling;
      if (label) label.innerHTML = `卡片不透明度：<strong>${e.target.value}%</strong>`;
    });

    body.querySelector('#wp-blur-range')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      patchWallpaper({ blurPx: val });
      const label = e.target.previousElementSibling;
      if (label) label.innerHTML = `毛玻璃模糊：<strong>${val}px</strong>`;
    });
  }

  render();
  dialog.showModal();
}
