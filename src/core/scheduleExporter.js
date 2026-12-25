/**
 * 零依赖高清课表图导出模块（Canvas 2D 生成 1080×1440 竖版 3:4 PNG）
 * 适合手机壁纸与小红书晒图，按「上午 / 午休 / 下午 / 晚间 / 晚上」直观分区
 */
import { buildTimetableMatrix } from './scheduleParser.js';

const WEEKDAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapText(ctx, text, maxWidth, maxLines = 2) {
  const raw = String(text || '');
  if (!raw) return [];
  const lines = [];
  let current = '';
  for (const ch of raw) {
    const next = current + ch;
    if (ctx.measureText(next).width > maxWidth && current) {
      lines.push(current);
      current = ch;
      if (lines.length === maxLines - 1) break;
    } else {
      current = next;
    }
  }
  if (current) {
    if (lines.length === maxLines - 1 && raw.length > lines.join('').length + current.length) {
      let truncated = current;
      while (truncated.length > 1 && ctx.measureText(`${truncated}…`).width > maxWidth) {
        truncated = truncated.slice(0, -1);
      }
      lines.push(`${truncated}…`);
    } else {
      lines.push(current);
    }
  }
  return lines;
}

/**
 * 渲染 3:4 竖版课表海报并返回 PNG DataURL
 */
