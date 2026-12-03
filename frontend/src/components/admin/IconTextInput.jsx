import React from 'react';
import { X } from 'lucide-react';

const QUICK_PRESETS = ['⚡', '❄️', '🌀', '🔥', '📌', 'HOT', 'MỚI', 'ƯU TIÊN', 'CĐ', 'NT'];

/**
 * Shared input allowing admin to set a custom icon (emoji) or short text label for a report card/table.
 */
export default function IconTextInput({
  value = '',
  onChange,
  label = 'Icon hoặc Text hiển thị cho bảng (Tùy chọn)',
  placeholder = 'VD: ⚡, 🔥, HOT, ƯU TIÊN... (để trống nếu không hiện)',
  compact = false,
}) {
  const cleanVal = (value || '').trim();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? '5px' : '6px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
        <label
          style={{
            fontSize: compact ? '0.73rem' : '0.78rem',
            fontWeight: 700,
            color: 'var(--text-secondary)',
            letterSpacing: '0.03em',
          }}
        >
          {label}
        </label>

        {cleanVal ? (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '0.72rem',
              color: 'var(--text-muted)',
            }}
          >
            Xem trước:
            <span
              style={{
                padding: '1px 7px',
                borderRadius: '5px',
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-primary)',
                fontWeight: 700,
                fontSize: '0.74rem',
              }}
            >
              {cleanVal}
            </span>
          </span>
        ) : (
          <span style={{ fontSize: '0.71rem', color: 'var(--text-muted)' }}>
            Không hiển thị icon/nhãn
          </span>
        )}
      </div>

      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
        <input
          type="text"
          className="select-filter"
          maxLength={60}
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          style={{
            width: '100%',
            padding: compact ? '6px 28px 6px 9px' : '8px 32px 8px 12px',
            fontSize: compact ? '0.8rem' : '0.86rem',
          }}
        />
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            title="Xóa icon/text (không hiển thị)"
            style={{
              position: 'absolute',
              right: '6px',
              background: 'transparent',
              border: 'none',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              padding: '2px',
              display: 'flex',
              alignItems: 'center',
              borderRadius: '4px',
            }}
          >
            <X size={14} />
          </button>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginRight: '2px' }}>Gợi ý nhanh:</span>
        {QUICK_PRESETS.map((preset) => {
          const active = cleanVal === preset;
          return (
            <button
              key={preset}
              type="button"
              onClick={() => onChange(active ? '' : preset)}
              style={{
                padding: '1px 7px',
                fontSize: '0.71rem',
                fontWeight: 700,
                borderRadius: '5px',
                cursor: 'pointer',
                border: active ? '1px solid var(--brand-primary)' : '1px solid var(--border-color)',
                background: active ? 'var(--brand-light)' : 'var(--bg-secondary)',
                color: active ? 'var(--brand-primary)' : 'var(--text-secondary)',
                transition: 'all 0.12s ease',
              }}
            >
              {preset}
            </button>
          );
        })}
      </div>
    </div>
  );
}
