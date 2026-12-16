// 戦術ボードの純粋ロジック（画面に依存しない。node でもブラウザでも動く）。
// 座標はすべて図面に対する割合（x: 0..1 = 横幅、y: 0..1 = 縦幅）。図面は 1200x849 固定比率。
// 保存形式 v1（決めたら変えない。変えるときは v を上げて移行関数を足す）:
//   キー: "spla-tactics-board:v1:scene:{ルール名}:{ステージ名}"
//   値  : {"v":1,"frames":[{"layer":0,"strokes":[{"c":"#e53935","w":4,"p":[[x,y],...]}],
//          "tokens":[{"id":"t1","name":"スプラシューター","type":"シューター","team":"a","x":0.5,"y":0.5}]}]}
(function (root) {
  "use strict";
  var VERSION = 1;
  var KEY_PREFIX = "spla-tactics-board:v1:";
  var ASPECT = 849 / 1200; // 縦/横
  var MAX_FRAMES = 20;

  function sceneKey(rule, stage) { return KEY_PREFIX + "scene:" + rule + ":" + stage; }
  var REQUEST_KEY = KEY_PREFIX + "requests";
  var LAST_KEY = KEY_PREFIX + "last";

  function newFrame(layer) { return { layer: layer || 0, strokes: [], tokens: [] }; }
  function newScene() { return { v: VERSION, frames: [newFrame(0)] }; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function clamp01(n) { return n < 0 ? 0 : n > 1 ? 1 : n; }

  // 保存データの検査と整形。壊れていたら null。
  function validateScene(raw) {
    if (!raw || typeof raw !== "object" || raw.v !== VERSION || !Array.isArray(raw.frames) || raw.frames.length === 0) return null;
    var frames = [];
    for (var i = 0; i < raw.frames.length && i < MAX_FRAMES; i++) {
      var f = raw.frames[i];
      if (!f || !Array.isArray(f.strokes) || !Array.isArray(f.tokens)) return null;
      var strokes = [];
      f.strokes.forEach(function (s) {
        if (!s || !Array.isArray(s.p) || s.p.length < 1) return;
        var pts = s.p.filter(function (q) { return Array.isArray(q) && isFinite(q[0]) && isFinite(q[1]); })
          .map(function (q) { return [clamp01(q[0]), clamp01(q[1])]; });
        if (pts.length) strokes.push({ c: String(s.c || "#e53935"), w: Number(s.w) > 0 ? Number(s.w) : 4, p: pts });
      });
      var tokens = [];
      f.tokens.forEach(function (t) {
        if (!t || typeof t.name !== "string" || !isFinite(t.x) || !isFinite(t.y)) return;
        tokens.push({ id: String(t.id || ("t" + tokens.length)), name: t.name, type: String(t.type || ""),
          team: t.team === "b" ? "b" : "a", x: clamp01(t.x), y: clamp01(t.y) });
      });
      frames.push({ layer: Number(f.layer) > 0 ? Number(f.layer) | 0 : 0, strokes: strokes, tokens: tokens });
    }
    return { v: VERSION, frames: frames };
  }

  // 線の消しゴム: (x,y) から半径 r（割合）以内を通る線を丸ごと消す。消した本数を返す。
  function eraseAt(frame, x, y, r) {
    var before = frame.strokes.length;
    frame.strokes = frame.strokes.filter(function (s) { return !strokeNear(s, x, y, r); });
    return before - frame.strokes.length;
  }
  function strokeNear(s, x, y, r) {
    var p = s.p;
    if (p.length === 1) return dist(p[0], x, y) <= r;
    for (var i = 1; i < p.length; i++) if (segDist(p[i - 1], p[i], x, y) <= r) return true;
    return false;
  }
  function dist(a, x, y) { var dx = (a[0] - x), dy = (a[1] - y) * ASPECT; return Math.sqrt(dx * dx + dy * dy); }
  function segDist(a, b, x, y) {
    // 縦を ASPECT 倍して「横幅基準の実距離」で測る
    var ax = a[0], ay = a[1] * ASPECT, bx = b[0], by = b[1] * ASPECT, px = x, py = y * ASPECT;
    var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    var t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
    var cx = ax + t * dx, cy = ay + t * dy;
    return Math.sqrt((px - cx) * (px - cx) + (py - cy) * (py - cy));
  }

  // 点 (x,y) に最も近いブキ駒（半径 r 以内）。後から置いたものを優先。なければ null。
  function hitToken(frame, x, y, r) {
    for (var i = frame.tokens.length - 1; i >= 0; i--) {
      var t = frame.tokens[i];
      if (dist([t.x, t.y], x, y) <= r) return t;
    }
    return null;
  }

  var _seq = 0;
  function nextTokenId(frame) {
    var max = 0;
    frame.tokens.forEach(function (t) { var m = /^t(\d+)$/.exec(t.id); if (m) max = Math.max(max, +m[1]); });
    _seq = Math.max(_seq, max) + 1;
    return "t" + _seq;
  }

  function addToken(frame, w, x, y, team) {
    var t = { id: nextTokenId(frame), name: w.name, type: w.type, team: team === "b" ? "b" : "a", x: clamp01(x), y: clamp01(y) };
    frame.tokens.push(t);
    return t;
  }
  function removeToken(frame, id) {
    var n = frame.tokens.length;
    frame.tokens = frame.tokens.filter(function (t) { return t.id !== id; });
    return n - frame.tokens.length;
  }

  // フレーム a→b を t(0..1) で補間したトークン列。両方にある id は移動を補間、b にだけある駒は b の位置。
  function interpTokens(a, b, t) {
    var amap = {};
    a.tokens.forEach(function (k) { amap[k.id] = k; });
    return b.tokens.map(function (k) {
      var s = amap[k.id];
      if (!s) return k;
      return { id: k.id, name: k.name, type: k.type, team: k.team, x: s.x + (k.x - s.x) * t, y: s.y + (k.y - s.y) * t };
    });
  }

  // 射程（横幅に対する割合）を取り出す。data.weapons の形: {name,type,range}
  function rangeFor(weapons, name) {
    for (var i = 0; i < weapons.length; i++) if (weapons[i].name === name) return weapons[i].range;
    return 0.08;
  }

  // 図面一覧（ステージ名 → [{path,label?}]）
  function mapsFor(maps, stage) { return maps.filter(function (m) { return m.stage === stage; }); }

  // ルール名 → 選べるステージ一覧
  function stagesForRule(data, ruleName) {
    var r = data.rules.filter(function (x) { return x.name === ruleName; })[0];
    return r && r.salmon ? data.salmonStages : data.stages;
  }

  var api = {
    VERSION: VERSION, ASPECT: ASPECT, MAX_FRAMES: MAX_FRAMES, REQUEST_KEY: REQUEST_KEY, LAST_KEY: LAST_KEY,
    sceneKey: sceneKey, newFrame: newFrame, newScene: newScene, clone: clone, validateScene: validateScene,
    eraseAt: eraseAt, hitToken: hitToken, addToken: addToken, removeToken: removeToken,
    interpTokens: interpTokens, rangeFor: rangeFor, mapsFor: mapsFor, stagesForRule: stagesForRule
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.TBCore = api;
})(typeof window !== "undefined" ? window : this);
