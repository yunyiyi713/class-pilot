/**
 * 重要日程解析、.ics 导入导出、随身物品规则匹配与主动提醒引擎
 */
import { addDays, formatDateKey } from './studyEngine.js';

export const REMIND_BEFORE_OPTIONS = [15, 30, 60, 120];
export const DEFAULT_REMIND_BEFORE_MIN = 30;

export const EVENT_CATEGORY_PRESETS = {
  exam: {
    label: '考试/测验',
    icon: '📝',
    defaultItems: ['身份证', '学生证', '黑色签字笔', '2B铅笔与橡皮']
  },
  lab: {
    label: '实验/上机',
    icon: '💻',
    defaultItems: ['学生证', '实验报告', 'U盘/充电线']
  },
  interview: {
    label: '面试/宣讲',
    icon: '🎯',
    defaultItems: ['身份证', '学生证', '纸质简历', '笔记本']
  },
  travel: {
    label: '外出/比赛',
    icon: '🚄',
    defaultItems: ['身份证', '学生证', '充电宝', '耳机']
  },
  activity: {
    label: '会议/活动',
    icon: '📢',
    defaultItems: ['学生证', '水杯']
  },
  other: {
    label: '其他日程',
    icon: '📌',
    defaultItems: ['校园卡']
  }
};

export const PACKING_TRIGGER_LABELS = {
  always: '每日必带',
  rain: '雨天提醒',
  cold: '降温添衣',
  exam: '考试日程',
  lab: '实验日程',
  interview: '面试日程',
  travel: '外出日程',
  activity: '活动日程',
  manual: '自定义导入'
};

export const PACKING_TEMPLATE_SETS = [
  {
    id: 'tpl_exam',
    name: '考试必带套装',
    description: '遇考试/测验日程时自动提醒',
    items: [
      { name: '身份证', trigger: 'exam' },
      { name: '学生证', trigger: 'exam' },
      { name: '黑色签字笔', trigger: 'exam' },
      { name: '2B铅笔与橡皮', trigger: 'exam' },
      { name: '准考证', trigger: 'exam' }
    ]
  },
  {
    id: 'tpl_lab',
    name: '实验上机套装',
    description: '遇实验/答辩日程时自动提醒',
    items: [
      { name: '学生证', trigger: 'lab' },
      { name: '实验报告', trigger: 'lab' },
      { name: 'U盘/充电线', trigger: 'lab' },
      { name: '笔记本电脑', trigger: 'lab' }
    ]
  },
  {
    id: 'tpl_weather',
    name: '雨天/降温出行套装',
    description: '联动天气：降雨或大温差自动提示',
    items: [
      { name: '折叠伞', trigger: 'rain' },
      { name: '防水鞋套/纸巾', trigger: 'rain' },
      { name: '薄外套', trigger: 'cold' },
      { name: '保温杯', trigger: 'cold' }
    ]
  },
  {
    id: 'tpl_travel',
    name: '外出比赛套装',
    description: '遇高铁/比赛/外出日程时自动提醒',
    items: [
      { name: '身份证', trigger: 'travel' },
      { name: '学生证', trigger: 'travel' },
      { name: '充电宝', trigger: 'travel' },
      { name: '耳机', trigger: 'travel' },
      { name: '纸巾与湿巾', trigger: 'travel' }
    ]
  }
];

function pad2(num) {
  return String(num).padStart(2, '0');
}

function uniqueStrings(list) {
  const seen = new Set();
  const result = [];
  for (const raw of list || []) {
    const clean = String(raw || '').trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    result.push(clean);
  }
  return result;
}

function getDateDiffDays(targetDateKey, baseDate = new Date()) {
  const todayKey = formatDateKey(baseDate);
  const [ty, tm, td] = todayKey.split('-').map(Number);
  const [ey, em, ed] = String(targetDateKey || '').split('-').map(Number);
  if (!ey || !em || !ed) return 999;
  const startUtc = Date.UTC(ty, tm - 1, td);
  const endUtc = Date.UTC(ey, em - 1, ed);
  return Math.round((endUtc - startUtc) / 86400000);
}

