import { formatGroupName } from './groupFormat';
import { getUserFullName } from './userMapping';

/**
 * Render crisp high-DPI Excel-style report table images on HTML5 Canvas.
 * Supports:
 * - 'merged': Nhóm/Cụm + Nhân viên trong 1 ảnh PNG
 * - 'split': 2 ảnh riêng (Nhóm/Cụm & Nhân viên)
 * - 'group_only': Chỉ ảnh Nhóm/Cụm
 * - 'emp_only': Chỉ ảnh Nhân viên
 */

const SORT_COL_MAP = {
  total: 'total',
  closed: 'closed',
  completion_rate: 'completion_rate',
  pending: 'pending',
  overdue: 'overdue',
  closed_today: 'closed_today',
  closed_yesterday: 'closed_yesterday',
};

function drawRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function truncateText(ctx, text, maxWidth) {
  const str = String(text ?? '');
  if (ctx.measureText(str).width <= maxWidth) return str;
  let trimmed = str;
  while (trimmed.length > 0 && ctx.measureText(trimmed + '...').width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return trimmed + '...';
}

function canvasToBlob(canvas) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png', 1.0);
  });
}

function buildSectionColumns(type) {
  return [
    { key: '_stt', label: 'STT', width: 42, align: 'center' },
    {
      key: 'key_name',
      label: type === 'group' ? 'Nhóm / Cụm' : 'Nhân Viên (FT)',
      width: 190,
      align: 'left',
    },
    { key: 'total', label: 'Tổng', width: 66, align: 'right' },
    { key: 'closed', label: 'Đã Đóng', width: 72, align: 'right', color: '#047857' },
    { key: 'completion_rate', label: '% Đóng', width: 72, align: 'right' },
    { key: 'pending', label: 'Tồn', width: 66, align: 'right', color: '#b45309' },
    { key: 'overdue', label: 'Quá Hạn', width: 74, align: 'right', color: '#b91c1c' },
    { key: 'closed_today', label: 'Hôm Nay', width: 74, align: 'right', color: '#047857' },
    { key: 'closed_yesterday', label: 'Hôm Qua', width: 76, align: 'right', color: '#0369a1' },
    { key: 'closed_last_7_days', label: '7 Ngày', width: 68, align: 'right' },
  ];
}

