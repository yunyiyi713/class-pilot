/**
 * 考勤统计、可解释加权公平抽点与报告导出核心模块（纯函数、零依赖）
 */

export const ATTENDANCE_STATUS = {
  present: '出勤',
  late: '迟到',
  leave: '请假',
  absent: '缺勤'
};

export const PICK_STRATEGIES = {
  balanced: '公平均衡（未抽中优先 + 缺勤加权）',
  absentFirst: '重点复查（历史缺勤/迟到高权重）',
  random: '完全随机（等权抽点）'
};

/**
 * 汇总单次点名统计数据
 */
export function summarizeAttendance(students, statusMap = {}) {
  const safeStudents = Array.isArray(students) ? students : [];
  const counts = {
    total: safeStudents.length,
    present: 0,
    late: 0,
    leave: 0,
    absent: 0,
    unmarked: 0
  };

  const lateList = [];
  const leaveList = [];
  const absentList = [];

  for (const student of safeStudents) {
    const status = statusMap[student.id];
    if (status === 'present') {
      counts.present += 1;
    } else if (status === 'late') {
      counts.late += 1;
      lateList.push(student);
    } else if (status === 'leave') {
      counts.leave += 1;
      leaveList.push(student);
    } else if (status === 'absent') {
      counts.absent += 1;
      absentList.push(student);
    } else {
      counts.unmarked += 1;
    }
  }

  // 实到人数计入正常出勤与迟到
  const arrived = counts.present + counts.late;
  const attendanceRate = counts.total > 0 ? Math.round((arrived / counts.total) * 1000) / 10 : 0;

  return {
    ...counts,
    arrived,
    attendanceRate,
    lateList,
    leaveList,
    absentList
  };
}

/**
 * 计算每个学生的抽点权重与可解释原因
 */
export function computeStudentWeights(
  students,
  allRecords = [],
  currentSessionPickedIds = [],
  strategy = 'balanced'
) {
  const safeStudents = Array.isArray(students) ? students : [];
  const pickedSet = new Set(currentSessionPickedIds || []);
  const statsById = new Map();

  for (const student of safeStudents) {
    statsById.set(student.id, { absentCount: 0, lateCount: 0, pickedCount: 0 });
  }

  for (const record of Array.isArray(allRecords) ? allRecords : []) {
    const statuses = record?.statuses || {};
    for (const [studentId, status] of Object.entries(statuses)) {
      const stat = statsById.get(studentId);
      if (!stat) continue;
      if (status === 'absent') stat.absentCount += 1;
      else if (status === 'late') stat.lateCount += 1;
    }
    for (const studentId of Array.isArray(record?.pickedIds) ? record.pickedIds : []) {
      const stat = statsById.get(studentId);
      if (stat) stat.pickedCount += 1;
    }
  }

  return safeStudents.map((student) => {
    const stat = statsById.get(student.id) || { absentCount: 0, lateCount: 0, pickedCount: 0 };
    if (pickedSet.has(student.id)) {
      return {
        student,
        weight: 0,
        reason: '本节已抽中'
      };
    }

    if (strategy === 'random') {
      return {
        student,
        weight: 1,
        reason: '等权随机'
      };
    }

    if (strategy === 'absentFirst') {
      const bonus = stat.absentCount * 3 + stat.lateCount * 1.5;
      const weight = Math.round((1 + bonus) * 100) / 100;
      const reasonParts = [];
      if (stat.absentCount > 0) reasonParts.push(`历史缺勤 ${stat.absentCount} 次`);
      if (stat.lateCount > 0) reasonParts.push(`历史迟到 ${stat.lateCount} 次`);
      return {
        student,
        weight,
        reason: reasonParts.length > 0 ? reasonParts.join('，') : '无异常记录（基础权重）'
      };
    }

    // 默认 balanced 策略：历史被抽中越多权重越低，缺勤/迟到适当提高权重
    const rawWeight = (1 + stat.absentCount * 1.8 + stat.lateCount * 0.8) / (1 + stat.pickedCount * 0.75);
    const weight = Math.max(0.2, Math.round(rawWeight * 100) / 100);
    const reasonParts = [];
    if (stat.pickedCount === 0) reasonParts.push('此前未被抽中');
    else reasonParts.push(`已被抽中 ${stat.pickedCount} 次`);
    if (stat.absentCount > 0) reasonParts.push(`缺勤 ${stat.absentCount} 次`);
    if (stat.lateCount > 0) reasonParts.push(`迟到 ${stat.lateCount} 次`);

    return {
      student,
      weight,
      reason: reasonParts.join(' · ')
    };
  });
}