/**
 * 按文本关键词推断日程分类
 */
export function inferEventCategory(text) {
  const content = String(text || '').trim();
  if (/考试|测验|考高数|考线代|考英语|考大物|考C语言|四六级|六级|四级|期中|期末|补考|重修|考场/.test(content)) return 'exam';
  if (/实验|上机|答辩|机房|实训/.test(content)) return 'lab';
  if (/面试|一面|二面|三面|终面|笔试|宣讲|双选会|实习/.test(content)) return 'interview';
  if (/高铁|火车|动车|出差|比赛|竞赛|外地|返校|离校|车站|航班/.test(content)) return 'travel';
  if (/班会|讲座|活动|例会|团日|会议|聚会|晚会/.test(content)) return 'activity';
  return 'other';
}

const CN_DIGIT_MAP = {
  零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9
};

function parseChineseNumber(raw) {
  const str = String(raw || '').trim();
  if (!str) return NaN;
  if (/^\d+$/.test(str)) return Number(str);
  if (str === '十') return 10;
  if (str.startsWith('十') && str.length === 2) {
    return 10 + (CN_DIGIT_MAP[str[1]] ?? NaN);
  }
  if (str.endsWith('十') && str.length === 2) {
    return (CN_DIGIT_MAP[str[0]] ?? NaN) * 10;
  }
  if (str.includes('十') && str.length === 3) {
    const [tens, ones] = str.split('十');
    return (CN_DIGIT_MAP[tens] ?? NaN) * 10 + (CN_DIGIT_MAP[ones] ?? NaN);
  }
  if (str.length === 1 && Object.prototype.hasOwnProperty.call(CN_DIGIT_MAP, str)) {
    return CN_DIGIT_MAP[str];
  }
  return NaN;
}

const CAMPUS_ITEMS_DICT = [
  '身份证', '学生证', '准考证', '校园卡', '一卡通', '计算器',
  '2B铅笔与橡皮', '2B铅笔', '签字笔', '橡皮', '实验报告',
  'U盘/充电线', 'U盘', '充电宝', '充电器', '折叠伞', '雨伞',
  '纸质简历', '简历', '笔记本电脑', '笔记本', '水杯', '保温杯', '耳机'
];

