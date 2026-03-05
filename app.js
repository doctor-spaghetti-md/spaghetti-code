/* Playlist Feedback Dashboard v2
   Fixes:
   - Charts are constrained by .chartBox height (no infinite stretching)
   - Better mobile layout
   - Brighter theme (CSS)
*/

const els = {
  q: document.getElementById("q"),
  closest: document.getElementById("closest"),
  mood: document.getElementById("mood"),
  guitar: document.getElementById("guitar"),
  synth: document.getElementById("synth"),
  revisit: document.getElementById("revisit"),
  resetBtn: document.getElementById("resetBtn"),
  chipRow: document.getElementById("chipRow"),
  tbl: document.getElementById("tbl"),
  thead: document.querySelector("#tbl thead"),
  tbody: document.querySelector("#tbl tbody"),
  rowCount: document.getElementById("rowCount"),
  metricCards: document.getElementById("metricCards"),
  copyBtn: document.getElementById("copyBtn"),
};

const state = {
  ratingBucket: null, // 1-5 rounded rating filter (set via chart)

  raw: [],
  rows: [],
  charts: {},
  columns: [],
};

const CSV_URL = null;

async function loadData(){
  // Netlify-friendly: prefer embedded JSON (no fetch, no path issues)
  const tag = document.getElementById("tracks-data");
  if (tag){
    try{
      const raw = tag.textContent.trim();
      const rows = JSON.parse(raw);
      // Normalize: ensure numeric columns are numbers
      return rows.map(r => {
        const out = {...r};
        if (out["Overall Rating (1-5)"] != null) out["Overall Rating (1-5)"] = Number(out["Overall Rating (1-5)"]);
        return out;
      });
    }catch(e){
      console.error("Embedded data parse failed", e);
    }
  }

  // Fallback: if embedded data is missing or invalid, stop with a clear error.
  throw new Error("Embedded data missing or invalid.");
}


// Neon glow plugin for Chart.js (subtle, readable)
const neonGlow = {
  id: "neonGlow",
  beforeDatasetsDraw(chart, args, opts){
    const {ctx} = chart;
    ctx.save();
    ctx.shadowBlur = opts?.blur ?? 14;
    ctx.shadowColor = opts?.color ?? "rgba(255,49,207,.35)";
  },
  afterDatasetsDraw(chart){
    chart.ctx.restore();
  }
};
Chart.register(neonGlow);

const GALAXY = {
  hotpink: "rgba(255,0,184,.90)",
  pink:    "rgba(255,43,214,.88)",
  blue:    "rgba(40,215,255,.78)",
  purple:  "rgba(139,91,255,.76)",
  lime:    "rgba(182,255,46,.60)",
  yellow:  "rgba(255,232,74,.62)",
  ink:     "rgba(7,0,13,.80)"
};


/* ---------- utils ---------- */
const n = (x) => {
  const v = parseFloat(x);
  return Number.isFinite(v) ? v : null;
};
const fmt1 = (x) => (x == null ? "—" : (Math.round(x * 10) / 10).toFixed(1));
const uniq = (arr) => Array.from(new Set(arr.filter(Boolean))).sort((a,b)=>String(a).localeCompare(String(b)));

/* ---------- load ---------- */
Papa.parse(CSV_URL, {
  download: true,
  header: true,
  dynamicTyping: false,
  skipEmptyLines: true,
  complete: (res) => {
    state.raw = (res.data || []).map(cleanRow);
    state.columns = Object.keys(state.raw[0] || {});
    initFilters();
    wire();
    apply();
  },
  error: (err) => {
    console.error(err);
    alert("Could not load embedded data. Please re-export the bundle or tell Kat to regenerate it.\n\nDetails: , use a local server. See README in the zip.");
  }
});

