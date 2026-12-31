(() => {
  "use strict";

  const { stream, gaussian, dot, unit, bounce, bounceTime } = pdmp;

  function simulate(d, rho, horizon, seed) {
    const random = stream(seed);
    const clock = stream(seed ^ 0xAFE28391);
    const refresh = stream(seed ^ 0x71D83A0B);
    const wait = () => rho === 0 ? Infinity : -Math.log(clock()) / rho;
    const x = gaussian(d, random);
    let v = unit(gaussian(d, random));
    let t = 0, nextRefresh = wait(), refreshes = 0, bounces = 0;
    const points = [];
    while (true) {
      const slope = dot(x, v);
      points.push({ t, x: x[0], y: x[1], energy: dot(x, x) / 2, slope, bounces, refreshes });
      if (t === horizon) return points;

      const dt = bounceTime(slope, random);
      const next = Math.min(t + dt, nextRefresh, horizon);
      for (let i = 0; i < d; ++i) x[i] += (next - t) * v[i];
      t = next;
      if (t === horizon) continue;
      if (t === nextRefresh) {
        v = unit(gaussian(d, refresh));
        nextRefresh += wait();
        ++refreshes;
      } else {
        v = bounce(x, v, random);
        ++bounces;
      }
    }
  }

  const root = document.getElementById("fecmc");
  const [position, energy] = root.querySelectorAll("svg");
  const rate = root.querySelector("input");
  const dimensions = root.querySelectorAll("[data-dim]");
  const stats = root.querySelector(".fecmc-stats");
  let d = 2, seed = 42, draw;
  const player = pdmp.player(root, { draw: t => draw(t), end: 1, seconds: 18 });

  // Build the geometry once per realization. Within a flight the projected
  // position is linear and the energy is exactly quadratic in process time.
  function plots(points, horizon) {
    // Keep the axes stable across rates, expanding only for unusual excursions.
    const extent = Math.max(d === 2 ? 4 : 3, ...points.map(p => Math.ceil(Math.max(Math.abs(p.x), Math.abs(p.y)))));
    const scale = 94 / extent;
    const X = x => 124 + scale * x;
    const Y = y => 107 - scale * y;
    const T = t => 32 + 312 * t / horizon;
    const step = d === 2 ? 1 : 10;
    const top = Math.max(d === 2 ? 6 : 80, ...points.map(p => Math.ceil(p.energy / step) * step));
    const bottom = d === 2 ? 0 : Math.min(20, ...points.map(p => Math.floor(p.energy / step) * step));
    const E = u => 201 - 188 * (u - bottom) / (top - bottom);

    const tag = (x, y, text) => `<text x="${x}" y="${y}">${text}</text>`;
    const trace = (path, color) => `
      <path d="${path}" stroke="${color}" stroke-width="1.6" opacity="0.18"/>
      <path d="${path}" stroke="${color}" stroke-width="2" class="trace"/>
      <circle r="4.8" fill="${color}" stroke="#F0F1EB" stroke-width="1.8" class="particle"/>`;

    let rings = "", ticks = "", grid = "";
    for (let r = 1; r <= extent; ++r) {
      rings += `<circle cx="124" cy="107" r="${r * scale}" stroke="#78C2AD" stroke-opacity=".65" fill="#78C2AD" fill-opacity=".06"/>`;
    }
    for (const x of [-extent, 0, extent]) {
      ticks += tag(X(x), 220, x) + tag(15, Y(x) + 4, x);
    }
    for (let t = 0; t <= horizon; t += horizon / 4) {
      grid += tag(T(t), 220, t);
    }
    for (let u = bottom; u <= top; u += step) {
      grid += `<path d="M32 ${E(u)}H${T(horizon)}" stroke="currentColor" opacity=".12"/>` + tag(16, E(u) + 4, u);
    }
    let curve = `M32 ${E(points[0].energy)}`;
    const distance = [0];
    for (let i = 1; i < points.length; ++i) {
      const a = points[i - 1], b = points[i];
      const half = (b.t - a.t) / 2;
      curve += `Q${T(a.t + half)} ${E(a.energy + a.slope * half)} ${T(b.t)} ${E(b.energy)}`;
      distance.push(distance[i - 1] + scale * Math.hypot(b.x - a.x, b.y - a.y));
    }

    const path = "M" + points.map(p => X(p.x) + " " + Y(p.y)).join(" ");
    position.innerHTML = rings + ticks + tag(233, 111, "x₁") + tag(140, 11, "x₂") + `
      <path d="M30 107H218 M124 13V201" stroke="currentColor" opacity=".22"/>
      ${trace(path, "#E95420")}`;
    energy.innerHTML = grid + tag(366, 220, "t") + `
      <path d="M32 13V201H${T(horizon)}" stroke="currentColor" opacity=".45"/>
      <clipPath id="fecmc-elapsed"><rect width="0" height="210"/></clipPath>
      <path class="cursor" stroke="currentColor" opacity=".45" stroke-dasharray="2 4"/>
      ${trace(curve, "#2780E3")}`;
    const trail = position.querySelector(".trace");
    const length = distance[distance.length - 1];
    trail.setAttribute("stroke-dasharray", length + " " + (length + 1));
    energy.querySelector(".trace").setAttribute("clip-path", "url(#fecmc-elapsed)");
    const clip = energy.querySelector("rect");
    const cursor = energy.querySelector(".cursor");
    const dotXY = position.querySelector(".particle");
    const dotU = energy.querySelector(".particle");
    let i = 0;
    return fraction => {
      const t = horizon * fraction;
      if (points[i].t > t) i = 0;
      while (i + 2 < points.length && points[i + 1].t <= t) ++i;
      const a = points[i], b = points[i + 1];
      const dt = t - a.t, f = dt / (b.t - a.t);
      const u = a.energy + dt * (a.slope + dt / 2);
      trail.setAttribute("stroke-dashoffset", length - distance[i] - f * (distance[i + 1] - distance[i]));
      dotXY.setAttribute("cx", X(a.x + f * (b.x - a.x)));
      dotXY.setAttribute("cy", Y(a.y + f * (b.y - a.y)));
      clip.setAttribute("width", T(t));
      cursor.setAttribute("d", `M${T(t)} 13V201`);
      dotU.setAttribute("cx", T(t));
      dotU.setAttribute("cy", E(u));
      const counts = `t = ${t.toFixed(1)} · ${a.bounces}\u00a0bounce${a.bounces === 1 ? "" : "s"} · ${a.refreshes}\u00a0refresh${a.refreshes === 1 ? "" : "es"}`;
      if (stats.textContent !== counts) stats.textContent = counts;
    };
  }

  function update() {
    const rho = rate.valueAsNumber;
    const horizon = d === 2 ? 40 : 400;
    root.querySelector("output").value = rho.toFixed(2);
    root.querySelector("#fecmc-position").textContent = d === 2 ? "Trajectory" : "Projection onto x₁ and x₂";
    draw = plots(simulate(d, rho, horizon, seed), horizon);
    draw(player.time);
  }

  rate.addEventListener("input", update);
  for (const button of dimensions) {
    button.addEventListener("click", () => {
      d = Number(button.dataset.dim);
      for (const other of dimensions) other.setAttribute("aria-pressed", String(other === button));
      update();
    });
  }
  root.querySelector("#fecmc-new").addEventListener("click", () => {
    seed = Math.floor(Math.random() * 4294967296);
    player.restart();
    update();
  });
  update();
  root.hidden = false;
})();