function extractDateFromLine(line, baseDate) {
  const todayKey = formatDateKey(baseDate);

  // YYYY-MM-DD 或 YYYY/MM/DD 或 YYYY年M月D日
  const fullMatch = line.match(/(20\d{2})\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?/);
  if (fullMatch) {
    return `${fullMatch[1]}-${pad2(fullMatch[2])}-${pad2(fullMatch[3])}`;
  }

  // M月D日
  const cnMatch = line.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/);
  if (cnMatch) {
    const year = baseDate.getFullYear();
    const month = Number(cnMatch[1]);
    const day = Number(cnMatch[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }

  // 相对日期词（含明早/明晚/今早/今晚）
  if (/大后天/.test(line)) return addDays(todayKey, 3);
  if (/后天/.test(line)) return addDays(todayKey, 2);
  if (/明天|明日|明早|明晚|明晨/.test(line)) return addDays(todayKey, 1);
  if (/今天|今日|今早|今晚|今晨/.test(line)) return todayKey;

  // 本周X / 下周X / 周X
  const weekMatch = line.match(/(下周|本周|这周|周|星期)([一二三四五六日天])/);
  if (weekMatch) {
    const prefix = weekMatch[1];
    const dayMap = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 };
    const targetDay = dayMap[weekMatch[2]];
    const currentDay = baseDate.getDay() === 0 ? 7 : baseDate.getDay();
    let offset = targetDay - currentDay;
    if (prefix === '下周') {
      offset += 7;
    } else if (offset < 0 && prefix !== '本周' && prefix !== '这周') {
      offset += 7;
    }
    return addDays(todayKey, offset);
  }

  // M/D
  const slashMatch = line.match(/(?<!\d)(\d{1,2})\/(\d{1,2})(?!\d)/);
  if (slashMatch) {
    const year = baseDate.getFullYear();
    const month = Number(slashMatch[1]);
    const day = Number(slashMatch[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }

  return '';
}

function extractTimeFromLine(line) {
  // 24 小时制 HH:mm
  const hmMatch = line.match(/(?<!\d)([01]?\d|2[0-3])\s*[:：]\s*([0-5]\d)(?!\d)/);
  if (hmMatch) {
    let hour = Number(hmMatch[1]);
    const minute = Number(hmMatch[2]);
    if (/下午|晚上|傍晚|明晚|今晚/.test(line) && hour < 12) hour += 12;
    return `${pad2(hour)}:${pad2(minute)}`;
  }

  // 中文时间：支持阿拉伯数字与中文数字（如“下午两点半”、“明早八点”、“晚上七点一刻”、“上午十点二十”）
  const cnTime = line.match(/(早上|明早|今早|上午|中午|下午|晚上|明晚|今晚|傍晚)?\s*([0-9一二两三四五六七八九十]{1,3})\s*点\s*(半|三刻|一刻|[0-9一二两三四五六七八九十]{1,3}\s*分?)?/);
  if (cnTime) {
    const period = cnTime[1] || '';
    let hour = parseChineseNumber(cnTime[2]);
    if (!Number.isFinite(hour)) return '';
    if ((period === '下午' || period === '晚上' || period === '明晚' || period === '今晚' || period === '傍晚') && hour < 12) {
      hour += 12;
    } else if (period === '中午' && hour < 11) {
      hour += 12;
    }
    let minute = 0;
    const minToken = (cnTime[3] || '').replace(/分$/, '').trim();
    if (minToken === '半') minute = 30;
    else if (minToken === '一刻') minute = 15;
    else if (minToken === '三刻') minute = 45;
    else if (minToken) {
      const parsedMin = parseChineseNumber(minToken);
      if (Number.isFinite(parsedMin)) minute = parsedMin;
    }
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      return `${pad2(hour)}:${pad2(minute)}`;
    }
  }

  return '';
}

function extractLocationFromLine(line) {
  const labeled = line.match(/(?:地点|教室|考场|地址)\s*[：:]\s*([^\s，,。；;]+)/);
  if (labeled) return labeled[1].trim();

  // 常见高校楼栋简称（如 教二301、一教204、科教楼A302、博学楼B105、机房302）
  const campusBuilding = line.match(/((?:科教|博学|实验|逸夫|综合|行政|理学|工学|教学)?[一二三四五六七八九十]?[教][一二三四五六七八九十]?[A-Za-z]?\s*\d{3,4}|(?:科教楼|博学楼|实验楼|逸夫楼|教学楼|创新中心|计算中心|实验中心|报告厅|机房)\s*[A-Za-z]?\d{2,4}|图书馆|体育馆)/);
  if (campusBuilding) return campusBuilding[1].replace(/\s+/g, '').trim();

  const atBuilding = line.match(/(?:在|于)\s*([A-Za-z0-9\u4e00-\u9fa5]{2,16}(?:楼|室|馆|厅|中心|基地)[A-Za-z0-9\-]*)/);
  if (atBuilding) return atBuilding[1].trim();

  return '';
}

function extractExplicitItemsFromLine(line) {
  const items = [];
  const patterns = [
    /(?:必带物品|携带|请带|记得带|需带|必带|带好|带上|带齐|带)\s*[：:]?\s*([^。；;\n]+)/g
  ];
  for (const regex of patterns) {
    let match;
    while ((match = regex.exec(line)) !== null) {
      const rawChunk = match[1]
        .replace(/^物品\s*[：:]?\s*/, '')
        .replace(/等(物品|证件|材料)?/g, '')
        .replace(/(参加|准时|入场|即可|哦|啊|！|!)/g, '')
        .trim();

      // 先从原始片段按校园常用物品词典拆分（解决“带学生证计算器”无标点黏连）
      const dictHits = [];
      let residual = rawChunk;
      for (const word of CAMPUS_ITEMS_DICT) {
        if (residual.includes(word)) {
          dictHits.push(word);
          residual = residual.split(word).join(' ');
        }
      }
      items.push(...dictHits);

      const parts = residual
        .split(/[、,，/和与及\s]+/)
        .map((s) => s.trim().replace(/^[（(\[【]+|[）)\]】]+$/g, '').trim())
        .filter(Boolean);
      for (const part of parts) {
        if (part.length >= 2 && part.length <= 16) {
          items.push(part);
        }
      }
    }
  }
  return uniqueStrings(items);
}

/**
 * 从群通知/自由文本中解析重要日程与必带物品
 */
export function parseEventsFromText(text, baseDate = new Date()) {
  const raw = String(text || '').trim();
  if (!raw) return [];

  const blocks = raw
    .split(/\n+/)
    .map((line) => line.replace(/^\s*[-*•]\s*/, '').replace(/^\s*\d+[.)、]\s+/, '').trim())
    .filter((line) => line.length >= 2);

  const todayKey = formatDateKey(baseDate);
  const events = [];

  blocks.forEach((line, idx) => {
    const date = extractDateFromLine(line, baseDate) || todayKey;
    const time = extractTimeFromLine(line);
    const location = extractLocationFromLine(line);
    const category = inferEventCategory(line);
    const explicitItems = extractExplicitItemsFromLine(line);
    const defaultItems = EVENT_CATEGORY_PRESETS[category]?.defaultItems || [];
    const requiredItems = uniqueStrings([...explicitItems, ...defaultItems]);

    let title = line
      .replace(/^(?:通知|提醒|重要)[：:\s]*/, '')
      .replace(/(?:携带|请带|记得带|需带|必带|带好|带上|带齐)[：:]?[^。；;\n]*/g, '')
      .replace(/(?:地点|教室|考场|地址)[：:]\s*[^\s，,。；;]+/g, '')
      .replace(/(20\d{2})\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*日?/g, '')
      .replace(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/g, '')
      .replace(/(?:上午|中午|下午|晚上|傍晚|早上)?\s*([01]?\d|2[0-3])\s*[:：]\s*([0-5]\d)/g, '')
      .replace(/[，,。；;\s]+/g, ' ')
      .trim();

    if (!title || title.length < 2) {
      title = line.slice(0, 28).trim();
    }
    if (title.length > 40) {
      title = title.slice(0, 40).trim();
    }

    events.push({
      id: `evt_txt_${Date.now()}_${idx}`,
      title,
      date,
      time,
      location,
      category,
      requiredItems,
      remindBeforeMin: DEFAULT_REMIND_BEFORE_MIN,
      notes: line,
      done: false
    });
  });

  return events;
}

