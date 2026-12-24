import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Search, X } from 'lucide-react';

const normStr = (v) => String(v || '').trim().toLowerCase();

const SearchSelect = ({
  value = '',
  options = [],
  onChange,
  placeholder = 'Search...',
  allOptionLabel = '',
  emptyText = 'No matches',
  disabled = false,
  className = '',
  inputClassName = ''
}) => {
  const normalizedOptions = useMemo(
    () =>
      (options || []).map((opt) =>
        typeof opt === 'string'
          ? { value: opt, label: opt, sublabel: '' }
          : {
              value: opt.value ?? opt.label ?? '',
              label: opt.label ?? String(opt.value ?? ''),
              sublabel: opt.sublabel || '',
              raw: opt.raw ?? opt
            }
      ),
    [options]
  );

  const selectedLabel = useMemo(() => {
    if (!value) return '';
    const match = normalizedOptions.find(
      (opt) => normStr(opt.value) === normStr(value) || normStr(opt.label) === normStr(value)
    );
    return match ? match.label : String(value);
  }, [normalizedOptions, value]);

  const [query, setQuery] = useState(selectedLabel);
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [menuPos, setMenuPos] = useState({ top: 0, bottom: undefined, left: 0, width: 220, maxHeight: 224 });

  const containerRef = useRef(null);
  const inputRef = useRef(null);
  const menuRef = useRef(null);

  // Sync display text whenever external value changes (e.g., reset, autofill, copy prev row)
  useEffect(() => {
    setQuery(selectedLabel);
  }, [selectedLabel]);

  const filteredOptions = useMemo(() => {
    const q = normStr(query);
    const list =
      !q || (open && normStr(selectedLabel) === q)
        ? normalizedOptions
        : normalizedOptions.filter(
            (opt) => normStr(opt.label).includes(q) || normStr(opt.sublabel).includes(q)
          );

    if (allOptionLabel && (!q || normStr(allOptionLabel).includes(q) || normStr(selectedLabel) === q)) {
      return [{ value: '', label: allOptionLabel, sublabel: '', isAllOption: true }, ...list];
    }
    return list;
  }, [normalizedOptions, query, open, selectedLabel, allOptionLabel]);

  const updateMenuPos = () => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const width = Math.min(Math.max(200, rect.width), window.innerWidth - 24);
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openAbove = spaceBelow < 220 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(224, (openAbove ? spaceAbove : spaceBelow) - 16));
    setMenuPos({
      top: openAbove ? undefined : rect.bottom + 4,
      bottom: openAbove ? window.innerHeight - rect.top + 4 : undefined,
      left,
      width,
      maxHeight
    });
  };

  useEffect(() => {
    if (!open) return;
    updateMenuPos();

    const handleOutside = (e) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target) &&
        menuRef.current &&
        !menuRef.current.contains(e.target)
      ) {
        setOpen(false);
        setQuery(selectedLabel);
      }
    };
    const handleScrollOrResize = (e) => {
      if (menuRef.current && e?.target && menuRef.current.contains(e.target)) return;
      updateMenuPos();
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [open, selectedLabel]);

  const selectOption = (opt) => {
    if (!opt) return;
    if (opt.isAllOption) {
      setQuery('');
      setOpen(false);
      if (typeof onChange === 'function') {
        onChange(null);
      }
      return;
    }
    setQuery(opt.label);
    setOpen(false);
    if (typeof onChange === 'function') {
      onChange(opt);
    }
  };

  const handleClear = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setQuery('');
    setOpen(false);
    if (typeof onChange === 'function') {
      onChange(null);
    }
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
      <input
        ref={inputRef}
        type="text"
        autoComplete="off"
        disabled={disabled}
        value={query}
        placeholder={placeholder}
        onFocus={() => {
          if (disabled) return;
          setOpen(true);
          setHighlightIdx(0);
        }}
        onChange={(e) => {
          const val = e.target.value;
          setQuery(val);
          setOpen(true);
          setHighlightIdx(0);
          if (!val.trim() && value && typeof onChange === 'function') {
            onChange(null);
          }
        }}
        onBlur={() => {
          setTimeout(() => {
            if (
              document.activeElement !== inputRef.current &&
              !(menuRef.current && menuRef.current.contains(document.activeElement))
            ) {
              setOpen(false);
              setQuery((curr) => (curr.trim() ? selectedLabel : ''));
            }
          }, 120);
        }}
        onKeyDown={(e) => {
          if (!open) {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setOpen(true);
              setHighlightIdx(0);
            }
            return;
          }
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (filteredOptions.length > 0) {
              setHighlightIdx((prev) => (prev + 1) % filteredOptions.length);
            }
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (filteredOptions.length > 0) {
              setHighlightIdx(
                (prev) => (prev - 1 + filteredOptions.length) % filteredOptions.length
              );
            }
          } else if (e.key === 'Enter') {
            if (filteredOptions.length > 0) {
              e.preventDefault();
              selectOption(filteredOptions[highlightIdx] || filteredOptions[0]);
            }
          } else if (e.key === 'Escape') {
            setOpen(false);
            setQuery(selectedLabel);
          }
        }}
        className={`w-full pl-8 pr-7 py-1.5 bg-black border border-white/10 rounded-lg text-white text-xs placeholder:text-zinc-500 focus:outline-none focus:border-primary disabled:opacity-50 ${inputClassName}`}
      />

      {query && !disabled && (
        <button
          type="button"
          onMouseDown={handleClear}
          tabIndex={-1}
          aria-label="Clear"
          className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            data-search-select-menu="true"
            style={{
              ...(menuPos.top !== undefined ? { top: `${menuPos.top}px` } : {}),
              ...(menuPos.bottom !== undefined ? { bottom: `${menuPos.bottom}px` } : {}),
              left: `${menuPos.left}px`,
              width: `${menuPos.width}px`,
              maxHeight: `${menuPos.maxHeight}px`
            }}
            className="fixed z-[10050] overflow-y-auto bg-[#121216] border border-white/15 rounded-xl shadow-2xl divide-y divide-white/5 text-white"
          >
            {filteredOptions.length > 0 ? (
              filteredOptions.map((opt, idx) => {
                const isSelected = opt.isAllOption
                  ? !value
                  : normStr(opt.value) === normStr(value) || normStr(opt.label) === normStr(value);
                return (
                  <button
                    key={`${opt.value}_${idx}`}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      selectOption(opt);
                    }}
                    onMouseEnter={() => setHighlightIdx(idx)}
                    className={`w-full text-left px-3 py-2 text-xs transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                      idx === highlightIdx
                        ? 'bg-primary/20 text-primary'
                        : isSelected
                        ? 'bg-white/10 text-white font-semibold'
                        : 'text-zinc-200 hover:bg-white/5'
                    }`}
                  >
                    <span className="truncate">{opt.label}</span>
                    {opt.sublabel && (
                      <span className="text-[10px] text-zinc-400 font-mono shrink-0">
                        {opt.sublabel}
                      </span>
                    )}
                  </button>
                );
              })
            ) : (
              <div className="px-3 py-2.5 text-xs text-zinc-500">{emptyText}</div>
            )}
          </div>,
          document.body
        )}
    </div>
  );
};

export default SearchSelect;
