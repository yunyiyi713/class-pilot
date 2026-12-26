/**
 * 全站壁纸美化与毛玻璃外观设置弹窗
 * 支持 4 套内置预设（含浅色清新款）、本地图片压缩存储与自动亮度检测（防黑字看不清）
 */
import { escapeHtml, showToast } from './toast.js';

export const NAV_STYLE_PRESETS = {
  liquid: {
    label: '液态滑块',
    desc: '弹簧胶囊滑动 + 图标微弹'
  },
  notch: {
    label: '悬浮光球',
    desc: '选中图标上浮金球 + 光点'
  },
  glow: {
    label: '极光底线',
    desc: '底部流光条 + 柔和光晕'
  },
  expand: {
    label: '灵动展开',
    desc: '选中项展开胶囊与文字'
  },
  minimal: {
    label: '极简轻点',
    desc: '通透毛玻璃 + 细圆点'
  }
};

export const WALLPAPER_PRESETS = {
  mist: {
    label: '晴空薄雾',
    tone: 'light',
    defaultOverlay: 0.08,
    css: 'linear-gradient(135deg, #e0f2fe 0%, #f5f3ff 48%, #fce7f3 100%)'
  },
  aurora: {
    label: '极光蓝紫',
    tone: 'dark',
    defaultOverlay: 0.28,
    css: 'linear-gradient(135deg, #0f172a 0%, #1e3a8a 42%, #312e81 74%, #0d9488 100%)'
  },
  sunset: {
    label: '暖阳暮霞',
    tone: 'dark',
    defaultOverlay: 0.26,
    css: 'linear-gradient(135deg, #431407 0%, #9a3412 38%, #db2777 72%, #f59e0b 100%)'
  },
  pine: {
    label: '薄雾青松',
    tone: 'dark',
    defaultOverlay: 0.28,
    css: 'linear-gradient(135deg, #064e3b 0%, #0f766e 48%, #155e75 78%, #1e293b 100%)'
  }
};

function estimateDataUrlKB(dataUrl) {
  if (!dataUrl) return 0;
  const base64Len = dataUrl.split(',')[1]?.length || 0;
  return Math.round((base64Len * 3) / 4 / 1024);
}

/**
 * 浏览器端 Canvas 压缩壁纸图片，并采样平均亮度判断深浅色系
 */