function cleanRow(r){
  return {
    ...r,
    "Overall Rating (1-5)": n(r["Overall Rating (1-5)"]),
    "Energy": n(r["Energy"]),
    "Tempo": n(r["Tempo"]),
    "Valence": n(r["Valence"]),
    "Acousticness": n(r["Acousticness"]),
    "Instrumentalness": n(r["Instrumentalness"]),
    "Speechiness": n(r["Speechiness"]),
    "Loudness": n(r["Loudness"]),
    "Closest to My Taste": (r["Closest to My Taste"] || "").trim(),
    "Mood Fit": (r["Mood Fit"] || "").trim(),
    "Melodic Guitar Presence": (r["Melodic Guitar Presence"] || "").trim(),
    "Synth Texture": (r["Synth Texture"] || "").trim(),
    "Would Revisit?": (r["Would Revisit?"] || "").trim().toLowerCase(),
    "Artist Name(s)": (r["Artist Name(s)"] || "").trim(),
    "Track Name": (r["Track Name"] || "").trim(),
    "Album Name": (r["Album Name"] || "").trim(),
  };
}

/* ---------- filters ---------- */
function initFilters(){
  fillSelect(els.mood, uniq(state.raw.map(r=>r["Mood Fit"])));
  fillSelect(els.guitar, uniq(state.raw.map(r=>r["Melodic Guitar Presence"])));
  fillSelect(els.synth, uniq(state.raw.map(r=>r["Synth Texture"])));
}

function fillSelect(sel, values){
  values.forEach(v => {
    const o = document.createElement("option");
    o.value = v;
    o.textContent = v;
    sel.appendChild(o);
  });
}

function wire(){
  [els.q, els.closest, els.mood, els.guitar, els.synth, els.revisit].forEach(el => {
    el.addEventListener("input", apply);
    el.addEventListener("change", apply);
  });

  els.resetBtn.addEventListener("click", () => {
    els.q.value = "";
    els.closest.value = "";
    els.mood.value = "";
    els.guitar.value = "";
    els.synth.value = "";
    els.revisit.value = "";
    apply();
  });

  els.copyBtn.addEventListener("click", copyVisibleAsTSV);
}