function unescapeIcsValue(value) {
  return String(value || '')
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function escapeIcsValue(value) {
  return String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function parseIcsDateTime(rawValue) {
  const clean = String(rawValue || '').trim();
  const match = clean.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/);
  if (!match) return { date: '', time: '' };
  const date = `${match[1]}-${match[2]}-${match[3]}`;
  const time = match[4] && match[5] ? `${match[4]}:${match[5]}` : '';
  return { date, time };
}

/**
 * 解析标准 RFC 5545 .ics 日历文件文本
 */
export function parseIcsText(icsText) {
  const unfolded = String(icsText || '').replace(/\r?\n[ \t]/g, '');
  const lines = unfolded.split(/\r?\n/);
  const events = [];
  let current = null;
  let inAlarm = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const upper = line.toUpperCase();
    if (upper === 'BEGIN:VEVENT') {
      current = {};
      inAlarm = false;
      continue;
    }
    if (upper === 'END:VEVENT') {
      inAlarm = false;
      if (current && current.title && current.date) {
        const combinedText = `${current.title} ${current.notes || ''}`;
        const category = inferEventCategory(combinedText);
        const explicitItems = extractExplicitItemsFromLine(combinedText);
        const defaultItems = EVENT_CATEGORY_PRESETS[category]?.defaultItems || [];
        events.push({
          id: `evt_ics_${Date.now()}_${events.length}`,
          title: current.title,
          date: current.date,
          time: current.time || '',
          location: current.location || '',
          category,
          requiredItems: uniqueStrings([...explicitItems, ...defaultItems]),
          remindBeforeMin: DEFAULT_REMIND_BEFORE_MIN,
          notes: current.notes || '',
          done: false
        });
      }
      current = null;
      continue;
    }
    if (!current) continue;
    if (upper === 'BEGIN:VALARM') {
      inAlarm = true;
      continue;
    }
    if (upper === 'END:VALARM') {
      inAlarm = false;
      continue;
    }
    if (inAlarm) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;
    const keyPart = line.slice(0, colonIdx).toUpperCase().split(';')[0];
    const valuePart = unescapeIcsValue(line.slice(colonIdx + 1));

    if (keyPart === 'SUMMARY') {
      current.title = valuePart;
    } else if (keyPart === 'DTSTART') {
      const parsedDt = parseIcsDateTime(valuePart);
      current.date = parsedDt.date;
      current.time = parsedDt.time;
    } else if (keyPart === 'LOCATION') {
      current.location = valuePart;
    } else if (keyPart === 'DESCRIPTION') {
      current.notes = valuePart;
    }
  }

  return events;
}