function renderSingleCanvas({
  title,
  activeMonth,
  summary,
  sections, // [{ heading, type, rows }]
  sortBy,
  sortOrder,
}) {
  const scale = 2; // Retina crispness
  const paddingX = 20;
  const paddingY = 18;
  const headerH = 74;
  const sectionHeaderH = 30;
  const theadH = 30;
  const rowH = 26;
  const sectionGap = 18;

  // Determine uniform max width across sections
  const sectionLayouts = sections.map((sec) => {
    const cols = buildSectionColumns(sec.type);
    const totalW = cols.reduce((acc, c) => acc + c.width, 0);
    return { ...sec, cols, totalW };
  });

  const tableMaxW = Math.max(760, ...sectionLayouts.map((s) => s.totalW));
  const canvasW = tableMaxW + paddingX * 2;

  let totalH = paddingY * 2 + headerH;
  sectionLayouts.forEach((sec, idx) => {
    const dataRowsCount = sec.rows.length + 1; // +1 for TỔNG CỘNG row
    totalH += sectionHeaderH + theadH + dataRowsCount * rowH;
    if (idx < sectionLayouts.length - 1) totalH += sectionGap;
  });
  totalH += 16; // footer note

  const canvas = document.createElement('canvas');
  canvas.width = canvasW * scale;
  canvas.height = totalH * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  // Background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvasW, totalH);

  // Header Card
  drawRoundRect(ctx, paddingX, paddingY, tableMaxW, headerH - 8, 8);
  ctx.fillStyle = '#f1f5f9';
  ctx.fill();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Title
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 15px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const titleStr = truncateText(ctx, `${title}${activeMonth ? ` (${activeMonth})` : ''}`, tableMaxW - 220);
  ctx.fillText(titleStr, paddingX + 14, paddingY + 21);

  // Sort badge on top-right
  const sortLabels = {
    overdue: 'Quá hạn',
    pending: 'Tồn việc',
    completion_rate: '% Đóng',
    total: 'Tổng',
    closed_yesterday: 'Đóng hôm qua',
    closed_today: 'Đóng hôm nay',
  };
  const sortBadge = `Sắp xếp: ${sortLabels[sortBy] || sortBy} (${sortOrder === 'asc' ? 'Tăng dần' : 'Giảm dần'})`;
  ctx.font = '600 11px "Segoe UI", Arial, sans-serif';
  ctx.fillStyle = '#0369a1';
  ctx.textAlign = 'right';
  ctx.fillText(sortBadge, paddingX + tableMaxW - 14, paddingY + 21);

  // Summary strip
  const sumItems = [
    { label: 'Tổng', val: summary?.total ?? 0, color: '#0284c7' },
    { label: 'Đã đóng', val: summary?.closed ?? 0, color: '#059669' },
    { label: 'Tồn', val: summary?.pending ?? 0, color: '#d97706' },
    { label: 'Quá hạn', val: summary?.overdue ?? 0, color: '#dc2626' },
    { label: 'Tỷ lệ', val: `${summary?.completion_rate ?? 0}%`, color: '#0f172a' },
    { label: 'Hôm qua', val: `+${summary?.closed_yesterday ?? 0}`, color: '#0369a1' },
    { label: 'Hôm nay', val: `+${summary?.closed_today ?? 0}`, color: '#059669' },
  ];

  let sx = paddingX + 14;
  const sy = paddingY + 46;
  ctx.textAlign = 'left';
  sumItems.forEach((it) => {
    ctx.font = '600 11px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#64748b';
    const lbl = `${it.label}: `;
    ctx.fillText(lbl, sx, sy);
    sx += ctx.measureText(lbl).width;

    ctx.font = '700 12px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = it.color;
    const valStr = String(it.val);
    ctx.fillText(valStr, sx, sy);
    sx += ctx.measureText(valStr).width + 16;
  });

  // Render Sections
  let curY = paddingY + headerH;
  const highlightKey = SORT_COL_MAP[sortBy] || null;

  sectionLayouts.forEach((sec) => {
    // Expand name column slightly if tableMaxW > sec.totalW
    const extraW = tableMaxW - sec.totalW;
    const cols = sec.cols.map((c) =>
      c.key === 'key_name' ? { ...c, width: c.width + extraW } : c
    );

    // Section heading
    ctx.fillStyle = '#0f172a';
    ctx.font = '700 13px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(sec.heading, paddingX, curY + sectionHeaderH / 2);
    curY += sectionHeaderH;

    // Table Header
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(paddingX, curY, tableMaxW, theadH);

    let cx = paddingX;
    cols.forEach((col) => {
      const isSortedCol = col.key === highlightKey;
      if (isSortedCol) {
        ctx.fillStyle = '#bae6fd';
        ctx.fillRect(cx, curY, col.width, theadH);
      }
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.strokeRect(cx, curY, col.width, theadH);

      ctx.fillStyle = isSortedCol ? '#0369a1' : '#1e293b';
      ctx.font = '700 11.5px "Segoe UI", Arial, sans-serif';
      ctx.textBaseline = 'middle';
      const arrow = isSortedCol ? (sortOrder === 'asc' ? ' ▲' : ' ▼') : '';
      const headerLabel = `${col.label}${arrow}`;
      if (col.align === 'center') {
        ctx.textAlign = 'center';
        ctx.fillText(headerLabel, cx + col.width / 2, curY + theadH / 2);
      } else if (col.align === 'right') {
        ctx.textAlign = 'right';
        ctx.fillText(headerLabel, cx + col.width - 7, curY + theadH / 2);
      } else {
        ctx.textAlign = 'left';
        ctx.fillText(headerLabel, cx + 8, curY + theadH / 2);
      }
      cx += col.width;
    });
    curY += theadH;

    // Summary Total Row (placed at top right under Table Header)
    ctx.fillStyle = '#eff6ff';
    ctx.fillRect(paddingX, curY, tableMaxW, rowH);
    let tx = paddingX;
    cols.forEach((col) => {
      ctx.strokeStyle = '#93c5fd';
      ctx.lineWidth = 1;
      ctx.strokeRect(tx, curY, col.width, rowH);

      let val = '';
      if (col.key === '_stt') val = 'Σ';
      else if (col.key === 'key_name') val = 'TỔNG CỘNG';
      else if (col.key === 'completion_rate') val = `${summary?.completion_rate ?? 0}%`;
      else val = String(summary?.[col.key] ?? 0);

      ctx.fillStyle = col.color || '#0f172a';
      ctx.font = '700 11.5px "Segoe UI", Arial, sans-serif';
      ctx.textBaseline = 'middle';
      if (col.align === 'center') {
        ctx.textAlign = 'center';
        ctx.fillText(val, tx + col.width / 2, curY + rowH / 2);
      } else if (col.align === 'right') {
        ctx.textAlign = 'right';
        ctx.fillText(val, tx + col.width - 7, curY + rowH / 2);
      } else {
        ctx.textAlign = 'left';
        ctx.fillText(val, tx + 8, curY + rowH / 2);
      }
      tx += col.width;
    });
    curY += rowH;

    // Data Rows
    sec.rows.forEach((row, rIdx) => {
      const isOverdueHigh = (row.overdue || 0) > 0;
      const bg = rIdx % 2 === 1 ? '#f8fafc' : '#ffffff';
      ctx.fillStyle = bg;
      ctx.fillRect(paddingX, curY, tableMaxW, rowH);

      let rx = paddingX;
      cols.forEach((col) => {
        if (col.key === highlightKey) {
          ctx.fillStyle = 'rgba(186, 230, 253, 0.24)';
          ctx.fillRect(rx, curY, col.width, rowH);
        }
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1;
        ctx.strokeRect(rx, curY, col.width, rowH);

        let val = '';
        let textColor = col.color || '#1e293b';
        let font = '500 11.5px "Segoe UI", Arial, sans-serif';

        if (col.key === '_stt') {
          val = row.is_other ? '-' : String(rIdx + 1);
          textColor = '#64748b';
        } else if (col.key === 'key_name') {
          if (sec.type === 'group') {
            val = row.is_other ? row.key_name : formatGroupName(row.key_name);
          } else {
            val = row.is_other
              ? row.key_name
              : (row.full_name || getUserFullName(row.key_name) || row.key_name);
          }
          font = '600 11.5px "Segoe UI", Arial, sans-serif';
        } else if (col.key === 'completion_rate') {
          const rate = row.completion_rate ?? 0;
          val = `${rate}%`;
          textColor = rate >= 80 ? '#047857' : rate < 50 ? '#dc2626' : '#0369a1';
          font = '700 11.5px "Segoe UI", Arial, sans-serif';
        } else if (col.key === 'overdue') {
          const ov = row.overdue ?? 0;
          val = String(ov);
          textColor = ov > 0 ? '#dc2626' : '#94a3b8';
          font = ov > 0 ? '700 11.5px "Segoe UI", Arial, sans-serif' : '500 11.5px "Segoe UI", Arial, sans-serif';
        } else if (col.key === 'closed_today' || col.key === 'closed_yesterday') {
          const n = row[col.key] ?? 0;
          val = n > 0 ? `+${n}` : '0';
          textColor = n > 0 ? (col.color || '#047857') : '#94a3b8';
          if (n > 0) font = '700 11.5px "Segoe UI", Arial, sans-serif';
        } else {
          val = String(row[col.key] ?? 0);
          if (col.key === 'total' || col.key === 'pending') {
            font = '700 11.5px "Segoe UI", Arial, sans-serif';
          }
        }

        // Highlight overdue cell faintly if high
        if (col.key === 'overdue' && isOverdueHigh && !row.is_other) {
          ctx.fillStyle = 'rgba(239, 68, 68, 0.08)';
          ctx.fillRect(rx + 1, curY + 1, col.width - 2, rowH - 2);
        }

        ctx.fillStyle = textColor;
        ctx.font = font;
        ctx.textBaseline = 'middle';
        const textToDraw = truncateText(ctx, val, col.width - 12);

        if (col.align === 'center') {
          ctx.textAlign = 'center';
          ctx.fillText(textToDraw, rx + col.width / 2, curY + rowH / 2);
        } else if (col.align === 'right') {
          ctx.textAlign = 'right';
          ctx.fillText(textToDraw, rx + col.width - 7, curY + rowH / 2);
        } else {
          ctx.textAlign = 'left';
          ctx.fillText(textToDraw, rx + 8, curY + rowH / 2);
        }
        rx += col.width;
      });

      curY += rowH;
    });

    curY += sectionGap;
  });

  return canvas;
}

