/**
 * components/Bim/lists-found-card.tsx — The List Find BIMBY's card, under BIM's reply
 *
 * A reply with `listsFound` draws one row per list it found ("groc", "Amazon", "Thrift Iso"), under its group,
 * from the live store: the list's name, how many are open, and its first open items. A row opens that list in
 * Lists. A list deleted since shows as gone. Reads only.
 */
"use client";

import { useMemo } from "react";
import { goToPage } from "@/lib/bim-go";
import { requestNavigateToListAfterPaint } from "@/lib/app-navigation";
import { isClearedFromWork } from "@/lib/completion-status";
import { itemTitle } from "@/lib/item-utils";
import { withoutSecrets } from "@/lib/secrets";
import { secretsShown } from "@/lib/secrets-store";
import { useTaskStore } from "@/lib/task-store";
import type { ListsFound } from "@/lib/list-find-bimby/run";
import "./report-card.css";
import "./list-card.css";

/** How many open titles a row names under the list's name. */
const PEEK = 3;

function openList(listId: string): void {
  goToPage("lists");
  requestNavigateToListAfterPaint(listId, useTaskStore.getState().folders);
}

export function ListsFoundCard({ found }: { found: ListsFound }) {
  const tasks = useTaskStore((s) => s.tasks);
  const lists = useTaskStore((s) => s.lists);
  const rows = useMemo(() => {
    const visible = withoutSecrets(tasks, secretsShown("chat"));
    const ids = new Set(found.rows.map((r) => r.listId));
    const openOn = new Map<string, string[]>();
    for (const t of visible) {
      if (isClearedFromWork(t)) continue;
      for (const id of t.lists ?? []) {
        if (!ids.has(id)) continue;
        const row = openOn.get(id) ?? [];
        row.push(itemTitle(t));
        openOn.set(id, row);
      }
    }
    return found.rows.map((r) => {
      const list = lists.find((l) => l.id === r.listId);
      const open = openOn.get(r.listId) ?? [];
      return { ...r, name: list?.name.trim() ?? null, open };
    });
  }, [found, tasks, lists]);
  const groups = useMemo(() => {
    const out: { group: string; rows: typeof rows }[] = [];
    for (const r of rows) {
      const last = out[out.length - 1];
      if (last?.group === r.group) last.rows.push(r);
      else out.push({ group: r.group, rows: [r] });
    }
    return out;
  }, [rows]);
  return (
    <div className="rc lc lfc">
      <div className="lc-head">
        <b>{found.title.toUpperCase()}</b>
        <span className="rc-status">
          {rows.length} LIST{rows.length === 1 ? "" : "S"}
        </span>
      </div>
      {rows.length ? (
        <div className="lc-rows lfc-rows" aria-label={found.title}>
          {groups.map((g) => (
            <section key={g.group} className="lfc-group" aria-label={g.group}>
              <div className="lfc-group-name">{g.group.toUpperCase()}</div>
              <ul>
                {g.rows.map((r) => (
                  <li key={r.listId} className="lc-row lfc-row">
                    {r.name ? (
                      <button
                        type="button"
                        data-no95
                        className="lfc-open"
                        title={`Open ${r.name} in Lists`}
                        onClick={() => openList(r.listId)}
                      >
                        <span className="lfc-name">
                          <span className="lc-title">{r.name}</span>
                          <span className="lfc-count">{r.open.length} OPEN</span>
                        </span>
                        {r.open.length ? (
                          <span className="lfc-peek">
                            {r.open.slice(0, PEEK).join(" · ")}
                            {r.open.length > PEEK ? " · …" : ""}
                          </span>
                        ) : null}
                      </button>
                    ) : (
                      <span className="lfc-gone">A list that is gone now</span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <div className="lc-empty">No lists like that yet.</div>
      )}
    </div>
  );
}
