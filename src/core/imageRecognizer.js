/**
 * 双引擎图片智能识别核心模块（课表 & 花名册）
 * 1. BYOK 视觉大模型（智谱 GLM-4V / 通义 Qwen-VL / OpenAI 兼容）
 * 2. 免 Key 本地离线 OCR（按需动态加载 tesseract.js，仅在用户主动触发时加载）
 */
import { normalizeCourse, parseTextSchedule } from './scheduleParser.js';
import { parseStudentRosterText } from './attendanceEngine.js';

export const VISION_STORAGE_KEY = 'class-pilot-vision-config';

export const VISION_PRESETS = {
  zhipu: {
    label: '智谱 GLM-4V-Flash（推荐 · 免费额度友好）',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    model: 'glm-4v-flash'
  },
  qwen: {
    label: '通义千问 VL（阿里云百炼兼容模式）',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
    model: 'qwen-vl-plus'
  },
  openai: {
    label: 'OpenAI 兼容自定义接口',
    baseUrl: 'https://api.openai.com/v1/chat/completions',
    model: 'gpt-4o-mini'
  }
};

/**
 * 读取本地保存的视觉模型配置（API Key 仅保留在当前浏览器 localStorage）
 */
export function loadVisionConfig() {
  try {
    const raw = localStorage.getItem(VISION_STORAGE_KEY);
    if (!raw) {
      return { preset: 'zhipu', ...VISION_PRESETS.zhipu, apiKey: '' };
    }
    const parsed = JSON.parse(raw);
    const presetKey = VISION_PRESETS[parsed?.preset] ? parsed.preset : 'zhipu';
    return {
      preset: presetKey,
      baseUrl: String(parsed?.baseUrl || VISION_PRESETS[presetKey].baseUrl),
      model: String(parsed?.model || VISION_PRESETS[presetKey].model),
      apiKey: String(parsed?.apiKey || '')
    };
  } catch {
    return { preset: 'zhipu', ...VISION_PRESETS.zhipu, apiKey: '' };
  }
}

export function saveVisionConfig(config) {
  try {
    localStorage.setItem(VISION_STORAGE_KEY, JSON.stringify({
      preset: config?.preset || 'zhipu',
      baseUrl: String(config?.baseUrl || '').trim(),
      model: String(config?.model || '').trim(),
      apiKey: String(config?.apiKey || '').trim()
    }));
  } catch {
    // 忽略隐私模式配额限制
  }
}

export function clearVisionConfig() {
  try {
    localStorage.removeItem(VISION_STORAGE_KEY);
  } catch {
    // 忽略
  }
}

/**
 * 从大模型回复文本中安全提取 JSON 对象或数组
 */
export function extractJsonFromModelText(rawText) {
  const text = String(rawText || '').trim();
  if (!text) {
    throw new Error('模型返回内容为空');
  }

  // 优先匹配 Markdown 代码块
  const fencedMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : text;

  try {
    return JSON.parse(candidate);
  } catch {
    // 回退：截取最外层 [ ... ] 或 { ... }
    const arrayStart = candidate.indexOf('[');
    const arrayEnd = candidate.lastIndexOf(']');
    if (arrayStart !== -1 && arrayEnd > arrayStart) {
      try {
        return JSON.parse(candidate.slice(arrayStart, arrayEnd + 1));
      } catch {
        // 继续尝试对象
      }
    }
    const objStart = candidate.indexOf('{');
    const objEnd = candidate.lastIndexOf('}');
    if (objStart !== -1 && objEnd > objStart) {
      try {
        return JSON.parse(candidate.slice(objStart, objEnd + 1));
      } catch {
        // 统一抛出中文错误
      }
    }
  }

  throw new Error('未能从识别结果中提取有效 JSON，请重试或切换模型');
}

/**
 * 将视觉模型输出的课表 JSON 规范化为标准课程数组
 */
export function normalizeVisionScheduleResult(parsed) {
  const rawList = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.courses)
      ? parsed.courses
      : [];

  return rawList
    .map((item, idx) => normalizeCourse({
      name: item?.name || item?.courseName || item?.course || item?.title,
      teacher: item?.teacher || item?.instructor || '',
      location: item?.location || item?.room || item?.classroom || '',
      dayOfWeek: item?.dayOfWeek || item?.weekday || item?.day || 1,
      startPeriod: item?.startPeriod || item?.start_period || 0,
      endPeriod: item?.endPeriod || item?.end_period || 0,
      startTime: item?.startTime || item?.start_time || '',
      endTime: item?.endTime || item?.end_time || '',
      weeks: item?.weeks || '1-16'
    }, idx))
    .filter(Boolean);
}

