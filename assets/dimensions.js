(() => {
  "use strict";

  const end = 24;
  const { stream, gaussian, bounce, bounceTime } = pdmp;

  function point(t, s, n) {
    return { t, x: (s + n) * Math.SQRT1_2, y: (s - n) * Math.SQRT1_2, gap: Math.SQRT2 * n };
  }

  // Gaussian illustration of Fig. 2, with the split/merge proposals of Appendix C.1.
  // s and n are signed distances along and normal to the diagonal. In both models
  // s ~ N(0,1); independently n is zero with probability p and N(0,1) otherwise.
  function simulate(sticky, p, seed, horizon = end) {
    const random = stream(seed);
    const clock = stream(seed ^ 0xAFE28391);
    const proposal = stream(seed ^ 0x71D83A0B);
    const odds = p / (1 - p);
    const rjWait = () => -Math.log(clock()) / 0.65;
    let t = 0, s = -1.9, n = -1.6, vs = 0.6, vn = 0.8, onLine = false;
    let change = sticky ? Infinity : rjWait();
    let turn = bounceTime(s * vs + n * vn, random);
    const flights = [], events = [];

    while (t < horizon) {
      const hit = !onLine && n * vn < 0 ? t - n / vn : Infinity;
      const start = point(t, s, n);
      const next = Math.min(turn, change, hit, horizon);
      s += vs * (next - t);
      if (!onLine) n = next === hit ? 0 : n + vn * (next - t);
      t = next;
      const finish = point(t, s, n);
      flights.push({ start, finish, onLine });
      if (t === horizon) break;

      if (t === turn) {
        if (onLine) vs = -vs;
        else [vs, vn] = bounce([s, n], [vs, vn], random);
      } else if (t === hit) {
        if (!sticky) {
          // A crossing is just an annotation. Neither clock changes.
          events.push({ t, kind: "cross", at: finish });
          continue;
        }
        onLine = true;
        // Freeze vn and keep the tangent velocity. Eq. (2) gives the release
        // rate |vn| times the plane-to-line density ratio (with arclength).
        change = t - Math.log(clock()) * Math.sqrt(2 * Math.PI) * odds / Math.abs(vn);
        events.push({ t, kind: "stick", at: finish });
      } else if (sticky) {
        onLine = false;
        change = Infinity;
        events.push({ t, kind: "release", at: finish });
      } else {
        // Orthogonal projection / Gaussian split. Proposal and normal density
        // cancel, so the Metropolis ratio only contains the model odds.
        change = t + rjWait();
        if (proposal() > (onLine ? 1 / odds : odds)) {
          events.push({ t, kind: "reject", at: finish });
          continue;
        }
        n = onLine ? gaussian(2, proposal)[0] : 0;
        onLine = !onLine;
        events.push({ t, kind: onLine ? "merge" : "split", at: finish, to: point(t, s, n) });
      }
      turn = t + (onLine ? bounceTime(s * vs, random, Math.abs(vs))
                         : bounceTime(s * vs + n * vn, random));
    }
    return { flights, events };
  }

  const root = document.getElementById("dimensions");
  const [position, difference] = root.querySelectorAll(".fecmc-plots svg");
  const slider = root.querySelector("#dimension-time");
  const clock = root.querySelector("output");
  const next = root.querySelector("#dimension-next");
  const stats = root.querySelector(".fecmc-stats");
  const caption = root.querySelector("#dimension-event");
  const messages = {
    cross: "The particle crossed the line. The coefficients agreed for just an instant.",
    stick: "The particle hit the line. The coefficients now move together, keeping the difference at zero.",
    release: "The particle left the line from its current position and resumed moving in the plane.",
    merge: "An accepted jump moved the particle straight onto the line. The coefficients now move together.",
    split: "An accepted jump separated the two coefficients. The particle is back in the plane.",
    reject: "The proposed jump was rejected. The particle continued along its original path."
  };
  // A reproducible first encounter at t = 2, before the first RJ proposal.
  // Stop just after it so the reader can switch methods at the same instant.
  let seed = 660, mass = 0.2, mode = "rj", runs, render;
  const player = pdmp.player(root, { draw: t => render(t), end, seconds: end, intro: 3.5 });
  const T = t => 32 + 312 * t / end;
  const plane = "var(--plane)", line = "var(--line)";
  const tag = (x, y, text) => `<text x="${x}" y="${y}">${text}</text>`;

  function axes(extent, limit) {
    const X = x => 124 + 94 * x / extent;
    const Y = y => 107 - 94 * y / extent;
    const D = gap => 107 - 94 * gap / limit;
    let rings = "", ticks = "", grid = "";
    for (let r = 1; r <= extent; ++r) {
      rings += `<circle cx="124" cy="107" r="${94 * r / extent}" stroke="var(--rule)" stroke-opacity=".6" fill="var(--rule)" fill-opacity=".055"/>`;
    }
    for (const x of [-extent, 0, extent]) {
      ticks += tag(X(x), 220, x) + tag(14, Y(x) + 4, x);
    }
    position.innerHTML = rings + ticks + `
      <path d="M30 107H218 M124 13V201" stroke="currentColor" opacity=".22"/>
      <path d="M30 201L218 13" stroke="var(--rule)" stroke-width="6" opacity=".3"/>
      <path d="M30 201L218 13" stroke="var(--accent)" opacity=".75"/>`;
    for (let t = 0; t <= end; t += end / 4) grid += tag(T(t), 220, t);
    for (const gap of [-limit, 0, limit]) {
      grid += tag(16, D(gap) + 4, gap);
      grid += `<path d="M32 ${D(gap)}H344" stroke="currentColor" opacity=".15"/>`;
    }
    difference.innerHTML = "<title>Drag to move through time</title>" + grid + tag(365, 220, "t") + `
      <path d="M32 13V201H344" stroke="currentColor" opacity=".4"/>
      <path d="M32 107H344" stroke="var(--rule)" stroke-width="4" opacity=".35"/>
      <path class="cursor" stroke="currentColor" stroke-dasharray="2 4" opacity=".55"/>`;
    return [p => [X(p.x), Y(p.y)], p => [T(p.t), D(p.gap)]];
  }

  // One element per continuous flight. An RJ jump has two endpoints at the
  // same process time, so it is always a separate, instantaneous dashed line.
  function plot(svg, project, { flights, events }) {
    const paths = flights.map(({ start, finish, onLine }) =>
      `<path d="M${project(start)}L${project(finish)}" stroke="${onLine ? line : plane}" stroke-width="${onLine ? 3.5 : 2.1}"/>`
    ).join("");
    const marks = events.filter(e => e.to || e.kind === "reject");
    const jumps = marks.map(({ at, to }) => to
      ? `<path d="M${project(at)}L${project(to)}" stroke-dasharray="3 3"/>`
      : `<path transform="translate(${project(at)})" d="M-3 -3L3 3M-3 3L3 -3"/>`
    ).join("");
    const preview = svg === difference ? `<g opacity=".22">${paths}${jumps}</g>` : "";
    svg.insertAdjacentHTML("beforeend", `<g stroke="currentColor" stroke-width="1.5">
      ${preview}<g class="flights">${paths}</g><g class="events">${jumps}</g>
      <circle transform="translate(${project(flights[0].start)})" r="3" fill="#F0F1EB"/>
      <circle class="particle" r="5" stroke="#F0F1EB" stroke-width="1.6"/>
    </g>`);
    const trail = svg.querySelector(".flights").children;
    const symbols = svg.querySelector(".events").children;
    const particle = svg.querySelector(".particle");
    let previous = -1;

    return (i, p) => {
      if (i !== previous) {
        if (previous >= 0) {
          const f = flights[previous];
          trail[previous].setAttribute("d", `M${project(f.start)}L${project(f.finish)}`);
        }
        for (let j = 0; j < flights.length; ++j) trail[j].style.display = j <= i ? "" : "none";
        marks.forEach((event, j) => { symbols[j].style.display = event.t <= p.t ? "" : "none"; });
        particle.setAttribute("fill", flights[i].onLine ? line : plane);
        previous = i;
      }
      trail[i].setAttribute("d", `M${project(flights[i].start)}L${project(p)}`);
      particle.setAttribute("transform", `translate(${project(p)})`);
    };
  }

  function plots(run, extent, limit) {
    const { flights, events } = run;
    const [xy, gap] = axes(extent, limit);
    const path = plot(position, xy, run);
    const history = plot(difference, gap, run);
    const cursor = difference.querySelector(".cursor");
    let last = -1;

    return t => {
      let i = 0, spent = 0;
      while (i + 1 < flights.length && flights[i].finish.t <= t) {
        const f = flights[i++];
        if (f.onLine) spent += f.finish.t - f.start.t;
      }
      const { start, finish, onLine } = flights[i];
      if (onLine) spent += t - start.t;
      const fraction = (t - start.t) / (finish.t - start.t);
      const value = key => start[key] + fraction * (finish[key] - start[key]);
      const p = { t, x: value("x"), y: value("y"), gap: value("gap") };
      path(i, p);
      history(i, p);
      cursor.setAttribute("d", `M${T(t)} 13V201`);
      slider.value = t;
      clock.value = t.toFixed(2);

      const past = events.filter(e => e.t <= t);
      const visits = past.filter(e => e.kind === "stick" || e.kind === "merge").length;
      const passes = past.filter(e => e.kind === "cross").length;
      const share = t ? Math.round(100 * spent / t) : 0;
      const info = `${passes} pass${passes === 1 ? "" : "es"} · ${visits} visit${visits === 1 ? "" : "s"} · ${share}% on the line`;
      if (stats.textContent !== info) stats.textContent = info;
      if (past.length !== last) {
        const e = past.at(-1);
        caption.textContent = e ? `At t = ${e.t.toFixed(2)} · ${messages[e.kind]}` :
          "Follow the blue particle as it approaches the diagonal. Drag the time slider to rewind.";
        next.textContent = past.length < events.length ? "Next event →" : "Back to start";
        last = past.length;
      }
    };
  }

  function select() {
    root.dataset.sampler = mode;
    // Fix the axes across both runs to make switching at a fixed time meaningful.
    const points = [...runs.rj.flights, ...runs.sticky.flights].flatMap(f => [f.start, f.finish]);
    const extent = Math.ceil(Math.max(3, ...points.map(p => Math.max(Math.abs(p.x), Math.abs(p.y)))));
    const limit = Math.ceil(Math.max(3, ...points.map(p => Math.abs(p.gap))));
    render = plots(runs[mode], extent, limit);
    render(player.time);
  }

  function run() {
    runs = { rj: simulate(false, mass, seed), sticky: simulate(true, mass, seed) };
    select();
  }

  for (const button of root.querySelectorAll("button[aria-pressed]")) {
    button.addEventListener("click", () => {
      for (const other of button.parentElement.querySelectorAll("button")) {
        other.setAttribute("aria-pressed", String(other === button));
      }
      if (button.dataset.mode) {
        mode = button.dataset.mode;
        select();
      } else {
        mass = Number(button.dataset.mass);
        run();
      }
    });
  }
  slider.addEventListener("input", () => player.seek(slider.valueAsNumber));
  next.addEventListener("click", () => {
    const event = runs[mode].events.find(e => e.t > player.time);
    player.seek(event ? event.t : 0);
  });
  function scrub(event) {
    const x = new DOMPoint(event.clientX, event.clientY).matrixTransform(difference.getScreenCTM().inverse()).x;
    player.seek((x - T(0)) / (T(end) - T(0)) * end);
  }
  difference.addEventListener("pointerdown", event => {
    difference.setPointerCapture(event.pointerId);
    scrub(event);
  });
  difference.addEventListener("pointermove", event => {
    if (difference.hasPointerCapture(event.pointerId)) scrub(event);
  });
  root.querySelector("#dimension-new").addEventListener("click", () => {
    seed = Math.floor(Math.random() * 4294967296);
    player.restart();
    run();
  });
  run();
  root.hidden = false;
})();
