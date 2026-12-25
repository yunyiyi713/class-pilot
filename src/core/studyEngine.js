/**
 * 艾宾浩斯复习调度与 DDL 作业管理核心模块（纯函数、零依赖）
 */

// 艾宾浩斯复习间隔（单位：天）
export const EBBINGHAUS_INTERVALS = [1, 2, 4, 7, 15];

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * 将 Date 对象或日期字符串规整为本地 YYYY-MM-DD
 */
export function formatDateKey(dateInput = new Date()) {
  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
    return dateInput;
  }
  const dateObj = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * 在 YYYY-MM-DD 日期上增减天数
 */
export function addDays(dateInput, days) {
  const baseKey = formatDateKey(dateInput);
  const [y, m, d] = baseKey.split('-').map(Number);
  const utcMs = Date.UTC(y, m - 1, d) + days * MS_PER_DAY;
  const nextDate = new Date(utcMs);
  const year = nextDate.getUTCFullYear();
  const month = String(nextDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(nextDate.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * 计算两个 YYYY-MM-DD 之间的日差（toDate - fromDate）
 */
export function diffDays(fromDate, toDate) {
  const [fy, fm, fd] = formatDateKey(fromDate).split('-').map(Number);
  const [ty, tm, td] = formatDateKey(toDate).split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / MS_PER_DAY);
}

/**
 * 创建初始 stage=0 的艾宾浩斯复习条目（支持可选 answer 答案解析用于闪卡自测）
 */
export function createReviewItem({ courseId = '', courseName = '', topic = '', answer = '', source = '手动添加', nowDate = new Date() }) {
  const cleanTopic = String(topic || '').trim();
  if (!cleanTopic) {
    throw new Error('复习主题不能为空');
  }
  const todayKey = formatDateKey(nowDate);
  return {
    id: `rev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    courseId: String(courseId || ''),
    courseName: String(courseName || '通用课程'),
    topic: cleanTopic,
    answer: String(answer || '').trim(),
    source: String(source || '手动添加'),
    stage: 0,
    mastered: false,
    createdAt: todayKey,
    nextReviewDate: addDays(todayKey, EBBINGHAUS_INTERVALS[0]),
    lastReviewedAt: null
  };
}

/**
 * 推进或重置复习条目状态
 * remembered=true：进入下一间隔；超过最大阶段后标记 mastered=true
 * remembered=false：重置为 stage=0，次日重学
 */
export function advanceReviewItem(item, remembered, nowDate = new Date()) {
  const todayKey = formatDateKey(nowDate);
  if (!remembered) {
    return {
      ...item,
      stage: 0,
      mastered: false,
      lastReviewedAt: todayKey,
      nextReviewDate: addDays(todayKey, EBBINGHAUS_INTERVALS[0])
    };
  }

  const nextStage = (Number(item.stage) || 0) + 1;
  if (nextStage >= EBBINGHAUS_INTERVALS.length) {
    return {
      ...item,
      stage: EBBINGHAUS_INTERVALS.length,
      mastered: true,
      lastReviewedAt: todayKey,
      nextReviewDate: null
    };
  }

  return {
    ...item,
    stage: nextStage,
    mastered: false,
    lastReviewedAt: todayKey,
    nextReviewDate: addDays(todayKey, EBBINGHAUS_INTERVALS[nextStage])
  };
}

/**
 * 获取今日到期及已过期的未掌握复习项（最紧急排在前面）
 */
export function getDueReviewItems(items, nowDate = new Date()) {
  const todayKey = formatDateKey(nowDate);
  return (Array.isArray(items) ? items : [])
    .filter((item) => !item.mastered && item.nextReviewDate && item.nextReviewDate <= todayKey)
    .slice()
    .sort((a, b) => a.nextReviewDate.localeCompare(b.nextReviewDate));
}

/**
 * 对 DDL 作业进行排序并标注剩余天数和紧急度
 */
export function sortDeadlines(deadlines, nowDate = new Date()) {
  const todayKey = formatDateKey(nowDate);
  return (Array.isArray(deadlines) ? deadlines : [])
    .map((item) => {
      const daysLeft = item.dueDate ? diffDays(todayKey, item.dueDate) : 999;
      let urgency = 'normal';
      if (item.completed) urgency = 'done';
      else if (daysLeft < 0) urgency = 'overdue';
      else if (daysLeft <= 2) urgency = 'urgent';

      return { ...item, daysLeft, urgency };
    })
    .sort((a, b) => {
      if (Boolean(a.completed) !== Boolean(b.completed)) {
        return a.completed ? 1 : -1;
      }
      return String(a.dueDate || '9999-12-31').localeCompare(String(b.dueDate || '9999-12-31'));
    });
}

/**
 * 一键生成班级群 DDL 作业提醒文案
 */
export function formatDeadlineNotice(deadlines, courseMap = {}, nowDate = new Date()) {
  const pending = sortDeadlines(deadlines, nowDate).filter((item) => !item.completed);
  if (pending.length === 0) {
    return '【作业提醒】近期暂无待提交作业，大家注意查缺补漏！';
  }

  const lines = ['【班级作业 DDL 提醒】'];
  pending.forEach((item, index) => {
    const courseName = item.courseName || courseMap[item.courseId]?.name || '综合';
    let tag = `剩 ${item.daysLeft} 天`;
    if (item.daysLeft < 0) tag = `已逾期 ${Math.abs(item.daysLeft)} 天`;
    else if (item.daysLeft === 0) tag = '今天截止';
    else if (item.daysLeft === 1) tag = '明天截止';

    lines.push(`${index + 1}. [${courseName}] ${item.title}（${item.dueDate}，${tag}）`);
  });
  lines.push('请大家合理安排时间，按时提交。');
  return lines.join('\n');
}

/**
 * 百分制成绩换算为 GPA（支持国内高校通用 4.0 分段制与 5.0 制）
 */
export function scoreToGpa(score, scale = '4.0') {
  const numeric = Number(score);
  if (!Number.isFinite(numeric) || numeric < 60) return 0;

  if (scale === '5.0') {
    const gpa = (numeric - 50) / 10;
    return Math.min(5, Math.max(0, Math.round(gpa * 100) / 100));
  }

  if (numeric >= 90) return 4.0;
  if (numeric >= 85) return 3.7;
  if (numeric >= 82) return 3.3;
  if (numeric >= 78) return 3.0;
  if (numeric >= 75) return 2.7;
  if (numeric >= 72) return 2.3;
  if (numeric >= 68) return 2.0;
  if (numeric >= 64) return 1.5;
  return 1.0;
}

/**
 * 计算多门课程的加权均分与加权 GPA
 * gradeItems: [{ credit, targetTotal }]（也兼容 score 字段）
 */
export function calculateWeightedGpa(gradeItems, scale = '4.0') {
  const safeList = (Array.isArray(gradeItems) ? gradeItems : []).filter((item) => Number(item?.credit) > 0);
  if (safeList.length === 0) {
    return { totalCredits: 0, weightedScore: 0, weightedGpa: 0, count: 0 };
  }

  let totalCredits = 0;
  let scoreSum = 0;
  let gpaSum = 0;

  for (const item of safeList) {
    const credit = Number(item.credit);
    const score = Number(item.targetTotal ?? item.score ?? 0);
    totalCredits += credit;
    scoreSum += score * credit;
    gpaSum += scoreToGpa(score, scale) * credit;
  }

  return {
    totalCredits: Math.round(totalCredits * 100) / 100,
    weightedScore: Math.round((scoreSum / totalCredits) * 100) / 100,
    weightedGpa: Math.round((gpaSum / totalCredits) * 100) / 100,
    count: safeList.length
  };
}

/**
 * 反推期末保分：给定平时成绩、平时占比与目标总评，计算期末至少需要考多少分
 * regularWeight 支持 0..1 小数或 0..100 百分比
 */
export function calculateRequiredFinalScore({ regularScore, regularWeight, targetTotal }) {
  const regScore = Number(regularScore) || 0;
  const target = Number(targetTotal) || 0;
  let weight = Number(regularWeight);
  if (!Number.isFinite(weight)) weight = 0.4;
  if (weight > 1) weight /= 100;
  weight = Math.min(0.95, Math.max(0, weight));

  const finalWeight = 1 - weight;
  const rawRequired = (target - regScore * weight) / finalWeight;
  const requiredScore = Math.round(rawRequired * 10) / 10;

  let status = 'achievable';
  if (requiredScore <= 0) status = 'alreadyMet';
  else if (requiredScore > 100) status = 'impossible';

  return {
    requiredScore,
    finalWeightPercent: Math.round(finalWeight * 100),
    status
  };
}
