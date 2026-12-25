import {
  DT_STYLE_TOPICS,
  type DtExam,
  type DtStyleItem,
  type DtStyleTopic,
  type DtStyleTrade,
} from "@pkb/contracts";
import { type FormEvent, useState } from "react";
import { errorMessage } from "@/shared/http";
import {
  Alert,
  EmptyState,
  Loading,
  ProgressBar,
  Section,
} from "@/shared/ui/kit";
import { Button, cx, Select, Textarea } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import {
  ago,
  coin,
  dtApi,
  formatPx,
  useDtMutation,
  useDtStyle,
  vnTime,
} from "../api";

const TOPIC: Record<DtStyleTopic, string> = {
  coin: "Which coins",
  entry: "When to buy",
  size: "How much",
  tp: "Take profit",
  dca: "Buying lower (DCA)",
  exit: "Selling",
  stay_out: "When to stay out",
};
const STATE: Record<string, { label: string; tone: string }> = {
  confirmed: { label: "You confirmed it", tone: "tone-green" },
  edited: { label: "Your words", tone: "tone-blue" },
  rejected: { label: "Wrong", tone: "tone-red" },
  draft: { label: "Not checked", tone: "tone-gray" },
};
const onError = (e: unknown) => toast(errorMessage(e), "error");

function Trades({ label, list }: { label: string; list: DtStyleTrade[] }) {
  if (!list.length) return null;
  const shown = list.slice(-6);
  return (
    <span
      title={list.map((t) => `${coin(t.symbol)} ${vnTime(t.at)}`).join("\n")}
    >
      {label} {list.length} {list.length === 1 ? "trade" : "trades"}:{" "}
      {shown
        .map((t) => `${coin(t.symbol)} ${vnTime(t.at).slice(0, 5)}`)
        .join(", ")}
      {list.length > shown.length ? "…" : ""}
    </span>
  );
}

function Question({ q }: { q: DtStyleItem }) {
  const save = useDtMutation(dtApi.stylePatch);
  const [text, setText] = useState(q.answer);
  return (
    <li className="space-y-2 py-3">
      <p className="text-sm">{q.text}</p>
      <p className="text-xs text-fg-muted">
        <Trades label="About" list={q.fits} />
      </p>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <Textarea
          rows={2}
          maxLength={1000}
          className="flex-1"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Your answer"
          aria-label={`Answer: ${q.text}`}
        />
        <Button
          size="sm"
          variant="primary"
          disabled={!text.trim() || text.trim() === q.answer || save.isPending}
          onClick={() =>
            save.mutate({ id: q.id, answer: text.trim() }, { onError })
          }
        >
          Answer
        </Button>
      </div>
    </li>
  );
}

