/**
 * components/Lab/Agents/AgentsDesk.tsx — The Agents desk tab
 *
 * One opaque board in the family of `/lab/swarm-vote`: a header strip (pixel title, keys to the Agent bench and
 * the swarm vote), every agent numbered in a rail on the left with a lamp (seafoam built, cornflower only planned,
 * grey no lab), and the picked one's purpose, named pipelines and lab key on the right. Reads only Blueprints (`lib/agents/`). The full `/lab/agents` rooms are still
 * planned (`docs/AGENT_LAB_PLAN.md`); until then this is the way in.
 */
"use client"

import { useMemo, useState } from "react"
import { listBlueprints } from "@/lib/agents/registry"
import { MindGlyph, MIND_LABEL } from "./AgentRail"
import { OVERCOME_ID } from "@/lib/agents/adapters/overcome-bimby"
import { OvercomeBimbyPopup } from "../OvercomeBimby/OvercomeBimbyPopup"
import { SWARM_VOTE_HREF } from "@/lib/agents/adapters/swarm-vote"
import { agentLabHref } from "./agent-href"
import "./agents-desk.css"

export function AgentsDesk() {
  const agents = useMemo(() => listBlueprints(), [])
  const [overcomeOpen, setOvercomeOpen] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(agents[0]?.id ?? null)
  const active = agents.find((a) => a.id === activeId) ?? null
  const href = active ? (agentLabHref(active) ?? (active.mind.kind === "graph" ? "/lab/bim-flow" : null)) : null

  const lampOf = (a: (typeof agents)[number]) => {
    if (a.mind.kind !== "pipeline" || !a.mind.pipelines?.length) return agentLabHref(a) ? "is-on" : "is-off"
    return a.mind.pipelines.some((p) => p.status !== "planned") ? "is-on" : "is-split"
  }

  return (
    <section className="ad-desk" data-ui-name="Agents" data-ui-docs="components/Lab/Agents/README.md">
      <header className="ad-top">
        <div className="ad-title">
          <h1>Agent lab</h1>
          <p>Every agent and BIMBY in the house. Pick one to read its pipelines and open its lab.</p>
        </div>
        <nav className="ad-top-keys" aria-label="Lab rooms">
          <a className="ad-key" href="/lab/agents" data-testid="agents-open-bench">Agent bench</a>
          <a className="ad-key" href={SWARM_VOTE_HREF}>Swarm vote</a>
          <a className="ad-key" href="/lab/swarm">Swarm lab</a>
          <a className="ad-key" href="/lab/bim-tests" data-testid="agents-open-test-runs">Test runs</a>
          <a className="ad-key" href="/lab/tests" data-testid="agents-open-all-tests">All tests</a>
        </nav>
      </header>
      <div className="ad-cols">
        <nav className="ad-list" aria-label="Agents">
          <span className="ad-k">Agents · {agents.length}</span>
          {agents.map((a, i) => (
            <button
              key={a.id}
              type="button"
              data-no95
              className={`ad-row${a.id === activeId ? " is-active" : ""}`}
              aria-current={a.id === activeId ? "true" : undefined}
              onClick={() => setActiveId(a.id)}
            >
              <span className="ad-n">{String(i + 1).padStart(2, "0")}</span>
              <MindGlyph kind={a.mind.kind} />
              <span className="ad-name">{a.name}</span>
              <span className={`ad-lamp ${lampOf(a)}`} aria-hidden />
            </button>
          ))}
        </nav>
        {active ? (
          <article className="ad-detail" aria-label={active.name}>
            <header className="ad-head">
              <span className={`ad-lamp ${lampOf(active)}`} aria-hidden />
              <div>
                <h2>{active.name}</h2>
                <span className="ad-k">
                  {MIND_LABEL[active.mind.kind]} · rev {active.rev}
                </span>
              </div>
            </header>
            <p className="ad-purpose">{active.purpose}</p>
            {active.mind.kind === "pipeline" && active.mind.pipelines?.length ? (
              <ul className="ad-pipes" aria-label="Pipelines">
                {active.mind.pipelines.map((p) => (
                  <li key={p.id} className={`ad-pipe${p.status === "planned" ? " is-planned" : ""}`} data-testid={`pipeline-${p.id}`}>
                    <div className="ad-pipe-top">
                      <span className={`ad-lamp ${p.status === "planned" ? "is-off" : "is-on"}`} aria-hidden />
                      <b>{p.name}</b>
                      <span className={`ad-badge${p.status === "planned" ? " is-planned" : ""}`}>{p.status}</span>
                      {p.asTool ? <span className="ad-meta">tool {p.asTool}</span> : null}
                      {p.plan ? <span className="ad-meta">{p.plan}</span> : null}
                    </div>
                    <p>{p.does}</p>
                    {p.stages.length ? (
                      <ol className="ad-stages" aria-label="Stages">
                        {p.stages.map((s, i) => (
                          <li key={`${s.label}-${i}`}>{s.label}</li>
                        ))}
                      </ol>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="ad-actions">
              {active.id === OVERCOME_ID ? (
                <button type="button" data-no95 className="ad-key is-primary" onClick={() => setOvercomeOpen(true)} data-testid="agents-open-popup">
                  Open popup
                </button>
              ) : null}
              {href ? (
                <a className={`ad-key${active.id === OVERCOME_ID ? "" : " is-primary"}`} href={href} data-testid="agents-open-lab">
                  Open lab
                </a>
              ) : (
                <span className="ad-meta">No lab page for this agent yet.</span>
              )}
            </div>
          </article>
        ) : null}
      </div>
      {overcomeOpen ? <OvercomeBimbyPopup onClose={() => setOvercomeOpen(false)} /> : null}
    </section>
  )
}
