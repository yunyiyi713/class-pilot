import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EBBINGHAUS_INTERVALS,
  createReviewItem,
  advanceReviewItem,
  getDueReviewItems,
  sortDeadlines,
  formatDeadlineNotice,
  scoreToGpa,
  calculateWeightedGpa,
  calculateRequiredFinalScore
} from '../src/core/studyEngine.js';

test('艾宾浩斯复习项创建、推进、遗忘重置与掌握终态正确', () => {
  let item = createReviewItem({
    courseId: 'c1',
    courseName: '数据结构',
    topic: '红黑树旋转条件',
    nowDate: '2026-10-01'
  });
  assert.equal(item.stage, 0);
  assert.equal(item.nextReviewDate, '2026-10-02');

  // 推进到最后阶段并标记 mastered
  for (let i = 0; i < EBBINGHAUS_INTERVALS.length; i += 1) {
    item = advanceReviewItem(item, true, '2026-10-10');
  }
  assert.equal(item.mastered, true);
  assert.equal(item.nextReviewDate, null);

  // 遗忘则重置为 stage=0 次日复习
  const resetItem = advanceReviewItem({ ...item, mastered: false, stage: 3 }, false, '2026-10-10');
  assert.equal(resetItem.stage, 0);
  assert.equal(resetItem.nextReviewDate, '2026-10-11');
});

test('getDueReviewItems 筛选今日及已过期项并按日期排序', () => {
  const items = [
    { id: 'r1', topic: '未来', mastered: false, nextReviewDate: '2026-10-20' },
    { id: 'r2', topic: '今天', mastered: false, nextReviewDate: '2026-10-10' },
    { id: 'r3', topic: '过期', mastered: false, nextReviewDate: '2026-10-08' },
    { id: 'r4', topic: '已掌握', mastered: true, nextReviewDate: null }
  ];
  const due = getDueReviewItems(items, '2026-10-10');
  assert.deepEqual(due.map((i) => i.id), ['r3', 'r2']);
});

test('sortDeadlines 与 formatDeadlineNotice 正确排序并输出群提醒文案', () => {
  const deadlines = [
    { id: 'd1', courseName: '高数', title: '习题三', dueDate: '2026-10-15', completed: false },
    { id: 'd2', courseName: '数据结构', title: '栈实验', dueDate: '2026-10-10', completed: false },
    { id: 'd3', courseName: '英语', title: '听力打卡', dueDate: '2026-10-08', completed: true }
  ];

  const sorted = sortDeadlines(deadlines, '2026-10-10');
  assert.deepEqual(sorted.map((d) => d.id), ['d2', 'd1', 'd3']);
  assert.equal(sorted[0].urgency, 'urgent');
  assert.equal(sorted[2].urgency, 'done');

  const notice = formatDeadlineNotice(deadlines, {}, '2026-10-10');
  assert.match(notice, /今天截止/);
  assert.match(notice, /剩 5 天/);
  assert.doesNotMatch(notice, /听力打卡/);
});

test('闪卡 answer 字段与 GPA 绩点 / 期末保分反推计算准确', () => {
  const card = createReviewItem({
    courseId: 'c1',
    courseName: '数据结构',
    topic: '快排平均时间复杂度',
    answer: 'O(n log n)，最坏 O(n^2)',
    nowDate: '2026-10-01'
  });
  assert.equal(card.answer, 'O(n log n)，最坏 O(n^2)');
  const advanced = advanceReviewItem(card, true, '2026-10-02');
  assert.equal(advanced.answer, 'O(n log n)，最坏 O(n^2)');

  assert.equal(scoreToGpa(92, '4.0'), 4.0);
  assert.equal(scoreToGpa(86, '4.0'), 3.7);
  assert.equal(scoreToGpa(58, '4.0'), 0);
  assert.equal(scoreToGpa(90, '5.0'), 4.0);

  const gpa = calculateWeightedGpa([
    { credit: 4, targetTotal: 90 },
    { credit: 2, targetTotal: 80 }
  ], '4.0');
  assert.equal(gpa.totalCredits, 6);
  assert.equal(gpa.weightedScore, 86.67);
  assert.equal(gpa.weightedGpa, 3.67);

  const ok = calculateRequiredFinalScore({ regularScore: 90, regularWeight: 40, targetTotal: 84 });
  assert.equal(ok.requiredScore, 80);
  assert.equal(ok.status, 'achievable');

  const impossible = calculateRequiredFinalScore({ regularScore: 60, regularWeight: 50, targetTotal: 90 });
  assert.equal(impossible.status, 'impossible');

  const met = calculateRequiredFinalScore({ regularScore: 95, regularWeight: 90, targetTotal: 80 });
  assert.equal(met.status, 'alreadyMet');
});