export function renderSchedulePosterDataUrl(courses, options = {}) {
  if (typeof document === 'undefined') {
    throw new Error('当前环境不支持 Canvas 图片导出');
  }
  const className = options.className || '我的班级';
  const currentWeek = Number(options.currentWeek) || 0;
  const isDark = options.theme === 'dark';

  const width = 1080;
  const height = 1440;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // 配色方案
  const palette = isDark
    ? {
      bgTop: '#0b1220',
      bgBottom: '#131d31',
      card: '#131d31',
      cell: '#1a2640',
      border: '#253453',
      text: '#f1f5f9',
      muted: '#94a3b8',
      bandBg: '#1e293b',
      bandText: '#cbd5e1',
      accent: '#60a5fa'
    }
    : {
      bgTop: '#eef4ff',
      bgBottom: '#f8fafc',
      card: '#ffffff',
      cell: '#f8fafc',
      border: '#e2e8f0',
      text: '#0f172a',
      muted: '#64748b',
      bandBg: '#f1f5f9',
      bandText: '#475569',
      accent: '#2563eb'
    };

  const fontStack = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';

  // 背景渐变
  const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
  bgGrad.addColorStop(0, palette.bgTop);
  bgGrad.addColorStop(1, palette.bgBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // 顶部装饰条
  const outerX = 42;
  const headerY = 44;
  ctx.fillStyle = palette.accent;
  drawRoundedRect(ctx, outerX, headerY + 6, 8, 56, 4);
  ctx.fill();

  ctx.fillStyle = palette.text;
  ctx.font = `700 40px ${fontStack}`;
  ctx.textBaseline = 'top';
  ctx.fillText(`${className} · 周课表`, outerX + 24, headerY);

  const weekLabel = currentWeek > 0 ? `第 ${currentWeek} 周` : '全部周次';
  const matrix = buildTimetableMatrix(courses, { currentWeek });
  ctx.fillStyle = palette.muted;
  ctx.font = `500 22px ${fontStack}`;
  ctx.fillText(`${weekLabel} · 本周共 ${matrix.visibleCourses.length} 门课程 · 上午 / 下午 / 晚上分区`, outerX + 24, headerY + 48);

  // 主体课表白卡片
  const tableX = outerX;
  const tableY = 142;
  const tableW = width - outerX * 2;
  const tableH = height - tableY - 76;
  ctx.fillStyle = palette.card;
  drawRoundedRect(ctx, tableX, tableY, tableW, tableH, 24);
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 2;
  ctx.stroke();

  const innerPad = 18;
  const gridX = tableX + innerPad;
  const gridW = tableW - innerPad * 2;
  const timeColW = 92;
  const dayColW = (gridW - timeColW) / 7;

  // 星期表头
  const dayHeaderH = 48;
  let cursorY = tableY + innerPad;
  ctx.fillStyle = palette.muted;
  ctx.font = `700 18px ${fontStack}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('节次', gridX + timeColW / 2, cursorY + dayHeaderH / 2);

  WEEKDAY_LABELS.forEach((label, idx) => {
    const cx = gridX + timeColW + idx * dayColW + dayColW / 2;
    ctx.fillStyle = palette.text;
    ctx.font = `700 20px ${fontStack}`;
    ctx.fillText(label, cx, cursorY + dayHeaderH / 2);
  });
  cursorY += dayHeaderH + 6;

  // 按时段分配行高，确保 12 节 + 3 个时段条 + 2 个休息带完整落在 3:4 画布内
  const sectionHeaderH = 30;
  const breakH = 26;
  const periodRowH = 82;
  const gap = 6;

  matrix.sections.forEach((section) => {
    // 时段标题条
    ctx.fillStyle = palette.bandBg;
    drawRoundedRect(ctx, gridX, cursorY, gridW, sectionHeaderH, 8);
    ctx.fill();
    ctx.fillStyle = palette.accent;
    ctx.font = `700 16px ${fontStack}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${section.label}  ${section.periodLabel}（${section.timeLabel}）`, gridX + 12, cursorY + sectionHeaderH / 2);
    cursorY += sectionHeaderH + gap;

    const sectionTopY = cursorY;
    // 绘制 4 行空底格与左侧节次时间
    section.periods.forEach((slot, rIdx) => {
      const rowY = sectionTopY + rIdx * (periodRowH + gap);
      // 左侧节次格
      ctx.fillStyle = palette.cell;
      drawRoundedRect(ctx, gridX, rowY, timeColW - gap, periodRowH, 8);
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = palette.text;
      ctx.font = `700 18px ${fontStack}`;
      ctx.fillText(`第${slot.period}节`, gridX + (timeColW - gap) / 2, rowY + periodRowH * 0.34);
      ctx.fillStyle = palette.muted;
      ctx.font = `500 13px ${fontStack}`;
      ctx.fillText(slot.start, gridX + (timeColW - gap) / 2, rowY + periodRowH * 0.62);
      ctx.fillText(slot.end, gridX + (timeColW - gap) / 2, rowY + periodRowH * 0.8);

      // 星期底格
      for (let d = 0; d < 7; d += 1) {
        const cellX = gridX + timeColW + d * dayColW;
        ctx.fillStyle = palette.cell;
        drawRoundedRect(ctx, cellX + 2, rowY, dayColW - 4, periodRowH, 8);
        ctx.fill();
      }
    });

    // 绘制课程卡片
    section.items.forEach((item) => {
      const { course, dayOfWeek, rowStart, rowSpan } = item;
      const cardX = gridX + timeColW + (dayOfWeek - 1) * dayColW + 3;
      const cardY = sectionTopY + (rowStart - 1) * (periodRowH + gap) + 1;
      const cardW = dayColW - 6;
      const cardH = rowSpan * periodRowH + (rowSpan - 1) * gap - 2;
      const baseColor = course.color || '#2563eb';

      ctx.fillStyle = isDark ? `${baseColor}38` : `${baseColor}18`;
      drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 10);
      ctx.fill();

      // 左侧彩条
      ctx.fillStyle = baseColor;
      drawRoundedRect(ctx, cardX, cardY, 5, cardH, 3);
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = palette.text;
      ctx.font = `700 16px ${fontStack}`;
      const nameLines = wrapText(ctx, course.name, cardW - 18, 2);
      nameLines.forEach((line, idx) => {
        ctx.fillText(line, cardX + 10, cardY + 10 + idx * 21);
      });

      const metaY = cardY + 14 + nameLines.length * 21;
      ctx.fillStyle = palette.muted;
      ctx.font = `500 13px ${fontStack}`;
      if (course.location) {
        const locLines = wrapText(ctx, `@${course.location}`, cardW - 18, 2);
        locLines.forEach((line, idx) => {
          if (metaY + idx * 17 < cardY + cardH - 22) {
            ctx.fillText(line, cardX + 10, metaY + idx * 17);
          }
        });
      }

      if (cardH >= 130 && course.weeks) {
        ctx.fillStyle = baseColor;
        ctx.font = `600 12px ${fontStack}`;
        ctx.fillText(`${course.weeks}`, cardX + 10, cardY + cardH - 20);
      }
    });

    cursorY = sectionTopY + section.periods.length * (periodRowH + gap);

    if (section.breakAfter) {
      ctx.fillStyle = palette.bandText;
      ctx.font = `600 14px ${fontStack}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`──  ${section.breakAfter}  ──`, gridX + gridW / 2, cursorY + breakH / 2 - 2);
      cursorY += breakH;
    }
  });

  // 底部水印信息
  ctx.fillStyle = palette.muted;
  ctx.font = `500 18px ${fontStack}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Generated by ClassPilot · 零依赖 Local-First 学委课表工作台', width / 2, height - 38);

  return canvas.toDataURL('image/png');
}

/**
 * 触发下载高清 PNG 课表图片
 */
export function downloadSchedulePosterPng(courses, options = {}) {
  const dataUrl = renderSchedulePosterDataUrl(courses, options);
  const weekSuffix = Number(options.currentWeek) > 0 ? `第${options.currentWeek}周` : '全部周';
  const safeClass = String(options.className || 'ClassPilot').replace(/[\\/:*?"<>|]/g, '_');
  const fileName = `${safeClass}-课表-${weekSuffix}.png`;

  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();

  return { fileName, dataUrl };
}
