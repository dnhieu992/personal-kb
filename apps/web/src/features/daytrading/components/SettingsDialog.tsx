import type { DtWatchlistItem } from "@pkb/contracts";
import { Dialog } from "@/shared/ui/dialog";
import { AgentTokens } from "./AgentTokens";
import { LessonsList } from "./LessonsList";
import { Watchlist } from "./Watchlist";

function Part({
  title,
  hint,
  children,
}: {
  title: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="text-xs text-fg-muted">{hint}</p>
      </div>
      {children}
    </section>
  );
}

/** Everything that is not the orders: coins, the agent's lessons, its connection. */
export function SettingsDialog({
  open,
  onClose,
  watchlist,
  pendingLessons,
}: {
  open: boolean;
  onClose: () => void;
  watchlist: DtWatchlistItem[];
  pendingLessons: number;
}) {
  return (
    <Dialog open={open} onClose={onClose} wide>
      <div className="space-y-8 p-6">
        <h2 className="text-base font-semibold">Settings</h2>
        <Part
          title="Watchlist"
          hint="The agent makes one order per coin every morning."
        >
          <Watchlist items={watchlist} />
        </Part>
        <Part
          title={`Lessons${pendingLessons ? ` (${pendingLessons})` : ""}`}
          hint="Suggested by the agent from past orders; approved ones go into the notebook it reads."
        >
          <LessonsList />
        </Part>
        <Part
          title="Agent connection"
          hint="The Day Trader agent in studio-hq calls this app with a token."
        >
          <AgentTokens />
        </Part>
      </div>
    </Dialog>
  );
}
