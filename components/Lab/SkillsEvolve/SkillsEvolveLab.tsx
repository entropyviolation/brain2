/**
 * components/Lab/SkillsEvolve/SkillsEvolveLab.tsx — Try the Skills evolver on an agent's experience
 *
 * Pick an agent that has a skill bank, see its success rate per category (weak ones first), and run `evolve` to get
 * proposed skills. Proposals are shown only; nothing is saved to the bank. Accepting is a separate step in the
 * agent's own lab. Engine: `lib/skills/`.
 */
"use client"

import { useState } from "react"
import { chatCrew } from "@/lib/bim-flow/chat-models"
import { ollamaCall } from "@/lib/bim-flow/ollama"
import { loadBank } from "@/lib/skills/bank"
import { loadExperiences } from "@/lib/skills/experience"
import { evolve, statsByCategory, weakCategories, type Evolved } from "@/lib/skills/evolve"
import { LISTS_HELPER_SKILLS, TRACKING_HELPER_SKILLS } from "@/lib/skills/seeds"
import { Lamp, LabCols, LabFrame, Plate, RailStep, Sheet } from "../LabFrame"

const AGENTS = [
  { id: "tracking-helper", name: "Tracking BIMBY", seeds: TRACKING_HELPER_SKILLS },
  { id: "lists-helper", name: "Lists BIMBY", seeds: LISTS_HELPER_SKILLS },
]

export function SkillsEvolveLab() {
  const [agentId, setAgentId] = useState(AGENTS[0]!.id)
  const [busy, setBusy] = useState(false)
  const [out, setOut] = useState<Evolved | null>(null)

  const agent = AGENTS.find((a) => a.id === agentId)!
  const experiences = loadExperiences(agentId)
  const bank = loadBank(agentId, agent.seeds)
  const stats = statsByCategory(experiences)
  const weak = new Set(weakCategories(experiences).map((w) => w.category))

  async function go() {
    setBusy(true)
    const crew = await chatCrew().catch(() => null)
    setOut(await evolve({ experiences, bank, call: crew ? ollamaCall(crew.main) : null, ladder: crew?.pick ?? [] }))
    setBusy(false)
  }

  return (
    <LabFrame title="Skills evolver" note="Grows an agent's skills only where it is weak. Proposals are shown here and not saved; a person accepts them.">
      <LabCols
        rail={
          <>
            <RailStep n={1} title="Agent">
              <div className="lf-list">
                {AGENTS.map((a) => (
                  <button data-no95 key={a.id} type="button" className={`lf-pick${a.id === agentId ? " is-on" : ""}`} onClick={() => { setAgentId(a.id); setOut(null) }}>
                    <Lamp state={a.id === agentId ? "on" : "off"} /> <span>{a.name}</span>
                  </button>
                ))}
              </div>
              <p>{experiences.length} experiences · {bank.skills.length} skills in the bank on this device</p>
            </RailStep>
            <RailStep n={2} title="Propose" em={weak.size ? `${weak.size} weak` : undefined}>
              <p>Asks the model for new skills in the weak categories only.</p>
              <button data-no95 type="button" className="lf-key is-go" disabled={busy || experiences.length === 0} onClick={() => void go()}>{busy ? "Working…" : "Propose skills"}</button>
            </RailStep>
          </>
        }
      >
        {out && (
          <Plate
            lamp={out.proposals.length ? "on" : "dim"}
            word={`${out.proposals.length} proposed`}
            sub={[out.model ? `by ${out.model}` : "no model", out.fallback ? `plain lessons answered: ${out.fallback}` : ""].filter(Boolean).join(" · ")}
          />
        )}
        {busy && <Plate lamp="wait" word="Working" sub="The model is reading the weak categories." />}

        <Sheet k="Success by category" aside={agent.name}>
          {stats.length === 0 ? <p className="lf-dim">No experiences yet. Corrections to this agent fill them.</p> : (
            <table className="lf-table">
              <thead><tr><th /><th>Category</th><th>Cases</th><th>Success</th><th /></tr></thead>
              <tbody>
                {stats.map((s) => (
                  <tr key={s.category}>
                    <td><Lamp state={weak.has(s.category) ? "split" : "on"} /></td>
                    <td>{s.category}</td>
                    <td className="lf-num">{s.n}</td>
                    <td><div className={`lf-bar${weak.has(s.category) ? "" : " is-sea"}`}><span style={{ width: `${Math.round(s.rate * 100)}%` }} /></div></td>
                    <td className="lf-num">{Math.round(s.rate * 100)}%{weak.has(s.category) ? " · weak" : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Sheet>

        {out && (
          <Sheet k="Proposals">
            {out.proposals.length === 0 && <p className="lf-dim">Nothing weak enough, or nothing new to teach.</p>}
            <ul className="lf-list">
              {out.proposals.map((s) => (
                <li key={s.id}>
                  <span className="lf-chip is-corn">{s.category}</span>
                  <span><b>{s.name}</b>: {s.principle} <small className="lf-dim">When: {s.whenToApply}</small></span>
                </li>
              ))}
            </ul>
          </Sheet>
        )}
      </LabCols>
    </LabFrame>
  )
}
