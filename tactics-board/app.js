// 画面側。ロジックは core.js、データは data.js（window.TB_DATA）。
(function () {
  "use strict";
  var D = window.TB_DATA, C = window.TBCore;
  var W = 1200, H = 849;
  var COLORS = ["#e53935", "#1e88e5", "#43a047", "#fdd835", "#ffffff", "#111111"];
  var TEAM_COLOR = { a: "#2979ff", b: "#ff6d00" };
  var TOKEN_R = 0.024; // 駒の半径（横幅比）

  var $ = function (id) { return document.getElementById(id); };
  var cv = $("cv"), ctx = cv.getContext("2d");

  var st = {
    rule: D.rules[1].name, stage: D.stages[0], scene: C.newScene(), fi: 0,
    tool: "move", color: COLORS[0], width: 8, armed: null, selId: null,
    history: [], drag: null, drawing: null, playing: null, showRange: true
  };
  var imgCache = {}, iconCache = {};

  function img(src, cache) {
    var c = cache || imgCache;
    if (!c[src]) { var i = new Image(); i.onload = function () { render(); }; i.src = src; c[src] = i; }
    return c[src];
  }
  var TYPE_ICON = { "シューター": "shooter", "ブラスター": "blaster", "ローラー": "roller", "フデ": "fude", "チャージャー": "charger",
    "スロッシャー": "slosher", "スピナー": "spinner", "マニューバー": "maneuver", "シェルター": "shelter", "ストリンガー": "stringer", "ワイパー": "wiper" };

  function frame() { return st.scene.frames[st.fi]; }
  function say(msg) { $("status").textContent = msg || ""; }

  // ---------- 保存 ----------
  function save() {
    try {
      localStorage.setItem(C.sceneKey(st.rule, st.stage), JSON.stringify(st.scene));
      localStorage.setItem(C.LAST_KEY, JSON.stringify({ rule: st.rule, stage: st.stage }));
    } catch (e) { say("保存できませんでした（ブラウザの保存領域がいっぱいか、禁止されています）"); }
  }
  function loadScene() {
    var s = null;
    try { s = C.validateScene(JSON.parse(localStorage.getItem(C.sceneKey(st.rule, st.stage)))); } catch (e) { s = null; }
    st.scene = s || C.newScene();
    st.fi = 0; st.selId = null; st.history = [];
  }
  function snap() { st.history.push(JSON.stringify(st.scene)); if (st.history.length > 60) st.history.shift(); }
  function changed() { save(); renderFrames(); render(); }

  // ---------- 描画 ----------
  function currentMapPath(f) {
    var ms = C.mapsFor(D.maps, st.stage);
    var m = ms[Math.min(f.layer, ms.length - 1)] || ms[0];
    return m ? m.path : null;
  }
  function render(tokensOverride, frameOverride) {
    var f = frameOverride || frame();
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#cfd8dc"; ctx.fillRect(0, 0, W, H);
    var p = currentMapPath(f);
    if (p) { var im = img(p); if (im.complete && im.naturalWidth) ctx.drawImage(im, 0, 0, W, H); }
    f.strokes.forEach(drawStroke);
    if (st.drawing) drawStroke(st.drawing);
    var toks = tokensOverride || f.tokens;
    if (st.showRange) toks.forEach(drawRange);
    toks.forEach(drawToken);
  }
  function drawStroke(s) {
    ctx.strokeStyle = s.c; ctx.fillStyle = s.c; ctx.lineWidth = s.w; ctx.lineCap = "round"; ctx.lineJoin = "round";
    var p = s.p;
    if (p.length === 1) { ctx.beginPath(); ctx.arc(p[0][0] * W, p[0][1] * H, s.w / 2, 0, 6.2832); ctx.fill(); return; }
    ctx.beginPath(); ctx.moveTo(p[0][0] * W, p[0][1] * H);
    for (var i = 1; i < p.length; i++) ctx.lineTo(p[i][0] * W, p[i][1] * H);
    ctx.stroke();
  }
  function drawRange(t) {
    var r = C.rangeFor(D.weapons, t.name) * W;
    ctx.beginPath(); ctx.arc(t.x * W, t.y * H, r, 0, 6.2832);
    ctx.fillStyle = TEAM_COLOR[t.team] + "26"; ctx.fill();
    ctx.setLineDash([8, 6]); ctx.lineWidth = 2; ctx.strokeStyle = TEAM_COLOR[t.team]; ctx.stroke(); ctx.setLineDash([]);
  }
  function shortName(n) { return n.length > 9 ? n.slice(0, 8) + "…" : n; }
  function drawToken(t) {
    var x = t.x * W, y = t.y * H, r = TOKEN_R * W;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832);
    ctx.fillStyle = "#fff"; ctx.fill();
    ctx.lineWidth = 5; ctx.strokeStyle = TEAM_COLOR[t.team]; ctx.stroke();
    if (t.id === st.selId && !st.exporting) { ctx.lineWidth = 3; ctx.strokeStyle = "#ffd23f"; ctx.beginPath(); ctx.arc(x, y, r + 6, 0, 6.2832); ctx.stroke(); }
    var key = TYPE_ICON[t.type];
    if (key) { var im = img("icons/" + key + ".svg", iconCache); if (im.complete && im.naturalWidth) ctx.drawImage(im, x - r * 0.7, y - r * 0.7, r * 1.4, r * 1.4); }
    ctx.font = "bold 15px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "top";
    ctx.lineWidth = 4; ctx.strokeStyle = "rgba(0,0,0,.85)"; ctx.strokeText(shortName(t.name), x, y + r + 4);
    ctx.fillStyle = "#fff"; ctx.fillText(shortName(t.name), x, y + r + 4);
  }

  // ---------- 入力 ----------
  function pos(e) {
    var b = cv.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)), y: Math.max(0, Math.min(1, (e.clientY - b.top) / b.height)) };
  }
  cv.addEventListener("pointerdown", function (e) {
    if (st.playing) return;
    cv.setPointerCapture(e.pointerId);
    var p = pos(e), f = frame();
    if (st.armed) {
      snap(); var t = C.addToken(f, st.armed, p.x, p.y, teamValue()); st.selId = t.id; showSel(); changed(); return;
    }
    if (st.tool === "pen") {
      snap(); st.drawing = { c: st.color, w: st.width, p: [[p.x, p.y]] }; render();
    } else if (st.tool === "eraser") {
      snap(); st.erasing = true; if (C.eraseAt(f, p.x, p.y, 0.018)) changed();
    } else {
      var t2 = C.hitToken(f, p.x, p.y, TOKEN_R * 1.3);
      if (t2) { snap(); st.selId = t2.id; st.drag = { id: t2.id, dx: t2.x - p.x, dy: t2.y - p.y }; }
      else st.selId = null;
      showSel(); render();
    }
  });
  cv.addEventListener("pointermove", function (e) {
    var p = pos(e), f = frame();
    if (st.drawing) { st.drawing.p.push([p.x, p.y]); render(); }
    else if (st.erasing) { if (C.eraseAt(f, p.x, p.y, 0.018)) changed(); }
    else if (st.drag) {
      var t = f.tokens.filter(function (k) { return k.id === st.drag.id; })[0];
      if (t) { t.x = Math.max(0, Math.min(1, p.x + st.drag.dx)); t.y = Math.max(0, Math.min(1, p.y + st.drag.dy)); render(); }
    }
  });
  function endPointer() {
    if (st.drawing) { frame().strokes.push(st.drawing); st.drawing = null; changed(); }
    if (st.drag) { st.drag = null; changed(); }
    st.erasing = false;
  }
  cv.addEventListener("pointerup", endPointer);
  cv.addEventListener("pointercancel", endPointer);

  // ---------- ツール ----------
  function setTool(t) {
    st.tool = t; st.armed = null; refreshArmed();
    document.querySelectorAll(".tool").forEach(function (b) { b.classList.toggle("on", b.dataset.tool === t); });
    say(t === "pen" ? "ペン: 図面の上をなぞって描く" : t === "eraser" ? "消しゴム: 線をなぞると、その線が消える" : "移動: ブキ駒をドラッグして動かす");
  }
  document.querySelectorAll(".tool").forEach(function (b) { b.addEventListener("click", function () { setTool(b.dataset.tool); }); });
  var colorsEl = $("colors");
  COLORS.forEach(function (c, i) {
    var b = document.createElement("button"); b.style.background = c; b.title = c; b.setAttribute("aria-label", "色 " + c);
    if (i === 0) b.classList.add("on");
    b.addEventListener("click", function () { st.color = c; colorsEl.querySelectorAll("button").forEach(function (x) { x.classList.toggle("on", x === b); }); setTool("pen"); });
    colorsEl.appendChild(b);
  });
  $("width").addEventListener("change", function (e) { st.width = +e.target.value; });
  $("undo").addEventListener("click", function () {
    stopPlay();
    if (!st.history.length) { say("戻せる操作がありません"); return; }
    var prev = C.validateScene(JSON.parse(st.history.pop()));
    if (prev) { st.scene = prev; st.fi = Math.min(st.fi, prev.frames.length - 1); st.selId = null; showSel(); changed(); }
  });
  $("clear").addEventListener("click", function () {
    stopPlay();
    var f = frame(); if (!f.strokes.length && !f.tokens.length) return;
    snap(); f.strokes = []; f.tokens = []; st.selId = null; showSel(); changed(); say("このフレームを全消ししました（「元に戻す」で復元できます）");
  });
  $("showRange").addEventListener("change", function (e) { st.showRange = e.target.checked; render(); });

  // ---------- ルール・ステージ・階層 ----------
  function fillSelect(el, items, cur) {
    el.innerHTML = "";
    items.forEach(function (v) { var o = document.createElement("option"); o.value = v; o.textContent = v; if (v === cur) o.selected = true; el.appendChild(o); });
  }
  function refreshStages() {
    var list = C.stagesForRule(D, st.rule);
    if (list.indexOf(st.stage) < 0) st.stage = list[0];
    fillSelect($("stage"), list, st.stage);
  }
  function renderLayers() {
    var el = $("layers"); el.innerHTML = "";
    var ms = C.mapsFor(D.maps, st.stage);
    if (ms.length < 2) return;
    ms.forEach(function (m, i) {
      var b = document.createElement("button"); b.textContent = m.label || ("図面" + (i + 1));
      if (frame().layer === i) b.classList.add("on");
      b.addEventListener("click", function () { stopPlay(); snap(); frame().layer = i; changed(); renderLayers(); });
      el.appendChild(b);
    });
  }
  function onSceneChange() { loadScene(); showSel(); renderFrames(); renderLayers(); render(); save(); }
  $("rule").addEventListener("change", function (e) { st.rule = e.target.value; refreshStages(); onSceneChange(); });
  $("stage").addEventListener("change", function (e) { st.stage = e.target.value; onSceneChange(); });

  // ---------- ブキ ----------
  function teamValue() { return document.querySelector("input[name=team]:checked").value; }
  function refreshArmed() {
    $("armed").classList.toggle("hidden", !st.armed);
    if (st.armed) $("armedName").textContent = "置く: " + st.armed.name + "（図面をタップ）";
    document.querySelectorAll("#wlist button").forEach(function (b) { b.classList.toggle("on", !!st.armed && b.dataset.name === st.armed.name); });
  }
  function renderWeaponList() {
    var type = $("wtype").value, q = $("wsearch").value.trim().toLowerCase(), ul = $("wlist");
    ul.innerHTML = "";
    D.weapons.filter(function (w) { return (!type || w.type === type) && (!q || w.name.toLowerCase().indexOf(q) >= 0); })
      .forEach(function (w) {
        var li = document.createElement("li"), b = document.createElement("button");
        b.dataset.name = w.name; b.innerHTML = "";
        b.appendChild(document.createTextNode(w.name));
        var s = document.createElement("small"); s.textContent = w.type; b.appendChild(s);
        b.addEventListener("click", function () { st.armed = w; st.tool = "move"; refreshArmed(); say("図面をタップして置く。続けて置けます。やめるときは「解除」"); });
        li.appendChild(b); ul.appendChild(li);
      });
    refreshArmed();
  }
  $("wtype").addEventListener("change", renderWeaponList);
  $("wsearch").addEventListener("input", renderWeaponList);
  $("disarm").addEventListener("click", function () { st.armed = null; refreshArmed(); });
  function showSel() {
    var t = frame().tokens.filter(function (k) { return k.id === st.selId; })[0];
    $("sel").classList.toggle("hidden", !t);
    if (t) $("selName").textContent = t.name + "（" + (t.team === "a" ? "味方" : "敵") + "）";
    else st.selId = null;
  }
  $("selDel").addEventListener("click", function () { snap(); C.removeToken(frame(), st.selId); st.selId = null; showSel(); changed(); });
  $("selTeam").addEventListener("click", function () {
    var t = frame().tokens.filter(function (k) { return k.id === st.selId; })[0];
    if (t) { snap(); t.team = t.team === "a" ? "b" : "a"; showSel(); changed(); }
  });

  // ---------- フレーム・再生 ----------
  function renderFrames() {
    var el = $("frameChips"); el.innerHTML = "";
    st.scene.frames.forEach(function (f, i) {
      var b = document.createElement("button"); b.textContent = String(i + 1); if (i === st.fi) b.classList.add("on");
      b.addEventListener("click", function () { if (st.playing) return; st.fi = i; st.selId = null; showSel(); renderFrames(); renderLayers(); render(); });
      el.appendChild(b);
    });
    renderLayers();
  }
  $("frameAdd").addEventListener("click", function () {
    stopPlay();
    if (st.scene.frames.length >= C.MAX_FRAMES) { say("フレームは最大" + C.MAX_FRAMES + "枚までです"); return; }
    snap(); st.scene.frames.splice(st.fi + 1, 0, C.clone(frame())); st.fi++; changed();
    say("いまのフレームをコピーして追加しました。駒を動かすと、再生で滑らかに移動します");
  });
  $("frameDel").addEventListener("click", function () {
    stopPlay();
    if (st.scene.frames.length < 2) { say("最後の1枚は削除できません（「全消し」を使ってください）"); return; }
    snap(); st.scene.frames.splice(st.fi, 1); st.fi = Math.min(st.fi, st.scene.frames.length - 1); st.selId = null; showSel(); changed();
  });
  var MOVE_MS = 1200, HOLD_MS = 500;
  function stopPlay() {
    if (!st.playing) return;
    cancelAnimationFrame(st.playing.raf); st.playing = null; $("play").textContent = "▶ 再生"; render();
  }
  $("play").addEventListener("click", function () {
    if (st.playing) { stopPlay(); return; }
    var fr = st.scene.frames;
    if (fr.length < 2) { say("フレームを2枚以上にすると再生できます（＋追加）"); return; }
    st.selId = null; showSel(); $("play").textContent = "■ 停止";
    var t0 = performance.now();
    st.playing = { raf: 0 };
    (function tick(now) {
      var seg = MOVE_MS + HOLD_MS, total = seg * (fr.length - 1) + HOLD_MS;
      var el = (now - t0) % total, i = Math.min(fr.length - 2, Math.floor(el / seg)), local = el - i * seg;
      var a = fr[i], b = fr[i + 1];
      if (el >= seg * (fr.length - 1)) { render(fr[fr.length - 1].tokens, fr[fr.length - 1]); }
      else if (local < MOVE_MS) { var u = local / MOVE_MS; u = u * u * (3 - 2 * u); render(C.interpTokens(a, b, u), b); }
      else render(b.tokens, b);
      if (st.playing) st.playing.raf = requestAnimationFrame(tick);
    })(t0);
  });

  // ---------- 画像保存 ----------
  $("savePng").addEventListener("click", function () {
    stopPlay(); st.exporting = true; render(); st.exporting = false;
    try {
      cv.toBlob(function (blob) {
        render();
        if (!blob) { say("画像を作れませんでした"); return; }
        var a = document.createElement("a"); a.href = URL.createObjectURL(blob);
        a.download = "戦術ボード_" + st.stage + "_" + st.rule + "_f" + (st.fi + 1) + ".png";
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
        say("画像を保存しました（いま表示中のフレーム）");
      }, "image/png");
    } catch (e) {
      render(); say("画像保存はhttp（サーバー経由）で開いたときだけ使えます。ファイルを直接開いている場合は、README の起動手順を使ってください");
    }
  });

  // ---------- 要望ボタン ----------
  function reqList() { try { return JSON.parse(localStorage.getItem(C.REQUEST_KEY)) || []; } catch (e) { return []; } }
  function renderReq() {
    var ul = $("reqList"); ul.innerHTML = "";
    reqList().slice().reverse().forEach(function (r) { var li = document.createElement("li"); li.textContent = r.at.slice(0, 16).replace("T", " ") + "  " + r.text; ul.appendChild(li); });
  }
  $("reqBtn").addEventListener("click", function () { renderReq(); $("reqDlg").showModal(); });
  $("reqSave").addEventListener("click", function () {
    var t = $("reqText").value.trim(); if (!t) return;
    var l = reqList(); l.push({ at: new Date().toISOString(), text: t, stage: st.stage, rule: st.rule });
    try { localStorage.setItem(C.REQUEST_KEY, JSON.stringify(l)); } catch (e) { return; }
    $("reqText").value = ""; renderReq();
  });

  // ---------- 起動 ----------
  (function init() {
    try { var last = JSON.parse(localStorage.getItem(C.LAST_KEY)); if (last && D.rules.some(function (r) { return r.name === last.rule; })) { st.rule = last.rule; st.stage = last.stage; } } catch (e) { /* 初回 */ }
    fillSelect($("rule"), D.rules.map(function (r) { return r.name; }), st.rule);
    refreshStages();
    var wt = $("wtype"); wt.innerHTML = '<option value="">全ブキ種</option>';
    D.weaponTypes.forEach(function (t) { var o = document.createElement("option"); o.value = t; o.textContent = t; wt.appendChild(o); });
    renderWeaponList();
    loadScene(); showSel(); renderFrames(); render();
    say("ブキを選んで図面をタップすると置けます。ペンで作戦を描き、フレームを増やすと再生できます");
  })();
})();
