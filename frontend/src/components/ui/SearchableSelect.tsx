import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import clsx from "clsx";

export interface SearchableOption {
  value: string;
  label: string;
  /** Smaller second line (e.g. city / phone). */
  hint?: string;
  /** Extra text that should match the search but is not shown. */
  keywords?: string;
}

interface SearchableSelectProps {
  options: SearchableOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  emptyText?: string;
  disabled?: boolean;
  /** Lets the user clear the selection with an X. */
  clearable?: boolean;
  className?: string;
}

const inputClasses =
  "w-full rounded-lg border border-brand-200 bg-white py-2 pl-3 pr-14 text-sm text-ink-900 placeholder:text-ink-300 focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100 disabled:bg-ink-100/40";

/** Type-to-search dropdown: suggestions narrow as you type; arrow keys + Enter pick, Escape closes. */
export function SearchableSelect({
  options,
  value,
  onChange,
  placeholder = "Type to search...",
  emptyText = "No matches",
  disabled,
  clearable,
  className,
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const selected = options.find((o) => o.value === value);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    const starts: SearchableOption[] = [];
    const contains: SearchableOption[] = [];
    for (const o of options) {
      const hay = `${o.label} ${o.hint ?? ""} ${o.keywords ?? ""}`.toLowerCase();
      if (o.label.toLowerCase().startsWith(q)) starts.push(o);
      else if (hay.includes(q)) contains.push(o);
    }
    return [...starts, ...contains];
  }, [options, query]);

  useEffect(() => setActive(0), [query, open]);

  useEffect(() => {
    function onDown(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  useEffect(() => {
    if (!open) return;
    listRef.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  function pick(option: SearchableOption) {
    onChange(option.value);
    setOpen(false);
    setQuery("");
  }

  return (
    <div ref={containerRef} className={clsx("relative", className)}>
      <input
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        autoComplete="off"
        disabled={disabled}
        value={open ? query : (selected?.label ?? "")}
        placeholder={selected && !open ? undefined : placeholder}
        className={inputClasses}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((i) => Math.min(filtered.length - 1, i + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => Math.max(0, i - 1));
          } else if (e.key === "Enter") {
            if (open && filtered[active]) {
              e.preventDefault();
              pick(filtered[active]);
            }
          } else if (e.key === "Escape") {
            setOpen(false);
            setQuery("");
          }
        }}
      />
      <div className="pointer-events-none absolute inset-y-0 right-2 flex items-center gap-1 text-ink-300">
        {clearable && value && !disabled && (
          <button
            type="button"
            tabIndex={-1}
            aria-label="Clear selection"
            className="pointer-events-auto rounded p-0.5 hover:text-ink-700"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onChange("");
              setQuery("");
            }}
          >
            <X className="h-4 w-4" />
          </button>
        )}
        <ChevronDown className="h-4 w-4" />
      </div>

      {open && !disabled && (
        <ul
          ref={listRef}
          role="listbox"
          className="absolute left-0 right-0 z-30 mt-1 max-h-64 overflow-y-auto rounded-xl border border-brand-100 bg-white py-1 shadow-lg"
        >
          {filtered.length === 0 && <li className="px-3 py-2 text-xs text-ink-500">{emptyText}</li>}
          {filtered.map((option, index) => (
            <li
              key={option.value}
              role="option"
              aria-selected={option.value === value}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(option)}
              onMouseEnter={() => setActive(index)}
              className={clsx(
                "cursor-pointer px-3 py-1.5 text-sm",
                index === active ? "bg-brand-50" : "",
                option.value === value ? "font-semibold text-brand-700" : "text-ink-900"
              )}
            >
              <div>{option.label}</div>
              {option.hint && <div className="text-[11px] text-ink-500">{option.hint}</div>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