/**
 * 计算日程出发前提醒元数据（使用本地日期构造，避免 UTC 偏移）
 */
export function computeEventDepartureMeta(evt, nowDate = new Date()) {
  const rawDate = String(evt?.date || '').trim();
  const dateParts = rawDate.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const remindBeforeMin = REMIND_BEFORE_OPTIONS.includes(Number(evt?.remindBeforeMin))
    ? Number(evt.remindBeforeMin)
    : DEFAULT_REMIND_BEFORE_MIN;

  if (!dateParts) {
    return {
      remindBeforeMin,
      eventTimeMs: NaN,
      triggerTimeMs: NaN,
      minutesUntilEvent: NaN,
      minutesUntilTrigger: NaN,
      isAllDay: true,
      countdownLabel: '待定时间',
      isDueForDeparturePush: false
    };
  }

  const year = Number(dateParts[1]);
  const month = Number(dateParts[2]) - 1;
  const day = Number(dateParts[3]);
  const rawTime = String(evt?.time || '').trim();
  const timeMatch = rawTime.match(/^(\d{1,2}):(\d{2})$/);
  const isAllDay = !timeMatch;

  const eventDate = isAllDay
    ? new Date(year, month, day, 8, 0, 0, 0)
    : new Date(year, month, day, Number(timeMatch[1]), Number(timeMatch[2]), 0, 0);

  const eventTimeMs = eventDate.getTime();
  // 全天无具体时间的日程当天 08:00 推送；定时日程按提前 N 分钟推送
  const triggerTimeMs = isAllDay ? eventTimeMs : eventTimeMs - remindBeforeMin * 60000;
  const nowMs = nowDate.getTime();
  const minutesUntilEvent = Math.round((eventTimeMs - nowMs) / 60000);
  const minutesUntilTrigger = Math.round((triggerTimeMs - nowMs) / 60000);
  const daysLeft = getDateDiffDays(rawDate, nowDate);

  let countdownLabel = '';
  if (isAllDay) {
    if (daysLeft === 0) {
      countdownLabel = minutesUntilEvent > 0
        ? `今天 08:00 提醒`
        : minutesUntilEvent >= -60
          ? '今日全天提醒'
          : '今日事项';
    } else if (daysLeft === 1) {
      countdownLabel = '明天 08:00 提醒';
    } else if (daysLeft > 1) {
      countdownLabel = `${daysLeft}天后全天`;
    } else {
      countdownLabel = `已过${Math.abs(daysLeft)}天`;
    }
  } else if (minutesUntilEvent < 0) {
    countdownLabel = minutesUntilEvent >= -15 ? '已开始' : '已过时';
  } else if (minutesUntilTrigger > 0 && minutesUntilTrigger <= 180) {
    const hrs = Math.floor(minutesUntilTrigger / 60);
    const mins = minutesUntilTrigger % 60;
    countdownLabel = hrs > 0
      ? (mins > 0 ? `${hrs} 小时 ${mins} 分后出发` : `${hrs} 小时后出发`)
      : `${minutesUntilTrigger} 分钟后出发`;
  } else if (minutesUntilTrigger <= 0 && minutesUntilEvent >= 0) {
    countdownLabel = minutesUntilEvent === 0 ? '马上开始' : `出发提醒 · 剩 ${minutesUntilEvent} 分钟`;
  } else if (daysLeft === 0) {
    countdownLabel = `今天 ${pad2(Number(timeMatch[1]))}:${pad2(Number(timeMatch[2]))}`;
  } else if (daysLeft === 1) {
    countdownLabel = `明天 ${pad2(Number(timeMatch[1]))}:${pad2(Number(timeMatch[2]))}`;
  } else if (daysLeft > 1) {
    countdownLabel = `${daysLeft}天后 ${pad2(Number(timeMatch[1]))}:${pad2(Number(timeMatch[2]))}`;
  } else {
    countdownLabel = `已过${Math.abs(daysLeft)}天`;
  }

  const isDueForDeparturePush = !evt?.done
    && nowMs >= triggerTimeMs
    && nowMs <= eventTimeMs + 15 * 60000;

  return {
    remindBeforeMin,
    eventTimeMs,
    triggerTimeMs,
    minutesUntilEvent,
    minutesUntilTrigger,
    isAllDay,
    countdownLabel,
    isDueForDeparturePush
  };
}