function Rule({ r }: { r: DtStyleItem }) {
  const save = useDtMutation(dtApi.stylePatch);
  const remove = useDtMutation(dtApi.styleRemove);
  const [edit, setEdit] = useState<string | null>(null);
  const set = (state: "draft" | "confirmed" | "rejected") =>
    save.mutate({ id: r.id, state }, { onError });
  return (
    <li className="space-y-1.5 py-3">
      {edit !== null ? (
        <div className="space-y-2">
          <Textarea
            rows={3}
            maxLength={1000}
            value={edit}
            onChange={(e) => setEdit(e.target.value)}
            aria-label="Rule"
          />
          <div className="flex justify-end gap-1.5">
            <Button size="sm" variant="ghost" onClick={() => setEdit(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!edit.trim() || save.isPending}
              onClick={() =>
                save.mutate(
                  { id: r.id, text: edit.trim() },
                  { onSuccess: () => setEdit(null), onError },
                )
              }
            >
              Save
            </Button>
          </div>
        </div>
      ) : (
        <p
          className={cx(
            "text-sm",
            r.state === "rejected" && "text-fg-subtle line-through",
          )}
        >
          {r.text}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-fg-muted">
        <span className={cx("chip", STATE[r.state]?.tone)}>
          {STATE[r.state]?.label}
        </span>
        <Trades label="Seen in" list={r.fits} />
        <Trades label="Against:" list={r.against} />
        <span className="flex-1" />
        {edit === null && (
          <span className="flex gap-1">
            {r.state === "draft" ? (
              <>
                <Button
                  size="sm"
                  onClick={() => set("confirmed")}
                  disabled={save.isPending}
                >
                  Right
                </Button>
                <Button
                  size="sm"
                  onClick={() => set("rejected")}
                  disabled={save.isPending}
                >
                  Wrong
                </Button>
              </>
            ) : r.state === "edited" ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={remove.isPending}
                onClick={() => remove.mutate(r.id, { onError })}
              >
                Delete
              </Button>
            ) : (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => set("draft")}
                disabled={save.isPending}
              >
                Undo
              </Button>
            )}
            {r.state !== "rejected" && (
              <Button size="sm" variant="ghost" onClick={() => setEdit(r.text)}>
                Edit
              </Button>
            )}
          </span>
        )}
      </div>
    </li>
  );
}

function AddRule() {
  const add = useDtMutation(dtApi.styleAdd);
  const [topic, setTopic] = useState<DtStyleTopic>("entry");
  const [text, setText] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    add.mutate(
      { topic, text: text.trim() },
      { onSuccess: () => setText(""), onError },
    );
  };
  return (
    <form
      onSubmit={submit}
      className="card flex flex-col gap-2 p-4 sm:flex-row sm:items-end"
    >
      <Select
        className="sm:w-44"
        aria-label="About"
        value={topic}
        onChange={(e) => setTopic(e.target.value as DtStyleTopic)}
      >
        {DT_STYLE_TOPICS.map((t) => (
          <option key={t} value={t}>
            {TOPIC[t]}
          </option>
        ))}
      </Select>
      <Textarea
        rows={1}
        maxLength={1000}
        className="flex-1"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="A rule of yours, in your own words"
        aria-label="New rule"
      />
      <Button type="submit" size="sm" disabled={!text.trim() || add.isPending}>
        Add rule
      </Button>
    </form>
  );
}

function Test({ e }: { e: DtExam }) {
  const same = e.pick === e.symbol;
  return (
    <li className="space-y-1 py-2.5 text-[13px]">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className={cx("chip", same ? "tone-green" : "tone-gray")}>
          {same ? "Same coin" : "Different"}
        </span>
        <span className="text-xs text-fg-muted">{vnTime(e.at)}</span>
        <span className="tabular-nums">
          You: {coin(e.symbol)} at {formatPx(e.yours.price)}
          {e.yours.tp != null && `, TP ${formatPx(e.yours.tp)}`}
        </span>
        <span className="tabular-nums text-fg-muted">
          Claude:{" "}
          {e.pick
            ? `${coin(e.pick)} at ${formatPx(e.entry)}${e.tp != null ? `, TP ${formatPx(e.tp)}` : ""}`
            : "nothing"}
        </span>
      </p>
      <p className="text-xs text-fg-muted">{e.why}</p>
    </li>
  );
}

/**
 * My style: how far Claude is from trading like you (reasons written, tests on trades it had not seen), its questions,
 * and the rules it drew from the Journal, each with the trades behind it, to confirm, correct or throw out.
 */
