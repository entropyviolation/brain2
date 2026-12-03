/**
 * lib/text-network/export.ts — The network as a Gephi file or CSV
 *
 * GEXF 1.3 keeps the concept count, betweenness, and topic on each node, so
 * Gephi (or InfraNodus import) draws the same clusters. CSV is the edge list.
 */
import type { TextNetwork } from "@/lib/text-network/build"
import type { TextNetworkAnalysis } from "@/lib/text-network/analyze"

function xml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

export function networkToGexf(net: TextNetwork, analysis?: TextNetworkAnalysis, title = "Text network"): string {
  const nodes = net.nodes
    .map((n) => {
      const stat = analysis?.byId.get(n.id)
      return [
        `      <node id="${xml(n.id)}" label="${xml(n.label)}">`,
        "        <attvalues>",
        `          <attvalue for="count" value="${n.count}"/>`,
        `          <attvalue for="bc" value="${(stat?.bc ?? 0).toFixed(6)}"/>`,
        `          <attvalue for="topic" value="${stat?.community ?? 0}"/>`,
        "        </attvalues>",
        "      </node>",
      ].join("\n")
    })
    .join("\n")
  const edges = net.edges
    .map((e, i) => `      <edge id="${i}" source="${xml(e.a)}" target="${xml(e.b)}" weight="${e.weight}"/>`)
    .join("\n")
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gexf xmlns="http://gexf.net/1.3" version="1.3">',
    `  <meta><creator>Brain2</creator><description>${xml(title)}</description></meta>`,
    '  <graph defaultedgetype="undirected">',
    '    <attributes class="node">',
    '      <attribute id="count" title="count" type="integer"/>',
    '      <attribute id="bc" title="betweenness" type="double"/>',
    '      <attribute id="topic" title="topic" type="integer"/>',
    "    </attributes>",
    "    <nodes>",
    nodes,
    "    </nodes>",
    "    <edges>",
    edges,
    "    </edges>",
    "  </graph>",
    "</gexf>",
    "",
  ].join("\n")
}

function csvCell(value: string | number): string {
  const s = String(value)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function networkToCsv(net: TextNetwork): string {
  const rows = [["source", "target", "weight"], ...net.edges.map((e) => [e.a, e.b, e.weight])]
  return `${rows.map((r) => r.map(csvCell).join(",")).join("\n")}\n`
}