/**
 * 筛选此刻已到出发推送窗口且尚未推送过的重要日程
 */
export function getDueDepartureReminders(events = [], pushedMap = {}, nowDate = new Date()) {
  const pushed = pushedMap || {};
  const list = [];

  (events || []).forEach((evt) => {
    if (!evt || evt.done || !evt.id || !evt.date) return;
    const meta = computeEventDepartureMeta(evt, nowDate);
    if (!meta.isDueForDeparturePush) return;
    const dedupeKey = `${evt.id}@${evt.date}_${evt.time || 'allday'}_${meta.remindBeforeMin}`;
    if (pushed[dedupeKey]) return;
    list.push({
      event: evt,
      meta,
      dedupeKey
    });
  });

  list.sort((a, b) => a.meta.eventTimeMs - b.meta.eventTimeMs);
  return list;
}

/**
 * 将重要日程导出为标准 .ics 日历文本（含精准提前出发提醒 VALARM）
 */
export function exportEventsToIcs(events) {
  const nowStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ClassPilot//Important Events//CN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH'
  ];

  (events || []).forEach((evt, idx) => {
    if (!evt?.date || !evt?.title) return;
    const compactDate = evt.date.replace(/-/g, '');
    const hasTime = /^\d{2}:\d{2}$/.test(evt.time || '');
    const remindMin = REMIND_BEFORE_OPTIONS.includes(Number(evt.remindBeforeMin))
      ? Number(evt.remindBeforeMin)
      : DEFAULT_REMIND_BEFORE_MIN;
    const itemsText = Array.isArray(evt.requiredItems) && evt.requiredItems.length > 0
      ? `必带物品：${evt.requiredItems.join('、')}`
      : '';
    const descParts = [itemsText, evt.notes || ''].filter(Boolean);

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${evt.id || `classpilot-${idx}`}@classpilot.local`);
    lines.push(`DTSTAMP:${nowStamp}`);
    if (hasTime) {
      const [hh, mm] = evt.time.split(':');
      lines.push(`DTSTART:${compactDate}T${hh}${mm}00`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${compactDate}`);
    }
    lines.push(`SUMMARY:${escapeIcsValue(evt.title)}`);
    if (evt.location) lines.push(`LOCATION:${escapeIcsValue(evt.location)}`);
    if (descParts.length > 0) lines.push(`DESCRIPTION:${escapeIcsValue(descParts.join('\n'))}`);
    lines.push('BEGIN:VALARM');
    lines.push('ACTION:DISPLAY');
    lines.push(`DESCRIPTION:${escapeIcsValue(`出发提醒：${evt.title}${itemsText ? `（${itemsText}）` : ''}`)}`);
    lines.push(hasTime ? `TRIGGER:-PT${remindMin}M` : 'TRIGGER;RELATED=START:PT8H');
    lines.push('END:VALARM');
    lines.push('END:VEVENT');
  });

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

