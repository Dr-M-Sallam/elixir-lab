#!/usr/bin/env node
/*
  Elixir Lab – image reference check (build time).

  Scans every photo the app refers to and checks that the file exists in images/.
  Sources (the same ones the app uses):
    1. elixir-lab-content.xlsx  – Atlas photo columns, Atlas "Types" images, Tests result-image columns
    2. index.html               – the built-in data (used when the spreadsheet is missing)
  A reference also counts as present if the same name exists with another extension
  (.jpg/.jpeg/.png/.webp, any case), because the app tries those too.

  Usage (from the site folder, Node 16+; no npm install needed):
    node tools/check-images.js            → writes image-report.md and image-report.json
    node tools/check-images.js --strict   → same, and exits with code 1 if anything is missing (for CI)
*/
"use strict";
const fs = require("fs"), path = require("path");
const ROOT = path.resolve(__dirname, "..");
const IMG_DIR = path.join(ROOT, "images");
const EXT = [".jpg", ".jpeg", ".png", ".webp"];
const strict = process.argv.includes("--strict");

/* ---------- files on disk ---------- */
const onDisk = fs.existsSync(IMG_DIR) ? fs.readdirSync(IMG_DIR) : [];
const lower = new Map(onDisk.map(f => [f.toLowerCase(), f]));
function resolve(name) {
  if (/^(https?:|data:)/.test(name)) return { status: "external", file: name };
  const base = name.replace(/^(\.\/)?images\//, "");
  if (onDisk.includes(base)) return { status: "ok", file: base };
  const stem = base.replace(/\.[A-Za-z]+$/, "").toLowerCase();
  for (const e of EXT) { const hit = lower.get(stem + e); if (hit) return { status: "variant", file: hit }; }
  return { status: "missing", file: base };
}

/* ---------- references ---------- */
const refs = []; // {file, section, entry, entryName, field, source}
const add = (file, section, entry, entryName, field, source) => {
  String(file || "").split(",").map(s => s.trim()).filter(Boolean)
    .forEach(f => refs.push({ file: f, section, entry, entryName, field, source }));
};

// 1. spreadsheet
const XLSX_FILE = path.join(ROOT, "elixir-lab-content.xlsx");
const secName = {};
if (fs.existsSync(XLSX_FILE)) {
  const X = require(path.join(ROOT, "xlsx.mini.min.js"));
  const wb = X.read(fs.readFileSync(XLSX_FILE), { type: "buffer" });
  const rows = n => wb.Sheets[n] ? X.utils.sheet_to_json(wb.Sheets[n], { defval: "", raw: true }) : [];
  const col = (r, pre) => { const k = Object.keys(r).find(k => k.trim().toLowerCase().startsWith(pre)); return k == null ? "" : String(r[k]).trim(); };
  rows("Sections").forEach(r => { secName[col(r, "type").toLowerCase() + ":" + col(r, "id")] = col(r, "name"); });
  rows("Atlas").forEach(r => {
    const id = col(r, "id"); if (!id) return;
    const sec = "Atlas › " + (secName["atlas:" + col(r, "section id")] || col(r, "section id"));
    const nm = col(r, "name") || id;
    add(col(r, "photos"), sec, id, nm, "Drug / main photo", "xlsx");
    add(col(r, "ts photos"), sec, id, nm, "T.S. photo", "xlsx");
    add(col(r, "diagnostic photos"), sec, id, nm, "Powder / diagnostic photo", "xlsx");
    col(r, "types").split(/\r?\n/).forEach(t => { const p = t.split(/\s+\|\s+/); if (p[1]) add(p[1], sec, id, nm, "Types photo", "xlsx"); });
  });
  rows("Tests").forEach(r => {
    const id = col(r, "id"); if (!id) return;
    const sec = "Tests › " + (secName["test:" + col(r, "section id")] || col(r, "section id"));
    const nm = col(r, "name") || id;
    add(col(r, "positive result image"), sec, id, nm, "Positive result", "xlsx");
    add(col(r, "negative result image"), sec, id, nm, "Negative result", "xlsx");
  });
}

// 2. built-in data in index.html (one JSON object per line)
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const seen = new Set(refs.map(r => r.entry + "|" + r.file));
html.split("\n").forEach(line => {
  const l = line.trim().replace(/,$/, "");
  if (!l.startsWith('{"id":')) return;
  let o; try { o = JSON.parse(l); } catch (e) { return; }
  const f = { img: "Drug / main photo", ts: "T.S. photo", de: "Powder / diagnostic photo", pi: "Positive result", ni: "Negative result" };
  const sec = o.c ? "Tests › " + (secName["test:" + o.c] || o.c) : "Atlas › " + (secName["atlas:" + o.s] || o.s || "?");
  const push = (file, field) => { if (seen.has(o.id + "|" + file)) return; seen.add(o.id + "|" + file); add(file, sec, o.id, o.n || o.id, field, "index.html"); };
  Object.keys(f).forEach(k => (o[k] || []).forEach(x => push(x, f[k])));
  (o.types || []).forEach(t => { const p = String(t).split(/\s+\|\s+/); if (p[1]) push(p[1].trim(), "Types photo"); });
});

/* ---------- report ---------- */
const uniq = new Map();
refs.forEach(r => { const k = r.file; if (!uniq.has(k)) uniq.set(k, { ...resolve(k), uses: [] }); uniq.get(k).uses.push(r); });
const missing = [...uniq.entries()].filter(([, v]) => v.status === "missing");
const variants = [...uniq.entries()].filter(([, v]) => v.status === "variant");
const bySec = {};
missing.forEach(([file, v]) => v.uses.forEach(u => {
  (bySec[u.section] = bySec[u.section] || []).push({ file, entry: u.entry, name: u.entryName, field: u.field });
}));
const referenced = new Set([...uniq.values()].filter(v => v.status !== "missing").map(v => v.file));
const unused = onDisk.filter(f => !referenced.has(f) && /\.(jpe?g|png|webp)$/i.test(f));

const now = new Date().toISOString().slice(0, 16).replace("T", " ");
let md = `# Elixir Lab – image report\n\nGenerated ${now} UTC by tools/check-images.js\n\n`;
md += `| | Count |\n|---|---|\n| Image references (unique files) | ${uniq.size} |\n| Found | ${uniq.size - missing.length} |\n| **Missing** | **${missing.length}** |\n| Found under another extension | ${variants.length} |\n| Files in images/ not referenced | ${unused.length} |\n\n`;
md += `## Missing files by section\n\nUpload each file to \`images/\` with exactly this name.\n\n`;
Object.keys(bySec).sort().forEach(s => {
  const list = bySec[s].sort((a, b) => a.name.localeCompare(b.name) || a.file.localeCompare(b.file));
  md += `### ${s} (${list.length})\n\n| File | Entry | Used as |\n|---|---|---|\n`;
  list.forEach(x => { md += `| \`${x.file}\` | ${x.name} (\`${x.entry}\`) | ${x.field} |\n`; });
  md += "\n";
});
if (variants.length) { md += `## Found under another extension\n\nThese work, but the reference and the file name differ.\n\n| Referenced | File on disk |\n|---|---|\n`; variants.forEach(([f, v]) => { md += `| \`${f}\` | \`${v.file}\` |\n`; }); md += "\n"; }
if (unused.length) { md += `## In images/ but not referenced\n\n${unused.map(f => "`" + f + "`").join(", ")}\n`; }

fs.writeFileSync(path.join(ROOT, "image-report.md"), md);
fs.writeFileSync(path.join(ROOT, "image-report.json"), JSON.stringify({
  generated: now, referenced: uniq.size, missing: missing.length,
  bySection: bySec, variants: variants.map(([f, v]) => ({ referenced: f, file: v.file })), unused
}, null, 2));
console.log(`Image references: ${uniq.size} · found: ${uniq.size - missing.length} · missing: ${missing.length} (sections: ${Object.keys(bySec).length})`);
console.log("Report: image-report.md, image-report.json");
if (strict && missing.length) process.exit(1);
