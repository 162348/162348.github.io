(() => {
  "use strict";

  const counts = [4, 40, 400, 4000];
  const steps = 40;
  const initial = 2;

  // The additional people have no observations. Their effects integrate out,
  // leaving V ~ InvGamma(3, 2) for all n. Compare paired runs with the same
  // normal innovations (nested across n) and independent gamma innovations.
  function simulate(seed) {
    const normals = pdmp.stream(seed);
    const exponential = pdmp.stream(seed ^ 0x41C64E6D);
    const z = [pdmp.gaussian(counts.at(-1), normals)];
    const centred = new Map(counts.map(n => [n, [initial]]));
    const nonCentred = [initial];
    for (let k = 1; k <= steps; ++k) {
      const draw = pdmp.gaussian(counts.at(-1), normals);
      z.push(draw);
      // An integer-shape Gamma(a, 1) is a sum of a independent Exp(1) draws.
      let gamma = -Math.log(exponential()) - Math.log(exponential()) - Math.log(exponential());
      nonCentred.push(2 / gamma);
      let sum = 0, i = 0;
      for (const [n, path] of centred) {
        while (i < n) {
          sum += draw[i] ** 2 + draw[i + 1] ** 2;
          gamma -= Math.log(exponential());
          i += 2;
        }
        // theta = sqrt(V_old) z stays fixed during the centred V update.
        path.push((2 + path[k - 1] * sum / 2) / gamma);
      }
    }
    return { z, centred, nonCentred };
  }

  const root = document.getElementById("scales");
  const canvas = root.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  const svg = root.querySelector("svg");
  const slider = root.querySelector("#scales-step");
  const stepLabel = root.querySelector('output[for="scales-step"]');
  const variance = root.querySelector("#scales-value");
  const correlation = root.querySelector("#scales-corr");
  const note = root.querySelector("#scales-note");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const player = pdmp.player(root, { draw, end: steps, intro: 10, seconds: 36 });
  let n = counts.at(-1), centred = true;
  let run, extent, top, trace, transition;

  // Only horizontal position encodes an effect. Give each person a fixed
  // vertical rank under the bell curve so that rescaling moves dots in unison.
  const height = Float64Array.from({ length: n }, pdmp.stream(321));
  const X = x => 144 + 130 * x / extent;
  const bell = z => 181 * Math.exp(-0.5 * z * z);
  ctx.scale(3, 3);

  function cloud(k, refresh, spread, sd) {
    ctx.clearRect(0, 0, 288, 216);
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(6,46,75,0.25)";
    ctx.beginPath();
    ctx.moveTo(14, 188);
    ctx.lineTo(274, 188);
    ctx.moveTo(144, 188);
    ctx.lineTo(144, 7);
    ctx.stroke();
    ctx.fillStyle = "#062E4B";
    ctx.font = '13px "Gill Sans", sans-serif';
    ctx.textAlign = "center";
    for (const x of [-extent, -extent / 2, 0, extent / 2, extent]) {
      ctx.fillText(x, X(x), 207);
    }
    ctx.beginPath();
    for (let j = -130; j <= 130; ++j) {
      ctx.lineTo(144 + j, 188 - bell(j * extent / (130 * sd)));
    }
    ctx.strokeStyle = "#106C5E";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.lineTo(274, 188);
    ctx.lineTo(14, 188);
    ctx.fillStyle = "rgba(120,194,173,0.12)";
    ctx.fill();

    // A rotation between independent normal innovations avoids an artificial
    // collapse towards zero between frames. Only endpoints are Gibbs samples.
    const a = Math.cos(refresh * Math.PI / 2), b = Math.sin(refresh * Math.PI / 2);
    const from = run.z[k], to = run.z[Math.min(k + 1, steps)];
    const radius = n >= 4000 ? 0.65 : n >= 400 ? 1.65 : 3;
    ctx.fillStyle = "#78C2AD";
    for (let i = n - 1; i >= 0; --i) {
      const z = a * from[i] + b * to[i];
      ctx.beginPath();
      ctx.arc(X(z * spread), 188 - height[i] * bell(z), i < 4 ? 4.2 : radius, 0, 2 * Math.PI);
      ctx.fill();
      if (i < 4) {
        ctx.strokeStyle = "#062E4B";
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }
  }

  const T = k => 28 + 312 * k / steps;
  const Y = v => 188 - 178 * v / top;
  const tag = (x, y, text) => `<text x="${x}" y="${y}">${text}</text>`;

  function traces() {
    const other = centred ? run.nonCentred : run.centred.get(n);
    const selected = centred ? run.centred.get(n) : run.nonCentred;
    const colour = centred ? "var(--centred)" : "var(--non-centred)";
    const secondary = centred ? "var(--non-centred)" : "var(--centred)";
    const path = values => "M" + values.map((v, k) => T(k) + " " + Y(v)).join("L");
    let grid = "";
    for (let k = 0; k <= steps; k += 10) grid += tag(T(k), 207, k);
    for (let v = 0; v <= top; v += Math.ceil(top / 5)) {
      grid += tag(12, Y(v) + 4, v) + `<path d="M28 ${Y(v)}H340" stroke="currentColor" opacity=".12"/>`;
    }
    svg.innerHTML = grid + `
      <path d="M28 10V188H340" stroke="currentColor" opacity=".4"/>
      <path d="M28 ${Y(1)}H340" stroke="currentColor" stroke-dasharray="4 4" opacity=".72"/>
      <path d="${path(selected)}" stroke="${colour}" stroke-width="2.1" opacity=".16"/>
      <path d="${path(other)}" stroke="${secondary}" opacity=".58" stroke-width="1.35"/>
      <clipPath id="scales-elapsed"><rect width="0" height="195"/></clipPath>
      <path d="${path(selected)}" stroke="${colour}" stroke-width="2.1" clip-path="url(#scales-elapsed)"/>
      <path class="cursor" stroke="currentColor" opacity=".4" stroke-dasharray="2 4"/>
      <circle r="5" fill="${colour}" stroke="#F0F1EB" stroke-width="1.6"/>`;
    const clip = svg.querySelector("rect");
    const cursor = svg.querySelector(".cursor");
    const marker = svg.querySelector("circle");
    return (step, v) => {
      const t = T(step);
      clip.setAttribute("width", t);
      cursor.setAttribute("d", `M${t} 10V188`);
      marker.setAttribute("cx", t);
      marker.setAttribute("cy", Y(v));
    };
  }

  const ease = t => (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, t)))) / 2;
  const mix = (a, b, f) => a + (b - a) * f;

  function draw(time) {
    cancelAnimationFrame(transition);
    const k = Math.floor(time), next = Math.min(steps, k + 1);
    const refresh = ease((time - k) / 0.46);
    const update = ease((time - k - 0.52) / 0.4);
    const path = centred ? run.centred.get(n) : run.nonCentred;
    const v = mix(path[k], path[next], update);
    // First redraw the individuals, then update V. In the centred chain
    // theta stays fixed during the second part; in the other chain z does.
    const scale = centred ? mix(path[Math.max(0, k - 1)], path[k], refresh) : v;
    cloud(k, refresh, Math.sqrt(scale), Math.sqrt(v));
    trace(k + update, v);
    const step = Math.round(k + update);
    if (slider.valueAsNumber !== step) slider.value = step;
    if (stepLabel.value !== String(step)) stepLabel.value = step;
    if (variance.value !== v.toFixed(2)) variance.value = v.toFixed(2);
  }

  function select(animate = false) {
    const path = run.centred.get(n);
    correlation.value = (centred ? n / (n + 4) : 0).toFixed(3);
    note.textContent = centred
      ? "Each step redraws all " + n.toLocaleString("en") + " effects. The more people you add, the more tightly their spread pins down the next variance."
      : "Watch the four outlined dots. When the variance changes, all the effects expand or contract together.";
    trace = traces();
    draw(player.time);

    // At a paused sweep the two chains use the very same z values.
    if (animate && !player.playing && !reduced.matches) {
      const k = player.time, start = performance.now();
      const move = now => {
        const f = ease((now - start) / 450);
        const weight = centred ? 1 - f : f;
        const v = mix(path[k], run.nonCentred[k], weight);
        const scale = mix(path[Math.max(0, k - 1)], run.nonCentred[k], weight);
        cloud(k, 0, Math.sqrt(scale), Math.sqrt(v));
        if (f < 1) transition = requestAnimationFrame(move);
      };
      move(start);
    }
  }

  function newRun(seed) {
    run = simulate(seed);
    // Use the same ranges for both parameterisations and all four group sizes.
    let maxV = Math.max(...run.nonCentred), maxX = 4;
    for (const [size, path] of run.centred) {
      maxV = Math.max(maxV, ...path);
      run.z.forEach((row, k) => {
        const prev = Math.max(0, k - 1);
        const sd = Math.sqrt(Math.max(path[prev], run.nonCentred[prev], run.nonCentred[k]));
        for (let i = 0; i < size; ++i) maxX = Math.max(maxX, sd * Math.abs(row[i]));
      });
    }
    extent = 2 * Math.ceil(maxX / 2);
    const stride = Math.ceil(maxV / 5);
    top = Math.ceil(maxV / stride) * stride;
    select();
  }

  for (const button of root.querySelectorAll("button[aria-pressed]")) {
    button.addEventListener("click", () => {
      if (button.getAttribute("aria-pressed") === "true") return;
      for (const other of button.parentElement.querySelectorAll("button")) {
        other.setAttribute("aria-pressed", String(other === button));
      }
      if (button.dataset.param) centred = button.dataset.param === "centred";
      else n = Number(button.dataset.count);
      select(Boolean(button.dataset.param));
    });
  }
  slider.addEventListener("input", () => player.seek(slider.valueAsNumber));
  root.querySelector("#scales-new").addEventListener("click", () => {
    player.restart();
    newRun(Math.floor(Math.random() * 4294967296));
  });
  newRun(2026);
  root.hidden = false;
})();
