import { useState } from "react";
import { Icon } from "@/shared/ui/icons";
import { cx } from "@/shared/ui/primitives";
import { coin } from "../../api";
import { CoinChartDialog } from "./CoinChartDialog";

/**
 * A coin's name with a chart button that opens its CoinChartDialog: drop it in any table or card.
 * `orderId`: the order the row is about (its buy is marked larger and kept in view).
 */
export function CoinName({
  symbol,
  orderId,
  className,
}: {
  symbol: string;
  orderId?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    // a row that toggles on click (Positions) must not see clicks on the button or in the dialog
    <span
      className={cx("inline-flex items-center gap-1", className)}
      onClick={(e) => e.stopPropagation()}
    >
      <span className="font-semibold">{coin(symbol)}</span>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded p-1 text-fg-subtle hover:bg-muted hover:text-accent-text"
        aria-label={`${coin(symbol)} chart`}
        title={`${coin(symbol)} chart: W1 to M5, your open buys, SR channels`}
      >
        <Icon name="chart" className="h-3.5 w-3.5" />
      </button>
      {open && (
        <CoinChartDialog
          symbol={symbol}
          orderId={orderId}
          onClose={() => setOpen(false)}
        />
      )}
    </span>
  );
}
