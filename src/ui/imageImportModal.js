/**
 * 统一图片智能识别弹窗（支持课表 & 点名花名册）
 * 双免费通道：
 * 1. 0 Key 免费 AI 识图（DeepSeek / 豆包 / Kimi / 通义千问一键复制指令 + 粘贴结果秒解）
 * 2. 免费视觉 API 直连（智谱 GLM-4V-Flash / 硅基流动 Qwen2.5-VL / 通义 VL / OpenRouter / DeepSeek / 自定义）
 */
import {
  VISION_PRESETS,
  buildCopyablePrompt,
  clearVisionConfig,
  loadVisionConfig,
  parsePastedAiOutput,
  preprocessImageFile,
  recognizeImageWithVisionApi,
  saveVisionConfig,
  testVisionApiConnection
} from '../core/imageRecognizer.js';
import { COURSE_COLORS, getTimeRangeByPeriods } from '../core/scheduleParser.js';
import { copyText, escapeHtml, showToast } from './toast.js';

export function openImageImportDialog({ mode, state, actions }) {
  const dialog = document.getElementById('image-import-dialog');
  const body = document.getElementById('image-import-body');
  if (!dialog || !body) return;

  const isSchedule = mode === 'schedule';
  const isDemoTarget = isSchedule ? Boolean(state.isDemoSchedule) : Boolean(state.isDemoRoster);
  let visionConfig = loadVisionConfig();
  // 已配置 API Key 时默认直连，否则默认打开 0 Key 豆包/Kimi/通义一键识图
  let engine = visionConfig.apiKey ? 'vision' : 'free-ai';
  let selectedFile = null;
  let previewDataUrl = '';
  let pastedAiText = '';
  let recognizedItems = [];
  let statusText = '';
  let isProcessing = false;
  let isTesting = false;
  let testResult = null;

  const handlePaste = (event) => {
    if (!dialog.open || engine !== 'vision') return;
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
        enhanceContrast: false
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
              <th>周次(单/双)</th>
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
                <td><input class="input input-xs" style="width:94px;" data-field="weeks" data-idx="${idx}" placeholder="1-16(单)" value="${escapeHtml(item.weeks || '1-16')}"></td>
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

  function renderFreeAiPanel() {
    const promptPreview = buildCopyablePrompt(mode);
    return `
      <div class="view-stack" style="gap:10px;">
        <div class="config-panel free-ai-steps">
          <div class="free-ai-step-row">
            <span class="step-num">1</span>
            <div style="flex:1;min-width:0;">
              <strong>复制专用识图指令</strong>
              <div class="muted" style="font-size:12px;">已内置单双周、时间与教室字段规范，无需注册 API Key</div>
            </div>
            <button class="btn btn-sm btn-primary" id="free-copy-prompt" type="button">一键复制指令</button>
          </div>
          <div class="free-ai-step-row">
            <span class="step-num">2</span>
            <div style="flex:1;min-width:0;">
              <strong>打开任意免费 AI 发送截图 + 指令</strong>
              <div class="row-actions" style="gap:6px;margin-top:4px;flex-wrap:wrap;">
                <a class="chip-link" href="https://chat.deepseek.com/" target="_blank" rel="noopener noreferrer">DeepSeek ↗</a>
                <a class="chip-link" href="https://www.doubao.com/" target="_blank" rel="noopener noreferrer">豆包 ↗</a>
                <a class="chip-link" href="https://kimi.moonshot.cn/" target="_blank" rel="noopener noreferrer">Kimi ↗</a>
                <a class="chip-link" href="https://tongyi.aliyun.com/qianwen/" target="_blank" rel="noopener noreferrer">通义千问 ↗</a>
              </div>
            </div>
          </div>
          <div class="free-ai-step-row" style="align-items:flex-start;">
            <span class="step-num">3</span>
            <div style="flex:1;min-width:0;">
              <strong>把 AI 回复粘贴到这里，一键解析</strong>
              <textarea class="textarea" id="free-ai-paste" style="margin-top:6px;min-height:92px;" placeholder="直接粘贴 AI 返回的 JSON 数组，或普通课表文本（如：高等数学 周一 1-2节 敬亭学堂120 1-15周(单)）">${escapeHtml(pastedAiText)}</textarea>
              <div class="row-actions" style="justify-content:space-between;margin-top:6px;">
                <span class="muted" style="font-size:12px;">${escapeHtml(statusText || '支持 JSON 或纯文本自动识别')}</span>
                <button class="btn btn-sm btn-primary" id="free-ai-parse-btn" type="button">一键解析</button>
              </div>
            </div>
          </div>
          <details style="margin-top:6px;font-size:12px;">
            <summary style="cursor:pointer;color:var(--text-muted);">查看指令内容</summary>
            <pre class="prompt-preview-box">${escapeHtml(promptPreview)}</pre>
          </details>
        </div>
      </div>
    `;
  }

  function renderVisionApiPanel() {
    const activePreset = VISION_PRESETS[visionConfig.preset] || VISION_PRESETS.zhipu;
    return `
      <details class="config-panel" ${!visionConfig.apiKey ? 'open' : ''}>
        <summary>${visionConfig.apiKey ? `视觉模型已配置：${escapeHtml(visionConfig.model)}（Key 仅存本地）` : '2 步配置免费视觉模型 API Key（仅存本机）'}</summary>
        <div class="view-stack" style="gap:8px;margin-top:10px;">
          <div class="field">
            <label for="vis-preset">第 1 步：选择免费视觉模型</label>
            <select class="select" id="vis-preset">
              ${Object.entries(VISION_PRESETS).map(([key, info]) => `<option value="${key}" ${visionConfig.preset === key ? 'selected' : ''}>${escapeHtml(info.label)}</option>`).join('')}
            </select>
            ${activePreset.keyUrl
              ? `<a href="${escapeHtml(activePreset.keyUrl)}" target="_blank" rel="noopener noreferrer" style="font-size:12px;color:var(--primary);text-decoration:none;margin-top:2px;">↗ 前往免费领取 API Key（不经过任何第三方服务器）</a>`
              : ''}
          </div>
          <div class="field">
            <label for="vis-key">第 2 步：粘贴 API Key</label>
            <div class="row-actions" style="flex-wrap:wrap;">
              <input class="input" id="vis-key" type="password" style="flex:1;min-width:180px;" placeholder="粘贴你的免费 API Key" value="${escapeHtml(visionConfig.apiKey)}">
              <button class="btn btn-sm btn-primary" id="vis-save-cfg" type="button">保存</button>
              <button class="btn btn-sm" id="vis-test-cfg" type="button" ${isTesting ? 'disabled' : ''}>${isTesting ? '测试中...' : '测试连通'}</button>
              <button class="btn btn-sm btn-danger" id="vis-clear-cfg" type="button">清除</button>
            </div>
            ${testResult
              ? `<div class="status-banner ${testResult.ok ? 'status-banner-ok' : 'status-banner-info'}" style="margin-top:6px;">${escapeHtml(testResult.message)}</div>`
              : ''}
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

      <label class="dropzone" id="img-dropzone" for="img-file-input">
        <input id="img-file-input" type="file" accept="image/*" style="display:none;">
        ${previewDataUrl
          ? `<img src="${previewDataUrl}" alt="待识别图片预览" class="dropzone-preview">`
          : `<div><strong>点击选择图片 / 拖拽到此 / Ctrl+V 粘贴截图</strong><div class="muted">支持 PNG、JPG、WebP</div></div>`}
      </label>

      <div class="row-actions" style="justify-content:space-between;margin:10px 0;">
        <span class="muted" id="img-status-text">${escapeHtml(statusText || '请先选择一张图片')}</span>
        <button class="btn btn-primary" id="img-start-btn" type="button" ${!selectedFile || isProcessing ? 'disabled' : ''}>
          ${isProcessing ? '识别中...' : '开始视觉识别'}
        </button>
      </div>
    `;
  }

  function render() {
    const replaceLabel = isSchedule ? '覆盖替换课表（清空预设）' : '覆盖替换名单（清空预设）';
    const mergeLabel = isSchedule ? '追加到现有课表' : '追加到现有名单';

    body.innerHTML = `
      <div class="card-header" style="margin-bottom:8px;">
        <div>
          <h3 style="margin:0;">${isSchedule ? '免费智能识别课表' : '免费智能识别点名名单'}</h3>
          <p class="card-sub">两种真免费通道任选，自动保留单双周与时间字段</p>
        </div>
        <button class="icon-btn" id="img-close-btn" type="button" aria-label="关闭">✕</button>
      </div>

      <div class="engine-tabs" role="tablist">
        <button class="day-tab ${engine === 'free-ai' ? 'active' : ''}" data-engine="free-ai" type="button">0 Key · 豆包/Kimi/通义</button>
        <button class="day-tab ${engine === 'vision' ? 'active' : ''}" data-engine="vision" type="button">免费视觉 API 直连</button>
      </div>

      ${engine === 'free-ai' ? renderFreeAiPanel() : renderVisionApiPanel()}

      ${recognizedItems.length > 0 ? `
        <div style="margin-top:10px;">
          <div class="row-actions" style="justify-content:space-between;margin-bottom:6px;">
            <strong style="font-size:14px;">识别结果校对（共 ${recognizedItems.length} 条，可直接修改）</strong>
            <button class="btn btn-sm" id="img-add-row" type="button">+ 新增一行</button>
          </div>
          ${isSchedule ? renderScheduleTable() : renderRosterTable()}
        </div>
      ` : ''}

      <div class="row-actions" style="justify-content:flex-end;margin-top:14px;flex-wrap:wrap;">
        <button class="btn" id="img-cancel-btn" type="button">取消</button>
        <button class="btn ${isDemoTarget ? '' : 'btn-primary'}" id="img-merge-btn" type="button" ${recognizedItems.length === 0 ? 'disabled' : ''}>${mergeLabel}</button>
        <button class="btn ${isDemoTarget ? 'btn-primary' : ''}" id="img-replace-btn" type="button" ${recognizedItems.length === 0 ? 'disabled' : ''}>${replaceLabel}</button>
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
            startTime: String(item.startTime || range.startTime).trim() || range.startTime,
            endTime: String(item.endTime || range.endTime).trim() || range.endTime,
            location: String(item.location || '').trim(),
            teacher: String(item.teacher || '').trim(),
            weeks: String(item.weeks || '1-16').trim() || '1-16',
            color: item.color || COURSE_COLORS[idx % COURSE_COLORS.length]
          };
        });

      actions.updateState((draft) => {
        draft.courses = replaceAll ? normalized : [...draft.courses, ...normalized];
        draft.isDemoSchedule = false;
      });
      showToast(`已${replaceAll ? '覆盖替换' : '追加'} ${normalized.length} 门课程`, 'success');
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
        draft.isDemoRoster = false;
      });
      showToast(`已${replaceAll ? '覆盖替换' : '追加'} ${normalized.length} 位同学`, 'success');
    }

    dialog.close();
  }

  function readVisionInputs() {
    const urlInput = body.querySelector('#vis-url');
    const modelInput = body.querySelector('#vis-model');
    const keyInput = body.querySelector('#vis-key');
    const presetInput = body.querySelector('#vis-preset');
    return {
      preset: presetInput?.value || visionConfig.preset,
      baseUrl: urlInput ? urlInput.value.trim() : visionConfig.baseUrl,
      model: modelInput ? modelInput.value.trim() : visionConfig.model,
      apiKey: keyInput ? keyInput.value.trim() : visionConfig.apiKey
    };
  }

  function bindEvents() {
    const closeAll = () => dialog.close();
    body.querySelector('#img-close-btn')?.addEventListener('click', closeAll);
    body.querySelector('#img-cancel-btn')?.addEventListener('click', closeAll);

    body.querySelectorAll('[data-engine]').forEach((btn) => {
      btn.addEventListener('click', () => {
        engine = btn.dataset.engine;
        statusText = '';
        render();
      });
    });

    body.querySelector('#free-copy-prompt')?.addEventListener('click', async () => {
      await copyText(buildCopyablePrompt(mode), '识图指令已复制，发给豆包/Kimi/通义即可');
    });

    const freePasteEl = body.querySelector('#free-ai-paste');
    freePasteEl?.addEventListener('input', () => {
      pastedAiText = freePasteEl.value;
    });

    body.querySelector('#free-ai-parse-btn')?.addEventListener('click', () => {
      const raw = body.querySelector('#free-ai-paste')?.value || '';
      pastedAiText = raw;
      const result = parsePastedAiOutput(raw, mode);
      recognizedItems = result.items || [];
      if (recognizedItems.length === 0) {
        statusText = '未识别到有效条目，请确认粘贴的是 AI 返回的 JSON 或包含星期/节次的文本';
        showToast('未识别到有效条目', 'warning');
      } else {
        statusText = `解析成功（${result.source === 'json' ? 'JSON 精准识别' : '文本规则识别'}）：共 ${recognizedItems.length} 条`;
        showToast(`成功提取 ${recognizedItems.length} 条记录`, 'success');
      }
      render();
    });

    body.querySelector('#vis-preset')?.addEventListener('change', (e) => {
      const key = e.target.value;
      const preset = VISION_PRESETS[key];
      if (!preset) return;
      visionConfig = { ...visionConfig, preset: key, baseUrl: preset.baseUrl, model: preset.model };
      testResult = null;
      render();
    });

    body.querySelector('#vis-save-cfg')?.addEventListener('click', () => {
      visionConfig = readVisionInputs();
      saveVisionConfig(visionConfig);
      showToast('视觉模型配置已保存到本地', 'success');
      render();
    });

    body.querySelector('#vis-test-cfg')?.addEventListener('click', async () => {
      visionConfig = readVisionInputs();
      saveVisionConfig(visionConfig);
      isTesting = true;
      testResult = null;
      render();
      testResult = await testVisionApiConnection(visionConfig);
      isTesting = false;
      showToast(testResult.ok ? '视觉接口连通成功' : '接口测试未通过，请看提示', testResult.ok ? 'success' : 'warning');
      render();
    });

    body.querySelector('#vis-clear-cfg')?.addEventListener('click', () => {
      clearVisionConfig();
      visionConfig = loadVisionConfig();
      testResult = null;
      showToast('已清除本地 API Key', 'info');
      render();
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
      visionConfig = readVisionInputs();
      saveVisionConfig(visionConfig);

      isProcessing = true;
      statusText = '正在预处理图片...';
      render();

      try {
        const processed = await preprocessImageFile(selectedFile, {
          maxEdge: 1600,
          enhanceContrast: false
        });
        previewDataUrl = processed.dataUrl;
        statusText = `正在调用 ${visionConfig.model} 识别...`;
        render();

        const result = await recognizeImageWithVisionApi({
          dataUrl: previewDataUrl,
          mode,
          apiConfig: visionConfig
        });

        recognizedItems = result.items || [];
        statusText = recognizedItems.length > 0
          ? `识别完成，共提取 ${recognizedItems.length} 条记录，请校对后导入`
          : '未提取到结构化条目，建议换用「0 Key · 豆包/Kimi/通义」通道';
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
        recognizedItems.push({ name: '', dayOfWeek: 1, startPeriod: 1, endPeriod: 2, weeks: '1-16', location: '', teacher: '' });
      } else {
        recognizedItems.push({ no: String(recognizedItems.length + 1).padStart(3, '0'), name: '' });
      }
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
