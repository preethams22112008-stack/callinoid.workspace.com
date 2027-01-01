/* Lightweight Pure HTML5 Canvas Dataset Visualizer (Zero External Chart Libraries) */
window.CallinoidCharts = (function () {
  const PALETTE = ["#f5c542", "#38bdf8", "#22c55e", "#ec4899", "#a855f7", "#f97316", "#14b8a6", "#e2e8f0"];

  function drawChart(canvas, type, analysis, xCol, yCol) {
    if (!canvas || !analysis) return;
    const ctx = canvas.getContext("2d");
    const W = canvas.width = canvas.parentElement.clientWidth || 640;
    const H = canvas.height = 300;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "rgba(8, 12, 20, 0.85)";
    ctx.fillRect(0, 0, W, H);

    const rows = analysis.sample_rows || [];
    const pad = { l: 58, r: 22, t: 28, b: 48 };
    const cw = W - pad.l - pad.r;
    const ch = H - pad.t - pad.b;

    function axisText(t) {
      return String(t || "").slice(0, 12);
    }

    if (type === "histogram") {
      const dist = (analysis.distributions || {})[yCol || xCol] || [];
      if (!dist.length) return drawEmpty(ctx, W, H, "Select a numeric column for histogram.");
      return drawBars(ctx, pad, cw, ch, dist.map(function (d) { return d.label; }), dist.map(function (d) { return d.value; }), "bar");
    }

    if (type === "scatter") {
      const pts = [];
      rows.forEach(function (r) {
        const xv = parseFloat(String(r[xCol] || "").replace(/,/g, ""));
        const yv = parseFloat(String(r[yCol] || "").replace(/,/g, ""));
        if (isFinite(xv) && isFinite(yv)) pts.push([xv, yv]);
      });
      if (!pts.length) return drawEmpty(ctx, W, H, "Select two numeric columns for scatter plot.");
      const minX = Math.min.apply(null, pts.map(function (p) { return p[0]; }));
      const maxX = Math.max.apply(null, pts.map(function (p) { return p[0]; })) || minX + 1;
      const minY = Math.min.apply(null, pts.map(function (p) { return p[1]; }));
      const maxY = Math.max.apply(null, pts.map(function (p) { return p[1]; })) || minY + 1;
      drawAxes(ctx, pad, cw, ch, minY, maxY);
      ctx.fillStyle = "#38bdf8";
      pts.forEach(function (p) {
        const px = pad.l + ((p[0] - minX) / (maxX - minX || 1)) * cw;
        const py = pad.t + ch - ((p[1] - minY) / (maxY - minY || 1)) * ch;
        ctx.beginPath();
        ctx.arc(px, py, 4, 0, Math.PI * 2);
        ctx.fill();
      });
      return;
    }

    // Aggregate by X column (categorical or numeric labels)
    const buckets = {};
    rows.forEach(function (r) {
      const k = String(r[xCol] || "N/A").trim().slice(0, 20);
      if (yCol && analysis.numeric_columns.indexOf(yCol) !== -1) {
        const v = parseFloat(String(r[yCol] || "").replace(/,/g, ""));
        if (isFinite(v)) buckets[k] = (buckets[k] || 0) + v;
      } else {
        buckets[k] = (buckets[k] || 0) + 1;
      }
    });
    const keys = Object.keys(buckets).slice(0, 14);
    const vals = keys.map(function (k) { return Math.round(buckets[k] * 100) / 100; });
    if (!keys.length) return drawEmpty(ctx, W, H, "No suitable data for this column combination.");

    if (type === "pie") {
      const total = vals.reduce(function (a, b) { return a + Math.max(0, b); }, 0) || 1;
      const cx = Math.min(W * 0.34, pad.l + ch * 0.55);
      const cy = H / 2;
      const rad = Math.min(ch * 0.44, 105);
      let angle = -Math.PI / 2;
      keys.forEach(function (k, i) {
        const slice = (Math.max(0, vals[i]) / total) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, rad, angle, angle + slice);
        ctx.closePath();
        ctx.fillStyle = PALETTE[i % PALETTE.length];
        ctx.fill();
        angle += slice;
      });
      ctx.font = "12px Segoe UI, sans-serif";
      keys.slice(0, 8).forEach(function (k, i) {
        const ly = 34 + i * 24;
        const lx = cx + rad + 36;
        ctx.fillStyle = PALETTE[i % PALETTE.length];
        ctx.fillRect(lx, ly - 10, 10, 10);
        ctx.fillStyle = "#e2e8f0";
        ctx.fillText(axisText(k) + " (" + vals[i] + ")", lx + 16, ly);
      });
      return;
    }

    drawBars(ctx, pad, cw, ch, keys, vals, type);
  }

  function drawAxes(ctx, pad, cw, ch, minY, maxY) {
    ctx.strokeStyle = "rgba(148,163,184,0.35)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad.l, pad.t);
    ctx.lineTo(pad.l, pad.t + ch);
    ctx.lineTo(pad.l + cw, pad.t + ch);
    ctx.stroke();

    ctx.fillStyle = "#94a3b8";
    ctx.font = "11px Segoe UI, sans-serif";
    ctx.textAlign = "right";
    for (let i = 0; i <= 4; i++) {
      const yVal = minY + ((maxY - minY) * i) / 4;
      const py = pad.t + ch - (ch * i) / 4;
      ctx.fillText(yVal.toFixed(Math.abs(yVal) >= 100 ? 0 : 1), pad.l - 6, py + 4);
      ctx.strokeStyle = "rgba(148,163,184,0.1)";
      ctx.beginPath();
      ctx.moveTo(pad.l, py);
      ctx.lineTo(pad.l + cw, py);
      ctx.stroke();
    }
    ctx.textAlign = "left";
  }

  function drawBars(ctx, pad, cw, ch, labels, vals, mode) {
    const maxV = Math.max.apply(null, vals.concat([1]));
    const minV = Math.min(0, Math.min.apply(null, vals));
    drawAxes(ctx, pad, cw, ch, minV, maxV);
    const step = cw / labels.length;

    if (mode === "line" || mode === "area") {
      ctx.beginPath();
      labels.forEach(function (_, i) {
        const px = pad.l + step * i + step / 2;
        const py = pad.t + ch - ((vals[i] - minV) / (maxV - minV || 1)) * ch;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 2.5;
      ctx.stroke();
      if (mode === "area") {
        ctx.lineTo(pad.l + step * (labels.length - 1) + step / 2, pad.t + ch);
        ctx.lineTo(pad.l + step / 2, pad.t + ch);
        ctx.closePath();
        ctx.fillStyle = "rgba(56,189,248,0.22)";
        ctx.fill();
      }
      ctx.fillStyle = "#f5c542";
      labels.forEach(function (_, i) {
        const px = pad.l + step * i + step / 2;
        const py = pad.t + ch - ((vals[i] - minV) / (maxV - minV || 1)) * ch;
        ctx.beginPath();
        ctx.arc(px, py, 3.5, 0, Math.PI * 2);
        ctx.fill();
      });
    } else {
      const bw = Math.max(8, step * 0.64);
      labels.forEach(function (_, i) {
        const bh = ((vals[i] - minV) / (maxV - minV || 1)) * ch;
        const px = pad.l + step * i + (step - bw) / 2;
        const py = pad.t + ch - bh;
        ctx.fillStyle = PALETTE[i % PALETTE.length];
        ctx.fillRect(px, py, bw, Math.max(2, bh));
      });
    }

    ctx.fillStyle = "#cbd5e1";
    ctx.font = "10px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    labels.forEach(function (lbl, i) {
      const px = pad.l + step * i + step / 2;
      ctx.fillText(String(lbl).slice(0, 10), px, pad.t + ch + 18);
    });
    ctx.textAlign = "left";
  }

  function drawEmpty(ctx, W, H, text) {
    ctx.fillStyle = "#94a3b8";
    ctx.font = "13px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(text, W / 2, H / 2);
    ctx.textAlign = "left";
  }

  return { drawChart: drawChart };
})();
