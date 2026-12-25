/**
 * 统一图片智能识别弹窗（支持课表 & 点名花名册）
 * 双引擎：BYOK 视觉大模型（高精度推荐） + 免 Key 本地 Tesseract.js OCR 兜底
 * 支持点击上传、拖拽图片、Ctrl+V 粘贴截图，以及识别结果逐行校对编辑
 */
import {
  VISION_PRESETS,
  clearVisionConfig,
  loadVisionConfig,
  preprocessImageFile,
  recognizeImageWithLocalOcr,
  recognizeImageWithVisionApi,
  saveVisionConfig
} from '../core/imageRecognizer.js';
import { COURSE_COLORS, getTimeRangeByPeriods, parseTextSchedule } from '../core/scheduleParser.js';
import { parseStudentRosterText } from '../core/attendanceEngine.js';
import { escapeHtml, showToast } from './toast.js';

export function openImageImportDialog({ mode, state, actions }) {
  const dialog = document.getElementById('image-import-dialog');
  const body = document.getElementById('image-import-body');
  if (!dialog || !body) return;

  const isSchedule = mode === 'schedule';
  let engine = 'vision'; // 'vision' | 'local'
  let visionConfig = loadVisionConfig();
  let selectedFile = null;
  let previewDataUrl = '';
  let enhanceContrast = true;
  let recognizedItems = [];
  let rawOcrText = '';
  let statusText = '';
  let isProcessing = false;

  const handlePaste = (event) => {
    if (!dialog.open) return;
    const items = event.clipboardData?.items || [];
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          event.preventDefault();
          loadPreview(file);
        }
        break;
      }
    }
  };

  async function loadPreview(file) {
    if (!file || !file.type.startsWith('image/')) {
      showToast('请选择图片文件（PNG / JPG / WebP）', 'warning');
      return;
    }
    selectedFile = file;
    try {
      const processed = await preprocessImageFile(file, {
        maxEdge: 1600,
        enhanceContrast: engine === 'local' && enhanceContrast
      });
      previewDataUrl = processed.dataUrl;
      statusText = `已加载图片（${processed.width}×${processed.height}）`;
      render();
    } catch (err) {
      showToast(err.message || '图片读取失败', 'error');
    }
  }

  function renderScheduleTable() {
    if (recognizedItems.length === 0) return '';
    return `
      <div class="ocr-table-wrap">
        <table class="ocr-preview-table">
          <thead>
            <tr>
              <th>课程名</th>
              <th>星期</th>
              <th>起止节</th>
              <th>教室</th>
              <th>教师</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${recognizedItems.map((item, idx) => `
              <tr>
                <td><input class="input input-xs" data-field="name" data-idx="${idx}" value="${escapeHtml(item.name)}"></td>
                <td>
                  <select class="select input-xs" data-field="dayOfWeek" data-idx="${idx}">
                    ${[1, 2, 3, 4, 5, 6, 7].map((d) => `<option value="${d}" ${Number(item.dayOfWeek) === d ? 'selected' : ''}>周${'一二三四五六日'[d - 1]}</option>`).join('')}
                  </select>
                </td>
                <td style="white-space:nowrap;">
                  <input class="input input-xs" style="width:44px;" type="number" min="1" max="12" data-field="startPeriod" data-idx="${idx}" value="${Number(item.startPeriod) || 1}">
                  -
                  <input class="input input-xs" style="width:44px;" type="number" min="1" max="12" data-field="endPeriod" data-idx="${idx}" value="${Number(item.endPeriod) || 2}">
                </td>
                <td><input class="input input-xs" data-field="location" data-idx="${idx}" value="${escapeHtml(item.location || '')}"></td>
                <td><input class="input input-xs" data-field="teacher" data-idx="${idx}" value="${escapeHtml(item.teacher || '')}"></td>
                <td><button class="btn btn-sm btn-danger" data-del-idx="${idx}" type="button">删</button></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderRosterTable() {
    if (recognizedItems.length === 0) return '';
    return `
      <div class="ocr-table-wrap">
        <table class="ocr-preview-table">
          <thead>
            <tr>
              <th style="width:160px;">学号</th>
              <th>姓名</th>
              <th style="width:60px;"></th>
            </tr>
          </thead>
          <tbody>
            ${recognizedItems.map((item, idx) => `
              <tr>
                <td><input class="input input-xs" data-field="no" data-idx="${idx}" value="${escapeHtml(item.no || '')}"></td>
                <td><input class="input input-xs" data-field="name" data-idx="${idx}" value="${escapeHtml(item.name || '')}"></td>
                <td><button class="btn btn-sm btn-danger" data-del-idx="${idx}" type="button">删</button></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function render() {
    body.innerHTML = `
      <div class="card-header" style="margin-bottom:8px;">
        <div>
          <h3 style="margin:0;">${isSchedule ? '图片智能识别课表' : '图片智能识别点名名单'}</h3>
          <p class="card-sub">支持上传、拖拽或 <code>Ctrl+V</code> 直接粘贴截图</p>
        </div>
        <button class="icon-btn" id="img-close-btn" type="button" aria-label="关闭">✕</button>
      </div>

      <div class="engine-tabs" role="tablist">
        <button class="day-tab ${engine === 'vision' ? 'active' : ''}" data-engine="vision" type="button">视觉大模型（推荐）</button>
        <button class="day-tab ${engine === 'local' ? 'active' : ''}" data-engine="local" type="button">免 Key 本地 OCR</button>
      </div>

      ${engine === 'vision' ? `
        <details class="config-panel" ${!visionConfig.apiKey ? 'open' : ''}>
          <summary>${visionConfig.apiKey ? '视觉模型已配置（Key 仅存本地浏览器）' : '2 步配置免费视觉模型 API Key（仅存本机）'}</summary>
          <div class="view-stack" style="gap:8px;margin-top:10px;">
            <div class="field">
              <label for="vis-preset">第 1 步：选择服务商预设</label>
              <select class="select" id="vis-preset">
                ${Object.entries(VISION_PRESETS).map(([key, info]) => `<option value="${key}" ${visionConfig.preset === key ? 'selected' : ''}>${escapeHtml(info.label)}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label for="vis-key">第 2 步：粘贴 API Key</label>
              <div class="row-actions" style="flex-wrap:nowrap;">
                <input class="input" id="vis-key" type="password" placeholder="粘贴你的 API Key（如智谱免费额度 Key）" value="${escapeHtml(visionConfig.apiKey)}">
                <button class="btn btn-sm btn-primary" id="vis-save-cfg" type="button">保存</button>
                <button class="btn btn-sm btn-danger" id="vis-clear-cfg" type="button">清除</button>
              </div>
            </div>
            <details style="font-size:12px;">
              <summary style="cursor:pointer;color:var(--text-muted);">高级设置（自定义 Base URL 与 Model）</summary>
              <div class="grid-2" style="gap:8px;margin-top:8px;">
                <div class="field">
                  <label for="vis-url">Base URL</label>
                  <input class="input" id="vis-url" value="${escapeHtml(visionConfig.baseUrl)}">
                </div>
                <div class="field">
                  <label for="vis-model">Model</label>
                  <input class="input" id="vis-model" value="${escapeHtml(visionConfig.model)}">
                </div>
              </div>
            </details>
          </div>
        </details>
      ` : `
        <div class="config-panel" style="font-size:13px;color:var(--text-muted);">
          使用浏览器按需加载 <code>tesseract.js</code> 识别中英文（首次约需加载语言包）。建议开启“增强对比度”，适合清晰的名单截图或打印件。
          <label style="display:flex;align-items:center;gap:6px;margin-top:6px;color:var(--text);cursor:pointer;">
            <input type="checkbox" id="ocr-enhance-toggle" ${enhanceContrast ? 'checked' : ''}>
            启用灰度与高对比度预处理
          </label>
        </div>
      `}

      <label class="dropzone" id="img-dropzone" for="img-file-input">
        <input id="img-file-input" type="file" accept="image/*" style="display:none;">
        ${previewDataUrl
          ? `<img src="${previewDataUrl}" alt="待识别图片预览" class="dropzone-preview">`
          : `<div><strong>点击选择图片 / 拖拽到此 / Ctrl+V 粘贴截图</strong><div class="muted">支持 PNG、JPG、WebP</div></div>`}
      </label>

      <div class="row-actions" style="justify-content:space-between;margin:10px 0;">
        <span class="muted" id="img-status-text">${escapeHtml(statusText || '请先选择一张图片')}</span>
        <button class="btn btn-primary" id="img-start-btn" type="button" ${!selectedFile || isProcessing ? 'disabled' : ''}>
          ${isProcessing ? '识别中...' : '开始智能识别'}
        </button>
      </div>

      ${recognizedItems.length > 0 ? `
        <div style="margin-top:10px;">
          <div class="row-actions" style="justify-content:space-between;margin-bottom:6px;">
            <strong style="font-size:14px;">识别结果校对（共 ${recognizedItems.length} 条，可直接编辑）</strong>
            <button class="btn btn-sm" id="img-add-row" type="button">+ 新增一行</button>
          </div>
          ${isSchedule ? renderScheduleTable() : renderRosterTable()}
        </div>
      ` : ''}

      ${rawOcrText && engine === 'local' ? `
        <details class="config-panel" style="margin-top:10px;">
          <summary>查看 / 修改 OCR 原始文本后重新解析</summary>
          <textarea class="textarea" id="ocr-raw-text" style="margin-top:8px;">${escapeHtml(rawOcrText)}</textarea>
          <div class="row-actions" style="justify-content:flex-end;margin-top:6px;">
            <button class="btn btn-sm" id="ocr-reparse-btn" type="button">按此文本重新解析</button>
          </div>
        </details>
      ` : ''}

      <div class="row-actions" style="justify-content:flex-end;margin-top:14px;">
        <button class="btn" id="img-cancel-btn" type="button">取消</button>
        <button class="btn" id="img-merge-btn" type="button" ${recognizedItems.length === 0 ? 'disabled' : ''}>合并追加</button>
        <button class="btn btn-primary" id="img-replace-btn" type="button" ${recognizedItems.length === 0 ? 'disabled' : ''}>替换现有${isSchedule ? '课表' : '花名册'}</button>
      </div>
    `;

    bindEvents();
  }

  function applyImport(replaceAll) {
    if (recognizedItems.length === 0) return;

    if (isSchedule) {
      const normalized = recognizedItems
        .filter((item) => String(item.name || '').trim())
        .map((item, idx) => {
          const range = getTimeRangeByPeriods(item.startPeriod, item.endPeriod);
          return {
            id: `img_c_${Date.now()}_${idx}`,
            name: String(item.name).trim(),
            dayOfWeek: Number(item.dayOfWeek) || 1,
            ...range,
            location: String(item.location || '').trim(),
            teacher: String(item.teacher || '').trim(),
            weeks: String(item.weeks || '1-16').trim(),
            color: item.color || COURSE_COLORS[idx % COURSE_COLORS.length]
          };
        });

      actions.updateState((draft) => {
        draft.courses = replaceAll ? normalized : [...draft.courses, ...normalized];
      });
      showToast(`已${replaceAll ? '替换' : '追加'} ${normalized.length} 门课程`, 'success');
    } else {
      const normalized = recognizedItems
        .filter((item) => String(item.name || '').trim())
        .map((item, idx) => {
          const no = String(item.no || '').trim() || String(idx + 1).padStart(3, '0');
          return {
            id: `img_s_${Date.now()}_${idx}`,
            no,
            name: String(item.name).trim()
          };
        });

      actions.updateState((draft) => {
        draft.students = replaceAll ? normalized : [...draft.students, ...normalized];
      });
      showToast(`已${replaceAll ? '替换' : '追加'} ${normalized.length} 位同学`, 'success');
    }

    dialog.close();
  }

  function bindEvents() {
    const closeAll = () => dialog.close();
    body.querySelector('#img-close-btn')?.addEventListener('click', closeAll);
    body.querySelector('#img-cancel-btn')?.addEventListener('click', closeAll);

    body.querySelectorAll('[data-engine]').forEach((btn) => {
      btn.addEventListener('click', () => {
        engine = btn.dataset.engine;
        render();
      });
    });

    body.querySelector('#vis-preset')?.addEventListener('change', (e) => {
      const key = e.target.value;
      const preset = VISION_PRESETS[key];
      if (!preset) return;
      visionConfig = { ...visionConfig, preset: key, baseUrl: preset.baseUrl, model: preset.model };
      render();
    });

    body.querySelector('#vis-save-cfg')?.addEventListener('click', () => {
      visionConfig = {
        preset: body.querySelector('#vis-preset').value,
        baseUrl: body.querySelector('#vis-url').value.trim(),
        model: body.querySelector('#vis-model').value.trim(),
        apiKey: body.querySelector('#vis-key').value.trim()
      };
      saveVisionConfig(visionConfig);
      showToast('视觉模型配置已保存到本地', 'success');
    });

    body.querySelector('#vis-clear-cfg')?.addEventListener('click', () => {
      clearVisionConfig();
      visionConfig = loadVisionConfig();
      showToast('已清除本地 API Key', 'info');
      render();
    });

    body.querySelector('#ocr-enhance-toggle')?.addEventListener('change', async (e) => {
      enhanceContrast = e.target.checked;
      if (selectedFile) await loadPreview(selectedFile);
    });

    body.querySelector('#img-file-input')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) loadPreview(file);
    });

    const dropzone = body.querySelector('#img-dropzone');
    if (dropzone) {
      dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.classList.add('dragover');
      });
      dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
      dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('dragover');
        const file = e.dataTransfer?.files?.[0];
        if (file) loadPreview(file);
      });
    }

    body.querySelector('#img-start-btn')?.addEventListener('click', async () => {
      if (!selectedFile || isProcessing) return;
      isProcessing = true;
      statusText = '正在预处理图片...';
      render();

      try {
        const processed = await preprocessImageFile(selectedFile, {
          maxEdge: 1600,
          enhanceContrast: engine === 'local' && enhanceContrast
        });
        previewDataUrl = processed.dataUrl;

        let result;
        if (engine === 'vision') {
          const urlInput = body.querySelector('#vis-url');
          const modelInput = body.querySelector('#vis-model');
          const keyInput = body.querySelector('#vis-key');
          if (urlInput && modelInput && keyInput) {
            visionConfig = {
              preset: body.querySelector('#vis-preset')?.value || visionConfig.preset,
              baseUrl: urlInput.value.trim(),
              model: modelInput.value.trim(),
              apiKey: keyInput.value.trim()
            };
            saveVisionConfig(visionConfig);
          }
          statusText = '正在调用视觉大模型解析...';
          render();
          result = await recognizeImageWithVisionApi({
            dataUrl: previewDataUrl,
            mode,
            apiConfig: visionConfig
          });
        } else {
          result = await recognizeImageWithLocalOcr({
            dataUrl: previewDataUrl,
            mode,
            onProgress: (msg) => {
              const el = body.querySelector('#img-status-text');
              if (el) el.textContent = msg;
            }
          });
        }

        recognizedItems = result.items || [];
        rawOcrText = result.rawText || '';
        statusText = recognizedItems.length > 0
          ? `识别完成，共提取 ${recognizedItems.length} 条记录，请校对后导入`
          : '未提取到结构化条目，可尝试切换引擎或修改原始文本';
        showToast(recognizedItems.length > 0 ? `成功识别 ${recognizedItems.length} 条` : '未识别到有效条目', recognizedItems.length > 0 ? 'success' : 'warning');
      } catch (err) {
        statusText = `识别失败：${err.message}`;
        showToast(err.message || '图片识别失败', 'error');
      } finally {
        isProcessing = false;
        render();
      }
    });

    body.querySelectorAll('[data-field]').forEach((input) => {
      input.addEventListener('change', () => {
        const idx = Number(input.dataset.idx);
        const field = input.dataset.field;
        if (recognizedItems[idx]) {
          recognizedItems[idx][field] = input.value;
        }
      });
    });

    body.querySelectorAll('[data-del-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.delIdx);
        recognizedItems.splice(idx, 1);
        render();
      });
    });

    body.querySelector('#img-add-row')?.addEventListener('click', () => {
      if (isSchedule) {
        recognizedItems.push({ name: '', dayOfWeek: 1, startPeriod: 1, endPeriod: 2, location: '', teacher: '' });
      } else {
        recognizedItems.push({ no: String(recognizedItems.length + 1).padStart(3, '0'), name: '' });
      }
      render();
    });

    body.querySelector('#ocr-reparse-btn')?.addEventListener('click', () => {
      const edited = body.querySelector('#ocr-raw-text')?.value || '';
      rawOcrText = edited;
      recognizedItems = isSchedule ? parseTextSchedule(edited) : parseStudentRosterText(edited);
      statusText = `重新解析出 ${recognizedItems.length} 条记录`;
      render();
    });

    body.querySelector('#img-merge-btn')?.addEventListener('click', () => applyImport(false));
    body.querySelector('#img-replace-btn')?.addEventListener('click', () => applyImport(true));
  }

  document.addEventListener('paste', handlePaste);
  dialog.addEventListener('close', () => {
    document.removeEventListener('paste', handlePaste);
  }, { once: true });

  render();
  dialog.showModal();
}