/**
 * 按权重无放回抽取一名学生
 */
export function pickWeightedStudent(weightedList, randomFn = Math.random) {
  const candidates = (Array.isArray(weightedList) ? weightedList : []).filter((item) => item.weight > 0);
  if (candidates.length === 0) return null;

  const totalWeight = candidates.reduce((sum, item) => sum + item.weight, 0);
  const target = Math.max(0, Math.min(0.999999, randomFn())) * totalWeight;
  let cumulative = 0;

  for (const candidate of candidates) {
    cumulative += candidate.weight;
    if (target < cumulative) {
      return candidate;
    }
  }
  return candidates[candidates.length - 1];
}

/**
 * 生成可直接发送到微信/QQ群的考勤通报文案
 */
export function formatAttendanceReport({ courseName, date, students, statusMap = {} }) {
  const summary = summarizeAttendance(students, statusMap);
  const lines = [
    `【课堂考勤通报】${courseName || '未命名课程'}`,
    `日期：${date || ''}`,
    `应到：${summary.total} 人｜实到：${summary.arrived} 人｜出勤率：${summary.attendanceRate}%`
  ];

  const formatNames = (list) => list.map((s) => s.name).join('、');
  if (summary.lateList.length > 0) lines.push(`迟到（${summary.lateList.length}）：${formatNames(summary.lateList)}`);
  if (summary.leaveList.length > 0) lines.push(`请假（${summary.leaveList.length}）：${formatNames(summary.leaveList)}`);
  if (summary.absentList.length > 0) lines.push(`缺勤（${summary.absentList.length}）：${formatNames(summary.absentList)}`);
  if (summary.lateList.length === 0 && summary.leaveList.length === 0 && summary.absentList.length === 0 && summary.unmarked === 0) {
    lines.push('全员按时出勤！');
  }
  if (summary.unmarked > 0) {
    lines.push(`待确认：${summary.unmarked} 人`);
  }

  return lines.join('\n');
}

/**
 * CSV 单元格安全转义
 */
