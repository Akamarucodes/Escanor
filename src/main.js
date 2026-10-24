import { createOrb } from "./orb.js";

const tabs = [{ id: 1, title: "New conversation" }];
let activeTab = 1, nextTab = 2, toolIndex = 0;
const toolSamples = ["web_search", "execute_command", "forge_skill"];
const orb = createOrb(document.querySelector("#orb-canvas"));
const tabList = document.querySelector("#tabs");
const messageList = document.querySelector("#message-list");
const input = document.querySelector("#message-input");
const stateLabel = document.querySelector("#orb-state");

function renderTabs() {
  tabList.replaceChildren(...tabs.map((tab) => {
    const item = document.createElement("div"); item.className = `tab${tab.id === activeTab ? " is-active" : ""}`;
    const select = document.createElement("button"); select.type = "button"; select.className = "tab-select"; select.textContent = tab.title; select.setAttribute("aria-current", tab.id === activeTab ? "page" : "false"); select.addEventListener("click", () => { activeTab = tab.id; renderTabs(); });
    const close = document.createElement("button"); close.type = "button"; close.className = "tab-close"; close.textContent = "×"; close.setAttribute("aria-label", `Close ${tab.title}`); close.disabled = tabs.length === 1;
    close.addEventListener("click", () => { if (tabs.length === 1) return; const index = tabs.findIndex((entry) => entry.id === tab.id); tabs.splice(index, 1); if (activeTab === tab.id) activeTab = tabs[Math.max(0, index - 1)].id; renderTabs(); });
    item.append(select, close); return item;
  }));
}
function switchView(name) { document.querySelectorAll(".view").forEach((view) => { const selected = view.id === `${name}-view`; view.hidden = !selected; view.classList.toggle("is-visible", selected); }); document.querySelectorAll(".rail-button").forEach((button) => { const selected = button.dataset.view === name; button.classList.toggle("is-active", selected); button.setAttribute("aria-pressed", String(selected)); }); }
function appendMessage(kind, text) { const article = document.createElement("article"); article.className = `message ${kind}`; const label = document.createElement("span"); label.className = "message-label"; label.textContent = kind === "user" ? "You" : "Escanor"; const body = document.createElement("p"); body.textContent = text; article.append(label, body); messageList.append(article); messageList.scrollTop = messageList.scrollHeight; }
function resizeInput() { input.style.height = "auto"; input.style.height = `${Math.min(input.scrollHeight, 160)}px`; }

document.querySelector("#add-tab").addEventListener("click", () => { const tab = { id: nextTab, title: `Conversation ${nextTab}` }; nextTab += 1; tabs.push(tab); activeTab = tab.id; renderTabs(); });
document.querySelectorAll(".rail-button").forEach((button) => button.addEventListener("click", () => switchView(button.dataset.view)));
document.querySelectorAll("[data-orb-state]").forEach((button) => button.addEventListener("click", () => { const state = button.dataset.orbState; orb.setState(state); stateLabel.textContent = state; }));
document.querySelector("#show-tool").addEventListener("click", () => { orb.showTool(toolSamples[toolIndex]); toolIndex = (toolIndex + 1) % toolSamples.length; });
document.querySelector("#clear-tool").addEventListener("click", () => orb.hideTool());
input.addEventListener("input", resizeInput);
input.addEventListener("keydown", (event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); document.querySelector("#composer").requestSubmit(); } });
document.querySelector("#composer").addEventListener("submit", (event) => { event.preventDefault(); const text = input.value.trim(); if (!text) return; appendMessage("user", text); appendMessage("assistant", "Placeholder: real chat arrives in Phase 2"); input.value = ""; resizeInput(); });

const groups = [["analyses", ["Research", "Review", "Synthesis"]], ["skills", ["Prompting", "Writing", "Planning"]], ["projects", ["Escanor", "Atlas", "Northstar"]], ["tools", ["Search", "Terminal", "Canvas"]]];
const graph = document.querySelector("#skills-graph"); const palette = ["#5aa9ff", "#62c8ff", "#4386d9", "#83dcff"];
function renderGraph() {
  const width = Math.max(560, graph.parentElement.clientWidth), height = Math.max(340, graph.parentElement.clientHeight); graph.setAttribute("viewBox", `0 0 ${width} ${height}`); graph.replaceChildren();
  const nodes = groups.flatMap(([group, names], groupIndex) => names.map((name, index) => ({ name, group, groupIndex, index })));
  const positions = nodes.map((node) => ({ ...node, x: width * ((node.groupIndex + 0.5) / groups.length), y: height * ((node.index + 1) / 4) }));
  for (let groupIndex = 0; groupIndex < groups.length - 1; groupIndex += 1) positions.filter((node) => node.groupIndex === groupIndex).forEach((from, index) => { const to = positions.find((node) => node.groupIndex === groupIndex + 1 && node.index === (index + 1) % 3); const line = document.createElementNS("http://www.w3.org/2000/svg", "line"); line.setAttribute("x1", from.x); line.setAttribute("y1", from.y); line.setAttribute("x2", to.x); line.setAttribute("y2", to.y); line.setAttribute("class", "graph-link"); graph.append(line); });
  positions.forEach((node) => { const group = document.createElementNS("http://www.w3.org/2000/svg", "g"); group.setAttribute("class", "graph-node"); group.setAttribute("tabindex", "0"); group.setAttribute("role", "button"); group.setAttribute("aria-label", `${node.name}, ${node.group}`); const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle"); dot.setAttribute("cx", node.x); dot.setAttribute("cy", node.y); dot.setAttribute("r", "18"); dot.setAttribute("fill", palette[node.groupIndex]); const label = document.createElementNS("http://www.w3.org/2000/svg", "text"); label.setAttribute("x", node.x); label.setAttribute("y", node.y + 36); label.setAttribute("text-anchor", "middle"); label.textContent = node.name; const inspect = () => { document.querySelector("#map-hint").textContent = `${node.name} · ${node.group}`; }; group.addEventListener("mouseenter", inspect); group.addEventListener("focus", inspect); group.append(dot, label); graph.append(group); });
}
renderTabs(); renderGraph(); new ResizeObserver(renderGraph).observe(graph.parentElement);