/**
 * 导出单条重要日程为 .ics 日历文件文本
 */
export function exportSingleEventToIcs(evt) {
  return exportEventsToIcs(evt ? [evt] : []);
}

function mapTriggerPrefix(prefixText) {
  const key = String(prefixText || '').trim();
  if (/^(每天|每日|常带|always)$/i.test(key)) return 'always';
  if (/^(雨天|下雨|rain)$/i.test(key)) return 'rain';
  if (/^(降温|冷|添衣|cold)$/i.test(key)) return 'cold';
  if (/^(考试|测验|exam)$/i.test(key)) return 'exam';
  if (/^(实验|上机|答辩|lab)$/i.test(key)) return 'lab';
  if (/^(面试|宣讲|interview)$/i.test(key)) return 'interview';
  if (/^(外出|比赛|高铁|travel)$/i.test(key)) return 'travel';
  if (/^(活动|会议|班会|activity)$/i.test(key)) return 'activity';
  return 'manual';
}

/**
 * 解析用户粘贴的随身物品清单文本
 * 支持语法：
 *   考试: 准考证、计算器
 *   雨天：折叠伞
 *   校园卡，钥匙
 */
export function parsePackingListText(text) {
  const raw = String(text || '').trim();
  if (!raw) return [];

  const result = [];
  const seen = new Set();
  const lines = raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

  lines.forEach((line) => {
    let trigger = 'manual';
    let itemsPart = line.replace(/^[-*•\d.)、]+\s*/, '').trim();

    const colonMatch = itemsPart.match(/^([^：:]{1,8})\s*[：:]\s*(.+)$/);
    if (colonMatch) {
      trigger = mapTriggerPrefix(colonMatch[1]);
      itemsPart = colonMatch[2];
    }

    const parts = itemsPart.split(/[、,，;；/]+/).map((s) => s.trim()).filter(Boolean);
    parts.forEach((name) => {
      if (name.length > 24) return;
      const dedupeKey = `${trigger}|${name}`;
      if (seen.has(dedupeKey)) return;
      seen.add(dedupeKey);
      result.push({
        id: `pack_${Date.now()}_${result.length}`,
        name,
        trigger
      });
    });
  });

  return result;
}

/**
 * 聚合天气、今明两天重要日程、今日课程与用户导入规则，生成主动提醒与出门物品清单
 */