/**
 * Generates PNG previews & Blobs from dataset according to imageMode.
 * @param {object} dataset - Output from /api/autodidong/data or /generate
 * @param {object} options - { imageMode: 'merged'|'split'|'group_only'|'emp_only'|'none', maxEmpRows: number }
 */
export async function generateReportImages(dataset, options = {}) {
  const { imageMode = 'merged', maxEmpRows = 25 } = options;
  if (!dataset || imageMode === 'none') return [];

  const title = dataset.report_title || 'Báo Cáo';
  const activeMonth = dataset.active_month || '';
  const summary = dataset.summary || {};
  const sortBy = dataset.sort_by || 'overdue';
  const sortOrder = dataset.sort_order || 'desc';

  const groupRows = (dataset.by_group || []).filter((r) => (r.total || 0) > 0 || (r.pending || 0) > 0);
  const allEmpRows = (dataset.by_employee || []).filter((r) => (r.total || 0) > 0 || (r.pending || 0) > 0);
  const empRows = maxEmpRows > 0 ? allEmpRows.slice(0, maxEmpRows) : allEmpRows;

  const groupSec = {
    heading: `THEO NHÓM / CỤM (${groupRows.length})`,
    type: 'group',
    rows: groupRows,
  };
  const empSec = {
    heading:
      maxEmpRows > 0 && allEmpRows.length > maxEmpRows
        ? `THEO NHÂN VIÊN (TOP ${empRows.length}/${allEmpRows.length})`
        : `THEO NHÂN VIÊN (${empRows.length})`,
    type: 'employee',
    rows: empRows,
  };

  const results = [];

  if (imageMode === 'merged') {
    const canvas = renderSingleCanvas({
      title,
      activeMonth,
      summary,
      sections: [groupSec, empSec],
      sortBy,
      sortOrder,
    });
    const blob = await canvasToBlob(canvas);
    results.push({
      filename: 'bao_cao_tong_hop.png',
      label: 'Ảnh ghép Nhóm/Cụm & Nhân viên',
      dataUrl: canvas.toDataURL('image/png'),
      blob,
      width: canvas.width / 2,
      height: canvas.height / 2,
    });
  } else if (imageMode === 'split') {
    const cGroup = renderSingleCanvas({
      title: `${title} - Nhóm / Cụm`,
      activeMonth,
      summary,
      sections: [groupSec],
      sortBy,
      sortOrder,
    });
    const bGroup = await canvasToBlob(cGroup);
    results.push({
      filename: '1_nhom_cum.png',
      label: 'Ảnh 1: Theo Nhóm / Cụm',
      dataUrl: cGroup.toDataURL('image/png'),
      blob: bGroup,
      width: cGroup.width / 2,
      height: cGroup.height / 2,
    });

    const cEmp = renderSingleCanvas({
      title: `${title} - Nhân Viên (FT)`,
      activeMonth,
      summary,
      sections: [empSec],
      sortBy,
      sortOrder,
    });
    const bEmp = await canvasToBlob(cEmp);
    results.push({
      filename: '2_nhan_vien.png',
      label: 'Ảnh 2: Theo Nhân viên (FT)',
      dataUrl: cEmp.toDataURL('image/png'),
      blob: bEmp,
      width: cEmp.width / 2,
      height: cEmp.height / 2,
    });
  } else if (imageMode === 'group_only') {
    const cGroup = renderSingleCanvas({
      title: `${title} - Nhóm / Cụm`,
      activeMonth,
      summary,
      sections: [groupSec],
      sortBy,
      sortOrder,
    });
    const bGroup = await canvasToBlob(cGroup);
    results.push({
      filename: 'nhom_cum.png',
      label: 'Ảnh Theo Nhóm / Cụm',
      dataUrl: cGroup.toDataURL('image/png'),
      blob: bGroup,
      width: cGroup.width / 2,
      height: cGroup.height / 2,
    });
  } else if (imageMode === 'emp_only') {
    const cEmp = renderSingleCanvas({
      title: `${title} - Nhân Viên (FT)`,
      activeMonth,
      summary,
      sections: [empSec],
      sortBy,
      sortOrder,
    });
    const bEmp = await canvasToBlob(cEmp);
    results.push({
      filename: 'nhan_vien.png',
      label: 'Ảnh Theo Nhân viên (FT)',
      dataUrl: cEmp.toDataURL('image/png'),
      blob: bEmp,
      width: cEmp.width / 2,
      height: cEmp.height / 2,
    });
  }

  return results;
}