function escapeCsvCell(value) {
  const text = String(value ?? '');
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * 导出单次考勤结果为带 UTF-8 BOM 的 CSV 文本（防止 Excel 打开中文乱码）
 */
export function exportAttendanceCsv({ courseName, date, students, statusMap = {} }) {
  const header = ['课程', '日期', '学号', '姓名', '考勤状态'];
  const rows = (Array.isArray(students) ? students : []).map((student) => {
    const statusKey = statusMap[student.id];
    const statusLabel = ATTENDANCE_STATUS[statusKey] || '未标记';
    return [courseName || '', date || '', student.no || '', student.name || '', statusLabel]
      .map(escapeCsvCell)
      .join(',');
  });

  return `\uFEFF${[header.join(','), ...rows].join('\r\n')}`;
}

/**
 * 构造原生 Excel (.xlsx) 3 个工作表：本次明细、本课历次矩阵、全班考勤汇总
 */
export function buildAttendanceWorkbookSheets({ course, date, students, allRecords = [] }) {
  const safeStudents = Array.isArray(students) ? students : [];
  const safeRecords = Array.isArray(allRecords) ? allRecords : [];
  const courseId = course?.id || '';
  const courseName = course?.name || '未命名课程';

  // Sheet 1: 本次点名明细
  const currentRecord = safeRecords.find((r) => r.courseId === courseId && r.date === date) || {
    statuses: {},
    pickedIds: []
  };
  const currentPickedSet = new Set(Array.isArray(currentRecord.pickedIds) ? currentRecord.pickedIds : []);
  const sheet1Rows = [
    ['课程', '日期', '学号', '姓名', '考勤状态', '本节是否抽点'],
    ...safeStudents.map((student) => {
      const statusKey = currentRecord.statuses?.[student.id];
      return [
        courseName,
        date || '',
        student.no || '',
        student.name || '',
        ATTENDANCE_STATUS[statusKey] || '未标记',
        currentPickedSet.has(student.id) ? '已抽点' : ''
      ];
    })
  ];

  // Sheet 2: 本课历次日期矩阵
  const courseRecords = safeRecords
    .filter((r) => r.courseId === courseId)
    .slice()
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

  const matrixHeader = [
    '学号',
    '姓名',
    ...courseRecords.map((r) => r.date || '未设日期'),
    '出勤',
    '迟到',
    '请假',
    '缺勤',
    '出勤率'
  ];

  const sheet2Rows = [
    matrixHeader,
    ...safeStudents.map((student) => {
      let present = 0;
      let late = 0;
      let leave = 0;
      let absent = 0;
      const dateCells = courseRecords.map((record) => {
        const statusKey = record.statuses?.[student.id];
        if (statusKey === 'present') present += 1;
        else if (statusKey === 'late') late += 1;
        else if (statusKey === 'leave') leave += 1;
        else if (statusKey === 'absent') absent += 1;
        return ATTENDANCE_STATUS[statusKey] || '未标记';
      });
      const total = courseRecords.length;
      const rate = total > 0 ? `${Math.round(((present + late) / total) * 1000) / 10}%` : '—';
      return [student.no || '', student.name || '', ...dateCells, present, late, leave, absent, rate];
    })
  ];

  // Sheet 3: 全班跨课程考勤汇总
  const sheet3Rows = [
    ['学号', '姓名', '统计课次', '出勤', '迟到', '请假', '缺勤', '综合出勤率'],
    ...safeStudents.map((student) => {
      let present = 0;
      let late = 0;
      let leave = 0;
      let absent = 0;
      for (const record of safeRecords) {
        const statusKey = record.statuses?.[student.id];
        if (statusKey === 'present') present += 1;
        else if (statusKey === 'late') late += 1;
        else if (statusKey === 'leave') leave += 1;
        else if (statusKey === 'absent') absent += 1;
      }
      const total = safeRecords.length;
      const rate = total > 0 ? `${Math.round(((present + late) / total) * 1000) / 10}%` : '—';
      return [student.no || '', student.name || '', total, present, late, leave, absent, rate];
    })
  ];

  return [
    { name: '本次点名明细', rows: sheet1Rows },
    { name: '本课历次矩阵', rows: sheet2Rows },
    { name: '全班考勤汇总', rows: sheet3Rows }
  ];
}

/**
 * 智能解析多行文本或 OCR 输出为标准花名册列表
 * 兼容格式：学号 姓名 / 序号 学号 姓名 / 学号,姓名 / 仅姓名
 */
export function parseStudentRosterText(rawText) {
  const lines = String(rawText || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const students = [];
  const seenKeys = new Set();

  for (const line of lines) {
    // 跳过常见表头行
    if (/^(?:序号|编号|学号|姓名|考勤|出勤|班级|名单)/.test(line) && /姓名|学号|状态|备注/.test(line)) {
      continue;
    }

    const parts = line
      .split(/[\s,\t，|｜]+/)
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length === 0) continue;

    // 去除纯序号开头（例如 "1 2026001 张三"）
    let tokens = parts;
    if (tokens.length >= 3 && /^\d{1,3}[.、]?$/.test(tokens[0]) && /^\d{4,}$/.test(tokens[1])) {
      tokens = tokens.slice(1);
    }

    let no = '';
    let name = '';
    const idTokenIdx = tokens.findIndex((t) => /^\d{4,}$/.test(t));

    if (idTokenIdx !== -1) {
      no = tokens[idTokenIdx];
      const nameCandidate = tokens.find((t, idx) => idx !== idTokenIdx && /[\u4e00-\u9fa5A-Za-z]/.test(t));
      name = nameCandidate || '';
    } else if (tokens.length >= 2 && /\d/.test(tokens[0])) {
      no = tokens[0].replace(/[^\w-]/g, '');
      name = tokens[1];
    } else {
      name = tokens.find((t) => /[\u4e00-\u9fa5]{2,4}|^[A-Za-z]{2,}$/.test(t)) || '';
    }

    // 清洗姓名中残留的标点或考勤状态词
    name = name
      .replace(/(?:出勤|迟到|请假|缺勤|已到|未到)$/g, '')
      .replace(/[^\u4e00-\u9fa5A-Za-z·]/g, '')
      .trim();

    if (!name || name.length < 2) continue;

    const finalNo = no || String(students.length + 1).padStart(3, '0');
    const dedupeKey = `${no || ''}|${name}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    students.push({
      id: `s_${finalNo}_${students.length}`,
      no: finalNo,
      name
    });
  }

  return students;
}