async function processWallpaperFile(file, maxEdge = 1600, quality = 0.78) {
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
    const dataUrl = canvas.toDataURL('image/jpeg', quality);

    // 采样 32×32 小图计算平均亮度（0~255）
    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = 32;
    sampleCanvas.height = 32;
    const sctx = sampleCanvas.getContext('2d');
    sctx.drawImage(img, 0, 0, 32, 32);
    const pixels = sctx.getImageData(0, 0, 32, 32).data;
    let totalLuma = 0;
    const count = 32 * 32;
    for (let i = 0; i < pixels.length; i += 4) {
      totalLuma += 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
    }
    const avgLuma = Math.round(totalLuma / count);
    const tone = avgLuma < 145 ? 'dark' : 'light';

    return { dataUrl, tone, avgLuma };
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
      tone: 'dark',
      dataUrl: '',
      overlayOpacity: 0.28,
      cardOpacity: 0.90,
      blurPx: 14
    };
    const sizeKB = wp.type === 'image' ? estimateDataUrlKB(wp.dataUrl) : 0;
    const effectiveTone = wp.type === 'preset'
      ? (WALLPAPER_PRESETS[wp.presetId]?.tone || 'dark')
      : (wp.tone === 'light' ? 'light' : 'dark');

    const toneNotice = wp.type === 'none'
      ? '说明：导入本地图片会自动压缩至 ≤1600px 并仅保存于当前浏览器，不会上传服务器。'
      : effectiveTone === 'dark'
        ? '自动配色：当前背景偏暗，已自动启用高对比亮字毛玻璃底板，确保所有文字清晰易读。'
        : '自动配色：当前背景偏亮，已自动启用高对比浅色磨砂底板，确保深色文字清晰锐利。';

    body.innerHTML = `
      <div class="card-header" style="margin-bottom:10px;">
        <div>
          <h3 style="margin:0;">导入背景与外观美化</h3>
          <p class="card-sub">智能识别背景明暗并匹配高对比文字底板</p>
        </div>
        <button class="icon-btn" id="wp-close-btn" type="button" aria-label="关闭">✕</button>
      </div>

      <div class="row-actions" style="margin-bottom:12px;">
        <label class="btn btn-primary" for="wp-file-input" style="display:inline-flex;align-items:center;gap:6px;flex:1;justify-content:center;">
          📁 导入本地背景图
          <input id="wp-file-input" type="file" accept="image/*" style="display:none;">
        </label>
        <button class="btn" id="wp-reset-btn" type="button">恢复默认</button>
      </div>

      <div class="status-banner ${wp.type === 'none' ? 'status-banner-info' : 'status-banner-ok'}" style="margin-bottom:12px;">
        ${toneNotice}
        ${wp.type === 'image' && sizeKB > 0 ? `（当前图片约 <strong>${sizeKB} KB</strong>）` : ''}
      </div>

      <div class="field" style="margin-bottom:12px;">
        <label>或选择内置质感背景</label>
        <div class="wp-preset-grid wp-preset-grid-5">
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

      <div class="field" style="margin-bottom:12px;">
        <label>底部导航动效（Navis 风格）</label>
        <div class="nav-style-grid">
          ${Object.entries(NAV_STYLE_PRESETS).map(([id, preset]) => {
            const currentNavStyle = state.navStyle || 'liquid';
            return `
              <button class="nav-style-card ${currentNavStyle === id ? 'active' : ''}" data-nav-style-pick="${escapeHtml(id)}" type="button">
                <strong>${escapeHtml(preset.label)}</strong>
                <span>${escapeHtml(preset.desc)}</span>
              </button>
            `;
          }).join('')}
        </div>
      </div>

      <div class="view-stack" style="gap:10px;">
        <div class="field">
          <label for="wp-overlay-range">遮罩暗度：<strong>${Math.round(Number(wp.overlayOpacity ?? 0.28) * 100)}%</strong>（调高更易读）</label>
          <input id="wp-overlay-range" type="range" min="0" max="70" step="5" value="${Math.round(Number(wp.overlayOpacity ?? 0.28) * 100)}">
        </div>
        <div class="field">
          <label for="wp-card-range">卡片不透明度：<strong>${Math.round(Number(wp.cardOpacity ?? 0.90) * 100)}%</strong></label>
          <input id="wp-card-range" type="range" min="70" max="98" step="1" value="${Math.round(Number(wp.cardOpacity ?? 0.90) * 100)}">
        </div>
        <div class="field">
          <label for="wp-blur-range">毛玻璃模糊：<strong>${Math.round(Number(wp.blurPx ?? 14))}px</strong></label>
          <input id="wp-blur-range" type="range" min="0" max="24" step="1" value="${Math.round(Number(wp.blurPx ?? 14))}">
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

    body.querySelectorAll('[data-nav-style-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextStyle = btn.dataset.navStylePick;
        actions.updateState((draft) => {
          draft.navStyle = nextStyle;
        });
        state = { ...state, navStyle: nextStyle };
        const label = NAV_STYLE_PRESETS[nextStyle]?.label || nextStyle;
        showToast(`已切换底部导航风格：${label}`, 'success');
        render();
      });
    });

    body.querySelectorAll('[data-wp-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.wpPreset;
        if (key === 'none') {
          patchWallpaper({ type: 'none' });
          showToast('已切回默认纯色背景', 'info');
        } else {
          const preset = WALLPAPER_PRESETS[key];
          patchWallpaper({
            type: 'preset',
            presetId: key,
            tone: preset.tone,
            overlayOpacity: preset.defaultOverlay
          });
          showToast(`已应用背景：${preset.label}（${preset.tone === 'dark' ? '高对比亮字' : '清晰深字'}）`, 'success');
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
        let result = await processWallpaperFile(file, 1600, 0.78);
        if (estimateDataUrlKB(result.dataUrl) > 1500) {
          result = await processWallpaperFile(file, 1280, 0.65);
        }
        const defaultOverlay = result.tone === 'dark' ? 0.28 : 0.1;
        patchWallpaper({
          type: 'image',
          dataUrl: result.dataUrl,
          tone: result.tone,
          overlayOpacity: defaultOverlay,
          cardOpacity: 0.9
        });
        const kb = estimateDataUrlKB(result.dataUrl);
        showToast(`背景已导入（约 ${kb} KB，已自动切换为${result.tone === 'dark' ? '亮字高对比' : '深字磨砂'}模式）`, 'success');
        render();
      } catch (err) {
        showToast(err.message || '壁纸导入失败', 'error');
      }
    });

    body.querySelector('#wp-reset-btn')?.addEventListener('click', () => {
      patchWallpaper({
        type: 'none',
        presetId: 'aurora',
        tone: 'dark',
        dataUrl: '',
        overlayOpacity: 0.28,
        cardOpacity: 0.9,
        blurPx: 14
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