export function buildProactiveReminders({
  events = [],
  todayCourses = [],
  weatherAdvice = null,
  packingItems = [],
  nowDate = new Date()
} = {}) {
  const urgentEvents = [];
  const itemMap = new Map();

  function addItem(name, reason, tone = 'info') {
    const cleanName = String(name || '').trim();
    if (!cleanName) return;
    if (!itemMap.has(cleanName)) {
      itemMap.set(cleanName, { name: cleanName, reasons: [], tone });
    }
    const entry = itemMap.get(cleanName);
    if (reason && !entry.reasons.includes(reason)) {
      entry.reasons.push(reason);
    }
    if (tone === 'urgent' || (tone === 'weather' && entry.tone !== 'urgent')) {
      entry.tone = tone;
    }
  }

  // 1. 筛选未来 7 天内（含逾期 1 天内）的未完成重要日程
  (events || []).forEach((evt) => {
    if (!evt || evt.done) return;
    const daysLeft = getDateDiffDays(evt.date, nowDate);
    if (daysLeft < -1 || daysLeft > 7) return;

    let urgency = 'soon';
    let urgencyLabel = `${daysLeft}天后`;
    if (daysLeft < 0) {
      urgency = 'overdue';
      urgencyLabel = `已过${Math.abs(daysLeft)}天`;
    } else if (daysLeft === 0) {
      urgency = 'today';
      urgencyLabel = '今天';
    } else if (daysLeft === 1) {
      urgency = 'tomorrow';
      urgencyLabel = '明天';
    }

    urgentEvents.push({
      ...evt,
      daysLeft,
      urgency,
      urgencyLabel
    });

    // 今明两天的日程主动触发必带物品提醒
    if (daysLeft === 0 || daysLeft === 1) {
      const catLabel = EVENT_CATEGORY_PRESETS[evt.category]?.label || '日程';
      const reason = `${urgencyLabel}${catLabel}「${evt.title}」`;
      (evt.requiredItems || []).forEach((itemName) => addItem(itemName, reason, 'urgent'));

      // 匹配用户自定义导入的对应分类物品规则
      (packingItems || []).forEach((rule) => {
        if (rule?.trigger === evt.category) {
          addItem(rule.name, reason, 'urgent');
        }
      });
    }
  });

  urgentEvents.sort((a, b) => a.daysLeft - b.daysLeft || String(a.time || '').localeCompare(String(b.time || '')));

  // 2. 天气主动提醒
  if (weatherAdvice?.needsUmbrella) {
    const rainReason = weatherAdvice.isManual
      ? '手动雨天提醒'
      : `降水概率 ${weatherAdvice.rainProb}%（雨天提醒）`;
    const userRainItems = (packingItems || []).filter((rule) => rule?.trigger === 'rain');
    if (userRainItems.length > 0) {
      userRainItems.forEach((rule) => addItem(rule.name, rainReason, 'weather'));
    } else {
      addItem('折叠伞', rainReason, 'weather');
    }
  }

  if (weatherAdvice?.needsWarmClothes) {
    const coldReason = weatherAdvice.isManual
      ? '手动降温提醒'
      : `低温 ${weatherAdvice.tempMin}℃ / 温差 ${Math.max(0, weatherAdvice.tempMax - weatherAdvice.tempMin)}℃（添衣提醒）`;
    const userColdItems = (packingItems || []).filter((rule) => rule?.trigger === 'cold');
    if (userColdItems.length > 0) {
      userColdItems.forEach((rule) => addItem(rule.name, coldReason, 'weather'));
    } else {
      addItem('薄外套', coldReason, 'weather');
    }
  }

  // 3. 今日特殊课程提醒
  (todayCourses || []).forEach((course) => {
    const name = String(course?.name || '');
    if (/实验|上机/.test(name)) {
      addItem('实验报告', `今日课程「${name}」`, 'info');
      addItem('U盘/充电线', `今日课程「${name}」`, 'info');
    } else if (/体育/.test(name)) {
      addItem('运动鞋', `今日课程「${name}」`, 'info');
      addItem('水杯', `今日课程「${name}」`, 'info');
    }
  });

  // 4. 用户导入的每日必带 & 手动自定义物品
  (packingItems || []).forEach((rule) => {
    if (!rule?.name) return;
    if (rule.trigger === 'always') {
      addItem(rule.name, '每日必带', 'always');
    } else if (rule.trigger === 'manual') {
      addItem(rule.name, '自定义导入', 'manual');
    }
  });

  return {
    urgentEvents,
    packingChecklist: Array.from(itemMap.values())
  };
}
