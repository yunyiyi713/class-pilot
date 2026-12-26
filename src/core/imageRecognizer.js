/**
 * 双免费视觉识别核心模块（课表 & 花名册）
 * 1. 0 Key 免费 AI 识图（DeepSeek / 豆包 / Kimi / 通义千问一键复制指令 + 粘贴结果秒解）
 * 2. 免费视觉大模型 / 文本增强 API 直连（智谱 GLM-4V-Flash / 硅基流动 Qwen2.5-VL / 通义 VL / OpenRouter / DeepSeek / 自定义）
 */
import { normalizeCourse, parseTextSchedule } from './scheduleParser.js';
import { parseStudentRosterText } from './attendanceEngine.js';

export const VISION_STORAGE_KEY = 'class-pilot-vision-config';

export const VISION_PRESETS = {
  zhipu: {
    label: '智谱 GLM-4V-Flash（永久免费推荐）',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    model: 'glm-4v-flash',
    keyUrl: 'https://open.bigmodel.cn/usercenter/apikeys'
  },
  siliconflow: {
    label: '硅基流动 Qwen2.5-VL-7B（免费视觉额度）',
    baseUrl: 'https://api.siliconflow.cn/v1/chat/completions',
    model: 'Qwen/Qwen2.5-VL-7B-Instruct',
    keyUrl: 'https://cloud.siliconflow.cn/account/ak'
  },
  qwen: {
    label: '通义千问 VL（阿里云百炼免费额度）',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
    model: 'qwen-vl-plus',
    keyUrl: 'https://bailian.console.aliyun.com/'
  },
  openrouter: {
    label: 'OpenRouter 免费视觉模型（Gemma 3）',
    baseUrl: 'https://openrouter.ai/api/v1/chat/completions',
    model: 'google/gemma-3-27b-it:free',
    keyUrl: 'https://openrouter.ai/keys'
  },
  deepseek: {
    label: 'DeepSeek-V3（文本提日程超强，识图请用上方 0 Key 网页直达）',
    baseUrl: 'https://api.deepseek.com/chat/completions',
    model: 'deepseek-chat',
    keyUrl: 'https://platform.deepseek.com/api_keys'
  },
  openai: {
    label: 'OpenAI 兼容自定义接口',
    baseUrl: 'https://api.openai.com/v1/chat/completions',
    model: 'gpt-4o-mini',
    keyUrl: ''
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
      '重要说明：',
      '1. dayOfWeek 用 1~7 表示周一至周日。',
      '2. 务必准确保留单双周与分段周次，例如 "1-15(单)"、"2-16(双)"、"1-8,10-16"、"1-16"。',
      '3. 若图片标注了上下课时间请填入 startTime/endTime（HH:mm），未标注可留空字符串。',
      '4. 同一门课跨多个时间段请拆分为多条记录。'
    ].join('\n');
  }

  return [
    '请仔细识别这张图片中的学生点名名单/花名册，并严格只返回 JSON 数组（不要输出任何解释文字）。',
    '每位学生字段格式：{"no":"学号（无则留空字符串）","name":"姓名"}',
    '忽略表头、标题、班级统计信息，仅保留真实学生条目。'
  ].join('\n');
}

/**
 * 导出可复制给 DeepSeek / 豆包 / Kimi / 通义千问等免费 AI 的识图指令
 */
export function buildCopyablePrompt(mode) {
  return buildVisionPrompt(mode);
}

/**
 * 解析用户从 DeepSeek / 豆包 / Kimi / 通义千问粘贴回来的识别结果（优先 JSON，失败回退文本规则）
 */
export function parsePastedAiOutput(rawText, mode = 'schedule') {
  const cleanText = String(rawText || '').trim();
  if (!cleanText) {
    return { items: [], source: 'empty' };
  }

  try {
    const parsedJson = extractJsonFromModelText(cleanText);
    const items = mode === 'schedule'
      ? normalizeVisionScheduleResult(parsedJson)
      : normalizeVisionRosterResult(parsedJson);
    if (items.length > 0) {
      return { items, source: 'json' };
    }
  } catch {
    // 非 JSON 文本时自动回退到规则解析
  }

  const fallbackItems = mode === 'schedule'
    ? parseTextSchedule(cleanText)
    : parseStudentRosterText(cleanText);
  return { items: fallbackItems, source: 'text' };
}

/**
 * 测试视觉 API 连通性与 Key 有效性，返回中文诊断结果
 */
export async function testVisionApiConnection(apiConfig) {
  const baseUrl = String(apiConfig?.baseUrl || '').trim();
  const model = String(apiConfig?.model || '').trim();
  const apiKey = String(apiConfig?.apiKey || '').trim();

  if (!baseUrl || !model || !apiKey) {
    return { ok: false, message: '请先填写 Base URL、Model 与 API Key' };
  }

  try {
    const response = await fetch(baseUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        max_tokens: 16,
        messages: [{ role: 'user', content: '回复OK' }]
      })
    });

    if (response.ok) {
      return { ok: true, message: `连接成功！模型 ${model} 可正常调用` };
    }
    if (response.status === 401 || response.status === 403) {
      return { ok: false, message: `鉴权失败（HTTP ${response.status}）：请检查 API Key 是否正确或已过期` };
    }
    if (response.status === 404) {
      return { ok: false, message: `接口或模型不存在（HTTP 404）：请检查 Base URL 与 Model 名称` };
    }
    const errText = await response.text().catch(() => '');
    return { ok: false, message: `请求失败（HTTP ${response.status}）：${errText.slice(0, 100) || '请稍后重试'}` };
  } catch (err) {
    return { ok: false, message: `网络或跨域受阻：${err.message || '无法连接到该接口地址'}` };
  }
}

/**
 * 使用 OpenAI 兼容视觉大模型 API 识别图片
 */
export async function recognizeImageWithVisionApi({ dataUrl, mode, apiConfig }) {
  const baseUrl = String(apiConfig?.baseUrl || '').trim();
  const model = String(apiConfig?.model || '').trim();
  const apiKey = String(apiConfig?.apiKey || '').trim();

  if (apiConfig?.preset === 'deepseek' || /deepseek-(?:chat|reasoner)/i.test(model)) {
    throw new Error('DeepSeek API 为纯文本模型，请切换到上方「0 Key 免费 AI 识图」点 DeepSeek ↗ 网页传图，或切换智谱 GLM-4V-Flash 免费视觉接口');
  }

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
