/* Skills map (P70): what the map does with the mouse, the keyboard and the saved analyses, kept out of main.js so it can be tested. The graph is the
   Escanor core plus one node per saved analysis (newest first, at most 12). Clicking a node selects it and shows its details; dragging one moves it;
   the arrow keys, Home and End move the selection (map-map-keys.js nextNode). The physics and the drawing stay in main.js: every frame it asks this module for
   the graph, the selected node, the grabbed node and the moment the map was opened (for the reveal), and moves the nodes itself. Everything the module
   needs comes in as an argument:
     canvas    the map canvas: addEventListener, getBoundingClientRect, setPointerCapture and classList (the "dragging" look)
     detail    the panel under the map where the selected node is described
     doc       the page's createElement owner
     invoke(command)  talks to the app (load_analyses); now() the time in milliseconds; random() a number from 0 up to 1
     onGraph() is called after a new graph is in place (the page then restarts its layout scale); log(message, error) reports a failure
   Returned: graph() { nodes, links }, selected(), grabbed() (the grabbed node's index, -1 for none), revealAt() (ms), open() (loads the analyses;
   returns the promise) and showDetail(index). Opening the map twice quickly can make two requests; only the newest one's answer is used. */

import { mapTree, analysisDetail } from "./tools-ui.js";
import { nextNode } from "./map-keys.js";

var TAU = Math.PI * 2;
var KIND_R = { pkg: 11 };

export function createMap(o) {
  var G, selected = 0, grabbed = -1, reveal = 0, ticket = 0;

  function buildMap(analyses) {
    var nodes = [{ id: "core", label: "Escanor", k: "core", x: 0, y: 0, hx: 0, hy: 0, vx: 0, vy: 0, r: 22 }], links = [];
    var tree = mapTree(analyses), n = tree.length;
    tree.forEach(function (p, i) {
      var ang = (i / n) * TAU - Math.PI / 2, hx = Math.cos(ang), hy = Math.sin(ang);
      nodes.push({ id: "p" + i, label: p.n, k: p.k, x: hx, y: hy, hx: hx, hy: hy, vx: 0, vy: 0, r: KIND_R[p.k], a: p.a });
      links.push({ a: 0, b: nodes.length - 1, bend: (0.14 + o.random() * 0.2) * (i % 2 ? 1 : -1), ph: o.random() * TAU });
    });
    nodes.forEach(function (nd, i) { nd.rev = (i / nodes.length) * 0.5; nd.scale = 0; });
    return { nodes: nodes, links: links };
  }
  G = buildMap([]);

  function showDetail(i) {
    var nd = G.nodes[i], d = o.detail; d.textContent = "";
    var k = o.doc.createElement("div"); k.className = "kind";
    var h = o.doc.createElement("h3"); d.appendChild(k); d.appendChild(h);
    if (i === 0 || !nd.a) {
      k.textContent = "Core"; h.textContent = nd.label;
      var core = o.doc.createElement("p");
      core.textContent = "The orb. It speeds up while Escanor works and shows which tool is running." + (G.nodes.length === 1 ? " No analyses are saved yet. Finish one in a chat and it appears here." : "");
      d.appendChild(core); return;
    }
    var v = analysisDetail(nd.a, nd.label);
    k.textContent = v.kind; h.textContent = v.title;
    v.lines.forEach(function (t) { var p = o.doc.createElement("p"); p.textContent = t; d.appendChild(p); });
  }

  function open() {
    var mine = ++ticket;
    reveal = o.now();
    return o.invoke("load_analyses").then(function (list) {
      if (mine !== ticket) return;
      G = buildMap(list); grabbed = -1; o.canvas.classList.remove("dragging");
      selected = 0; reveal = o.now(); showDetail(0); o.onGraph();
    }).catch(function (e) {
      if (mine !== ticket) return;
      o.log("load_analyses failed", e);
    });
  }

  function pt(e) { var r = o.canvas.getBoundingClientRect(); return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 }; }
  function pick(p) {
    var best = -1, bd = 1e9;
    for (var i = 0; i < G.nodes.length; i++) {
      var nd = G.nodes[i], d = Math.hypot(nd.x - p.x, nd.y - p.y), rr = i === 0 ? 34 : Math.max(nd.r + 10, 16);
      if (d < rr && d < bd) { bd = d; best = i; }
    }
    return best;
  }
  o.canvas.addEventListener("pointerdown", function (e) {
    var i = pick(pt(e)); if (i < 0) return;
    selected = i; showDetail(i);
    if (i === 0) return;
    grabbed = i; o.canvas.setPointerCapture(e.pointerId); o.canvas.classList.add("dragging");
  });
  o.canvas.addEventListener("pointermove", function (e) {
    if (grabbed < 0) return;
    var p = pt(e), nd = G.nodes[grabbed]; nd.x = p.x; nd.y = p.y; nd.vx = 0; nd.vy = 0;
  });
  /* Keyboard: Tab reaches the map; the arrow keys, Home and End move the selection and the detail panel (a live region) follows. */
  o.canvas.addEventListener("keydown", function (e) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    var j = nextNode(G.nodes.length, selected, e.key); if (j === null) return;
    e.preventDefault(); selected = j; showDetail(j);
  });
  function endDrag() { grabbed = -1; o.canvas.classList.remove("dragging"); }
  o.canvas.addEventListener("pointerup", endDrag); o.canvas.addEventListener("pointercancel", endDrag);

  return {
    graph: function () { return G; },
    selected: function () { return selected; },
    grabbed: function () { return grabbed; },
    revealAt: function () { return reveal; },
    open: open,
    showDetail: showDetail
  };
}
