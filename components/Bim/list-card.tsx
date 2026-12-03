/**
 * components/Bim/list-card.tsx — The List Show BIMBY's card, under BIM's reply
 *
 * A reply with `listShow` draws the list it found ("Books I Own", "grocery list", "To Do · January 2027") from
 * the live store: the box selects an item (it does not complete it), the title opens the item over the page, and
 * "Open in Lists" takes the app to the list. Open items first, done ones after, struck. The rows scroll inside
 * the card; a list of more than 10 gets a filter.
 *
 * Under the rows: the list's buttons for the selected items. Done (or Not done, when every pick is done) is always
 * there; the rest are the list's own (`List.selectionActions`), made in plain words by the List Actions BIMBY
 * (`lib/list-actions-bimby/`). A period To Do card uses the standing daily / weekly / monthly list's buttons, so
 * Push stays on every day's To Do. A seasonal one has a dashed edge and hides after its last day. A press is one
 * undo step, with Undo on the card.
 */
"use client";

import { useMemo, useState } from "react";
import { goToPage } from "@/lib/bim-go";
import { requestNavigateToListAfterPaint } from "@/lib/app-navigation";
import { isClearedFromWork } from "@/lib/completion-status";
import { itemTitle } from "@/lib/item-utils";
import { openItemDetailPopup } from "@/lib/points-ledger-nav";
import { withoutSecrets } from "@/lib/secrets";
import { secretsShown } from "@/lib/secrets-store";
import { useTaskStore } from "@/lib/task-store";
import { showItems, type ListShow } from "@/lib/list-show-bimby/run";
import { smartListIdForPeriod } from "@/lib/na-smart-ids";
import {
  describeAction,
  liveActions,
  shortDay,
} from "@/lib/list-actions-bimby/actions";
import { pressButton, undoPress } from "@/lib/list-actions-bimby/press";
import type { List, SelectionEffect } from "@/lib/types";
import "./report-card.css";
import "./list-card.css";

function openShow(show: ListShow): void {
  if (show.listIds?.length) {
    goToPage("lists");
    requestNavigateToListAfterPaint(
      show.listIds[0]!,
      useTaskStore.getState().folders,
    );
    return;
  }
  const kind = show.period?.kind;
  goToPage(
    kind === "week" ? "todo-week" : kind === "month" ? "todo-month" : "todo",
  );
}