export function StyleTab({ onJournal }: { onJournal: () => void }) {
  const q = useDtStyle();
  if (q.isLoading) return <Loading />;
  if (q.error || !q.data)
    return <Alert>Could not load your style: {errorMessage(q.error)}</Alert>;
  const { summary, items, buys, exams } = q.data;
  const rules = items.filter((x) => x.kind === "rule");
  const open = items.filter(
    (x) => x.kind === "question" && x.state === "draft",
  );
  const answered = items.filter(
    (x) => x.kind === "question" && x.state === "answered",
  );
  const s = exams.last30;

  return (
    <div className="space-y-5">
      <div className="grid gap-3 md:grid-cols-2">
        <div className="card space-y-2 p-4">
          <p className="text-[13px] font-medium text-fg-muted">
            Trades with your reason
          </p>
          <p className="text-2xl font-semibold tabular-nums">
            {buys.noted}{" "}
            <span className="text-sm font-normal text-fg-muted">
              of {buys.needed} needed
            </span>
          </p>
          <ProgressBar
            value={buys.noted / buys.needed}
            tone={buys.noted >= buys.needed ? "success" : "accent"}
          />
          <p className="text-xs text-fg-muted">
            {buys.noted >= buys.needed
              ? "Enough for Claude to buy like you on the coins you switch on in Setup."
              : "Until then Claude places no buys on its own, even on coins switched on."}{" "}
            {buys.total > buys.noted && (
              <button
                type="button"
                className="text-accent-text hover:underline"
                onClick={onJournal}
              >
                {buys.total - buys.noted} without a reason
              </button>
            )}
          </p>
        </div>
        <div className="card space-y-2 p-4">
          <p className="text-[13px] font-medium text-fg-muted">
            Same coin as you, last {s.tests || 30} tests
          </p>
          <p className="text-2xl font-semibold tabular-nums">
            {s.tests ? `${s.hits} of ${s.tests}` : "No tests yet"}
          </p>
          <p className="text-xs text-fg-muted">
            {s.tests
              ? `Guessing would get about ${s.chance}.${s.entryOff != null ? ` When the coin was the same, its buy price was typically ${s.entryOff}% from yours${s.tpOff != null ? ` and its TP ${s.tpOff}%` : ""}.` : ""}`
              : "Each evening Claude is shown several coins as they were when you bought one of them, and has to say which one, at what price and TP, before it learns from the trade."}
          </p>
        </div>
      </div>

      {open.length > 0 && (
        <Section
          title="Claude asks"
          description="What it could not tell from your trades. Your answers count more than anything it works out."
        >
          <ul className="card divide-y divide-line px-4">
            {open.map((x) => (
              <Question key={x.id} q={x} />
            ))}
          </ul>
        </Section>
      )}

      {summary ? (
        <Section
          title="How you trade, as Claude sees it"
          description={`From ${summary.trades} trades, ${ago(summary.at)}`}
        >
          <p className="card whitespace-pre-wrap p-4 text-sm">{summary.text}</p>
        </Section>
      ) : (
        <EmptyState
          icon="sparkles"
          title="Nothing learned yet"
          description="Claude reads your Journal every evening. Write why you bought in the order form, or afterwards in Journal."
          action={
            <Button size="sm" onClick={onJournal}>
              Open Journal
            </Button>
          }
        />
      )}

      <Section
        title="Rules"
        description="Claude trades by these. It rewrites its unchecked ones as it learns, and never touches the ones you confirmed, changed or marked wrong."
      >
        {DT_STYLE_TOPICS.map((t) => {
          const list = rules.filter((r) => r.topic === t);
          return list.length ? (
            <div key={t} className="card px-4 py-1">
              <h3 className="pt-3 text-xs font-semibold text-fg-muted">
                {TOPIC[t]}
              </h3>
              <ul className="divide-y divide-line">
                {list.map((r) => (
                  <Rule key={r.id} r={r} />
                ))}
              </ul>
            </div>
          ) : null;
        })}
        <AddRule />
      </Section>

      {answered.length > 0 && (
        <details className="card p-4">
          <summary className="cursor-pointer text-sm font-medium">
            Your answers ({answered.length})
          </summary>
          <ul className="divide-y divide-line">
            {answered.map((x) => (
              <Question key={x.id} q={x} />
            ))}
          </ul>
        </details>
      )}
      {exams.recent.length > 0 && (
        <details className="card p-4">
          <summary className="cursor-pointer text-sm font-medium">
            Tests, trade by trade
          </summary>
          <ul className="divide-y divide-line">
            {exams.recent.map((e) => (
              <Test key={e.orderId} e={e} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
