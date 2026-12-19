import type { DtNote } from "@pkb/contracts";
import { useState } from "react";
import { errorMessage } from "@/shared/http";
import { Alert, EmptyState, Loading } from "@/shared/ui/kit";
import { Button, cx, Textarea } from "@/shared/ui/primitives";
import { toast } from "@/shared/ui/toast";
import { dtApi, useDtMutation, useDtNotes, vnTime } from "../api";

const onError = (e: unknown) => toast(errorMessage(e), "error");

function NoteRow({ note }: { note: DtNote }) {
  const [edit, setEdit] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const update = useDtMutation(dtApi.noteUpdate);
  const remove = useDtMutation(dtApi.noteRemove);
  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
        <span
          className={cx(
            "chip",
            note.source === "lesson" ? "tone-blue" : "tone-gray",
          )}
        >
          {note.source === "lesson" ? "Agent lesson" : "You"}
        </span>
        <span>{vnTime(note.updatedAt)}</span>
        <span className="flex-1" />
        {edit === null && (
          <>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setEdit(note.text)}
            >
              Edit
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={remove.isPending}
              className={cx(sure && "text-danger-text")}
              onClick={() =>
                sure ? remove.mutate(note.id, { onError }) : setSure(true)
              }
              onBlur={() => setSure(false)}
            >
              {sure ? "Remove?" : "Remove"}
            </Button>
          </>
        )}
      </div>
      {edit === null ? (
        <p className="whitespace-pre-wrap break-words text-sm">{note.text}</p>
      ) : (
        <div className="space-y-2">
          <Textarea
            value={edit}
            onChange={(e) => setEdit(e.target.value)}
            rows={3}
            aria-label="Note"
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setEdit(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!edit.trim() || update.isPending}
              onClick={() =>
                update.mutate(
                  { id: note.id, text: edit },
                  { onSuccess: () => setEdit(null), onError },
                )
              }
            >
              Save
            </Button>
          </div>
        </div>
      )}
      {note.evidence && (
        <p className="break-words text-xs text-fg-muted">
          Evidence: {note.evidence}
        </p>
      )}
    </li>
  );
}

/** The agent's notebook: your rules and its lessons. It reads every note before it analyses. */
export function NotebookTab() {
  const q = useDtNotes();
  const add = useDtMutation(dtApi.noteAdd);
  const [text, setText] = useState("");
  return (
    <div className="space-y-4">
      <form
        className="card space-y-2 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          add.mutate(
            { text, evidence: "" },
            { onSuccess: () => setText(""), onError },
          );
        }}
      >
        <p className="text-xs text-fg-muted">
          The Day Trader agent reads every note here before it analyses; it adds
          its own lessons from graded signals each week.
        </p>
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={2}
          placeholder="e.g. Skip coins with a token unlock this week"
          aria-label="New note"
        />
        <div className="flex justify-end">
          <Button variant="primary" disabled={!text.trim() || add.isPending}>
            Add note
          </Button>
        </div>
      </form>
      {q.isLoading ? (
        <Loading />
      ) : !q.data ? (
        <Alert>Could not load the notebook: {errorMessage(q.error)}</Alert>
      ) : q.data.length === 0 ? (
        <EmptyState
          icon="note"
          title="No notes yet"
          description="Add your own rules above; the agent's lessons appear here too."
        />
      ) : (
        <ul className="card divide-y divide-line">
          {q.data.map((n) => (
            <NoteRow key={n.id} note={n} />
          ))}
        </ul>
      )}
    </div>
  );
}
