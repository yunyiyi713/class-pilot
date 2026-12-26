/**
 * 统一极简 AI 助手弹窗
 * 清晰透明交代当前模式：免 Key 本地智能规则模式 vs BYOK AI 增强模式
 * 4 大一键场景：通知提日程、导入物品清单、图片识课表、图片识名单
 */
import {
  EVENT_CATEGORY_PRESETS,
  PACKING_TEMPLATE_SETS,
  PACKING_TRIGGER_LABELS,
  parseEventsFromText,
  parsePackingListText
} from '../core/eventEngine.js';
import {
  VISION_PRESETS,
  clearVisionConfig,
  extractEventsWithAi,
  loadVisionConfig,
  saveVisionConfig
} from '../core/imageRecognizer.js';
import { openImageImportDialog } from './imageImportModal.js';
import { escapeHtml, showToast } from './toast.js';

export function openAiAssistantDialog({ state, actions, initialTab = 'notice' }) {
  const dialog = document.getElementById('ai-assistant-dialog');
  const body = document.getElementById('ai-assistant-body');
  if (!dialog || !body) return;

  let activeTab = initialTab || 'notice';
  let config = loadVisionConfig();
  let noticeText = '';
  let extractedEvents = [];
  let extractSource = '';
  let packingDraftText = '';
  let isBusy = false;

  function hasApiKey() {
    return Boolean(String(config.apiKey || '').trim());
  }

  function renderNoticeTab() {
    return `
      <div class="view-stack" style="gap:10px;">
        <div class="field">
          <label for="ai-notice-input">粘贴群通知 / 考试安排 / 活动文案（会自动识别日期、地点与必带物品）</label>
          <textarea class="textarea" id="ai-notice-input" placeholder="例如：&#10;明天10:00高等数学期中测验，地点：博学楼B105，请携带身份证、学生证和2B铅笔&#10;下周二14:00软件工程实验答辩，带实验报告和U盘">${escapeHtml(noticeText)}</textarea>
        </div>
        <div class="row-actions" style="justify-content:space-between;">
          <span class="muted" style="font-size:12px;">
            ${hasApiKey() ? `将优先调用 ${escapeHtml(config.model)}，失败自动降级本地规则` : '当前免 Key：使用本地智能规则提取（免费离线）'}
          </span>
          <button class="btn btn-primary" id="ai-extract-btn" type="button" ${isBusy ? 'disabled' : ''}>
            ${isBusy ? '提取中...' : hasApiKey() ? 'AI 智能提取' : '本地规则提取'}
          </button>
        </div>

        ${extractedEvents.length > 0 ? `
          <div class="config-panel" style="margin-top:4px;">
            <div class="row-actions" style="justify-content:space-between;margin-bottom:8px;">
              <strong style="font-size:13px;">已提取 ${extractedEvents.length} 条日程（来源：${escapeHtml(extractSource)}）</strong>
              <button class="btn btn-sm btn-primary" id="ai-import-events-btn" type="button">一键加入重要日程</button>
            </div>
            <div class="timeline" style="max-height:220px;overflow:auto;">
              ${extractedEvents.map((evt, idx) => {
                const cat = EVENT_CATEGORY_PRESETS[evt.category] || EVENT_CATEGORY_PRESETS.other;
                return `
                  <div class="list-item" style="align-items:flex-start;">
                    <div style="min-width:0;flex:1;">
                      <div class="item-title">${cat.icon} ${escapeHtml(evt.title)}</div>
                      <div class="item-meta">${escapeHtml(evt.date)}${evt.time ? ` ${escapeHtml(evt.time)}` : ''}${evt.location ? ` · ${escapeHtml(evt.location)}` : ''} · ${escapeHtml(cat.label)}</div>
                      ${evt.requiredItems?.length ? `<div class="tag-row" style="margin-top:4px;">${evt.requiredItems.map((it) => `<span class="badge badge-present">带：${escapeHtml(it)}</span>`).join('')}</div>` : ''}
                    </div>
                    <button class="btn btn-sm btn-danger" data-del-evt="${idx}" type="button">移除</button>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderPackingTab() {
    return `
      <div class="view-stack" style="gap:12px;">
        <div>
          <div style="font-weight:700;font-size:13px;margin-bottom:6px;">一键套用校园常备套装</div>
          <div class="grid-2" style="gap:8px;">
            ${PACKING_TEMPLATE_SETS.map((tpl) => `
              <div class="config-panel" style="padding:10px;">
                <div style="font-weight:700;font-size:13px;">${escapeHtml(tpl.name)}</div>
                <div class="muted" style="font-size:12px;margin:2px 0 6px;">${escapeHtml(tpl.description)}</div>
                <div class="tag-row" style="margin-bottom:8px;">
                  ${tpl.items.map((item) => `<span class="badge">${escapeHtml(item.name)}</span>`).join('')}
                </div>
                <button class="btn btn-sm btn-primary" data-apply-tpl="${escapeHtml(tpl.id)}" type="button">导入此套装</button>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="field">
          <label for="ai-packing-input">或粘贴自定义物品清单（支持规则前缀：<code>考试:</code>、<code>雨天:</code>、<code>降温:</code>、<code>每天:</code>）</label>
          <textarea class="textarea" id="ai-packing-input" style="min-height:92px;" placeholder="例如：&#10;考试: 准考证、计算器&#10;雨天: 折叠伞、纸巾&#10;每天: 校园卡、宿舍钥匙&#10;水杯">${escapeHtml(packingDraftText)}</textarea>
          <div class="row-actions" style="justify-content:flex-end;margin-top:6px;">
            <button class="btn btn-primary" id="ai-import-packing-btn" type="button">解析并导入物品规则</button>
          </div>
        </div>

        <div class="muted" style="font-size:12px;">
          当前已保存 ${state.packingItems?.length || 0} 条自定义物品规则，会随天气和今明日程自动出现在「今日出门清单」。
        </div>
      </div>
    `;
  }

  function render() {
    const aiReady = hasApiKey();

    body.innerHTML = `
      <div class="card-header" style="margin-bottom:8px;">
        <div>
          <h3 style="margin:0;">✨ AI 快捷助手</h3>
          <p class="card-sub">无 API Key 也能完整使用，配置后可增强复杂截图和长通知理解</p>
        </div>
        <button class="icon-btn" id="ai-close-btn" type="button" aria-label="关闭">✕</button>
      </div>

      <div class="status-banner ${aiReady ? 'status-banner-ok' : 'status-banner-info'}" style="margin-bottom:10px;">
        ${aiReady
          ? `<strong>当前：AI 增强模式</strong>（模型：<code>${escapeHtml(config.model)}</code> · Key 仅存当前浏览器本地，不经过任何第三方服务器）`
          : '<strong>当前：本地智能规则模式（免 Key · 免费离线可用）</strong> — 通知提日程、必带物品匹配、.ics 日历和物品导入均已就绪；如需识别复杂课表截图或长群通知，可直接用下方免费 AI 网页，或 2 步配置免费 API Key（含 DeepSeek 文本增强）。'}
      </div>

      <div class="free-ai-quickbar" aria-label="免费 AI 网页直达">
        <span class="free-ai-quickbar-label">0 Key 直达</span>
        <a class="chip-link" href="https://chat.deepseek.com/" target="_blank" rel="noopener noreferrer">DeepSeek ↗</a>
        <a class="chip-link" href="https://www.doubao.com/" target="_blank" rel="noopener noreferrer">豆包 ↗</a>
        <a class="chip-link" href="https://kimi.moonshot.cn/" target="_blank" rel="noopener noreferrer">Kimi ↗</a>
        <a class="chip-link" href="https://tongyi.aliyun.com/qianwen/" target="_blank" rel="noopener noreferrer">通义千问 ↗</a>
      </div>

        <details class="config-panel" style="margin-bottom:12px;">
        <summary style="cursor:pointer;font-weight:600;font-size:13px;">${aiReady ? '管理 API Key（已配置）' : '可选升级：2 步配置免费视觉/文本 API Key'}</summary>
        <div class="view-stack" style="gap:8px;margin-top:10px;">
          <div class="field">
            <label for="ai-preset">第 1 步：选择免费服务商预设</label>
            <select class="select" id="ai-preset">
              ${Object.entries(VISION_PRESETS).map(([key, info]) => `<option value="${key}" ${config.preset === key ? 'selected' : ''}>${escapeHtml(info.label)}</option>`).join('')}
            </select>
            ${VISION_PRESETS[config.preset]?.keyUrl
              ? `<a href="${escapeHtml(VISION_PRESETS[config.preset].keyUrl)}" target="_blank" rel="noopener noreferrer" class="muted" style="font-size:12px;color:var(--primary);text-decoration:none;margin-top:2px;">↗ 前往免费领取 API Key（仅存当前浏览器本地）</a>`
              : ''}
          </div>
          <div class="field">
            <label for="ai-key">第 2 步：粘贴 API Key</label>
            <div class="row-actions" style="flex-wrap:nowrap;">
              <input class="input" id="ai-key" type="password" placeholder="粘贴 API Key（智谱 GLM-4V-Flash / 硅基流动免费额度）" value="${escapeHtml(config.apiKey)}">
              <button class="btn btn-sm btn-primary" id="ai-save-cfg" type="button">保存</button>
              ${aiReady ? '<button class="btn btn-sm btn-danger" id="ai-clear-cfg" type="button">清除</button>' : ''}
            </div>
          </div>
          <details style="font-size:12px;">
            <summary style="cursor:pointer;color:var(--text-muted);">高级设置（自定义 Base URL 与 Model）</summary>
            <div class="grid-2" style="gap:8px;margin-top:8px;">
              <div class="field">
                <label for="ai-url">Base URL</label>
                <input class="input" id="ai-url" value="${escapeHtml(config.baseUrl)}">
              </div>
              <div class="field">
                <label for="ai-model">Model</label>
                <input class="input" id="ai-model" value="${escapeHtml(config.model)}">
              </div>
            </div>
          </details>
        </div>
      </details>

      <div class="engine-tabs" role="tablist" style="margin-bottom:12px;">
        <button class="day-tab ${activeTab === 'notice' ? 'active' : ''}" data-ai-tab="notice" type="button">通知提日程</button>
        <button class="day-tab ${activeTab === 'packing' ? 'active' : ''}" data-ai-tab="packing" type="button">导入物品清单</button>
        <button class="day-tab" data-open-img="schedule" type="button">图片识课表 ↗</button>
        <button class="day-tab" data-open-img="roster" type="button">图片识名单 ↗</button>
      </div>

      ${activeTab === 'notice' ? renderNoticeTab() : renderPackingTab()}
    `;

    bindEvents();
  }

  function bindEvents() {
    body.querySelector('#ai-close-btn')?.addEventListener('click', () => dialog.close());

    body.querySelectorAll('[data-ai-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.aiTab;
        render();
      });
    });

    body.querySelectorAll('[data-open-img]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.openImg;
        dialog.close();
        openImageImportDialog({ mode, state, actions });
      });
    });

    body.querySelector('#ai-preset')?.addEventListener('change', (e) => {
      const key = e.target.value;
      const preset = VISION_PRESETS[key];
      if (!preset) return;
      config = { ...config, preset: key, baseUrl: preset.baseUrl, model: preset.model };
      render();
    });

    body.querySelector('#ai-save-cfg')?.addEventListener('click', () => {
      const urlEl = body.querySelector('#ai-url');
      const modelEl = body.querySelector('#ai-model');
      config = {
        preset: body.querySelector('#ai-preset').value,
        baseUrl: urlEl ? urlEl.value.trim() : config.baseUrl,
        model: modelEl ? modelEl.value.trim() : config.model,
        apiKey: body.querySelector('#ai-key').value.trim()
      };
      saveVisionConfig(config);
      showToast(config.apiKey ? '已开启 AI 增强模式（Key 仅存本地）' : '已保存，当前仍为本地规则模式', 'success');
      render();
    });

    body.querySelector('#ai-clear-cfg')?.addEventListener('click', () => {
      clearVisionConfig();
      config = loadVisionConfig();
      showToast('已清除 API Key，切回免 Key 本地规则模式', 'info');
      render();
    });

    const noticeInput = body.querySelector('#ai-notice-input');
    noticeInput?.addEventListener('input', () => {
      noticeText = noticeInput.value;
    });

    body.querySelector('#ai-extract-btn')?.addEventListener('click', async () => {
      const text = (body.querySelector('#ai-notice-input')?.value || '').trim();
      noticeText = text;
      if (!text) {
        showToast('请先粘贴通知或日程文本', 'warning');
        return;
      }

      isBusy = true;
      render();
      try {
        if (hasApiKey()) {
          try {
            const res = await extractEventsWithAi({ text, apiConfig: config });
            extractedEvents = res.events;
            extractSource = `AI 模型 ${config.model}`;
            showToast(`AI 已提取 ${extractedEvents.length} 条日程`, 'success');
          } catch (aiErr) {
            extractedEvents = parseEventsFromText(text);
            extractSource = '本地规则（AI 调用失败已自动降级）';
            showToast(`AI 调用失败，已自动降级本地规则：${aiErr.message}`, 'warning');
          }
        } else {
          extractedEvents = parseEventsFromText(text);
          extractSource = '本地智能规则（免 Key）';
          showToast(`本地规则已提取 ${extractedEvents.length} 条日程`, 'success');
        }
      } finally {
        isBusy = false;
        render();
      }
    });

    body.querySelectorAll('[data-del-evt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        extractedEvents.splice(Number(btn.dataset.delEvt), 1);
        render();
      });
    });

    body.querySelector('#ai-import-events-btn')?.addEventListener('click', () => {
      if (extractedEvents.length === 0) return;
      const withRemind = extractedEvents.map((evt) => ({
        ...evt,
        remindBeforeMin: Number(evt.remindBeforeMin) || 30
      }));
      actions.updateState((draft) => {
        draft.importantEvents = [...withRemind, ...(draft.importantEvents || [])];
      });
      showToast(`已导入 ${withRemind.length} 条重要日程并联动出门清单`, 'success');
      dialog.close();
      actions.previewImportantEvents?.(withRemind, 'added');
    });

    body.querySelectorAll('[data-apply-tpl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tpl = PACKING_TEMPLATE_SETS.find((t) => t.id === btn.dataset.applyTpl);
        if (!tpl) return;
        let added = 0;
        actions.updateState((draft) => {
          const list = [...(draft.packingItems || [])];
          tpl.items.forEach((item, idx) => {
            const exists = list.some((ex) => ex.name === item.name && ex.trigger === item.trigger);
            if (!exists) {
              list.push({ id: `pack_tpl_${Date.now()}_${idx}`, name: item.name, trigger: item.trigger });
              added += 1;
            }
          });
          draft.packingItems = list;
        });
        showToast(added > 0 ? `已导入「${tpl.name}」新增 ${added} 项` : `「${tpl.name}」已在清单中`, 'success');
        render();
      });
    });

    const packInput = body.querySelector('#ai-packing-input');
    packInput?.addEventListener('input', () => {
      packingDraftText = packInput.value;
    });

    body.querySelector('#ai-import-packing-btn')?.addEventListener('click', () => {
      const text = (body.querySelector('#ai-packing-input')?.value || '').trim();
      const parsed = parsePackingListText(text);
      if (parsed.length === 0) {
        showToast('未识别到有效物品，请检查格式', 'warning');
        return;
      }
      let added = 0;
      actions.updateState((draft) => {
        const list = [...(draft.packingItems || [])];
        parsed.forEach((item) => {
          const exists = list.some((ex) => ex.name === item.name && ex.trigger === item.trigger);
          if (!exists) {
            list.push(item);
            added += 1;
          }
        });
        draft.packingItems = list;
      });
      const triggerSummary = [...new Set(parsed.map((p) => PACKING_TRIGGER_LABELS[p.trigger] || '自定义'))].join('/');
      showToast(`已导入 ${added} 条物品规则（${triggerSummary}）`, 'success');
      packingDraftText = '';
      render();
    });
  }

  render();
  dialog.showModal();
}