/**
 * 将视觉模型输出的名单 JSON 规范化为标准学生数组
 */
export function normalizeVisionRosterResult(parsed) {
  const rawList = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.students)
      ? parsed.students
      : Array.isArray(parsed?.roster)
        ? parsed.roster
        : [];

  const seen = new Set();
  const result = [];

  rawList.forEach((item, idx) => {
    const isString = typeof item === 'string';
    const rawName = isString ? item : (item?.name || item?.studentName || item?.student || '');
    const name = String(rawName || '').trim();
    if (!name) return;
    const rawNo = isString ? '' : String(item?.no || item?.studentId || item?.id || '').trim();
    const no = rawNo || String(idx + 1).padStart(3, '0');
    const key = `${rawNo}|${name}`;
    if (seen.has(key)) return;
    seen.add(key);

    result.push({
      id: `ocr_${no}_${idx}`,
      no,
      name
    });
  });

  return result;
}

/**
 * 浏览器端 Canvas 图像预处理（等比缩放防超大请求，可选灰度+对比度增强提升 OCR 准确率）
 */
export async function preprocessImageFile(file, { maxEdge = 1600, enhanceContrast = false } = {}) {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('图片读取失败，请确认文件未损坏'));
      element.src = objectUrl;
    });

    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    if (enhanceContrast) {
      const imageData = ctx.getImageData(0, 0, width, height);
      const data = imageData.data;
      const factor = 1.45;
      for (let i = 0; i < data.length; i += 4) {
        const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        const contrasted = Math.max(0, Math.min(255, (gray - 128) * factor + 128));
        data[i] = contrasted;
        data[i + 1] = contrasted;
        data[i + 2] = contrasted;
      }
      ctx.putImageData(imageData, 0, 0);
    }

    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    return { dataUrl, width, height };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function buildVisionPrompt(mode) {
  if (mode === 'schedule') {
    return [
      '请仔细识别这张课程表图片中的所有课程，并严格只返回 JSON 数组（不要输出任何解释文字）。',
      '每门课程字段格式：',
      '{"name":"课程名","dayOfWeek":1,"startPeriod":1,"endPeriod":2,"startTime":"08:00","endTime":"09:40","location":"教室","teacher":"教师","weeks":"1-16"}',
      '说明：dayOfWeek 用 1~7 表示周一至周日；若图片未标注具体时间可留空 startTime/endTime；同一门课跨多个时间段请拆分为多条记录。'
    ].join('\n');
  }

  return [
    '请仔细识别这张图片中的学生点名名单/花名册，并严格只返回 JSON 数组（不要输出任何解释文字）。',
    '每位学生字段格式：{"no":"学号（无则留空字符串）","name":"姓名"}',
    '忽略表头、标题、班级统计信息，仅保留真实学生条目。'
  ].join('\n');
}

/**
 * 使用 OpenAI 兼容视觉大模型 API 识别图片
 */
export async function recognizeImageWithVisionApi({ dataUrl, mode, apiConfig }) {
  const baseUrl = String(apiConfig?.baseUrl || '').trim();
  const model = String(apiConfig?.model || '').trim();
  const apiKey = String(apiConfig?.apiKey || '').trim();

  if (!baseUrl || !model || !apiKey) {
    throw new Error('请先填写视觉模型的 Base URL、Model 与 API Key');
  }

  const response = await fetch(baseUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: buildVisionPrompt(mode) },
            { type: 'image_url', image_url: { url: dataUrl } }
          ]
        }
      ]
    })
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`视觉 API 请求失败（HTTP ${response.status}）：${errText.slice(0, 120) || '请检查 API Key 或跨域设置'}`);
  }

  const result = await response.json();
  const content = result?.choices?.[0]?.message?.content;
  const replyText = Array.isArray(content)
    ? content.map((part) => part?.text || '').join('\n')
    : String(content || '');

  const parsedJson = extractJsonFromModelText(replyText);
  const items = mode === 'schedule'
    ? normalizeVisionScheduleResult(parsedJson)
    : normalizeVisionRosterResult(parsedJson);

  return { items, rawText: replyText };
}

let tesseractLoaderPromise = null;

