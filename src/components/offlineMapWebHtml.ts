/**
 * Self-contained map for airplane mode / no network: no CDN, no tile fetches.
 * Pan + pinch zoom; assembly markers, user dot, route polyline (same payload as online Leaflet).
 */
export const OFFLINE_MAP_WEB_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
  <style>
    html, body { margin: 0; padding: 0; height: 100%; background: #1e1e22; overflow: hidden; }
    #viewport { position: absolute; inset: 0; touch-action: none; }
    canvas { display: block; width: 100%; height: 100%; }
    .badge {
      position: absolute; top: 8px; left: 8px; right: 8px; max-width: 100%;
      font: 12px/1.35 system-ui, sans-serif; color: #f5f5f8;
      background: rgba(0,0,0,0.55); padding: 8px 10px; border-radius: 8px;
      pointer-events: none;
    }
  </style>
</head>
<body>
  <div id="viewport">
    <canvas id="c"></canvas>
    <div id="badge" class="badge"></div>
  </div>
  <script>
(function () {
  var viewport = document.getElementById('viewport');
  var canvas = document.getElementById('c');
  var ctx = canvas.getContext('2d');
  var badge = document.getElementById('badge');
  var last = null;

  var view = { scale: 1, cx: 0.5, cy: 0.5 };

  function resize() {
    var dpr = window.devicePixelRatio || 1;
    var w = window.innerWidth;
    var h = window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (last) draw(last);
  }
  window.addEventListener('resize', resize);

  function padBounds(b, p) {
    var latSpan = (b.maxLat - b.minLat) || 0.08;
    var lngSpan = (b.maxLng - b.minLng) || 0.08;
    return {
      minLat: b.minLat - latSpan * p,
      maxLat: b.maxLat + latSpan * p,
      minLng: b.minLng - lngSpan * p,
      maxLng: b.maxLng + lngSpan * p
    };
  }

  function boundsFromData(d) {
    var minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;
    function consider(lat, lng) {
      if (lat == null || lng == null) return;
      minLat = Math.min(minLat, lat); maxLat = Math.max(maxLat, lat);
      minLng = Math.min(minLng, lng); maxLng = Math.max(maxLng, lng);
    }
    (d.points || []).forEach(function (p) { consider(p.lat, p.lng); });
    if (d.user) consider(d.user[0], d.user[1]);
    if (d.route) d.route.forEach(function (pt) { consider(pt[0], pt[1]); });
    if (d.center) consider(d.center[0], d.center[1]);
    if (minLat > 89) {
      return { minLat: 18.9, maxLat: 19.3, minLng: 72.78, maxLng: 72.95 };
    }
    return padBounds({ minLat: minLat, maxLat: maxLat, minLng: minLng, maxLng: maxLng }, 0.12);
  }

  function project(lat, lng, b, w, h) {
    var x = (lng - b.minLng) / (b.maxLng - b.minLng) * w;
    var y = (b.maxLat - lat) / (b.maxLat - b.minLat) * h;
    return { x: x, y: y };
  }

  function draw(d) {
    last = d;
    var w = window.innerWidth;
    var h = window.innerHeight;
    if (canvas.width === 0) resize();
    ctx.save();
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#25252c';
    ctx.fillRect(0, 0, w, h);
    var b = d.bounds || boundsFromData(d);

    ctx.save();
    ctx.translate(w * view.cx, h * view.cy);
    ctx.scale(view.scale, view.scale);
    ctx.translate(-w * view.cx, -h * view.cy);

    ctx.strokeStyle = '#3a3a44';
    ctx.lineWidth = 1 / view.scale;
    var grid = 5;
    for (var i = 0; i <= grid; i++) {
      ctx.beginPath();
      ctx.moveTo((w * i) / grid, 0);
      ctx.lineTo((w * i) / grid, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, (h * i) / grid);
      ctx.lineTo(w, (h * i) / grid);
      ctx.stroke();
    }

    if (d.route && d.route.length >= 2) {
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(212, 175, 55, 0.95)';
      ctx.lineWidth = 4 / view.scale;
      ctx.lineJoin = 'round';
      d.route.forEach(function (pt, i) {
        var p = project(pt[0], pt[1], b, w, h);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();
    }

    (d.points || []).forEach(function (p) {
      var o = project(p.lat, p.lng, b, w, h);
      var r = (p.nearest ? 10 : 7) / view.scale;
      ctx.beginPath();
      ctx.arc(o.x, o.y, r, 0, Math.PI * 2);
      ctx.fillStyle = p.nearest ? '#e65100' : '#c62828';
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2 / view.scale;
      ctx.stroke();
    });

    if (d.user) {
      var u = project(d.user[0], d.user[1], b, w, h);
      var ur = 8 / view.scale;
      ctx.beginPath();
      ctx.arc(u.x, u.y, ur, 0, Math.PI * 2);
      ctx.fillStyle = '#1a73e8';
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2 / view.scale;
      ctx.stroke();
    }

    ctx.restore();
    ctx.restore();

    if (d.offlineLabel) badge.textContent = d.offlineLabel;
    else badge.textContent = '';
  }

  var touches = {};
  var startDist = 0;
  var startScale = 1;
  var startCx = 0.5, startCy = 0.5;

  function dist(t1, t2) {
    var dx = t2.clientX - t1.clientX;
    var dy = t2.clientY - t1.clientY;
    return Math.sqrt(dx * dx + dy * dy) || 1;
  }

  viewport.addEventListener('touchstart', function (e) {
    for (var i = 0; i < e.changedTouches.length; i++) {
      var t = e.changedTouches[i];
      touches[t.identifier] = { x: t.clientX, y: t.clientY };
    }
    var keys = Object.keys(touches);
    if (keys.length >= 2) {
      var pts = Object.values(touches);
      startDist = dist(pts[0], pts[1]);
      startScale = view.scale;
    }
    e.preventDefault();
  }, { passive: false });

  viewport.addEventListener('touchmove', function (e) {
    var vals = Object.values(touches);
    if (vals.length >= 2) {
      for (var j = 0; j < e.changedTouches.length; j++) {
        var u = e.changedTouches[j];
        if (touches[u.identifier]) {
          touches[u.identifier].x = u.clientX;
          touches[u.identifier].y = u.clientY;
        }
      }
      vals = Object.values(touches);
      var nd = dist(vals[0], vals[1]);
      var factor = nd / startDist;
      view.scale = Math.min(6, Math.max(0.6, startScale * factor));
    } else if (vals.length === 1 && e.changedTouches.length === 1) {
      var t0 = e.changedTouches[0];
      var id = t0.identifier;
      var prev = touches[id];
      if (prev) {
        var dx = t0.clientX - prev.x;
        var dy = t0.clientY - prev.y;
        prev.x = t0.clientX;
        prev.y = t0.clientY;
        view.cx -= dx / (window.innerWidth * view.scale);
        view.cy -= dy / (window.innerHeight * view.scale);
        view.cx = Math.max(0.1, Math.min(0.9, view.cx));
        view.cy = Math.max(0.1, Math.min(0.9, view.cy));
      }
    }
    if (last) draw(last);
    e.preventDefault();
  }, { passive: false });

  viewport.addEventListener('touchend', function (e) {
    for (var i = 0; i < e.changedTouches.length; i++) {
      delete touches[e.changedTouches[i].identifier];
    }
  });

  window.__RN_MAP_UPDATE = function (d) {
    view = { scale: 1, cx: 0.5, cy: 0.5 };
    draw(d);
  };

  document.addEventListener('DOMContentLoaded', function () {
    resize();
    requestAnimationFrame(function () {
      resize();
    });
    setTimeout(resize, 300);
    setTimeout(resize, 900);
  });
})();
  </scr` + `ipt>
</body>
</html>`;
