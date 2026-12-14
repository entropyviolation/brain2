/**
 * RewardsView — the Rewards desk (`rewards` view kind).
 *
 * Reads three lists: programs (`view.config.categoryId`), credits
 * (`creditsCategoryId`), and perks (`perksCategoryId`). Shows what the points
 * are worth, what needs a look today, every account with its login, and a
 * statement paste that updates a balance and ticks credits it finds.
 *
 * All rules are pure in `lib/rewards.ts`. Writes go through `task-store`.
 * No password is ever asked for or stored: a program says where it lives.
 */
"use client"

import { useMemo, useState } from "react"
import type { AttributeValue, Task } from "@/lib/types"
import type { ModuleView } from "@/lib/modules-store"
import { useTaskStore } from "@/lib/task-store"
import { createListItem, withCategoryDefaults } from "@/lib/item-utils"
import { withItemWriteSource } from "@/lib/item-write-source"
import {
  CREDIT_ATTR,
  PERK_ATTR,
  PROGRAM_ATTR,
  formatMoney,
  formatPoints,
  localDay,
  perkPeriod,
  perkUsed,
  programValue,
  readCredit,
  readPerk,
  readProgram,
  readStatement,
  rewardsAttention,
  rewardsTotals,
  sameProgram,
  transferCheck,
  type AttentionRow,
  type RewardsProgram,
  type StatementRead,
} from "@/lib/rewards"
import "./rewards.css"

function Key({
  children,
  onClick,
  tone,
  disabled,
  label,
}: {
  children: string
  onClick?: () => void
  tone?: "primary" | "mod"
  disabled?: boolean
  label?: string
}) {
  const cls = ["todo-cap", tone === "primary" ? "is-primary" : "", tone === "mod" ? "is-mod" : ""].filter(Boolean).join(" ")
  return (
    <button type="button" className={cls} data-no95 onClick={onClick} disabled={disabled} aria-label={label}>
      {children}
    </button>
  )
}

/** Only an http(s) address becomes a link. */
function safeUrl(raw: string): string | null {
  const s = raw.trim()
  if (!s) return null
  const withScheme = /^https?:\/\//i.test(s) ? s : /^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(s) ? `https://${s}` : null
  if (!withScheme) return null
  try {
    const u = new URL(withScheme)
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null
  } catch {
    return null
  }
}

const WRITE_SOURCE = { surface: "module", name: "Rewards" } as const

const ATTENTION_LABEL: Record<AttentionRow["kind"], string> = {
  "credit-late": "Not posted",
  "perk-due": "Use soon",
  "points-expire": "Expiring",
  "check-balance": "Check",
}