export function ListCard({ show }: { show: ListShow }) {
  const tasks = useTaskStore((s) => s.tasks);
  const allLists = useTaskStore((s) => s.lists);
  const items = useMemo(
    () => showItems(show, withoutSecrets(tasks, secretsShown("chat"))),
    [show, tasks],
  );
  const [filter, setFilter] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const q = filter.trim().toLowerCase();
  const shown = q
    ? items.filter((t) => itemTitle(t).toLowerCase().includes(q))
    : items;
  const done = items.filter((t) => isClearedFromWork(t)).length;
  const selected = picked.filter((id) => items.some((t) => t.id === id));
  const toggle = (id: string) =>
    setPicked((ids) =>
      ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id],
    );
  const [last, setLast] = useState<{ undo: string; said: string } | null>(null);
  // A pick from many lists (`itemIds`) has only Done. A period To Do wears the standing smart list's buttons.
  const home = useMemo(() => {
    if (show.itemIds) return [];
    const ids = show.listIds?.length
      ? show.listIds
      : show.period
        ? [smartListIdForPeriod(show.period.kind)]
        : [];
    return ids
      .map((id) => allLists.find((l) => l.id === id))
      .filter((l): l is List => !!l);
  }, [show, allLists]);
  const buttons = useMemo(() => liveActions(home, new Date()), [home]);
  const allDone =
    selected.length > 0 &&
    selected.every((id) => isClearedFromWork(items.find((t) => t.id === id)!));
  const press = (label: string, effects: SelectionEffect[]) => {
    if (!selected.length) return;
    const r = pressButton(
      label,
      effects,
      selected,
      home.map((l) => l.id),
    );
    setLast({
      undo: r.undo,
      said: `${label} · ${r.changed} item${r.changed === 1 ? "" : "s"}`,
    });
    setPicked([]);
  };
  const undo = () => {
    if (last) undoPress(last.undo);
    setLast(null);
  };
  const homeName = home[0]?.name.trim();
  const pick = !!show.itemIds && !show.listIds?.length && !show.period;
  return (
    <div className="rc lc">
      <div className="lc-head">
        <b>{show.title.toUpperCase()}</b>
        <span className="rc-status">
          {items.length} ITEM{items.length === 1 ? "" : "S"}
          {done ? ` · ${done} DONE` : ""}
          {selected.length ? ` · ${selected.length} SELECTED` : ""}
        </span>
      </div>
      {items.length > 10 ? (
        <input
          className="lc-filter"
          type="search"
          placeholder="Filter"
          aria-label={`Filter ${show.title}`}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      ) : null}
      {shown.length ? (
        <ul className="lc-rows" aria-label={show.title}>
          {shown.map((t) => {
            const isDone = isClearedFromWork(t);
            const on = selected.includes(t.id);
            const title = itemTitle(t);
            return (
              <li
                key={t.id}
                className="lc-row"
                data-done={isDone || undefined}
                data-selected={on || undefined}
              >
                <input
                  type="checkbox"
                  data-no95
                  checked={on}
                  aria-label={`${on ? "Deselect" : "Select"}: ${title}`}
                  onChange={() => toggle(t.id)}
                />
                <button
                  type="button"
                  data-no95
                  className="lc-title"
                  title={`Open ${title}`}
                  onClick={() => openItemDetailPopup(t.id)}
                >
                  {title}
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="lc-empty">
          {items.length ? "Nothing matches the filter." : "Nothing on it yet."}
        </div>
      )}
      {pick && items.length < 2 ? null : (
        <div
          className="lc-acts"
          role="group"
          aria-label={`Do to selected on ${show.title}`}
        >
          <button
            type="button"
            data-no95
            disabled={!selected.length}
            title={
              allDone ? "Mark the selected not done" : "Mark the selected done"
            }
            onClick={() =>
              press(allDone ? "Not done" : "Done", [
                { kind: allDone ? "reopen" : "complete" },
              ])
            }
          >
            {allDone ? "Not done" : "Done"}
          </button>
          {buttons.map((a) => (
            <button
              key={a.id}
              type="button"
              data-no95
              data-seasonal={a.until ? true : undefined}
              disabled={!selected.length}
              title={`${describeAction(a, allLists, homeName)}${a.until ? ` · through ${shortDay(a.until)}` : ""}`}
              onClick={() => press(a.label, a.effects)}
            >
              {a.label}
            </button>
          ))}
          {selected.length ? (
            <button
              type="button"
              data-no95
              className="lc-clear"
              onClick={() => setPicked([])}
            >
              Clear
            </button>
          ) : shown.length > 1 ? (
            <button
              type="button"
              data-no95
              className="lc-clear"
              onClick={() =>
                setPicked(
                  shown.filter((t) => !isClearedFromWork(t)).map((t) => t.id),
                )
              }
            >
              Select open
            </button>
          ) : null}
        </div>
      )}
      {last ? (
        <div className="lc-last" role="status">
          <span>{last.said}</span>
          <button type="button" data-no95 onClick={undo}>
            Undo
          </button>
        </div>
      ) : !buttons.length && home.length ? (
        <div className="lc-hint">
          Ask BIM for buttons: “add a mark owned button to this list”.
        </div>
      ) : null}
      {/* An item pick (`itemIds`, no list or period) is items, not to-dos: open the item itself, never To Do. */}
      {pick ? (
        items.length === 1 ? (
          <div className="rc-actions">
            <button
              type="button"
              data-no95
              onClick={() => openItemDetailPopup(items[0]!.id)}
            >
              Open item ⇱
            </button>
          </div>
        ) : null
      ) : (
        <div className="rc-actions">
          <button type="button" data-no95 onClick={() => openShow(show)}>
            Open in {show.listIds?.length ? "Lists" : "To Do"} ⇱
          </button>
        </div>
      )}
    </div>
  );
}
