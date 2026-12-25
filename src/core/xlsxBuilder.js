/**
 * 零依赖原生 Excel (.xlsx) 多工作表生成引擎
 * 基于标准 ZIP Store (method 0) + OOXML inlineStr，兼容 Excel / WPS / Numbers
 */

const TEXT_ENCODER = new TextEncoder();

// 预计算 IEEE 802.3 CRC32 查找表
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC32_TABLE[i] = c >>> 0;
}

/**
 * 计算字节数组的 CRC32 校验值
 */
export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeUint16LE(view, offset, value) {
  view.setUint16(offset, value & 0xffff, true);
}

function writeUint32LE(view, offset, value) {
  view.setUint32(offset, value >>> 0, true);
}

/**
 * 将内存文件集合打包为标准无压缩 ZIP (Store method 0)
 * files: [{ name: string, data: Uint8Array }]
 */
export function buildZip(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = TEXT_ENCODER.encode(file.name);
    const dataBytes = file.data instanceof Uint8Array ? file.data : TEXT_ENCODER.encode(String(file.data));
    const checksum = crc32(dataBytes);
    const size = dataBytes.length;

    // Local File Header (30 字节 + 文件名)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const localView = new DataView(localHeader.buffer);
    writeUint32LE(localView, 0, 0x04034b50); // Local File Header 签名
    writeUint16LE(localView, 4, 20);         // 解压所需版本 2.0
    writeUint16LE(localView, 6, 0x0800);     // UTF-8 文件名标志位
    writeUint16LE(localView, 8, 0);          // 压缩方式 0 (Store)
    writeUint16LE(localView, 10, 0);         // 修改时间
    writeUint16LE(localView, 12, 0x5621);    // 修改日期
    writeUint32LE(localView, 14, checksum);
    writeUint32LE(localView, 18, size);
    writeUint32LE(localView, 22, size);
    writeUint16LE(localView, 26, nameBytes.length);
    writeUint16LE(localView, 28, 0);         // 扩展字段长度
    localHeader.set(nameBytes, 30);

    // Central Directory Header (46 字节 + 文件名)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(centralHeader.buffer);
    writeUint32LE(centralView, 0, 0x02014b50); // Central Directory 签名
    writeUint16LE(centralView, 4, 20);         // 生成版本
    writeUint16LE(centralView, 6, 20);         // 解压所需版本
    writeUint16LE(centralView, 8, 0x0800);     // UTF-8 文件名标志位
    writeUint16LE(centralView, 10, 0);         // 压缩方式 0 (Store)
    writeUint16LE(centralView, 12, 0);
    writeUint16LE(centralView, 14, 0x5621);
    writeUint32LE(centralView, 16, checksum);
    writeUint32LE(centralView, 20, size);
    writeUint32LE(centralView, 24, size);
    writeUint16LE(centralView, 28, nameBytes.length);
    writeUint16LE(centralView, 30, 0);
    writeUint16LE(centralView, 32, 0);
    writeUint16LE(centralView, 34, 0);
    writeUint16LE(centralView, 36, 0);
    writeUint32LE(centralView, 38, 0);
    writeUint32LE(centralView, 42, offset);    // Local File Header 偏移
    centralHeader.set(nameBytes, 46);

    localParts.push(localHeader, dataBytes);
    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralDirOffset = offset;
  const centralDirSize = centralParts.reduce((sum, part) => sum + part.length, 0);

  // End of Central Directory Record (22 字节)
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  writeUint32LE(eocdView, 0, 0x06054b50);
  writeUint16LE(eocdView, 4, 0);
  writeUint16LE(eocdView, 6, 0);
  writeUint16LE(eocdView, 8, files.length);
  writeUint16LE(eocdView, 10, files.length);
  writeUint32LE(eocdView, 12, centralDirSize);
  writeUint32LE(eocdView, 16, centralDirOffset);
  writeUint16LE(eocdView, 20, 0);

  const totalLength = centralDirOffset + centralDirSize + eocd.length;
  const output = new Uint8Array(totalLength);
  let cursor = 0;

  for (const part of localParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  output.set(eocd, cursor);

  return output;
}

/**
 * XML 特殊字符安全转义，并移除 XML 1.0 非法控制字符
 */
export function escapeXml(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * 0-based 列下标转 Excel 列名（0 -> A, 25 -> Z, 26 -> AA）
 */
export function columnIndexToLetter(index) {
  let num = index + 1;
  let result = '';
  while (num > 0) {
    const rem = (num - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    num = Math.floor((num - 1) / 26);
  }
  return result;
}

/**
 * 清洗工作表名称（Excel 禁止 : \ / ? * [ ]，且最长 31 字符）
 */
export function sanitizeSheetName(rawName, fallbackIndex = 1) {
  const cleaned = String(rawName || '')
    .replace(/[:\\/?*[\]]/g, '_')
    .trim()
    .slice(0, 31);
  return cleaned || `Sheet${fallbackIndex}`;
}

/**
 * 估算文本显示宽度（中文字符按 2 倍宽度估算）
 */
function estimateDisplayWidth(value) {
  const text = String(value ?? '');
  let width = 0;
  for (let i = 0; i < text.length; i += 1) {
    width += text.charCodeAt(i) > 127 ? 2 : 1;
  }
  return width;
}

/**
 * 生成单个工作表 XML（首行使用加粗浅蓝底样式 s="1"，自适应列宽）
 */
export function buildWorksheetXml(rows = []) {
  const colWidths = [];
  rows.forEach((row) => {
    (Array.isArray(row) ? row : []).forEach((cell, colIdx) => {
      const len = Math.min(Math.max(estimateDisplayWidth(cell) + 3, 10), 42);
      if (!colWidths[colIdx] || len > colWidths[colIdx]) {
        colWidths[colIdx] = len;
      }
    });
  });

  const colsXml = colWidths.length > 0
    ? `<cols>${colWidths.map((w, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
    : '';

  const rowsXml = rows.map((row, rowIdx) => {
    const excelRow = rowIdx + 1;
    const styleAttr = rowIdx === 0 ? ' s="1"' : '';
    const cellsXml = (Array.isArray(row) ? row : []).map((cell, colIdx) => {
      const ref = `${columnIndexToLetter(colIdx)}${excelRow}`;
      if (typeof cell === 'number' && Number.isFinite(cell)) {
        return `<c r="${ref}"${styleAttr} t="n"><v>${cell}</v></c>`;
      }
      const text = escapeXml(cell);
      return `<c r="${ref}"${styleAttr} t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`;
    }).join('');
    return `<row r="${excelRow}">${cellsXml}</row>`;
  }).join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${colsXml}
  <sheetData>${rowsXml}</sheetData>
</worksheet>`;
}

function buildStylesXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF1E3A8A"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEFF6FF"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="1">
    <border><left/><right/><top/><bottom/><diagonal/></border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
  </cellXfs>
</styleSheet>`;
}

/**
 * 构建包含多个工作表的标准 .xlsx 二进制字节流
 * sheets: [{ name: string, rows: Array<Array<string|number>> }]
 */
export function buildXlsxWorkbook(sheets) {
  const safeSheets = (Array.isArray(sheets) && sheets.length > 0)
    ? sheets.map((sheet, idx) => ({
      name: sanitizeSheetName(sheet?.name, idx + 1),
      rows: Array.isArray(sheet?.rows) ? sheet.rows : []
    }))
    : [{ name: 'Sheet1', rows: [] }];

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${safeSheets.map((_, idx) => `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('\n  ')}
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${safeSheets.map((s, idx) => `<sheet name="${escapeXml(s.name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`).join('\n    ')}
  </sheets>
</workbook>`;

  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${safeSheets.map((_, idx) => `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`).join('\n  ')}
  <Relationship Id="rId${safeSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const files = [
    { name: '[Content_Types].xml', data: TEXT_ENCODER.encode(contentTypes) },
    { name: '_rels/.rels', data: TEXT_ENCODER.encode(rootRels) },
    { name: 'xl/workbook.xml', data: TEXT_ENCODER.encode(workbookXml) },
    { name: 'xl/_rels/workbook.xml.rels', data: TEXT_ENCODER.encode(workbookRels) },
    { name: 'xl/styles.xml', data: TEXT_ENCODER.encode(buildStylesXml()) },
    ...safeSheets.map((sheet, idx) => ({
      name: `xl/worksheets/sheet${idx + 1}.xml`,
      data: TEXT_ENCODER.encode(buildWorksheetXml(sheet.rows))
    }))
  ];

  return buildZip(files);
}
