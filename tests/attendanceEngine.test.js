import test from 'node:test';
import assert from 'node:assert/strict';
import {
  summarizeAttendance,
  computeStudentWeights,
  pickWeightedStudent,
  formatAttendanceReport,
  exportAttendanceCsv
} from '../src/core/attendanceEngine.js';

const students = [
  { id: 's1', no: '2026001', name: '林晨' },
  { id: 's2', no: '2026002', name: '周悦' },
  { id: 's3', no: '2026003', name: '张,明' }
];

test('summarizeAttendance 正确计算实到与出勤率', () => {
  const statusMap = { s1: 'present', s2: 'late', s3: 'absent' };
  const summary = summarizeAttendance(students, statusMap);
  assert.equal(summary.total, 3);
  assert.equal(summary.arrived, 2);
  assert.equal(summary.attendanceRate, 66.7);
  assert.equal(summary.absentList.length, 1);
  assert.equal(summary.lateList.length, 1);
});

test('computeStudentWeights 与 pickWeightedStudent 支持三种策略并避免重复抽取', () => {
  const records = [
    { statuses: { s1: 'present', s2: 'absent', s3: 'present' }, pickedIds: ['s3'] }
  ];

  const balanced = computeStudentWeights(students, records, [], 'balanced');
  const w1 = balanced.find((item) => item.student.id === 's1').weight;
  const w2 = balanced.find((item) => item.student.id === 's2').weight;
  const w3 = balanced.find((item) => item.student.id === 's3').weight;
  assert.ok(w2 > w1, '历史缺勤学生权重应高于正常出勤');
  assert.ok(w1 > w3, '未被抽中学生权重应高于已抽中学生');

  const absentFirst = computeStudentWeights(students, records, ['s1'], 'absentFirst');
  assert.equal(absentFirst.find((item) => item.student.id === 's1').weight, 0);
  assert.ok(absentFirst.find((item) => item.student.id === 's2').weight > 1);

  const randomWeights = computeStudentWeights(students, records, [], 'random');
  assert.equal(randomWeights.every((item) => item.weight === 1), true);

  const picked = pickWeightedStudent(balanced, () => 0.99);
  assert.ok(picked && picked.student);
});

test('formatAttendanceReport 与 exportAttendanceCsv 格式化与特殊字符转义正确', () => {
  const statusMap = { s1: 'present', s2: 'leave', s3: 'absent' };
  const report = formatAttendanceReport({
    courseName: '数据结构',
    date: '2026-10-12',
    students,
    statusMap
  });
  assert.match(report, /应到：3 人｜实到：1 人/);
  assert.match(report, /请假（1）：周悦/);
  assert.match(report, /缺勤（1）：张,明/);

  const csv = exportAttendanceCsv({
    courseName: '数据结构',
    date: '2026-10-12',
    students,
    statusMap
  });
  assert.equal(csv.startsWith('\uFEFF'), true);
  assert.match(csv, /"张,明"/);
  assert.match(csv, /缺勤/);
});
