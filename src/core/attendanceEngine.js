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