function loadTesseractScript() {
  if (typeof window !== 'undefined' && window.Tesseract) {
    return Promise.resolve(window.Tesseract);
  }
  if (!tesseractLoaderPromise) {
    tesseractLoaderPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
      script.async = true;
      script.onload = () => {
        if (window.Tesseract) resolve(window.Tesseract);
        else reject(new Error('Tesseract.js 加载完成但未检测到全局对象'));
      };
      script.onerror = () => {
        tesseractLoaderPromise = null;
        reject(new Error('本地 OCR 引擎加载失败，请检查网络连接或改用视觉大模型'));
      };
      document.head.appendChild(script);
    });
  }
  return tesseractLoaderPromise;
}

/**
 * 免 Key 本地浏览器 OCR 识别（按需加载 tesseract.js）
 */
export async function recognizeImageWithLocalOcr({ dataUrl, mode, onProgress }) {
  if (typeof onProgress === 'function') onProgress('正在加载本地 OCR 引擎...');
  const Tesseract = await loadTesseractScript();

  const ocrResult = await Tesseract.recognize(dataUrl, 'chi_sim+eng', {
    logger: (msg) => {
      if (typeof onProgress !== 'function') return;
      if (msg?.status === 'recognizing text' && typeof msg.progress === 'number') {
        onProgress(`正在识别文字 ${Math.round(msg.progress * 100)}%`);
      } else if (msg?.status) {
        onProgress(`准备中：${msg.status}`);
      }
    }
  });

  const rawText = String(ocrResult?.data?.text || '').trim();
  const items = mode === 'schedule'
    ? parseTextSchedule(rawText)
    : parseStudentRosterText(rawText);

  return { items, rawText };
}

/**
 * 使用已配置的 BYOK 大模型从群通知文本中提取重要日程与必带物品
 */
export async function extractEventsWithAi({ text, apiConfig }) {
  const cleanText = String(text || '').trim();
  if (!cleanText) {
    throw new Error('请先粘贴群通知或日程文本');
  }
  const baseUrl = String(apiConfig?.baseUrl || '').trim();
  const model = String(apiConfig?.model || '').trim();
  const apiKey = String(apiConfig?.apiKey || '').trim();
  if (!baseUrl || !model || !apiKey) {
    throw new Error('未配置 API Key');
  }

  const today = new Date().toISOString().slice(0, 10);
  const prompt = [
    `今天是 ${today}。请从以下校园/班级通知文本中提取所有重要日程和需要携带的物品，严格只返回 JSON 对象（不要任何多余说明）：`,
    '{"events":[{"title":"标题","date":"YYYY-MM-DD","time":"HH:mm或空字符串","location":"地点或空字符串","category":"exam|lab|interview|travel|activity|other","requiredItems":["物品1","物品2"],"notes":"原文摘要"}],"extraItems":["其他需提醒物品"]}',
    '规则：如果是考试/测验默认补充身份证、学生证；若原文明确提到要带什么，必须放进 requiredItems。',
    '通知文本如下：',
    cleanText
  ].join('\n');

  const response = await fetch(baseUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      messages: [{ role: 'user', content: prompt }]
    })
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`AI 请求失败（HTTP ${response.status}）：${errText.slice(0, 100) || '请检查网络或 API Key'}`);
  }

  const result = await response.json();
  const content = result?.choices?.[0]?.message?.content;
  const replyText = Array.isArray(content)
    ? content.map((part) => part?.text || '').join('\n')
    : String(content || '');

  const parsed = extractJsonFromModelText(replyText);
  const rawEvents = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.events) ? parsed.events : []);
  const events = rawEvents
    .filter((item) => item && String(item.title || '').trim())
    .map((item, idx) => ({
      id: `evt_ai_${Date.now()}_${idx}`,
      title: String(item.title).trim(),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(item.date || '')) ? item.date : today,
      time: /^\d{2}:\d{2}$/.test(String(item.time || '')) ? item.time : '',
      location: String(item.location || '').trim(),
      category: ['exam', 'lab', 'interview', 'travel', 'activity', 'other'].includes(item.category) ? item.category : 'other',
      requiredItems: Array.isArray(item.requiredItems) ? item.requiredItems.map((s) => String(s).trim()).filter(Boolean) : [],
      notes: String(item.notes || cleanText.slice(0, 80)).trim(),
      done: false
    }));

  const extraItems = Array.isArray(parsed?.extraItems)
    ? parsed.extraItems.map((s) => String(s).trim()).filter(Boolean)
    : [];

  return { events, extraItems, rawText: replyText };
}
