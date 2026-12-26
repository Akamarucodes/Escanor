/* Skills map (P70): what the map does with the mouse, the keyboard and the saved analyses, kept out of main.js so it can be tested. The graph is the
   Escanor core plus one node per saved analysis (newest first, at most 12). Clicking a node selects it and shows its details; dragging one moves it;
   the arrow keys, Home and End move the selection (map-map-keys.js nextNode). The physics and the drawing are in map-engine.js (P119): every frame it asks this module, through the ports main.js gives it, for
   the graph, the selected node, the grabbed node and the moment the map was opened (for the reveal), and moves the nodes itself. Everything the module
   needs comes in as an argument:
     canvas    the map canvas: addEventListener, getBoundingClientRect, setPointerCapture and classList (the "dragging" look)
     detail    the panel under the map where the selected node is described
     doc       the page's createElement owner
     invoke(command)  talks to the app (load_analyses); now() the time in milliseconds; random() a number from 0 up to 1
     onGraph() is called after a new graph is in place (the page then restarts its layout scale); log(message, error) reports a failure
   Returned: graph() { nodes, links }, selected(), grabbed() (the grabbed node's index, -1 for none), revealAt() (ms), open() (loads the analyses;
   returns the promise) and showDetail(index). Opening the map twice quickly can make two requests; only the newest one's answer is used.
   The detail panel of a saved analysis ends with a Delete this analysis button (an "actions" area). It asks first (Delete or Keep it), then calls
   invoke("delete_analysis", { id }) with the row number of the analysis shown and nothing else, loads the map again and says what happened to the
   evidence file. When the delete fails the map stays as it was and the panel says why. Only one delete runs at a time.
   The keyboard focus follows the delete question (P178): to Keep it when it asks, back to the button after Keep it or a failure, to the map after a
   delete; it is not taken from somewhere else the user has put it (doc.activeElement, doc.body). A load that fails is said in the panel, and the core
   panel says when there are more analyses than the map holds. */

import { mapTree, analysisDetail } from "./tools-ui.js";
import { nextNode } from "./map-keys.js";

var TAU = Math.PI * 2;
var KIND_R = { pkg: 11 };
var ASK = "Delete this saved analysis and its evidence file? The chats that showed it keep their own copy of the card.";

/* What the app answered to delete_analysis, in words. */
function deleteNote(r) {
  if (r && r.removed === false) return "That analysis was already deleted.";
  if (r && r.evidence === "removed") return "Deleted. Its evidence file is deleted too.";
  if (r && r.evidence === "missing") return "Deleted. Its evidence file was already gone.";
  if (r && r.evidence === "not_kept") return "Deleted. This analysis was saved before Escanor kept the link to its evidence file, so that file stays in the analyses folder.";
  return "Deleted.";
}

export function createMap(o) {
  var G, selected = 0, grabbed = -1, reveal = 0, ticket = 0, deleting = false, loadError = "", saved = 0;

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

  /* Moves the keyboard focus to el unless the user has put it somewhere else. The body is where a removed or disabled button leaves it. */
  function focusIfFree(el) {
    var at = o.doc.activeElement;
    if (!at || at === o.doc.body || at === o.canvas || o.detail.contains(at)) el.focus();
  }
  function addText(tag, cls, text) {
    var el = o.doc.createElement(tag);
    if (cls) el.className = cls;
    el.textContent = text;
    o.detail.appendChild(el);
  }
  function addLoadError() { if (loadError) addText("p", "error", "Could not load the saved analyses: " + loadError); }

  function showDetail(i) {
    var nd = G.nodes[i], d = o.detail; d.textContent = "";
    var k = o.doc.createElement("div"); k.className = "kind";
    var h = o.doc.createElement("h3"); d.appendChild(k); d.appendChild(h);
    if (i === 0 || !nd.a) {
      k.textContent = "Core"; h.textContent = nd.label;
      addText("p", "", "The orb. It speeds up while Escanor works and shows which tool is running." + (G.nodes.length === 1 && !loadError ? " No analyses are saved yet. Finish one in a chat and it appears here." : ""));
      var shown = G.nodes.length - 1;
      if (saved > shown) addText("p", "", "The map shows the " + shown + " newest of " + saved + " saved analyses. Delete one of them to see an older one.");
      addLoadError(); return;
    }
    var v = analysisDetail(nd.a, nd.label);
    k.textContent = v.kind; h.textContent = v.title;
    v.lines.forEach(function (t) { var p = o.doc.createElement("p"); p.textContent = t; d.appendChild(p); });
    addLoadError();
    d.appendChild(deleteArea(nd.a));
  }

  /* The actions area of a saved analysis: one button, or the question with Delete and Keep it, or the reason a delete failed above the button. */
  function deleteArea(a) {
    var box = o.doc.createElement("div");
    box.className = "actions";
    function add(tag, cls, text, onClick) {
      var el = o.doc.createElement(tag);
      if (cls) el.className = cls;
      el.textContent = text;
      if (tag === "button") { el.type = "button"; el.addEventListener("click", onClick); }
      box.appendChild(el);
      return el;
    }
    function first(error) {
      box.textContent = "";
      if (error) add("p", "error", error);
      return add("button", "", "Delete this analysis", ask);
    }
    function ask() {
      box.textContent = "";
      add("p", "ask", ASK);
      var yes = add("button", "", "Delete", function () { go(yes, no); });
      var no = add("button", "", "Keep it", function () { if (!deleting) focusIfFree(first()); });
      focusIfFree(no);
    }
    function go(yes, no) {
      if (deleting) return;
      deleting = true; yes.disabled = true; no.disabled = true;
      o.invoke("delete_analysis", { id: a.id }).then(function (result) {
        deleting = false;
        return open().then(function () {
          if (loadError) { selected = 0; showDetail(0); } /* the deleted one is still in the old graph: take its panel away */
          addText("p", "note", deleteNote(result));
          focusIfFree(o.canvas);
        });
      }, function (e) {
        deleting = false;
        o.log("delete_analysis failed", e);
        var again = first("Could not delete: " + String((e && e.message) || e)); /* box is no longer on the page when another analysis was chosen meanwhile: nothing shows */
        if (o.detail.contains(box)) focusIfFree(again);
      });
    }
    first();
    return box;
  }

  function open() {
    var mine = ++ticket;
    reveal = o.now();
    return o.invoke("load_analyses").then(function (list) {
      if (mine !== ticket) return;
      G = buildMap(list); saved = Array.isArray(list) ? list.length : 0; loadError = ""; grabbed = -1; o.canvas.classList.remove("dragging");
      selected = 0; reveal = o.now(); showDetail(0); o.onGraph();
    }).catch(function (e) {
      if (mine !== ticket) return;
      o.log("load_analyses failed", e);
      loadError = String((e && e.message) || e);
      if (selected === 0) showDetail(0); /* the panel of a chosen analysis stays as it is */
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
