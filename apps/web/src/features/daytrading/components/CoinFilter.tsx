import { useId, useState } from "react";
import { Icon } from "@/shared/ui/icons";
import { cx, Input } from "@/shared/ui/primitives";
import { coin } from "../api";

/** What the box holds: text typed (any coin containing it), or a coin picked from the suggestions (that one only). */
export interface CoinQuery {
  text: string;
  picked: boolean;
}
export const NO_COIN_QUERY: CoinQuery = { text: "", picked: false };

const norm = (s: string) => s.trim().toUpperCase().replace(/USDT$/, "");

export function matchesCoin(symbol: string, q: CoinQuery): boolean {
  const text = norm(q.text);
  return q.picked ? coin(symbol) === text : coin(symbol).includes(text);
}

/** Coins containing the text, those starting with it first, then A→Z. */
function suggest(symbols: string[], text: string): string[] {
  const t = norm(text);
  return symbols
    .map(coin)
    .filter((c) => c.includes(t))
    .sort(
      (a, b) =>
        Number(b.startsWith(t)) - Number(a.startsWith(t)) || a.localeCompare(b),
    );
}

/**
 * Filters a list by coin name, with suggestions: ↑ ↓ move, Enter picks (the first one if none is marked), Esc closes
 * the suggestions, then clears the box.
 */
export function CoinFilter({
  symbols,
  value,
  onChange,
}: {
  symbols: string[];
  value: CoinQuery;
  onChange: (q: CoinQuery) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  // a coin picked: opening again offers every coin, to switch to another
  const items = suggest(symbols, value.picked ? "" : value.text);
  const shown = open && items.length > 0;

  const show = (on: boolean) => {
    setOpen(on);
    setActive(-1);
  };
  const pick = (c: string) => {
    onChange({ text: c, picked: true });
    show(false);
  };
  const clear = () => {
    onChange(NO_COIN_QUERY);
    show(false);
  };
  const mark = (i: number) => {
    setActive(i);
    document.getElementById(`${id}-${i}`)?.scrollIntoView({ block: "nearest" });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!shown) return show(true);
      const step = e.key === "ArrowDown" ? 1 : -1;
      mark(
        active < 0
          ? step > 0
            ? 0
            : items.length - 1
          : (active + step + items.length) % items.length,
      );
    } else if (e.key === "Enter") {
      const c = items[Math.max(active, 0)];
      if (shown && c && (active >= 0 || norm(value.text))) {
        e.preventDefault();
        pick(c);
      }
    } else if (e.key === "Escape") {
      if (shown) show(false);
      else if (value.text) clear();
    }
  };

  return (
    <div className="relative w-full sm:w-56">
      <Icon
        name="search"
        className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-subtle"
      />
      <Input
        role="combobox"
        aria-label="Filter by coin"
        aria-autocomplete="list"
        aria-expanded={shown}
        aria-controls={`${id}-list`}
        aria-activedescendant={
          shown && active >= 0 ? `${id}-${active}` : undefined
        }
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        placeholder="Filter by coin"
        className="pl-8 pr-8"
        value={value.text}
        onChange={(e) => {
          onChange({ text: e.target.value, picked: false });
          show(true);
        }}
        onFocus={() => show(true)}
        onClick={() => !open && show(true)}
        onBlur={() => show(false)}
        onKeyDown={onKeyDown}
      />
      {value.text && (
        <button
          type="button"
          aria-label="Clear the filter"
          title="Clear the filter"
          onClick={clear}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-fg-subtle hover:bg-muted hover:text-fg"
        >
          <Icon name="x" className="h-3.5 w-3.5" />
        </button>
      )}
      {shown && (
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-label="Coins"
          // keeps the focus in the box, so a click lands before the blur closes the list
          onMouseDown={(e) => e.preventDefault()}
          className="popover absolute left-0 right-0 top-full z-30 mt-1 max-h-60 overflow-y-auto"
        >
          {items.map((c, i) => (
            <li
              key={c}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              // move, not enter: the list scrolling under a still mouse must not take the mark from the keys
              onMouseMove={() => i !== active && setActive(i)}
              onClick={() => pick(c)}
              className={cx(
                "menu-item cursor-pointer",
                i === active && "bg-muted text-fg",
              )}
            >
              {c}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
