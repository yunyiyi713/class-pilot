/**
 * 出门清单与天气子页：实时天气与离线模拟切换、带伞/添衣提醒及联动出门物品清单
 */
import { getCurrentAndNextCourse } from '../core/scheduleParser.js';
import { formatDateKey } from '../core/studyEngine.js';
import { buildProactiveReminders } from '../core/eventEngine.js';
import {
  analyzeWeatherAdvice,
  buildManualWeather,
  fetchWeatherByCoords,
  searchCityCoords
} from '../core/weatherService.js';
import { escapeHtml, showToast } from './toast.js';

let weatherLoading = false;
let showCityEditor = false;

function getToneBadgeClass(tone) {
  if (tone === 'urgent') return 'badge-absent';
  if (tone === 'weather') return 'badge-weather';
  if (tone === 'always') return 'badge-present';
  return 'badge-leave';
}

export function renderPackingView(container, state, actions) {
  const now = new Date();
  const todayKey = formatDateKey(now);
  const currentWeek = Number(state.currentWeek) || 0;
  const { todayCourses } = getCurrentAndNextCourse(state.courses, now, currentWeek);

  const weatherState = state.weather || { city: '合肥', lat: 31.8206, lon: 117.2272, cached: null, manualMode: null };
  const rawWeather = weatherState.manualMode
    ? buildManualWeather(weatherState.manualMode, weatherState.city)
    : weatherState.cached;
  const weatherAdvice = rawWeather ? analyzeWeatherAdvice(rawWeather) : null;

  const { packingChecklist } = buildProactiveReminders({
    events: state.importantEvents || [],
    todayCourses,
    weatherAdvice,
    packingItems: state.packingItems || [],
    nowDate: now
  });

  const checkedRecord = state.checkedPackingToday?.date === todayKey
    ? (state.checkedPackingToday.names || [])
    : [];
  const checkedSet = new Set(checkedRecord);
  const checkedCount = packingChecklist.filter((item) => checkedSet.has(item.name)).length;

  const weatherSourceText = !weatherAdvice
    ? '尚未拉取实时天气（免费免 Key，点击「刷新天气」或直接手动切换晴/雨/降温）'
    : weatherAdvice.isManual
      ? '当前来源：手动切换模式（离线可用）'
      : `当前来源：Open-Meteo 实时预报 · ${weatherAdvice.city}`;

  container.innerHTML = `
    <div class="view-stack packing-page">
      <header class="page-hero-head">
        <div>
          <h1 class="toolkit-title">出门与天气</h1>
          <div class="toolkit-underline" aria-hidden="true"></div>
          <div class="toolkit-eyebrow">PACKING & WEATHER</div>
        </div>
        <div class="page-hero-actions">
          <button class="btn btn-sm btn-primary" id="wx-refresh-btn" type="button" ${weatherLoading ? 'disabled' : ''}>${weatherLoading ? '获取中…' : '刷新天气'}</button>
        </div>
      </header>

      <section class="card weather-card">
        <div class="weather-main">
          <div class="weather-info">
            <span class="weather-icon" aria-hidden="true">${weatherAdvice ? weatherAdvice.icon : '🌤️'}</span>
            <div style="min-width:0;">
              <div class="weather-temp">
                ${weatherAdvice
                  ? `${escapeHtml(weatherAdvice.city)} ${weatherAdvice.tempNow}℃ · ${escapeHtml(weatherAdvice.summary)}`
                  : `${escapeHtml(weatherState.city)} · 待获取天气`}
              </div>
              <div class="item-meta">
                ${weatherAdvice
                  ? `${weatherAdvice.tempMin}℃ ~ ${weatherAdvice.tempMax}℃ · 降水 ${weatherAdvice.rainProb}% · ${escapeHtml(weatherAdvice.adviceList.join('；'))}`
                  : '联网可查实时天气，离线可切换晴/雨/降温'}
              </div>
            </div>
          </div>
          <div class="tag-row">
            ${weatherAdvice?.needsUmbrella ? '<span class="badge badge-weather">☂ 记得带伞</span>' : ''}
            ${weatherAdvice?.needsWarmClothes ? '<span class="badge badge-late">🧥 建议添衣</span>' : ''}
          </div>
        </div>

        <div class="weather-actions-stack">
          <div class="row-actions" style="gap:6px;">
            <button class="btn btn-sm" id="wx-city-toggle" type="button">切换城市</button>
            <button class="btn btn-sm" id="wx-locate-btn" type="button">定位</button>
            <button class="btn btn-sm ${weatherState.manualMode === 'sunny' ? 'btn-primary' : ''}" data-wx-manual="sunny" type="button">晴</button>
            <button class="btn btn-sm ${weatherState.manualMode === 'rain' ? 'btn-primary' : ''}" data-wx-manual="rain" type="button">有雨</button>
            <button class="btn btn-sm ${weatherState.manualMode === 'cold' ? 'btn-primary' : ''}" data-wx-manual="cold" type="button">降温</button>
          </div>
          <span class="muted" style="font-size:11.5px;">${escapeHtml(weatherSourceText)}</span>
        </div>

        ${showCityEditor ? `
          <form id="wx-city-form" class="weather-city-form">
            <input class="input" id="wx-city-input" style="max-width:220px;" type="text" placeholder="输入城市名，如：合肥、南京、北京" value="${escapeHtml(weatherState.city)}">
            <button class="btn btn-sm btn-primary" type="submit">搜索并更新</button>
            <button class="btn btn-sm" id="wx-city-cancel" type="button">收起</button>
          </form>
        ` : ''}
      </section>

      <section class="card packing-list-card">
        <div class="card-header">
          <div class="card-title-with-icon">
            <span class="toolkit-icon-box toolkit-theme-mint card-icon-box" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="m9 14 2 2 4-4"/></svg>
            </span>
            <div style="min-width:0;">
              <h2 class="card-title">今日出门物品清单</h2>
              <p class="card-sub">已备齐 ${checkedCount}/${packingChecklist.length} 项 · 随天气与日程提醒</p>
            </div>
          </div>
          <button class="btn btn-sm btn-primary" id="pack-import-btn" type="button">+ 导入模板</button>
        </div>

        ${packingChecklist.length === 0
          ? `<div class="empty-state">今日暂无待带物品。点击「导入 / 套用模板」添加常备清单。</div>`
          : `<div class="timeline">
              ${packingChecklist.map((item) => {
                const isChecked = checkedSet.has(item.name);
                return `
                  <div class="packing-item ${isChecked ? 'checked' : ''}">
                    <label class="packing-check-label">
                      <input type="checkbox" data-check-pack="${escapeHtml(item.name)}" ${isChecked ? 'checked' : ''} style="margin-top:3px;">
                      <div>
                        <div class="packing-name">${escapeHtml(item.name)}</div>
                        <div class="packing-reason">原因：${escapeHtml(item.reasons.join('、'))}</div>
                      </div>
                    </label>
                    <span class="badge ${getToneBadgeClass(item.tone)}">
                      ${item.tone === 'urgent' ? '日程必带' : item.tone === 'weather' ? '天气提醒' : item.tone === 'always' ? '每日必带' : '清单'}
                    </span>
                  </div>
                `;
              }).join('')}
            </div>`}

        <form id="pack-quick-add-form" class="row-actions" style="margin-top:12px;flex-wrap:nowrap;">
          <input class="input" id="pack-quick-input" type="text" placeholder="快速加一项随身物品（如：学生证、充电宝）">
          <button class="btn btn-sm" type="submit">加入</button>
        </form>
      </section>
    </div>
  `;

  container.querySelector('#wx-refresh-btn')?.addEventListener('click', async () => {
    weatherLoading = true;
    renderPackingView(container, state, actions);
    try {
      const cached = await fetchWeatherByCoords(weatherState.lat, weatherState.lon, weatherState.city);
      actions.updateState((draft) => {
        draft.weather = { ...(draft.weather || {}), cached, manualMode: null };
      });
      showToast(`已更新${weatherState.city}实时天气`, 'success');
    } catch (err) {
      showToast(`天气拉取失败（可改用晴/雨/降温手动切换）：${err.message}`, 'warning');
    } finally {
      weatherLoading = false;
      renderPackingView(container, state, actions);
    }
  });

  container.querySelector('#wx-city-toggle')?.addEventListener('click', () => {
    showCityEditor = !showCityEditor;
    renderPackingView(container, state, actions);
  });

  container.querySelector('#wx-city-cancel')?.addEventListener('click', () => {
    showCityEditor = false;
    renderPackingView(container, state, actions);
  });

  container.querySelector('#wx-city-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const cityName = (container.querySelector('#wx-city-input')?.value || '').trim();
    if (!cityName) return;
    try {
      const matches = await searchCityCoords(cityName);
      if (matches.length === 0) {
        showToast(`未找到城市「${cityName}」，请尝试中文或拼音`, 'warning');
        return;
      }
      const top = matches[0];
      const cached = await fetchWeatherByCoords(top.lat, top.lon, top.name);
      showCityEditor = false;
      actions.updateState((draft) => {
        draft.weather = { city: top.name, lat: top.lat, lon: top.lon, cached, manualMode: null };
      });
      showToast(`已切换至${top.name}并更新天气`, 'success');
    } catch (err) {
      showToast(`城市搜索失败：${err.message}`, 'warning');
    }
  });

  container.querySelector('#wx-locate-btn')?.addEventListener('click', () => {
    if (!navigator.geolocation) {
      showToast('当前浏览器不支持定位，请手动切换城市', 'warning');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const { latitude, longitude } = pos.coords;
          const cached = await fetchWeatherByCoords(latitude, longitude, '当前位置');
          actions.updateState((draft) => {
            draft.weather = { city: '当前位置', lat: latitude, lon: longitude, cached, manualMode: null };
          });
          showToast('已按定位更新天气', 'success');
        } catch (err) {
          showToast(`定位成功但天气拉取失败：${err.message}`, 'warning');
        }
      },
      () => {
        showToast('未获得定位权限，可手动输入城市或离线切换天气', 'info');
      },
      { timeout: 8000 }
    );
  });

  container.querySelectorAll('[data-wx-manual]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.wxManual;
      actions.updateState((draft) => {
        draft.weather = { ...(draft.weather || {}), manualMode: mode };
      });
      const label = mode === 'rain' ? '雨天（已自动提示带伞）' : mode === 'cold' ? '降温（已自动提示添衣）' : '晴朗';
      showToast(`已切换为手动天气：${label}`, 'info');
    });
  });

  container.querySelector('#pack-import-btn')?.addEventListener('click', () => {
    actions.openAiAssistant?.('packing');
  });

  container.querySelectorAll('[data-check-pack]').forEach((checkbox) => {
    checkbox.addEventListener('change', () => {
      const name = checkbox.dataset.checkPack;
      actions.updateState((draft) => {
        const prev = draft.checkedPackingToday?.date === todayKey
          ? new Set(draft.checkedPackingToday.names || [])
          : new Set();
        if (checkbox.checked) prev.add(name);
        else prev.delete(name);
        draft.checkedPackingToday = { date: todayKey, names: Array.from(prev) };
      });
    });
  });

  container.querySelector('#pack-quick-add-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const input = container.querySelector('#pack-quick-input');
    const name = input.value.trim();
    if (!name) return;
    actions.updateState((draft) => {
      const list = [...(draft.packingItems || [])];
      if (!list.some((item) => item.name === name)) {
        list.push({ id: `pack_q_${Date.now()}`, name, trigger: 'manual' });
      }
      draft.packingItems = list;
    });
    input.value = '';
    showToast(`已将「${name}」加入今日出门清单`, 'success');
  });
}
