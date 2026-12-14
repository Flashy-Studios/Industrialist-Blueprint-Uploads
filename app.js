(() => {
  "use strict";

  const DEFAULT_OWNER = "Flashy-Studios";
  const DEFAULT_REPO = "Industrialist-Blueprint-Studio";
  const BRANCH = "main";
  const FOLDER = "Industrialist/";
  const $ = (id) => document.getElementById(id);
  const state = { blueprint: null, gallery: [], owner: DEFAULT_OWNER, repo: DEFAULT_REPO, token: "", selectedItem: "", camera: { yaw: -0.62, pitch: 0.72, zoom: 1 }, dragging: false, pointer: null };
  const canvas = $("scene");
  const ctx = canvas.getContext("2d");

  function setFeedback(message, type = "") { const el = $("feedback"); el.textContent = message; el.className = `feedback ${type}`; }
  function setUploadFeedback(message, type = "") { const el = $("upload-feedback"); el.textContent = message; el.className = `feedback dialog-feedback ${type}`; }
  function b64Utf8Decode(value) {
    const clean = value.replace(/\s/g, "").replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(clean);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  }
  function parseFrame(value, baseY) {
    if (!Array.isArray(value)) return null;
    const kind = value[0];
    if (kind === "cb") return { x: +value[1], y: +(baseY || 0), z: +value[2], yaw: (+value[3] || 0) * Math.PI / 2 };
    if (kind === "c") return { x: +value[1], y: +value[2], z: +value[3], yaw: (+value[4] || 0) * Math.PI / 2 };
    // Serialized CFrame values are ["C", x, y, z, r00, r01, r02, r10, ...].
    // Roblox yaw is derived from r02/r00 (indices 6 and 4 in this array).
    if (kind === "C") return { x: +value[1], y: +value[2], z: +value[3], yaw: Math.atan2(+value[6] || 0, +value[4] || 1) };
    return null;
  }
  function parseLegacyFrame(value) {
    if (!value || value.type !== "CFrame") return null;
    const x=+value.x,y=+value.y,z=+value.z;
    if(!Number.isFinite(x+y+z)) return null;
    return { x, y, z, yaw: Math.atan2(+value.c||0, Number.isFinite(+value.a)?+value.a:1) };
  }
  function vectorArray(value) {
    if (Array.isArray(value) && value.length >= 3) return [+value[0],+value[1],+value[2]];
    if (value && typeof value === "object" && Number.isFinite(+value.x) && Number.isFinite(+value.y) && Number.isFinite(+value.z)) return [+value.x,+value.y,+value.z];
    return null;
  }
  function sourcePath(arg, instances) {
    if (!Array.isArray(arg)) return "";
    if (arg[0] === "I") return String(instances[(+arg[1]) - 1] || "");
    if (arg[0] === "i" || arg[0] === "s") return String(arg[1] || "");
    return "";
  }
  function parseBlueprint(raw) {
    let text = String(raw || "").trim();
    if (!text) throw new Error("Paste a blueprint code first.");
    if (text.startsWith("IND-")) text = text.slice(4).replace(/\s/g, "");
    let data;
    if (text.startsWith("{")) data = JSON.parse(text);
    else data = JSON.parse(b64Utf8Decode(text));
    const isV2=!!data&&data.v===2&&Array.isArray(data.log);
    const isLegacy=!!data&&Array.isArray(data.log)&&data.log.some((record)=>record&&typeof record.path==="string"&&Array.isArray(record.args));
    if (!isV2 && !isLegacy) throw new Error("This viewer could not identify a supported Industrialist blueprint format.");

    const records = [];
    for (const rec of data.log) {
      const path = isV2
        ? (Array.isArray(rec.a)&&rec.a.length>=2?sourcePath(rec.a[0],data.ins||[]):"")
        : (rec.args[0]?.type==="Instance"?String(rec.args[0].path||""):"");
      const frame = isV2
        ? (Array.isArray(rec.a)&&rec.a.length>=2?parseFrame(rec.a[1],data.by):null)
        : parseLegacyFrame(rec.args[1]);
      if (!frame || !Number.isFinite(frame.x + frame.y + frame.z)) continue;
      const bits = path.split(".");
      const name = bits.at(-1) || "Unknown item";
      const category = bits.length > 1 ? bits.at(-2) : "Other";
      const catLower = `${category} ${name} ${path}`.toLowerCase();
      const kind = /pipe/.test(catLower) ? "pipe" : /wire|conveyor|belt/.test(catLower) ? "infra" : "building";
      records.push({ name, category, path, kind, ...frame });
    }
    if (!records.length) throw new Error("No placed items were found in this code. Check that it is a valid Industrialist build blueprint.");

    const rawConnections = isV2 ? (Array.isArray(data.cn)?data.cn:[]) : (Array.isArray(data.conns)?data.conns:[]);
    const connections = rawConnections.map((connection)=>({
      ...connection,
      a: vectorArray(connection.a || connection.aPos),
      b: vectorArray(connection.b || connection.bPos),
    })).filter((connection)=>connection.a&&connection.b);
    const rawWires = isV2 ? (Array.isArray(data.wr)?data.wr:[]) : (Array.isArray(data.wires)?data.wires:Array.isArray(data.wireConns)?data.wireConns:[]);
    const wires = rawWires.map((wire)=>({
      ...wire,
      a: vectorArray(wire.a || wire.aPos || wire.aConnPos),
      b: vectorArray(wire.b || wire.bPos || wire.bConnPos),
    })).filter((wire)=>wire.a&&wire.b);
    const counts = new Map();
    for (const item of records) {
      const key = `${item.category}::${item.name}::${item.kind}`;
      const row = counts.get(key) || { name: item.name, category: item.category, kind: item.kind, count: 0 };
      row.count++;
      counts.set(key, row);
    }
    const items = [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    const xs = records.map((r) => r.x), ys = records.map((r) => r.y), zs = records.map((r) => r.z);
    const min = { x: Math.min(...xs), y: Math.min(...ys), z: Math.min(...zs) };
    const max = { x: Math.max(...xs), y: Math.max(...ys), z: Math.max(...zs) };
    const footprint = { x: Math.max(2, max.x - min.x + 2), z: Math.max(2, max.z - min.z + 2) };
    const title = String(data.mt?.n || data.meta?.name || "Pasted blueprint").slice(0, 64);
    return { title, records, items, connections, wires, min, max, footprint, format: isV2 ? "IND v2" : "IND legacy", raw: String(raw).trim() };
  }
  function renderDetails(bp) {
    state.blueprint = bp;
    $("canvas-empty").classList.add("hidden");
    $("preview-title").textContent = bp.title;
    $("detail-name").textContent = bp.title;
    $("detail-records").textContent = bp.records.length.toLocaleString();
    $("detail-connections").textContent = `${bp.connections.length} pipes · ${bp.wires.length} wires`;
    $("detail-format").textContent = bp.format;
    $("detail-price").textContent = "Not included in code";
    $("stat-buildings").textContent = bp.records.length.toLocaleString();
    $("stat-types").textContent = bp.items.length.toLocaleString();
    $("stat-links").textContent = `${bp.connections.length + bp.wires.length}`;
    $("stat-footprint").textContent = `${bp.footprint.x.toFixed(0)} × ${bp.footprint.z.toFixed(0)}`;
    $("canvas-scale").textContent = `${bp.footprint.x.toFixed(0)} × ${bp.footprint.z.toFixed(0)} studs`;
    $("item-count").textContent = `${bp.items.length} item types`;
    $("download-code").disabled = false;
    $("copy-code").disabled = false;
    drawScene();
    renderItemRows();
  }
  function renderItemRows() {
    const bp = state.blueprint;
    const list = $("item-list");
    if (!bp) { list.innerHTML = '<div class="list-empty">Load a blueprint to see its item breakdown.</div>'; return; }
    const query = $("item-search").value.trim().toLowerCase();
    const matches = bp.items.filter((item) => `${item.name} ${item.category}`.toLowerCase().includes(query));
    list.innerHTML = matches.length ? matches.map((item) => {
      const key = `${item.category}::${item.name}`;
      return `<button class="item-row${state.selectedItem === key ? " selected" : ""}" data-item-key="${escapeHtml(key)}" aria-pressed="${state.selectedItem === key}"><span class="item-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</span><span class="item-category">${escapeHtml(item.category)}</span><span class="item-qty">× ${item.count}</span></button>`;
    }).join("") : '<div class="list-empty">No matching items.</div>';
    list.querySelectorAll(".item-row").forEach((row) => row.addEventListener("click", () => {
      state.selectedItem = state.selectedItem === row.dataset.itemKey ? "" : row.dataset.itemKey;
      renderItemRows(); drawScene();
    }));
  }
  function escapeHtml(value) { return String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]); }

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawScene();
  }
  function dimensions(item) {
    const label = `${item.category} ${item.name} ${item.path}`.toLowerCase();
    if (item.kind === "pipe") return /large|long|industrial/.test(label) ? [3.5, 0.55, 0.55] : [1.6, 0.42, 0.42];
    if (item.kind === "infra") return /conveyor|belt/.test(label) ? [4, 0.55, 1.25] : [1.4, 0.35, 0.35];
    if (/tank|silo|reservoir/.test(label)) return [2.4, 3.4, 2.4];
    if (/solar|panel/.test(label)) return [3, 0.35, 2];
    if (/logicbutton|button|switch|memory|logicgate|logicclock|resistor/.test(label)) return [1.2, 1.45, 1.2];
    if (/display|screen|monitor/.test(label)) return [2.6, 2.2, 0.65];
    if (/engine|turbine|generator|refinery|distill|boiler|furnace|extractor|separator/.test(label)) return [3.4, 2.8, 3.2];
    if (/power|electric/.test(label)) return [2, 2.4, 2];
    if (/factory|machine|industrial/.test(label)) return [2.8, 2.4, 2.8];
    return [2, 2, 2];
  }
  function drawScene() {
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const w = rect.width, h = rect.height;
    if (!w || !h) return;
    ctx.clearRect(0, 0, w, h);
    const bp = state.blueprint;
    if (!bp) return;
    const center = { x: (bp.min.x + bp.max.x) / 2, y: (bp.min.y + bp.max.y) / 2, z: (bp.min.z + bp.max.z) / 2 };
    const span = Math.max(bp.footprint.x, bp.footprint.z, bp.max.y - bp.min.y + 5, 8);
    const scale = Math.min(w, h) / (span * 1.85) * state.camera.zoom;
    const cy = Math.cos(state.camera.yaw), sy = Math.sin(state.camera.yaw);
    const cp = Math.cos(state.camera.pitch), sp = Math.sin(state.camera.pitch);
    const project = (x, y, z) => {
      x -= center.x; y -= center.y; z -= center.z;
      const rx = x * cy - z * sy;
      const rz = x * sy + z * cy;
      const py = y * cp - rz * sp;
      const depth = y * sp + rz * cp;
      return { x: w / 2 + rx * scale, y: h / 2 - py * scale + 15, depth };
    };
    const half = Math.max(bp.footprint.x, bp.footprint.z) / 2 + 4;
    const gridStep = Math.max(2, Math.ceil(half / 60) * 2);
    ctx.lineWidth = 1;
    for (let i = -half; i <= half; i += gridStep) {
      const a = project(center.x + i, bp.min.y - 1, center.z - half);
      const b = project(center.x + i, bp.min.y - 1, center.z + half);
      ctx.strokeStyle = "rgba(100,133,163,.12)"; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      const c = project(center.x - half, bp.min.y - 1, center.z + i);
      const d = project(center.x + half, bp.min.y - 1, center.z + i);
      ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.stroke();
    }
    const drawables = [];
    for (const item of bp.records) {
      const [dx, dy, dz] = dimensions(item), c = Math.cos(item.yaw), s = Math.sin(item.yaw);
      const corners = [];
      for (const [x, y, z] of [[-dx/2,-dy/2,-dz/2],[dx/2,-dy/2,-dz/2],[dx/2,dy/2,-dz/2],[-dx/2,dy/2,-dz/2],[-dx/2,-dy/2,dz/2],[dx/2,-dy/2,dz/2],[dx/2,dy/2,dz/2],[-dx/2,dy/2,dz/2]]) {
        corners.push(project(item.x + x*c - z*s, item.y + y, item.z + x*s + z*c));
      }
      const color = item.kind === "pipe" ? [255,162,87] : item.kind === "infra" ? [89,213,208] : [105,170,255];
      const itemKey = `${item.category}::${item.name}`;
      const isSelected = !state.selectedItem || state.selectedItem === itemKey;
      const faces = [[0,1,2,3],[4,7,6,5],[0,4,5,1],[3,2,6,7],[0,3,7,4],[1,5,6,2]];
      for (let i=0;i<faces.length;i++) {
        const face = faces[i], depth = face.reduce((n,k)=>n+corners[k].depth,0)/4;
        const shade = [0.72,1,0.62,0.82,0.53,0.9][i];
        drawables.push({ depth, corners: face.map((k)=>corners[k]), color: `rgba(${Math.round(color[0]*shade)},${Math.round(color[1]*shade)},${Math.round(color[2]*shade)},${isSelected ? ".83" : ".12"})`, stroke: `rgba(${color[0]},${color[1]},${color[2]},${isSelected ? ".82" : ".12"})` });
      }
    }
    drawables.sort((a,b)=>a.depth-b.depth);
    for (const face of drawables) {
      ctx.beginPath(); ctx.moveTo(face.corners[0].x,face.corners[0].y);
      for (let i=1;i<face.corners.length;i++) ctx.lineTo(face.corners[i].x,face.corners[i].y);
      ctx.closePath(); ctx.fillStyle=face.color; ctx.fill(); ctx.strokeStyle=face.stroke; ctx.lineWidth=state.selectedItem ? 1.1 : .7; ctx.stroke();
    }
    for (const wire of bp.wires) {
      const a = wire.a || wire.ac, b = wire.b || wire.bc;
      if (!Array.isArray(a) || !Array.isArray(b)) continue;
      const p1=project(+a[0],+a[1],+a[2]),p2=project(+b[0],+b[1],+b[2]);
      ctx.beginPath();ctx.moveTo(p1.x,p1.y);ctx.lineTo(p2.x,p2.y);ctx.strokeStyle="rgba(89,213,208,.7)";ctx.lineWidth=1.2;ctx.stroke();
    }
    for (const connection of bp.connections) {
      if (!Array.isArray(connection.a) || !Array.isArray(connection.b)) continue;
      const p1=project(+connection.a[0],+connection.a[1],+connection.a[2]),p2=project(+connection.b[0],+connection.b[1],+connection.b[2]);
      ctx.beginPath();ctx.moveTo(p1.x,p1.y);ctx.lineTo(p2.x,p2.y);ctx.strokeStyle="rgba(255,162,87,.55)";ctx.lineWidth=1;ctx.stroke();
    }
  }
  function setView(view) {
    document.querySelectorAll(".nav-button").forEach((button)=>button.classList.toggle("active",button.dataset.view===view));
    document.querySelectorAll(".page-view").forEach((section)=>section.classList.toggle("active",section.id===`${view}-view`));
    $("crumb-current").textContent = view === "gallery" ? "Blueprint Gallery" : "Blueprint Viewer";
    if (view === "gallery") loadGallery();
  }
  function loadIntoViewer(code, label) {
    try {
      const bp = parseBlueprint(code);
      state.selectedItem = "";
      if (label) bp.title = label;
      $("blueprint-code").value = code;
      $("code-count").textContent = `${code.length.toLocaleString()} characters`;
      renderDetails(bp);
      setFeedback(`Preview ready: ${bp.records.length.toLocaleString()} placed items. No game action was performed.`, "success");
      setView("viewer");
      return true;
    } catch (error) { setFeedback(error.message || "Could not read this blueprint.", "error"); return false; }
  }
  async function loadGallery() {
    const grid = $("gallery-grid");
    grid.innerHTML = '<div class="gallery-empty"><div class="empty-cube">◇</div><strong>Loading the gallery</strong><span>Reading public blueprint names from GitHub…</span></div>';
    try {
      const url = `https://raw.githubusercontent.com/${DEFAULT_OWNER}/${DEFAULT_REPO}/${BRANCH}/${FOLDER}gallery.json`;
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error(`Gallery manifest not found (${response.status}).`);
      const manifest = await response.json();
      state.gallery = Array.isArray(manifest.blueprints) ? manifest.blueprints.filter((entry)=>entry && typeof entry.name==="string" && typeof entry.file==="string") : [];
      $("nav-count").textContent = String(state.gallery.length);
      renderGallery();
      $("repo-status").textContent = "Gallery connected";
    } catch (error) {
      state.gallery = []; $("nav-count").textContent = "0";
      grid.innerHTML = `<div class="gallery-empty"><div class="empty-cube">◇</div><strong>Gallery is not online yet</strong><span>${escapeHtml(error.message)} Create and publish the repository to enable gallery browsing.</span></div>`;
      $("gallery-count").textContent = "Not connected";
      $("repo-status").textContent = "Preview ready";
    }
  }
  function renderGallery() {
    const query = $("gallery-search").value.trim().toLowerCase();
    const entries = state.gallery.filter((entry)=>entry.name.toLowerCase().includes(query));
    $("gallery-count").textContent = `${entries.length} blueprint${entries.length===1?"":"s"}`;
    const grid=$("gallery-grid");
    if (!entries.length) { grid.innerHTML='<div class="gallery-empty"><div class="empty-cube">◇</div><strong>No blueprints yet</strong><span>Upload a build to start the gallery.</span></div>';return; }
    grid.innerHTML=entries.map((entry,index)=>`<article class="gallery-card" data-entry="${index}"><div class="gallery-card-top"><span class="gallery-card-icon">◇</span><span class="gallery-card-type">INDUSTRIALIST BUILD</span></div><h3>${escapeHtml(entry.name)}</h3><p>Open to download the blueprint code and inspect its layout.</p><div class="gallery-card-footer"><span>${escapeHtml(entry.file.split("/").at(-1))}</span><span>Preview →</span></div></article>`).join("");
    grid.querySelectorAll(".gallery-card").forEach((card)=>card.addEventListener("click",()=>openGalleryEntry(entries[+card.dataset.entry])));
  }
  async function openGalleryEntry(entry) {
    setView("viewer"); setFeedback(`Loading ${entry.name}…`);
    try {
      if (!/^blueprints\/[\w .()\-]+\.txt$/i.test(entry.file)) throw new Error("Gallery entry has an unsupported file path. Only .txt blueprints are accepted.");
      const url=`https://raw.githubusercontent.com/${DEFAULT_OWNER}/${DEFAULT_REPO}/${BRANCH}/${FOLDER}${entry.file}`;
      const response=await fetch(url); if(!response.ok) throw new Error(`Blueprint download failed (${response.status}).`);
      const raw=await response.text(); loadIntoViewer(raw,entry.name);
    } catch(error) { setFeedback(error.message||"Could not open that blueprint.","error"); }
  }
  function toBase64Utf8(value) {
    const bytes = new TextEncoder().encode(value);
    let binary = "";
    const chunk = 0x8000;
    for (let i=0;i<bytes.length;i+=chunk) binary += String.fromCharCode(...bytes.subarray(i,Math.min(i+chunk,bytes.length)));
    return btoa(binary);
  }
  async function githubRequest(url, token, options={}) {
    const response=await fetch(url,{...options,headers:{Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28",Authorization:`Bearer ${token}`,...(options.headers||{})}});
    let data={}; try{data=await response.json();}catch{}
    if(!response.ok) throw new Error(data.message||`GitHub returned ${response.status}.`);
    return data;
  }
  async function uploadBlueprint() {
    const name=$("upload-name").value.trim(),owner=$("upload-owner").value.trim(),repo=$("upload-repo").value.trim(),token=$("github-token").value.trim();
    const raw=$("blueprint-code").value.trim();
    if(!state.blueprint) return setUploadFeedback("Load a valid blueprint in the viewer first.","error");
    if(!name||name.length>64) return setUploadFeedback("Enter a gallery name between 1 and 64 characters.","error");
    if(!/^[A-Za-z0-9_.-]+$/.test(owner)||!/^[A-Za-z0-9_.-]+$/.test(repo)) return setUploadFeedback("Check the GitHub owner and repository fields.","error");
    if(!token) return setUploadFeedback("Enter a fine-grained token with Contents read/write access.","error");
    if(raw.length>1_000_000) return setUploadFeedback("This upload is over the 1 MB site limit.","error");
    const ext="txt";
    const slug=name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,60);
    if(!slug) return setUploadFeedback("Use letters or numbers in the gallery name.","error");
    const api=`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/`;
    const path=`${FOLDER}blueprints/${slug}.${ext}`;
    const button=$("submit-upload");button.disabled=true;button.textContent="Uploading…";
    try {
      const manifestPath=`${FOLDER}gallery.json`;
      let manifest,manifestSha;
      try {
        const saved=await githubRequest(`${api}${manifestPath}?ref=${BRANCH}`,token);
        manifestSha=saved.sha;
        manifest=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(saved.content.replace(/\s/g,"")),c=>c.charCodeAt(0))));
      } catch(error) {
        if(!String(error.message).includes("Not Found")) throw error;
        manifest={blueprints:[]};
      }
      if(!Array.isArray(manifest.blueprints)) throw new Error("gallery.json must contain a blueprints list.");
      if(manifest.blueprints.some((item)=>String(item.name||"").toLowerCase()===name.toLowerCase())) throw new Error("That gallery name already exists.");
      await githubRequest(`${api}${path}`,token,{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({message:`Add blueprint ${name}`,content:toBase64Utf8(raw),branch:BRANCH})});
      manifest.blueprints.push({name,file:`blueprints/${slug}.${ext}`});
      const update={message:`Add ${name} to the blueprint gallery`,content:toBase64Utf8(JSON.stringify(manifest,null,2)),branch:BRANCH};
      if(manifestSha) update.sha=manifestSha;
      try { await githubRequest(`${api}${manifestPath}`,token,{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(update)}); }
      catch(error) { throw new Error(`Blueprint file uploaded, but gallery.json did not update: ${error.message}`); }
      setUploadFeedback(`Uploaded “${name}” to ${owner}/${repo}.`,"success");
      $("repo-status").textContent="Upload complete";
      state.owner=owner;state.repo=repo;
      setTimeout(()=>{ $("github-token").value="";loadGallery(); },1300);
    } catch(error) { setUploadFeedback(error.message||"Upload failed. Check the token permissions and repository.","error"); }
    finally { button.disabled=false;button.innerHTML='Upload to GitHub <span>→</span>'; }
  }

  document.querySelectorAll(".nav-button").forEach((button)=>button.addEventListener("click",()=>setView(button.dataset.view)));
  $("preview-code").addEventListener("click",()=>loadIntoViewer($("blueprint-code").value));
  $("blueprint-code").addEventListener("input",()=>{const v=$("blueprint-code").value;$("code-count").textContent=`${v.length.toLocaleString()} characters`;$("copy-code").disabled=!v;});
  $("clear-code").addEventListener("click",()=>{$("blueprint-code").value="";$("code-count").textContent="0 characters";setFeedback("Paste a code or open a saved blueprint to start.");});
  $("copy-code").addEventListener("click",async()=>{try{await navigator.clipboard.writeText($("blueprint-code").value);setFeedback("Blueprint code copied.","success");}catch{setFeedback("Clipboard access was blocked by the browser.","error");}});
  $("download-code").addEventListener("click",()=>{if(!state.blueprint)return;const blob=new Blob([state.blueprint.raw],{type:"text/plain;charset=utf-8"});const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=`${state.blueprint.title.replace(/[^a-z0-9-_]+/gi,"-")}.txt`;a.click();URL.revokeObjectURL(a.href);});
  $("blueprint-file").addEventListener("change",async(event)=>{const file=event.target.files?.[0];if(!file)return;if(!/\.txt$/i.test(file.name)){setFeedback("Only .txt blueprint files are accepted.","error");event.target.value="";return;}const raw=await file.text();$("upload-name").value=file.name.replace(/\.txt$/i,"");loadIntoViewer(raw,file.name.replace(/\.txt$/i,""));});
  const drop=$("drop-zone");drop.addEventListener("click",()=>$("blueprint-file").click());
  for(const eventName of ["dragenter","dragover"]) drop.addEventListener(eventName,(event)=>{event.preventDefault();drop.classList.add("dragover");});
  for(const eventName of ["dragleave","drop"]) drop.addEventListener(eventName,(event)=>{event.preventDefault();drop.classList.remove("dragover");});
  drop.addEventListener("drop",async(event)=>{const file=event.dataTransfer.files?.[0];if(file){if(!/\.txt$/i.test(file.name)){setFeedback("Only .txt blueprint files are accepted.","error");return;}const raw=await file.text();$("upload-name").value=file.name.replace(/\.txt$/i,"");loadIntoViewer(raw,file.name.replace(/\.txt$/i,""));}});
  $("item-search").addEventListener("input",renderItemRows);
  $("gallery-search").addEventListener("input",renderGallery);
  $("refresh-gallery").addEventListener("click",loadGallery);
  $("reset-camera").addEventListener("click",()=>{state.camera={yaw:-.62,pitch:.72,zoom:1};drawScene();});
  $("open-upload").addEventListener("click",()=>{if(!state.blueprint){setFeedback("Load a blueprint before uploading it.","error");return;}setUploadFeedback("");$("upload-dialog").showModal();});
  $("cancel-upload").addEventListener("click",()=>$("upload-dialog").close());
  $("submit-upload").addEventListener("click",uploadBlueprint);
  canvas.addEventListener("pointerdown",(event)=>{state.dragging=true;state.pointer={x:event.clientX,y:event.clientY};canvas.setPointerCapture(event.pointerId);});
  canvas.addEventListener("pointermove",(event)=>{if(!state.dragging)return;const dx=event.clientX-state.pointer.x,dy=event.clientY-state.pointer.y;state.pointer={x:event.clientX,y:event.clientY};state.camera.yaw+=dx*.008;state.camera.pitch=Math.max(.15,Math.min(1.35,state.camera.pitch+dy*.006));drawScene();});
  for(const n of ["pointerup","pointercancel","lostpointercapture"])canvas.addEventListener(n,()=>{state.dragging=false;});
  canvas.addEventListener("wheel",(event)=>{event.preventDefault();state.camera.zoom=Math.max(.25,Math.min(4,state.camera.zoom*(event.deltaY>0?.9:1.1)));drawScene();},{passive:false});
  window.addEventListener("resize",resizeCanvas);
  resizeCanvas();
  loadGallery();
})();