export function RewardsView({ view, onOpenItem }: { view: ModuleView; onOpenItem?: (id: string) => void }) {
  const allTasks = useTaskStore((s) => s.tasks)
  const lists = useTaskStore((s) => s.lists)
  const addTask = useTaskStore((s) => s.addTask)
  const updateTask = useTaskStore((s) => s.updateTask)
  const { categoryId, creditsCategoryId, perksCategoryId } = view.config
  const today = localDay(Date.now())

  const inList = (id?: string) => (id ? allTasks.filter((t) => t.lists?.includes(id) && !t.completed) : [])
  const programTasks = useMemo(() => inList(categoryId), [allTasks, categoryId]) // eslint-disable-line react-hooks/exhaustive-deps
  const creditTasks = useMemo(() => inList(creditsCategoryId), [allTasks, creditsCategoryId]) // eslint-disable-line react-hooks/exhaustive-deps
  const perkTasks = useMemo(() => inList(perksCategoryId), [allTasks, perksCategoryId]) // eslint-disable-line react-hooks/exhaustive-deps

  const programs = useMemo(() => programTasks.map(readProgram), [programTasks])
  const credits = useMemo(() => creditTasks.map(readCredit), [creditTasks])
  const perks = useMemo(() => perkTasks.map(readPerk), [perkTasks])
  const totals = useMemo(() => rewardsTotals(programs, credits, perks, today), [programs, credits, perks, today])
  const attention = useMemo(() => rewardsAttention(programs, credits, perks, today), [programs, credits, perks, today])

  const [newName, setNewName] = useState("")
  const [paste, setPaste] = useState("")
  const [hint, setHint] = useState("")
  const [read, setRead] = useState<StatementRead | null>(null)
  const [note, setNote] = useState("")
  const [tx, setTx] = useState({ from: "", award: "", cash: "", taxes: "", bonus: "", ratio: "" })

  if (!categoryId) {
    return <p className="rw-quiet">Choose a Programs list for this view.</p>
  }

  const byId = new Map(allTasks.map((t) => [t.id, t]))
  const patch = (id: string, attrs: Record<string, AttributeValue>) => {
    const task = byId.get(id)
    if (!task) return
    withItemWriteSource(WRITE_SOURCE, () => updateTask({ ...task, attributes: { ...(task.attributes || {}), ...attrs } }))
  }

  const addProgram = () => {
    const name = newName.trim()
    if (!name) return
    const list = lists.find((l) => l.id === categoryId)
    const item: Task = { ...withCategoryDefaults(createListItem(name, [categoryId]), list), secret: true }
    withItemWriteSource(WRITE_SOURCE, () => addTask(item))
    setNewName("")
    setNote(`${name} added. Fill in its balance and login on Programs.`)
  }

  const runRead = () => {
    const r = readStatement(paste, programs, credits, hint || undefined)
    setRead(r)
    setNote("")
  }

  const saveRead = () => {
    if (!read) return
    const saved: string[] = []
    if (read.programId) {
      const attrs: Record<string, AttributeValue> = { [PROGRAM_ATTR.checkedOn]: today }
      if (read.balance != null) attrs[PROGRAM_ATTR.balance] = read.balance
      if (read.expires) attrs[PROGRAM_ATTR.expires] = read.expires
      patch(read.programId, attrs)
      saved.push(read.balance != null ? `balance ${formatPoints(read.balance)}` : "checked today")
    }
    for (const id of read.postedCreditIds) patch(id, { [CREDIT_ATTR.posted]: true })
    if (read.postedCreditIds.length) saved.push(`${read.postedCreditIds.length} credit${read.postedCreditIds.length === 1 ? "" : "s"} posted`)
    setNote(saved.length ? `Saved: ${saved.join(", ")}.` : "Nothing to save.")
    setRead(null)
    setPaste("")
  }

  const readProgramRow = read?.programId ? programs.find((p) => p.id === read.programId) : undefined

  const act = (row: AttentionRow) => {
    switch (row.kind) {
      case "credit-late":
        return <Key onClick={() => patch(row.itemId, { [CREDIT_ATTR.posted]: true })}>Posted</Key>
      case "perk-due":
        return <Key onClick={() => patch(row.itemId, { [PERK_ATTR.usedOn]: today })}>Used</Key>
      case "check-balance":
        return <Key onClick={() => patch(row.itemId, { [PROGRAM_ATTR.checkedOn]: today })}>Checked</Key>
      default:
        return null
    }
  }

  const txFrom =
    programs.find((p) => p.id === tx.from) ?? programs.find((p) => /card/i.test(p.kind)) ?? programs[0]
  const num = (v: string) => Number(v.replace(/[$,\s%]/g, ""))
  const txResult = txFrom
    ? transferCheck({
        from: txFrom,
        awardPoints: num(tx.award),
        cashPrice: num(tx.cash),
        taxes: tx.taxes ? num(tx.taxes) : 0,
        bonusPct: tx.bonus ? num(tx.bonus) : 0,
        ratio: tx.ratio ? num(tx.ratio) : 1,
      })
    : null
  const txField = (key: keyof typeof tx, label: string, placeholder: string) => (
    <label className="rw-tx-field">
      <span className="rw-sub">{label}</span>
      <input
        className="rw-input"
        inputMode="decimal"
        value={tx[key]}
        placeholder={placeholder}
        aria-label={label}
        onChange={(e) => setTx({ ...tx, [key]: e.target.value })}
      />
    </label>
  )

  const pendingFor = (p: RewardsProgram) =>
    credits.filter((c) => !c.posted && sameProgram(c.program, p.name)).reduce((s, c) => s + (c.expected ?? 0), 0)

  return (
    <div className="rw" data-ui-name="RewardsView">
      <section className="rw-meters" aria-label="Totals">
        <div className="rw-meter">
          <span className="rw-meter-label">Worth about</span>
          <span className="rw-meter-num">${formatMoney(totals.value)}</span>
          <span className="rw-meter-sub">
            {totals.programs} program{totals.programs === 1 ? "" : "s"}
            {totals.unvalued ? `, ${totals.unvalued} with no cents per point` : ""}
          </span>
        </div>
        <div className="rw-meter">
          <span className="rw-meter-label">Waiting to post</span>
          <span className="rw-meter-num">{formatPoints(totals.pendingPoints)}</span>
          <span className="rw-meter-sub">points on {credits.filter((c) => !c.posted).length} credits</span>
        </div>
        <div className="rw-meter">
          <span className="rw-meter-label">Perks open</span>
          <span className="rw-meter-num">${formatMoney(totals.perkValueOpen)}</span>
          <span className="rw-meter-sub">unused this period</span>
        </div>
      </section>

      <section className="rw-panel" aria-label="Needs a look">
        <h3 className="rw-h">Needs a look</h3>
        {attention.length === 0 ? (
          <p className="rw-quiet">Nothing due. Every credit has posted and no perk is near its date.</p>
        ) : (
          <ul className="rw-queue">
            {attention.map((row) => (
              <li key={`${row.kind}-${row.itemId}`} className={`rw-q rw-q-${row.kind}`}>
                <span className="rw-tag">{ATTENTION_LABEL[row.kind]}</span>
                <button type="button" data-no95 className="rw-link" onClick={() => onOpenItem?.(row.itemId)}>
                  {row.line}
                </button>
                <span className="rw-q-act">{act(row)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rw-panel" aria-label="Programs">
        <h3 className="rw-h">Programs</h3>
        <div className="rw-table-wrap">
          <table className="rw-table">
            <thead>
              <tr>
                <th>Program</th>
                <th className="num">Balance</th>
                <th className="num">Worth</th>
                <th className="num">Pending</th>
                <th>Expires</th>
                <th>Login</th>
              </tr>
            </thead>
            <tbody>
              {programs.map((p) => {
                const v = programValue(p)
                const url = safeUrl(p.loginUrl)
                const pend = pendingFor(p)
                return (
                  <tr key={p.id}>
                    <td>
                      <button type="button" data-no95 className="rw-link rw-name" onClick={() => onOpenItem?.(p.id)}>
                        {p.name || "Untitled"}
                      </button>
                      <span className="rw-sub">{[p.kind, p.tier].filter(Boolean).join(" · ")}</span>
                    </td>
                    <td className="num">
                      {p.balance != null ? formatPoints(p.balance) : "—"} <span className="rw-sub">{p.unit}</span>
                    </td>
                    <td className="num">{v != null ? `$${formatMoney(v)}` : "—"}</td>
                    <td className="num">{pend ? formatPoints(pend) : ""}</td>
                    <td>
                      {p.expires ?? <span className="rw-sub">{p.expiryRule || "—"}</span>}
                    </td>
                    <td className="rw-login">
                      {url ? (
                        <a className="rw-login-link" data-no95 href={url} target="_blank" rel="noopener noreferrer">
                          Log in
                        </a>
                      ) : null}
                      <span className="rw-sub">
                        {[p.username, p.passwordWhere && `password: ${p.passwordWhere}`].filter(Boolean).join(" · ") || "no login saved"}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="rw-row">
          <input
            className="rw-input"
            value={newName}
            placeholder="New program, such as an airline or store"
            aria-label="New program name"
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addProgram()}
          />
          <Key tone="primary" onClick={addProgram} disabled={!newName.trim()}>
            Add
          </Key>
        </div>
        <p className="rw-quiet">Program rows are Secret, so logins stay out of search and BIM. Passwords stay in your password manager.</p>
      </section>

      <section className="rw-panel" aria-label="Perks">
        <h3 className="rw-h">Perks this period</h3>
        {perks.length === 0 ? (
          <p className="rw-quiet">No perks yet. Add card credits and certificates on the Perks tab.</p>
        ) : (
          <ul className="rw-perks">
            {perks.map((p) => {
              const used = perkUsed(p, today)
              const { dueBy } = perkPeriod(p, today)
              return (
                <li key={p.id} className={used ? "rw-perk is-used" : "rw-perk"}>
                  <button type="button" data-no95 className="rw-link" onClick={() => onOpenItem?.(p.id)}>
                    {p.title}
                  </button>
                  <span className="rw-sub">
                    {p.value != null ? `$${formatMoney(p.value)} · ` : ""}
                    {p.resets}
                    {dueBy ? ` · by ${dueBy}` : ""}
                  </span>
                  {used ? (
                    <span className="rw-sub">used {p.usedOn}</span>
                  ) : (
                    <Key onClick={() => patch(p.id, { [PERK_ATTR.usedOn]: today })}>Used</Key>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="rw-panel" aria-label="Transfer check">
        <h3 className="rw-h">Transfer check</h3>
        <p className="rw-quiet">
          Before moving card points to an airline or hotel, find one real award first. Enter its price in the partner&apos;s
          points and the cash price of the same trip. A good time is when that award beats what your points are worth anyway,
          and better still when a transfer bonus is on.
        </p>
        {programs.length === 0 ? null : (
          <>
            <div className="rw-tx-grid">
              <label className="rw-tx-field">
                <span className="rw-sub">Move from</span>
                <select
                  className="rw-input"
                  value={txFrom?.id ?? ""}
                  aria-label="Move from"
                  onChange={(e) => setTx({ ...tx, from: e.target.value })}
                >
                  {programs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              {txField("award", "Award price (partner points)", "60,000")}
              {txField("cash", "Cash price ($)", "1,400")}
              {txField("taxes", "Award taxes ($)", "80")}
              {txField("bonus", "Transfer bonus (%)", "0")}
              {txField("ratio", "Partner points per point", "1")}
            </div>
            {txResult ? (
              <div className={`rw-read rw-tx-${txResult.verdict}`} aria-live="polite">
                <p>
                  Move <b>{formatPoints(txResult.sourcePoints)}</b> points · <b>{txResult.cents}¢</b> each
                </p>
                {txResult.lines.map((l) => (
                  <p key={l}>{l}</p>
                ))}
              </div>
            ) : null}
          </>
        )}
      </section>

      <section className="rw-panel" aria-label="Paste a statement">
        <h3 className="rw-h">Paste a statement</h3>
        <p className="rw-quiet">
          Copy an account page, activity list, or points email and paste it here. The desk finds the program, the balance, an
          expiry date, and any waiting credit whose reference it shows. Nothing saves until you press Save.
        </p>
        <textarea
          className="rw-paste"
          value={paste}
          aria-label="Statement text"
          placeholder="Your balance: 48,250 miles…"
          onChange={(e) => {
            setPaste(e.target.value)
            setRead(null)
          }}
        />
        <div className="rw-row">
          <select className="rw-input" value={hint} aria-label="Program, if the text does not name it" onChange={(e) => setHint(e.target.value)}>
            <option value="">Find the program from the text</option>
            {programs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <Key onClick={runRead} disabled={!paste.trim()}>
            Read
          </Key>
        </div>
        {read ? (
          <div className="rw-read" aria-live="polite">
            <p>
              Program: <b>{readProgramRow?.name ?? "not found — pick one above"}</b>
            </p>
            <p>
              Balance:{" "}
              <b>
                {read.balance != null
                  ? `${readProgramRow?.balance != null ? `${formatPoints(readProgramRow.balance)} → ` : ""}${formatPoints(read.balance)}`
                  : "not found"}
              </b>
            </p>
            {read.expires ? (
              <p>
                Expires: <b>{read.expires}</b>
              </p>
            ) : null}
            <p>
              Credits seen: <b>{read.postedCreditIds.length ? read.postedCreditIds.map((id) => credits.find((c) => c.id === id)?.title).join(", ") : "none"}</b>
            </p>
            <div className="rw-row">
              <Key tone="primary" onClick={saveRead} disabled={!read.programId && read.postedCreditIds.length === 0}>
                Save
              </Key>
              <Key tone="mod" onClick={() => setRead(null)}>
                Cancel
              </Key>
            </div>
          </div>
        ) : null}
        {note ? (
          <p className="rw-note" aria-live="polite">
            {note}
          </p>
        ) : null}
      </section>
    </div>
  )
}