/* ---------- apply ---------- */
function apply(){
  const q = (els.q.value || "").trim().toLowerCase();
  const f = {
    closest: els.closest.value || "",
    mood: els.mood.value || "",
    guitar: els.guitar.value || "",
    synth: els.synth.value || "",
    revisit: (els.revisit.value || "").toLowerCase(),
  };

  state.rows = state.raw.filter(r => {
    if (q){
      const hay = `${r["Track Name"]} ${r["Album Name"]} ${r["Artist Name(s)"]}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (f.closest && r["Closest to My Taste"] !== f.closest) return false;
    if (f.mood && r["Mood Fit"] !== f.mood) return false;
    if (f.guitar && r["Melodic Guitar Presence"] !== f.guitar) return false;
    if (f.synth && r["Synth Texture"] !== f.synth) return false;
    if (f.revisit && (r["Would Revisit?"] || "") !== f.revisit) return false;
    if (state.ratingBucket != null){
      const rr = r["Overall Rating (1-5)"];
      if (rr == null) return false;
      if (Math.round(rr) !== state.ratingBucket) return false;
    }
    return true;
  });

  renderChips(q, f);
  renderTable();
  renderMetrics();
  renderCharts();
}

/* ---------- chips ---------- */
function renderChips(q, f){
  const chips = [];
  if (q) chips.push(["Search", q]);
  if (f.closest) chips.push(["Closest", f.closest]);
  if (f.mood) chips.push(["Mood", f.mood]);
  if (f.guitar) chips.push(["Guitar", f.guitar]);
  if (f.synth) chips.push(["Synth", f.synth]);
  if (f.revisit) chips.push(["Revisit", f.revisit]);
  if (state.ratingBucket != null) chips.push(["Rating", String(state.ratingBucket)]);

  els.chipRow.innerHTML = "";
  if (!chips.length){
    const d = document.createElement("div");
    d.className = "chip";
    d.textContent = "No filters applied.";
    els.chipRow.appendChild(d);
    return;
  }
  chips.forEach(([k,v]) => {
    const d = document.createElement("div");
    d.className = "chip";
    d.innerHTML = `<b>${escapeHtml(k)}:</b> ${escapeHtml(v)}`;
    els.chipRow.appendChild(d);
  });
}

/* ---------- table ---------- */
function renderTable(){
  const cols = [
    "Track Name",
    "Artist Name(s)",
    "Album Name",
    "Overall Rating (1-5)",
    "Closest to My Taste",
    "Mood Fit",
    "Melodic Guitar Presence",
    "Synth Texture",
    "Would Revisit?",
    "Tempo",
    "Valence",
    "Energy"
  ].filter(c => state.columns.includes(c));

  els.thead.innerHTML = "";
  const trh = document.createElement("tr");
  cols.forEach(c => {
    const th = document.createElement("th");
    th.textContent = c;
    trh.appendChild(th);
  });
  els.thead.appendChild(trh);

  els.tbody.innerHTML = "";
  state.rows.forEach(r => {
    const tr = document.createElement("tr");
    cols.forEach(c => {
      const td = document.createElement("td");

      if (c === "Closest to My Taste"){
        const v = r[c] || "—";
        const cls = v === "High" ? "pHigh" : v === "Medium" ? "pMed" : "pLow";
        td.innerHTML = `<span class="badgePill ${cls}">${escapeHtml(v)}</span>`;
      } else if (c === "Overall Rating (1-5)"){
        td.textContent = r[c] == null ? "—" : fmt1(r[c]);
      } else if (["Tempo","Valence","Energy"].includes(c)){
        td.textContent = r[c] == null ? "—" : fmt1(r[c]);
      } else {
        td.textContent = r[c] || "—";
      }

      tr.appendChild(td);
    });
    els.tbody.appendChild(tr);
  });

  els.rowCount.textContent = `${state.rows.length} row${state.rows.length === 1 ? "" : "s"}`;
}

function escapeHtml(str){
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

/* ---------- metrics ---------- */
function renderMetrics(){
  const rows = state.rows;
  const total = rows.length;

  const avgRating = avg(rows.map(r=>r["Overall Rating (1-5)"]));
  const pctHigh = total ? (count(rows, r=>r["Closest to My Taste"]==="High")/total)*100 : 0;
  const pctRevisitYes = total ? (count(rows, r=>(r["Would Revisit?"]||"")==="yes")/total)*100 : 0;

  const topMood = topKey(rows.map(r=>r["Mood Fit"]));
  const topGuitar = topKey(rows.map(r=>r["Melodic Guitar Presence"]));
  const topSynth = topKey(rows.map(r=>r["Synth Texture"]));

  const cards = [
    { k: "Visible tracks", v: total, s: "After filters" },
    { k: "Avg rating", v: fmt1(avgRating), s: "Higher = closer match" },
    { k: "% High match", v: `${Math.round(pctHigh)}%`, s: "Closest-to-taste label" },
    { k: "% “Revisit: yes”", v: `${Math.round(pctRevisitYes)}%`, s: "Would play again" },
    { k: "Most common mood", v: topMood || "—", s: "In filtered view" },
    { k: "Common guitar level", v: topGuitar || "—", s: "In filtered view" },
    { k: "Common synth level", v: topSynth || "—", s: "In filtered view" },
    { k: "Quick pattern", v: suggest(rows), s: "Auto-summary of this view" },
  ];

  els.metricCards.innerHTML = "";
  cards.forEach(c => {
    const d = document.createElement("div");
    d.className = "card";
    d.innerHTML = `
      <div class="k">${escapeHtml(c.k)}</div>
      <div class="v">${escapeHtml(String(c.v))}</div>
      <div class="s">${escapeHtml(c.s)}</div>
    `;
    els.metricCards.appendChild(d);
  });
}

function avg(nums){
  const a = nums.filter(v=>v!=null && Number.isFinite(v));
  if (!a.length) return null;
  return a.reduce((s,v)=>s+v,0)/a.length;
}
function count(arr, fn){ return arr.reduce((s,x)=>s+(fn(x)?1:0),0); }
function topKey(arr){
  const m = new Map();
  arr.filter(Boolean).forEach(v => m.set(v, (m.get(v)||0)+1));
  let best=null, bestN=0;
  for (const [k,v] of m.entries()){
    if (v>bestN){ best=k; bestN=v; }
  }
  return best;
}
function suggest(rows){
  if (!rows.length) return "Clear filters to see patterns.";
  const high = rows.filter(r=>r["Closest to My Taste"]==="High");
  const base = (high.length ? high : rows);
  const mood = topKey(base.map(r=>r["Mood Fit"]));
  const guitar = topKey(base.map(r=>r["Melodic Guitar Presence"]));
  const synth = topKey(base.map(r=>r["Synth Texture"]));
  const t = avg(base.map(r=>r["Tempo"]));
  const v = avg(base.map(r=>r["Valence"]));
  const parts = [];
  if (mood) parts.push(mood);
  if (guitar) parts.push(`${guitar} guitar`);
  if (synth) parts.push(`${synth} synth`);
  const tail = [];
  if (t != null) tail.push(`${Math.round(t)} bpm-ish`);
  if (v != null) tail.push(`valence ~${fmt1(v)}`);
  return `${parts.join(", ")}${tail.length ? " · " + tail.join(" · ") : ""}`;
}


function toggleChartFilter(kind, value){
  // Click again to clear
  if (kind === "closest"){
    els.closest.value = (els.closest.value === value) ? "" : value;
    apply();
    return;
  }
  if (kind === "mood"){
    els.mood.value = (els.mood.value === value) ? "" : value;
    apply();
    return;
  }
  if (kind === "rating"){
    state.ratingBucket = (state.ratingBucket === value) ? null : value;
    apply();
    return;
  }
}

/* ---------- charts ---------- */
function renderCharts(){
  const rows = state.rows;

  const closestCounts = ["High","Medium","Low"].map(k => count(rows, r=>r["Closest to My Taste"]===k));

  const moodKeys = uniq(rows.map(r=>r["Mood Fit"]));
  const moodAvgs = moodKeys.map(k => avg(rows.filter(r=>r["Mood Fit"]===k).map(r=>r["Overall Rating (1-5)"])) || 0);

  const scatterPts = rows
    .filter(r => r["Tempo"] != null && r["Valence"] != null)
    .map(r => ({ x: r["Tempo"], y: r["Valence"], c: r["Closest to My Taste"] || "Low" }));

  const buckets = [1,2,3,4,5].map(v => count(rows, r => {
    const rr = r["Overall Rating (1-5)"];
    if (rr == null) return false;
    return Math.round(rr) === v;
  }));

  const base = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: { enabled: true }, neonGlow: { blur: 18, color: "rgba(255,43,214,.28)" }
    },
    scales: {
      x: { ticks: { color: "rgba(255,255,255,.75)" }, grid: { color: "rgba(255,255,255,.10)" } },
      y: { ticks: { color: "rgba(255,255,255,.75)" }, grid: { color: "rgba(255,255,255,.10)" } }
    }
  };

  upsertChart("chartClosest", "bar", {
    labels: ["High","Medium","Low"],
    datasets: [{ label: "Count", data: closestCounts, backgroundColor: [GALAXY.blue, GALAXY.purple, GALAXY.pink], borderColor: [GALAXY.blue, GALAXY.purple, GALAXY.pink], borderWidth: 1 }]
  }, {
    ...base,
    onClick: (evt, elements, chart) => {
      if (!elements?.length) return;
      const idx = elements[0].index;
      const label = chart.data.labels[idx];
      toggleChartFilter("closest", label);
    }
  });

  upsertChart("chartMood", "bar", {
    labels: moodKeys,
    datasets: [{ label: "Avg rating", data: moodAvgs, backgroundColor: GALAXY.hotpink, borderColor: GALAXY.pink, borderWidth: 1 }]
  }, {
    ...base,
    scales: { ...base.scales, y: { ...base.scales.y, suggestedMin: 1, suggestedMax: 5 } },
    onClick: (evt, elements, chart) => {
      if (!elements?.length) return;
      const idx = elements[0].index;
      const label = chart.data.labels[idx];
      toggleChartFilter("mood", label);
    }
  });

  const ds = (label) => scatterPts.filter(p=>p.c===label).map(p=>({x:p.x,y:p.y}));
  upsertChart("chartScatter", "scatter", {
    datasets: [
      { label: "High", data: ds("High"), pointBackgroundColor: GALAXY.blue, pointBorderColor: "rgba(255,255,255,.25)", pointRadius: 4 },
      { label: "Medium", data: ds("Medium"), pointBackgroundColor: "rgba(255,229,90,.70)", pointBorderColor: "rgba(255,255,255,.22)", pointRadius: 4 },
      { label: "Low", data: ds("Low"), pointBackgroundColor: GALAXY.pink, pointBorderColor: "rgba(255,255,255,.22)", pointRadius: 4 }
    ]
  }, {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: true, labels: { color: "rgba(255,255,255,.72)" } }, neonGlow: { blur: 18, color: "rgba(40,215,255,.22)" } },
    scales: {
      x: { title: { display:true, text:"Tempo (BPM)", color:"rgba(255,255,255,.72)" },
           ticks:{ color:"rgba(255,255,255,.75)" }, grid:{ color:"rgba(255,255,255,.10)" } },
      y: { title: { display:true, text:"Valence (mood)", color:"rgba(255,255,255,.72)" },
           ticks:{ color:"rgba(255,255,255,.75)" }, grid:{ color:"rgba(255,255,255,.10)" },
           suggestedMin: 0, suggestedMax: 1 }
    }
  });

  upsertChart("chartHist", "bar", {
    labels: ["1","2","3","4","5"],
    datasets: [{ label: "Count", data: buckets, backgroundColor: [GALAXY.pink, GALAXY.purple, GALAXY.blue, GALAXY.hotpink, GALAXY.yellow], borderColor: "rgba(255,255,255,.12)", borderWidth: 1 }]
  }, {
    ...base,
    onClick: (evt, elements, chart) => {
      if (!elements?.length) return;
      const idx = elements[0].index;
      const label = chart.data.labels[idx];
      const val = parseInt(label, 10);
      if (!Number.isFinite(val)) return;
      toggleChartFilter("rating", val);
    }
  });
}

function upsertChart(canvasId, type, data, options){
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;

  if (state.charts[canvasId]){
    state.charts[canvasId].data = data;
    state.charts[canvasId].options = options;
    state.charts[canvasId].update();
    return;
  }

  state.charts[canvasId] = new Chart(canvas, { type, data, options });
}

/* ---------- copy ---------- */
function copyVisibleAsTSV(){
  const rows = [];
  const headers = Array.from(els.thead.querySelectorAll("th")).map(th=>th.textContent.trim());
  rows.push(headers.join("\t"));

  Array.from(els.tbody.querySelectorAll("tr")).forEach(tr => {
    const cells = Array.from(tr.querySelectorAll("td")).map(td => td.textContent.replace(/\s+/g," ").trim());
    rows.push(cells.join("\t"));
  });

  const text = rows.join("\n");
  navigator.clipboard.writeText(text).then(() => {
    els.copyBtn.textContent = "Copied";
    setTimeout(()=> els.copyBtn.textContent = "Copy visible", 900);
  }).catch(() => alert("Copy failed. Your browser may block clipboard access."));
}
