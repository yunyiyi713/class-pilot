import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeSharePayload, decodeSharePayload } from '../src/core/shareCodec.js';

test('shareCodec 支持课表与 DDL 压缩往返无损编解码', async () => {
  const payload = {
    title: '软工26-1班 2026秋课表',
    courses: [
      { id: 'c1', name: '数据结构', dayOfWeek: 1, startPeriod: 1, endPeriod: 2, startTime: '08:00', endTime: '09:40', location: '科教楼A302', teacher: '张老师' },
      { id: 'c2', name: '离散数学', dayOfWeek: 2, startPeriod: 3, endPeriod: 4, startTime: '10:00', endTime: '11:40', location: '博学楼B201', teacher: '李老师' },
      { id: 'c3', name: '软件工程导论', dayOfWeek: 4, startPeriod: 5, endPeriod: 6, startTime: '14:00', endTime: '15:40', location: '实验楼C101', teacher: '王老师' }
    ],
    deadlines: [
      { id: 'd1', courseId: 'c1', courseName: '数据结构', title: '链表实验报告', dueDate: '2026-10-20', completed: false }
    ]
  };

  const encoded = await encodeSharePayload(payload);
  assert.equal(encoded.token.startsWith('v1.') || encoded.token.startsWith('v0.'), true);
  assert.ok(encoded.compressedBytes <= encoded.rawBytes);

  const decoded = await decodeSharePayload(encoded.token);
  assert.deepEqual(decoded, payload);
});

test('decodeSharePayload 对非法 token 抛出明确中文错误', async () => {
  await assert.rejects(() => decodeSharePayload('bad-token'), /分享链接格式无法识别/);
  await assert.rejects(() => decodeSharePayload('v1.!!!'), /损坏|截断/);
});
