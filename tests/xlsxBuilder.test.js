import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildXlsxWorkbook,
  columnIndexToLetter,
  crc32,
  escapeXml,
  sanitizeSheetName
} from '../src/core/xlsxBuilder.js';
import { buildAttendanceWorkbookSheets } from '../src/core/attendanceEngine.js';

test('xlsx 工具函数正确处理列名、XML 转义、表名清洗与 CRC32', () => {
  assert.equal(columnIndexToLetter(0), 'A');
  assert.equal(columnIndexToLetter(25), 'Z');
  assert.equal(columnIndexToLetter(26), 'AA');
  assert.equal(escapeXml('A&B<C>"D"'), 'A&amp;B&lt;C&gt;&quot;D&quot;');
  assert.equal(sanitizeSheetName('考勤/汇总:*?[test]'), '考勤_汇总____test_');
  // IEEE 802.3 CRC32 标准校验向量
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('buildXlsxWorkbook 输出包含合法 ZIP 签名的多工作表 .xlsx 字节流', () => {
  const bytes = buildXlsxWorkbook([
    { name: '明细', rows: [['姓名', '得分'], ['林晨', 95]] },
    { name: '汇总', rows: [['学号', '出勤率'], ['2026001', '100%']] }
  ]);

  assert.equal(bytes instanceof Uint8Array, true);
  assert.ok(bytes.length > 500);
  // 校验开头 Local File Header 签名 PK\x03\x04
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  assert.equal(bytes[2], 0x03);
  assert.equal(bytes[3], 0x04);

  // 校验结尾 EOCD 签名 PK\x05\x06（位于末尾 22 字节）
  const eocdOffset = bytes.length - 22;
  assert.equal(bytes[eocdOffset], 0x50);
  assert.equal(bytes[eocdOffset + 1], 0x4b);
  assert.equal(bytes[eocdOffset + 2], 0x05);
  assert.equal(bytes[eocdOffset + 3], 0x06);

  // 校验 Central Directory 含两个工作表 XML
  const decoded = new TextDecoder().decode(bytes);
  assert.match(decoded, /xl\/worksheets\/sheet1\.xml/);
  assert.match(decoded, /xl\/worksheets\/sheet2\.xml/);
  assert.match(decoded, /林晨/);
});

test('buildAttendanceWorkbookSheets 生成本次明细、本课矩阵与全班汇总 3 个工作表', () => {
  const students = [
    { id: 's1', no: '2026001', name: '林晨' },
    { id: 's2', no: '2026002', name: '周悦' }
  ];
  const allRecords = [
    { courseId: 'c1', date: '2026-10-10', statuses: { s1: 'present', s2: 'absent' }, pickedIds: ['s1'] },
    { courseId: 'c1', date: '2026-10-12', statuses: { s1: 'present', s2: 'late' }, pickedIds: [] },
    { courseId: 'c2', date: '2026-10-11', statuses: { s1: 'leave', s2: 'present' }, pickedIds: [] }
  ];

  const sheets = buildAttendanceWorkbookSheets({
    course: { id: 'c1', name: '数据结构' },
    date: '2026-10-12',
    students,
    allRecords
  });

  assert.equal(sheets.length, 3);
  assert.equal(sheets[0].name, '本次点名明细');
  assert.equal(sheets[0].rows[1][4], '出勤');
  assert.equal(sheets[0].rows[2][4], '迟到');

  // Sheet 2 历次矩阵仅含 c1 两次记录
  assert.equal(sheets[1].rows[0].includes('2026-10-10'), true);
  assert.equal(sheets[1].rows[0].includes('2026-10-12'), true);
  assert.equal(sheets[1].rows[0].includes('2026-10-11'), false);
  // 周悦在 c1 中：1 次缺勤 + 1 次迟到（实到率 50%）
  assert.equal(sheets[1].rows[2][sheets[1].rows[2].length - 1], '50%');

  // Sheet 3 全班汇总涵盖全部 3 次记录
  assert.equal(sheets[2].rows[1][2], 3);
  assert.equal(sheets[2].rows[2][2], 3);
});
