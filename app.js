(() => {
  "use strict";

  // Load the selected team's data (?equipe=<slug>, default: first team listed in data/teams.js), then render.
  const teams = window.TEAMS || [];
  const requestedTeam = new URLSearchParams(location.search).get("equipe");
  const currentTeam = teams.find((t) => t.slug === requestedTeam) || teams[0];
  const fail = () => (document.querySelector("main").textContent = "Données introuvables (data/teams.js).");
  if (!currentTeam) return fail();
  const script = document.createElement("script");
  script.src = `data/teams/${currentTeam.slug}.js`;
  script.onload = () => (window.TEAM_DATA ? render(window.TEAM_DATA) : fail());
  script.onerror = fail;
  document.head.append(script);

  function render(data) {
    const $ = (sel) => document.querySelector(sel);

    /** Builds a DOM element; children may be strings, nodes, or arrays. Never uses innerHTML. */
    function h(tag, attrs = {}, ...children) {
      const el = document.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === "class") el.className = v;
        else if (k === "dataset") Object.assign(el.dataset, v);
        else el.setAttribute(k, v === true ? "" : v);
      }
      el.append(...children.flat().filter((c) => c != null && c !== false).map((c) => (c instanceof Node ? c : String(c))));
      return el;
    }

    function svg(tag, attrs = {}, ...children) {
      const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      el.append(...children.flat().map((c) => (c instanceof Node ? c : String(c))));
      return el;
    }

    // Title-cases names while keeping acronyms (LMHF, CSB, D.D.O.) and codes (U13A1) as-is.
    const titleCase = (s) =>
      (s || "")
        .split(/(\s+)/)
        .map((w, i) =>
          i > 0 && /^(DE|DU|DES|LA|LE|LES|ET|EN)$/.test(w)
            ? w.toLowerCase()
            : /^[^AEIOUYÀÂÉÈÊËÎÏÔÛÙÜa-z]{2,}$/u.test(w.replace(/[.\-]/g, "")) && /\p{L}/u.test(w) || /\p{L}\d|\d\p{L}/u.test(w)
            ? w
            : w.toLocaleLowerCase("fr-CA").replace(/(^|[\-'’.])(\p{L})/gu, (_, sep, ch) => sep + ch.toLocaleUpperCase("fr-CA"))
        )
        .join("");
    const plural = (n, word) => `${n} ${word}${Math.abs(n) > 1 ? "s" : ""}`;

    const parseDay = (iso) => new Date(`${iso}T12:00:00`);
    const fmtDay = new Intl.DateTimeFormat("fr-CA", { weekday: "short", day: "numeric", month: "short" });
    const fmtMonth = new Intl.DateTimeFormat("fr-CA", { month: "short" });
    const fmtLong = new Intl.DateTimeFormat("fr-CA", { dateStyle: "long", timeStyle: "short" });
    const fmtPct = new Intl.NumberFormat("fr-CA", { style: "percent", maximumFractionDigits: 1 });
    const fmtDec = new Intl.NumberFormat("fr-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const fmtTime = (t) => t.replace(":", " h ");

    const ROLE_FR = { "Head Coach": "Entraîneur-chef", "Assistant Coach": "Entraîneur adjoint", Manager: "Gérant", Trainer: "Soigneur" };
    const POS_FR = { C: "C", F: "AV", D: "D", G: "G" };
    const RESULT_FR = { V: "Victoire", D: "Défaite", N: "Nulle" };

    const team = data.team;
    const EXCLUDED_TYPES = new Set(["Hors-concours"]);
    const games = data.games.filter((g) => !EXCLUDED_TYPES.has(g.scheduleType));
    const TYPE_ORDER = ["Saison", "Tournoi", "Séries"];
    const TYPES = [...new Set(games.map((g) => g.scheduleType))].sort((a, b) => TYPE_ORDER.indexOf(a) - TYPE_ORDER.indexOf(b));
    const TYPE_SCOPE = { "": "tous les matchs joués", Saison: "matchs de saison", Tournoi: "matchs de tournoi", Séries: "matchs des séries" };
    const today = new Date().toLocaleDateString("en-CA");
    let currentType = "";
    const ofType = (list) => (currentType ? list.filter((g) => g.scheduleType === currentType) : list);

    const sum = (arr, f) => arr.reduce((a, x) => a + (f(x) || 0), 0);
    const record = (list) => ({
      w: list.filter((g) => g.result === "V").length,
      l: list.filter((g) => g.result === "D").length,
      t: list.filter((g) => g.result === "N").length,
    });

    /* ---------- Header (always all games) ---------- */
    const teamTitle = `${team.category} - ${titleCase(team.name)}`;
    $("#team-name").textContent = teamTitle;
    $("#team-meta").textContent = `Saison ${team.season}`;
    document.title = `${teamTitle} – Tableau de bord`;
    $("#team-assoc").textContent = team.association;
    if (team.logo) $("#team-logo").src = team.logo;
    $("#generated-at").textContent = fmtLong.format(new Date(data.generatedAt));
    $("#generated-at").dateTime = data.generatedAt;
    $("#source-link").href = data.source;

    /* ---------- Team selector (the title becomes a dropdown when several teams are available) ---------- */
    const teamSelect = $("#team-select");
    if (teams.length > 1) {
      teamSelect.append(...teams.map((t) => h("option", { value: t.slug }, `${t.category} - ${titleCase(t.name)}`)));
      teamSelect.value = currentTeam.slug;
      teamSelect.hidden = false;
      $("#team-name").hidden = true;
      teamSelect.addEventListener("change", () => {
        const url = new URL(location.href);
        if (teamSelect.value === teams[0].slug) url.searchParams.delete("equipe");
        else url.searchParams.set("equipe", teamSelect.value);
        location.assign(url);
      });
    }

    /* ---------- Player & goalie stats, computed from the game sheets ---------- */
    // Matches Spordle's team totals (a match penalty counts as 5 minutes).
    const PIM_BY_DURATION = { Mineure: 2, "Double mineure": 4, Majeure: 5, Match: 5, Inconduite: 10, "Inconduite de partie": 10 };
    const pimOf = (pen) => PIM_BY_DURATION[pen.duration] ?? 2;
    function computeStats(playedGames) {
      const stats = new Map(data.roster.map((r) => [r.id, { ...r, gp: 0, g: 0, a: 0, ppg: 0, shg: 0, gwg: 0, pim: 0 }]));
      const goalies = new Map();
      for (const game of playedGames) {
        for (const id of game.lineup || []) if (stats.has(id)) stats.get(id).gp++;
        game.goals
          .filter((x) => x.ours)
          .forEach((x, i) => {
            const s = stats.get(x.scorerId);
            if (s) {
              s.g++;
              if (x.pp) s.ppg++;
              if (x.sh) s.shg++;
              // The game-winning goal is the one that exceeds the opponent's final total.
              if (game.result === "V" && i === game.goalsAgainst) s.gwg++;
            }
            for (const a of x.assists) if (stats.has(a.id)) stats.get(a.id).a++;
          });
        for (const pen of game.penalties) {
          if (pen.ours && stats.has(pen.playerId)) stats.get(pen.playerId).pim += pimOf(pen);
        }
        if (game.goalieId != null && stats.has(game.goalieId)) {
          if (!goalies.has(game.goalieId)) goalies.set(game.goalieId, { ...stats.get(game.goalieId), gp: 0, w: 0, l: 0, t: 0, ga: 0, so: 0 });
          const gl = goalies.get(game.goalieId);
          gl.gp++;
          gl.w += game.result === "V";
          gl.l += game.result === "D";
          gl.t += game.result === "N";
          gl.ga += game.goalsAgainst;
          gl.so += game.goalsAgainst === 0;
        }
      }
      const skaters = [...stats.values()]
        .filter((p) => !p.positions.includes("G") && p.gp > 0)
        .map((p) => ({ ...p, pts: p.g + p.a }))
        .sort((a, b) => b.pts - a.pts || b.g - a.g || a.name.localeCompare(b.name, "fr-CA"));
      const goalieList = [...goalies.values()].map((g) => ({ ...g, gaa: g.ga / g.gp })).sort((a, b) => b.gp - a.gp);
      return { skaters, goalies: goalieList };
    }

    /* ---------- Overview ---------- */
    const dateBadge = (iso) => {
      const d = parseDay(iso);
      return h("span", { class: "date-badge", "aria-hidden": "true" }, fmtMonth.format(d).replace(".", ""), h("b", {}, d.getDate()));
    };

    function renderKpis(played) {
      const { w, l, t } = record(played);
      const n = played.length || 1;
      const gf = sum(played, (g) => g.goalsFor);
      const ga = sum(played, (g) => g.goalsAgainst);
      const withPp = played.filter((g) => g.ppo != null);
      const ppg = sum(withPp, (g) => g.ppg);
      const ppo = sum(withPp, (g) => g.ppo);
      const withPk = played.filter((g) => g.oppPpo != null);
      const oppPpg = sum(withPk, (g) => g.oppPpg);
      const oppPpo = sum(withPk, (g) => g.oppPpo);
      const pim = sum(played, (g) => g.pim);
      const shutouts = played.filter((g) => g.goalsAgainst === 0).length;
      const dash = (cond, v) => (played.length && cond ? v : "–");
      const kpis = [
        ["Fiche", `${w}-${l}-${t}`, played.length > 1 ? `${played.length} matchs joués` : `${played.length} match joué`],
        ["% victoires", dash(true, fmtPct.format(w / n)), `${dash(true, fmtPct.format((w + t / 2) / n))} des points`],
        ["Buts pour", gf, `${dash(true, fmtDec.format(gf / n))} par match`],
        ["Buts contre", ga, `${dash(true, fmtDec.format(ga / n))} par match`],
        ["Différentiel", (gf - ga > 0 ? "+" : "") + (gf - ga), plural(shutouts, "blanchissage")],
        ["Avantage numérique", dash(ppo, fmtPct.format(ppg / ppo)), ppo ? `${ppg} en ${ppo}` : "Non disponible"],
        ["Désavantage numérique", dash(oppPpo, fmtPct.format(1 - oppPpg / oppPpo)), oppPpo ? `${oppPpo - oppPpg} sur ${oppPpo}` : "Non disponible"],
        ["Pénalités", pim, `${dash(true, fmtDec.format(pim / n))} min par match`],
      ];
      $("#kpis").replaceChildren(
        ...kpis.map(([label, value, sub]) =>
          h("div", { class: "kpi" }, h("span", { class: "kpi-label" }, label), h("span", { class: "kpi-value" }, value), h("span", { class: "kpi-sub" }, sub))
        )
      );
    }

    function renderFormAndUpcoming(played, upcoming) {
      $("#recent-form").replaceChildren(
        ...(played.length
          ? played.slice(-5).map((g) =>
              h(
                "li",
                { title: `${RESULT_FR[g.result]} ${g.goalsFor}-${g.goalsAgainst} ${g.home ? "contre" : "à"} ${titleCase(g.opponent)}` },
                h("span", { class: `chip ${g.result}` }, `${g.goalsFor}-${g.goalsAgainst}`),
                fmtDay.format(parseDay(g.date))
              )
            )
          : [h("li", { class: "muted" }, "Aucun match joué.")])
      );
      $("#upcoming").replaceChildren(
        ...(upcoming.length
          ? upcoming.slice(0, 4).map((g) =>
              h(
                "li",
                {},
                dateBadge(g.date),
                h("strong", {}, `${g.home ? "vs" : "@"} ${titleCase(g.opponent)}`),
                h("span", { class: "muted small" }, `${fmtDay.format(parseDay(g.date))}, ${fmtTime(g.time)} · ${g.scheduleType} · ${g.venue}`),
                reportButton(g)
              )
            )
          : [h("li", { class: "muted" }, "Aucun match à venir.")])
      );
    }

    function renderLeaders({ skaters, goalies }) {
      if (!skaters.length) {
        $("#leaders").replaceChildren(h("p", { class: "muted" }, "Aucune statistique."));
        return;
      }
      const top = (key) => [...skaters].sort((a, b) => b[key] - a[key] || b.pts - a.pts)[0];
      const leaders = [
        ["Points", top("pts"), "pts"],
        ["Buts", top("g"), "g"],
        ["Passes", top("a"), "a"],
        ["Buts gagnants", top("gwg"), "gwg"],
      ];
      const goalie = goalies[0];
      $("#leaders").replaceChildren(
        ...leaders.map(([cat, p, key]) =>
          h("div", { class: "leader" }, h("span", { class: "leader-cat" }, cat), h("span", { class: "leader-val" }, p[key]), h("span", { class: "leader-name" }, `#${p.number} ${titleCase(p.name)}`))
        ),
        goalie &&
          h(
            "div",
            { class: "leader" },
            h("span", { class: "leader-cat" }, "Moyenne (gardien)"),
            h("span", { class: "leader-val" }, fmtDec.format(goalie.gaa)),
            h("span", { class: "leader-name" }, `#${goalie.number} ${titleCase(goalie.name)} · ${goalie.w}-${goalie.l}-${goalie.t}`)
          )
      );
    }

    function renderGoalsChart(played) {
      const chart = $("#goals-chart");
      if (!played.length) {
        chart.removeAttribute("aria-label");
        chart.replaceChildren(h("p", { class: "muted" }, "Aucun match joué."));
        return;
      }
      const W = 720, H = 220, pad = { t: 10, r: 8, b: 34, l: 24 };
      const max = Math.max(4, ...played.map((g) => Math.max(g.goalsFor, g.goalsAgainst)));
      const cw = (W - pad.l - pad.r) / played.length;
      const bw = Math.min(14, cw / 2 - 3);
      const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
      const root = svg("svg", { viewBox: `0 0 ${W} ${H}`, "aria-hidden": "true" });
      for (let v = 0; v <= max; v += max > 8 ? 2 : 1) {
        root.append(svg("line", { class: "grid", x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v) }), svg("text", { x: pad.l - 6, y: y(v) + 3, "text-anchor": "end" }, v));
      }
      played.forEach((g, i) => {
        const cx = pad.l + cw * i + cw / 2;
        const tip = `${g.date} ${g.home ? "vs" : "@"} ${titleCase(g.opponent)} : ${g.goalsFor}-${g.goalsAgainst}`;
        root.append(
          svg("rect", { class: "bar-gf", x: cx - bw - 1, y: y(g.goalsFor), width: bw, height: y(0) - y(g.goalsFor), rx: 2 }, svg("title", {}, tip)),
          svg("rect", { class: "bar-ga", x: cx + 1, y: y(g.goalsAgainst), width: bw, height: y(0) - y(g.goalsAgainst), rx: 2 }, svg("title", {}, tip)),
          svg("text", { x: cx, y: H - pad.b + 14, "text-anchor": "middle" }, g.date.slice(5).replace("-", "/")),
          svg("text", { x: cx, y: H - pad.b + 26, "text-anchor": "middle" }, g.result)
        );
      });
      const desc = played.map((g) => `${g.date}: ${g.goalsFor}-${g.goalsAgainst}`).join("; ");
      chart.setAttribute("aria-label", `Buts pour et contre par match. ${desc}`);
      chart.replaceChildren(root);
    }

    function renderScorers(skaters) {
      const ranked = skaters.filter((p) => p.pts > 0);
      if (!ranked.length) {
        $("#scorers-chart").replaceChildren(h("p", { class: "muted" }, "Aucun point inscrit."));
        return;
      }
      const max = Math.max(...ranked.map((p) => p.pts));
      $("#scorers-chart").replaceChildren(
        ...ranked.map((p) =>
          h(
            "div",
            { class: "hbar" },
            h("span", { class: "hbar-name" }, `#${p.number} ${titleCase(p.name)}`),
            h(
              "div",
              { style: "display:flex;align-items:center" },
              h(
                "div",
                { class: "hbar-track", style: `inline-size:${(p.pts / max) * 100}%`, role: "img", "aria-label": `${plural(p.g, "but")}, ${plural(p.a, "passe")}` },
                h("span", { class: "hbar-g", style: `flex:${p.g}` }),
                h("span", { class: "hbar-a", style: `flex:${p.a}` })
              ),
              h("span", { class: "hbar-val" }, p.pts)
            )
          )
        ),
        h("p", { class: "legend" }, h("span", { class: "swatch gf" }), "Buts", h("span", { class: "swatch ga hbar-a" }), "Passes")
      );
    }

    /* ---------- Players tab ---------- */
    const skatersTable = $("#skaters-table");
    const skatersBody = skatersTable.tBodies[0];
    const collator = new Intl.Collator("fr-CA", { numeric: true, sensitivity: "base" });
    const posLabel = (positions) => positions.map((p) => POS_FR[p] || p).join("/");
    const num = (v, value = v) => h("td", { "data-value": value }, v);

    function sortedRows(th, direction) {
      const idx = th.cellIndex;
      const factor = direction === "ascending" ? 1 : -1;
      const value = (row) => row.cells[idx].dataset.value ?? row.cells[idx].textContent.trim();
      // Ties fall back to the default ranking (points, goals, name) so the order is always predictable.
      return [...skatersBody.rows].sort(
        (a, b) =>
          factor * (th.dataset.type === "number" ? Number(value(a)) - Number(value(b)) : collator.compare(value(a), value(b))) ||
          Number(a.dataset.rank) - Number(b.dataset.rank)
      );
    }

    function renderPlayers({ skaters, goalies }) {
      const scope = TYPE_SCOPE[currentType] ?? currentType;
      $("#skaters-caption").textContent = `Statistiques des patineurs – ${scope}`;
      $("#goalies-caption").textContent = `Gardiens – ${scope}`;
      skatersBody.replaceChildren(
        ...(skaters.length
          ? skaters.map((p, rank) =>
              h(
                "tr",
                { "data-rank": rank },
                num(p.number || "–", p.number || 0),
                h("th", { scope: "row", "data-value": p.name }, titleCase(p.name), p.affiliate && h("span", { class: "tag", title: "Joueur affilié" }, "AF")),
                h("td", { class: "pos" }, posLabel(p.positions)),
                num(p.gp),
                num(p.g),
                num(p.a),
                h("td", { class: "col-pts", "data-value": p.pts }, p.pts),
                num(fmtDec.format(p.pts / p.gp), p.pts / p.gp),
                num(p.ppg),
                num(p.gwg),
                num(p.pim)
              )
            )
          : [h("tr", {}, h("td", { colspan: 11, class: "empty" }, "Aucun match joué."))])
      );
      // Keep the user's current sort when the data changes.
      const sortedTh = skatersTable.tHead.querySelector("th[aria-sort]");
      if (sortedTh && skaters.length) skatersBody.append(...sortedRows(sortedTh, sortedTh.getAttribute("aria-sort")));

      $("#goalies-table tbody").replaceChildren(
        ...(goalies.length
          ? goalies.map((g) =>
              h(
                "tr",
                {},
                h("td", {}, g.number || "–"),
                h("th", { scope: "row" }, titleCase(g.name)),
                h("td", {}, g.gp),
                h("td", {}, g.w),
                h("td", {}, g.l),
                h("td", {}, g.t),
                h("td", {}, g.ga),
                h("td", {}, fmtDec.format(g.gaa)),
                h("td", {}, g.so)
              )
            )
          : [h("tr", {}, h("td", { colspan: 9, class: "empty" }, "Aucun match joué."))])
      );
    }

    $("#staff").replaceChildren(
      ...data.coaches.map((c) => h("li", {}, h("strong", {}, titleCase(c.name)), h("span", { class: "role" }, ROLE_FR[c.role] || c.role)))
    );

    /* ---------- Sortable table ---------- */
    (function setupSort() {
      const status = $("#sort-status");

      function sortBy(button) {
        const th = button.closest("th");
        const current = th.getAttribute("aria-sort");
        const direction = current
          ? current === "descending" ? "ascending" : "descending"
          : th.dataset.type === "number" ? "descending" : "ascending";
        for (const header of skatersTable.tHead.rows[0].cells) header.removeAttribute("aria-sort");
        th.setAttribute("aria-sort", direction);
        const rows = sortedRows(th, direction);
        const move = () => {
          for (const row of rows) (skatersBody.moveBefore ? skatersBody.moveBefore(row, null) : skatersBody.append(row));
        };
        const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (!reduce && document.startViewTransition) document.startViewTransition(move);
        else move();
        status.textContent = `Trié par ${button.textContent.trim()}, ${direction === "ascending" ? "croissant" : "décroissant"}`;
      }

      skatersTable.addEventListener("command", (e) => {
        if (e.command === "--sort") sortBy(e.source);
      });
      if (!("commandForElement" in HTMLButtonElement.prototype)) {
        for (const b of skatersTable.tHead.querySelectorAll('button[command="--sort"]')) b.addEventListener("click", () => sortBy(b));
      }
    })();

    /* ---------- Advanced stats tab ---------- */
    const PERIOD_ORDER = ["1", "2", "3", "OT", "SO"];
    const PERIOD_SHORT = { 1: "1re", 2: "2e", 3: "3e", OT: "Prol.", SO: "TB" };
    const PERIOD_NAMES = { 1: "1re période", 2: "2e période", 3: "3e période", OT: "Prolongation", SO: "Tirs de barrage" };
    const periodKey = (p) => (/^\d+$/.test(p) && Number(p) > 3 ? "OT" : p);
    const signed = (n) => (n > 0 ? `+${n}` : String(n));
    const abbr = (text, title) => h("abbr", { title }, text);
    const rosterById = new Map(data.roster.map((r) => [r.id, r]));
    const isDefense = (id) => {
      const pos = rosterById.get(id)?.positions || [];
      return pos.includes("D") && !pos.some((p) => p === "C" || p === "F");
    };
    const empty = () => h("p", { class: "muted" }, "Aucun match joué.");

    function statTable(id, caption, headers, rows) {
      const capId = `${id}-caption`;
      return h(
        "div",
        { tabindex: 0, role: "region", "aria-labelledby": capId, class: "table-wrapper" },
        h(
          "table",
          { class: "data stat", id },
          h("caption", { id: capId, class: "visually-hidden" }, caption),
          h("thead", {}, h("tr", {}, headers.map((t) => h("th", { scope: "col" }, t)))),
          h(
            "tbody",
            {},
            rows.map(([label, ...cells]) =>
              h("tr", { class: label === "Total" ? "total" : null }, h("th", { scope: "row" }, label), cells.map((c) => h("td", {}, c)))
            )
          )
        )
      );
    }

    function pairBarChart(el, items, label) {
      const W = 480, H = 200, pad = { t: 18, r: 8, b: 24, l: 24 };
      const max = Math.max(4, ...items.flatMap((i) => [i.a, i.b]));
      const step = max > 20 ? 5 : max > 8 ? 2 : 1;
      const top = Math.ceil(max / step) * step;
      const cw = (W - pad.l - pad.r) / items.length;
      const bw = Math.min(40, cw / 2 - 6);
      const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - v / top);
      const root = svg("svg", { viewBox: `0 0 ${W} ${H}`, "aria-hidden": "true" });
      for (let v = 0; v <= top; v += step) {
        root.append(svg("line", { class: "grid", x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v) }), svg("text", { x: pad.l - 6, y: y(v) + 3, "text-anchor": "end" }, v));
      }
      items.forEach((it, i) => {
        const cx = pad.l + cw * i + cw / 2;
        root.append(
          svg("rect", { class: "bar-gf", x: cx - bw - 2, y: y(it.a), width: bw, height: y(0) - y(it.a), rx: 2 }),
          svg("rect", { class: "bar-ga", x: cx + 2, y: y(it.b), width: bw, height: y(0) - y(it.b), rx: 2 }),
          svg("text", { x: cx - bw / 2 - 2, y: y(it.a) - 4, "text-anchor": "middle" }, it.a),
          svg("text", { x: cx + bw / 2 + 2, y: y(it.b) - 4, "text-anchor": "middle" }, it.b),
          svg("text", { x: cx, y: H - 6, "text-anchor": "middle" }, it.label)
        );
      });
      el.setAttribute("aria-label", `${label}. ${items.map((i) => `${i.label} : ${i.a} pour, ${i.b} contre`).join("; ")}`);
      el.replaceChildren(root);
    }

    function renderStrength(played) {
      const el = $("#adv-strength");
      if (!played.length) return el.replaceChildren(empty());
      const cats = { ev: "Égalité numérique", pp: "Avantage numérique", sh: "Désavantage numérique", so: "Tirs de barrage" };
      const counts = Object.fromEntries(Object.keys(cats).map((k) => [k, { gf: 0, ga: 0 }]));
      let enFor = 0, enAgainst = 0;
      for (const g of played) {
        for (const x of g.goals) {
          // Flags describe the scoring team's situation: an opponent power-play goal was scored while we were short-handed.
          const sit = x.period === "SO" ? "so" : x.pp ? (x.ours ? "pp" : "sh") : x.sh ? (x.ours ? "sh" : "pp") : "ev";
          counts[sit][x.ours ? "gf" : "ga"]++;
          if (x.en) x.ours ? enFor++ : enAgainst++;
        }
      }
      const rows = Object.entries(cats)
        .filter(([k]) => k !== "so" || counts.so.gf + counts.so.ga)
        .map(([k, label]) => [label, counts[k].gf, counts[k].ga, signed(counts[k].gf - counts[k].ga)]);
      const gf = sum(played, (g) => g.goalsFor), ga = sum(played, (g) => g.goalsAgainst);
      rows.push(["Total", gf, ga, signed(gf - ga)]);

      const withPp = played.filter((g) => g.ppo != null);
      const ppg = sum(withPp, (g) => g.ppg), ppo = sum(withPp, (g) => g.ppo);
      const withPk = played.filter((g) => g.oppPpo != null);
      const oppPpg = sum(withPk, (g) => g.oppPpg), oppPpo = sum(withPk, (g) => g.oppPpo);
      const partial = withPp.length > 0 && withPp.length < played.length;
      const note = (label, value) => h("li", {}, `${label} : `, h("strong", {}, value));
      el.replaceChildren(
        statTable("strength-table", "Buts pour et contre selon la situation", ["Situation", abbr("BP", "Buts pour"), abbr("BC", "Buts contre"), abbr("+/-", "Différentiel")], rows),
        h(
          "ul",
          { class: "notes" },
          note("Efficacité en avantage numérique", ppo ? `${fmtPct.format(ppg / ppo)} (${ppg} en ${ppo})` : "non disponible pour les tournois"),
          note("Efficacité en désavantage numérique", oppPpo ? `${fmtPct.format(1 - oppPpg / oppPpo)} (${oppPpo - oppPpg} sur ${oppPpo})` : "non disponible pour les tournois"),
          note("Buts dans un filet désert", `${enFor} pour, ${enAgainst} contre`),
          partial && h("li", {}, "Les efficacités excluent les tournois, dont les feuilles de match n'indiquent pas le nombre d'avantages numériques.")
        )
      );
    }

    function periodStats(played) {
      const stats = new Map(["1", "2", "3"].map((k) => [k, { gf: 0, ga: 0, pens: 0, oppPens: 0, pim: 0, oppPim: 0 }]));
      const get = (p) => {
        const k = periodKey(p);
        if (!stats.has(k)) stats.set(k, { gf: 0, ga: 0, pens: 0, oppPens: 0, pim: 0, oppPim: 0 });
        return stats.get(k);
      };
      for (const g of played) {
        for (const x of g.goals) get(x.period)[x.ours ? "gf" : "ga"]++;
        for (const x of g.penalties) {
          const s = get(x.period);
          if (x.ours) { s.pens++; s.pim += pimOf(x); } else { s.oppPens++; s.oppPim += pimOf(x); }
        }
      }
      return [...stats.entries()].sort(([a], [b]) => PERIOD_ORDER.indexOf(a) - PERIOD_ORDER.indexOf(b));
    }

    function renderPeriods(played) {
      const el = $("#adv-periods");
      const chart = $("#adv-periods-chart");
      if (!played.length) {
        chart.removeAttribute("aria-label");
        chart.replaceChildren();
        return el.replaceChildren(empty());
      }
      const periods = periodStats(played).filter(([k, s]) => k !== "SO" && (["1", "2", "3"].includes(k) || s.gf + s.ga));
      pairBarChart(chart, periods.map(([k, s]) => ({ label: PERIOD_NAMES[k], a: s.gf, b: s.ga })), "Buts pour et contre par période");
      const best = (f) => periods.reduce((a, b) => (f(b[1]) > f(a[1]) ? b : a));
      const [bestK, bestS] = best((s) => s.gf);
      const [diffK, diffS] = best((s) => s.gf - s.ga);
      const [weakK, weakS] = best((s) => s.ga);
      el.replaceChildren(
        statTable(
          "periods-table",
          "Buts pour et contre par période",
          ["Période", abbr("BP", "Buts pour"), abbr("BC", "Buts contre"), abbr("+/-", "Différentiel")],
          periods.map(([k, s]) => [PERIOD_NAMES[k], s.gf, s.ga, signed(s.gf - s.ga)])
        ),
        h(
          "ul",
          { class: "notes" },
          h("li", {}, "Période la plus productive : ", h("strong", {}, `${PERIOD_NAMES[bestK]} (${plural(bestS.gf, "but")})`)),
          h("li", {}, "Meilleur différentiel : ", h("strong", {}, `${PERIOD_NAMES[diffK]} (${signed(diffS.gf - diffS.ga)})`)),
          h("li", {}, "Période la plus difficile : ", h("strong", {}, `${PERIOD_NAMES[weakK]} (${plural(weakS.ga, "but")} contre)`))
        )
      );
    }

    function renderSplits(played) {
      const el = $("#adv-splits");
      if (!played.length) return el.replaceChildren(empty());
      const info = played.map((g) => {
        const reg = g.goals.filter((x) => x.period !== "SO");
        let diff = 0, after2 = 0;
        for (const x of reg) {
          diff += x.ours ? 1 : -1;
          if (x.period === "1" || x.period === "2") after2 = diff;
        }
        return { g, first: reg[0]?.ours, after2, margin: Math.abs(g.goalsFor - g.goalsAgainst) };
      });
      const splits = [
        ["Domicile", (i) => i.g.home],
        ["Visiteur", (i) => !i.g.home],
        ["Marque le premier but", (i) => i.first === true],
        ["Accorde le premier but", (i) => i.first === false],
        ["Mène après 2 périodes", (i) => i.after2 > 0],
        ["Égalité après 2 périodes", (i) => i.after2 === 0],
        ["Tire de l'arrière après 2 périodes", (i) => i.after2 < 0],
        ["Écart d'un but", (i) => i.margin === 1],
        ["Écart de 3 buts ou plus", (i) => i.margin >= 3],
      ];
      el.replaceChildren(
        statTable(
          "splits-table",
          "Fiche selon le déroulement du match",
          ["Situation", abbr("PJ", "Parties jouées"), abbr("V-D-N", "Victoires-Défaites-Nulles"), abbr("% V", "Pourcentage de victoires"), abbr("BP", "Buts pour"), abbr("BC", "Buts contre")],
          splits.map(([label, pred]) => {
            const games = info.filter(pred).map((i) => i.g);
            const { w, l, t } = record(games);
            return [label, games.length, `${w}-${l}-${t}`, games.length ? fmtPct.format(w / games.length) : "–", sum(games, (g) => g.goalsFor), sum(games, (g) => g.goalsAgainst)];
          })
        )
      );
    }

    function rankList(items) {
      return items.length
        ? h("ol", { class: "rank-list" }, items.map(([label, value]) => h("li", {}, h("span", {}, label), h("span", {}, value))))
        : h("p", { class: "muted small" }, "Aucune donnée.");
    }

    function renderDiscipline(played) {
      const el = $("#adv-discipline");
      if (!played.length) return el.replaceChildren(empty());
      const periods = periodStats(played).filter(([k, s]) => k !== "SO" && (["1", "2", "3"].includes(k) || s.pens + s.oppPens));
      const total = periods.reduce((a, [, s]) => ({ pens: a.pens + s.pens, pim: a.pim + s.pim, oppPens: a.oppPens + s.oppPens, oppPim: a.oppPim + s.oppPim }), { pens: 0, pim: 0, oppPens: 0, oppPim: 0 });
      const infractions = new Map();
      for (const g of played) for (const x of g.penalties) if (x.ours) infractions.set(x.infraction, (infractions.get(x.infraction) || 0) + 1);
      el.replaceChildren(
        statTable(
          "discipline-table",
          "Pénalités par période, Blitz et adversaires",
          ["Période", abbr("Pén.", "Pénalités du Blitz"), abbr("MP", "Minutes de pénalité du Blitz"), abbr("Pén. adv.", "Pénalités des adversaires"), abbr("MP adv.", "Minutes de pénalité des adversaires")],
          [
            ...periods.map(([k, s]) => [PERIOD_NAMES[k], s.pens, s.pim, s.oppPens, s.oppPim]),
            ["Total", total.pens, total.pim, total.oppPens, total.oppPim],
          ]
        ),
        h("h3", {}, "Infractions les plus fréquentes (Blitz)"),
        rankList([...infractions].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr-CA")).slice(0, 5).map(([name, n]) => [name, n]))
      );
    }

    function renderOffense(played) {
      const el = $("#adv-offense");
      if (!played.length) return el.replaceChildren(empty());
      const pairs = new Map();
      const scorers = new Set();
      let goals = 0, unassisted = 0, dGoals = 0, dPoints = 0;
      for (const g of played) {
        for (const x of g.goals) {
          if (!x.ours || x.period === "SO") continue;
          goals++;
          scorers.add(x.scorerId);
          if (!x.assists.length) unassisted++;
          if (isDefense(x.scorerId)) dGoals++;
          const ids = [x.scorerId, ...x.assists.map((a) => a.id)].filter((id) => id != null);
          dPoints += ids.filter(isDefense).length;
          for (let i = 0; i < ids.length; i++) {
            for (let j = i + 1; j < ids.length; j++) {
              const key = [ids[i], ids[j]].sort((a, b) => a - b).join("-");
              pairs.set(key, (pairs.get(key) || 0) + 1);
            }
          }
        }
      }
      const name = (id) => titleCase(rosterById.get(Number(id))?.name || "?");
      const topPairs = [...pairs]
        .filter(([, n]) => n >= 2)
        .map(([key, n]) => [key.split("-").map(name).sort((a, b) => a.localeCompare(b, "fr-CA")).join(" + "), n])
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr-CA"))
        .slice(0, 6)
        .map(([label, n]) => [label, plural(n, "but")]);
      const fact = (label, value, sub) => h("div", { class: "leader" }, h("span", { class: "leader-cat" }, label), h("span", { class: "leader-val" }, value), sub && h("span", { class: "leader-name" }, sub));
      el.replaceChildren(
        h(
          "div",
          { class: "facts" },
          fact("Marqueurs différents", scorers.size),
          fact("Buts sans aide", unassisted, goals ? `${fmtPct.format(unassisted / goals)} des buts` : null),
          fact("Buts des défenseurs", dGoals),
          fact("Points des défenseurs", dPoints)
        ),
        h("h3", {}, "Combinaisons les plus productives"),
        h("p", { class: "muted small" }, "Buts où les deux joueurs ont obtenu un point (but ou passe)."),
        rankList(topPairs)
      );
    }

    function renderAdvanced(played) {
      renderStrength(played);
      renderPeriods(played);
      renderSplits(played);
      renderDiscipline(played);
      renderOffense(played);
    }

    /* ---------- Opponent reports (upcoming opponents, loaded on demand) ---------- */
    const scouted = new Set(data.scouted || []);
    const oppDialog = $("#opponent-dialog");

    function reportButton(g) {
      if (!scouted.has(g.opponentId)) return null;
      return h("button", { type: "button", class: "report-btn", "data-opponent": g.opponentId }, "Rapport sur l'adversaire");
    }

    function loadOpponent(id) {
      if (window.OPPONENTS?.[id]) return Promise.resolve(window.OPPONENTS[id]);
      return new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = `data/opponents/${id}.js`;
        s.onload = () => (window.OPPONENTS?.[id] ? resolve(window.OPPONENTS[id]) : reject());
        s.onerror = reject;
        document.head.append(s);
      });
    }

    function renderOpponent(o) {
      const n = o.gp || 1;
      const vdn = (r) => `${r.w}-${r.l}-${r.t}`;
      const kpi = (label, value, sub) => h("div", { class: "kpi" }, h("span", { class: "kpi-label" }, label), h("span", { class: "kpi-value" }, value), sub && h("span", { class: "kpi-sub" }, sub));
      const ours = games.filter((g) => g.opponentId === o.id && g.scheduleType === "Saison");
      const h2h = ours.filter((g) => g.played);
      const next = ours.filter((g) => !g.played && g.date >= today);
      const periods = o.periods.filter((p) => p.period !== "OT" || p.gf + p.ga);
      const splitRows = [
        ["Marque le premier but", o.splits.firstFor],
        ["Accorde le premier but", o.splits.firstAgainst],
        ["Mène après 2 périodes", o.splits.leadAfter2],
        ["Égalité après 2 périodes", o.splits.tiedAfter2],
        ["Tire de l'arrière après 2 périodes", o.splits.trailAfter2],
      ].map(([label, r]) => [label, r.w + r.l + r.t, vdn(r)]);
      const section = (title, ...content) => h("section", { class: "opp-section" }, h("h3", {}, title), ...content);
      return [
        h("p", { class: "opp-scope" }, "Matchs de saison seulement (ligue) : les tournois et matchs hors concours ne sont pas inclus."),
        h(
          "div",
          { class: "kpis" },
          kpi("Fiche", vdn(o), `${plural(o.gp, "match")} joué${o.gp > 1 ? "s" : ""}`),
          kpi("Buts pour", fmtDec.format(o.gf / n), "par match"),
          kpi("Buts contre", fmtDec.format(o.ga / n), "par match"),
          kpi("Avantage numérique", o.ppo ? fmtPct.format(o.ppg / o.ppo) : "–", o.ppo ? `${o.ppg} en ${o.ppo}` : "Non disponible"),
          kpi("Désavantage numérique", o.oppPpo ? fmtPct.format(1 - o.oppPpg / o.oppPpo) : "–", o.oppPpo ? `${o.oppPpo - o.oppPpg} sur ${o.oppPpo}` : "Non disponible"),
          kpi("Pénalités", fmtDec.format(o.pim / n), "min par match")
        ),
        section(
          `Résultats de ${titleCase(team.name)} contre cette équipe (saison)`,
          h2h.length
            ? h("ol", { class: "form-chips" }, h2h.map((g) => h("li", { title: `${RESULT_FR[g.result]} ${g.goalsFor}-${g.goalsAgainst}` }, h("span", { class: `chip ${g.result}` }, `${g.goalsFor}-${g.goalsAgainst}`), fmtDay.format(parseDay(g.date)))))
            : h("p", { class: "muted small" }, "Aucun match de saison joué contre cette équipe."),
          next.length > 0 && h("p", { class: "muted small" }, `Prochain match de saison : ${fmtDay.format(parseDay(next[0].date))}, ${fmtTime(next[0].time)} · ${next[0].venue}`)
        ),
        section(
          "Forme récente",
          h(
            "ol",
            { class: "form-chips" },
            o.lastGames.map((g) =>
              h("li", { title: `${RESULT_FR[g.result]} ${g.gf}-${g.ga} ${g.home ? "contre" : "à"} ${titleCase(g.opponent)}` }, h("span", { class: `chip ${g.result}` }, `${g.gf}-${g.ga}`), fmtDay.format(parseDay(g.date)))
            )
          )
        ),
        h(
          "div",
          { class: "grid-2" },
          section("Buts par période", statTable("opp-periods", "Buts pour et contre de l'adversaire par période", ["Période", abbr("BP", "Buts pour"), abbr("BC", "Buts contre"), abbr("+/-", "Différentiel")], periods.map((p) => [PERIOD_NAMES[p.period] ?? p.period, p.gf, p.ga, signed(p.gf - p.ga)]))),
          section("Selon le déroulement du match", statTable("opp-splits", "Fiche de l'adversaire selon le déroulement du match", ["Situation", abbr("PJ", "Parties jouées"), abbr("V-D-N", "Victoires-Défaites-Nulles")], splitRows))
        ),
        h(
          "div",
          { class: "grid-2" },
          section(
            "Meneurs",
            o.scorers.length
              ? statTable("opp-scorers", "Meneurs offensifs de l'adversaire", ["Joueur", "#", abbr("PJ", "Parties jouées"), abbr("B", "Buts"), abbr("A", "Passes"), abbr("PTS", "Points")], o.scorers.map((p) => [titleCase(p.name), p.number ?? "–", p.gp, p.g, p.a, p.pts]))
              : h("p", { class: "muted small" }, "Aucune donnée.")
          ),
          h(
            "div",
            {},
            section(
              "Gardiens",
              o.goalies.length
                ? statTable("opp-goalies", "Gardiens de l'adversaire", ["Gardien", "#", abbr("PJ", "Parties jouées"), abbr("V-D-N", "Victoires-Défaites-Nulles"), abbr("MOY", "Moyenne de buts contre par match")], o.goalies.map((g) => [titleCase(g.name), g.number ?? "–", g.gp, vdn(g), fmtDec.format(g.gaa)]))
                : h("p", { class: "muted small" }, "Aucune donnée.")
            ),
            section("Infractions les plus fréquentes", rankList(o.infractions))
          )
        ),
        h("p", { class: "muted small" }, `Compilé à partir des feuilles de match des matchs de saison de l'adversaire. Mis à jour le ${fmtLong.format(new Date(o.generatedAt))}.`),
      ];
    }

    async function openOpponent(id) {
      const g = games.find((x) => x.opponentId === id);
      $("#opp-title").textContent = titleCase(g?.opponent || "Adversaire");
      const logo = $("#opp-logo");
      logo.hidden = !g?.opponentLogo;
      if (g?.opponentLogo) logo.src = g.opponentLogo;
      $("#opp-content").replaceChildren(h("p", { class: "muted" }, "Chargement…"));
      if (!oppDialog.open) oppDialog.showModal();
      try {
        $("#opp-content").replaceChildren(...renderOpponent(await loadOpponent(id)));
      } catch {
        $("#opp-content").replaceChildren(h("p", { class: "muted" }, "Rapport introuvable pour cet adversaire."));
      }
      oppDialog.scrollTop = 0;
    }

    document.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-opponent]");
      if (btn) openOpponent(Number(btn.dataset.opponent));
    });
    // Light dismiss for browsers without <dialog closedby>.
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      const outside = (e) => {
        const r = oppDialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      oppDialog.addEventListener("pointerdown", (e) => (pressedOutside = outside(e)));
      oppDialog.addEventListener("pointerup", (e) => pressedOutside && outside(e) && oppDialog.close());
    }

    /* ---------- Games tab ---------- */

    function eventList(title, items, render) {
      return h("div", {}, h("h3", {}, title), items.length ? h("ol", {}, items.map(render)) : h("p", { class: "muted small" }, "Aucun"));
    }

    function gameItem(g) {
      const score = g.played
        ? h("span", { class: "game-score" }, h("span", { class: `chip ${g.result}`, title: RESULT_FR[g.result] }, g.result), `${g.goalsFor} – ${g.goalsAgainst}`)
        : h("span", { class: "muted small" }, g.date < today ? "Résultat non publié" : "À venir");
      const row = h(
        "div",
        { class: "game-row" },
        h("div", { class: "game-date" }, fmtDay.format(parseDay(g.date)), h("small", {}, fmtTime(g.time))),
        h(
          "div",
          { class: "game-opp" },
          g.opponentLogo && h("img", { class: "mini-logo", src: g.opponentLogo, alt: "", loading: "lazy", referrerpolicy: "no-referrer", width: 22, height: 22 }),
          h("span", { class: "ha" }, g.home ? "vs" : "@"),
          titleCase(g.opponent)
        ),
        score,
        h("div", { class: "game-info" }, `${g.scheduleType} · ${g.scheduleName} · ${g.venue}${g.number && g.number !== String(g.id) ? ` · Match #${g.number}` : ""}`),
        !g.played && g.date >= today && reportButton(g)
      );
      let details = null;
      if (g.played && (g.goals.length || g.penalties.length)) {
        const periodLabel = (p) => PERIOD_SHORT[periodKey(p)] ?? p;
        details = h(
          "details",
          {},
          h("summary", {}, "Sommaire du match"),
          h(
            "div",
            { class: "events" },
            eventList("Buts", g.goals, (x) =>
              h(
                "li",
                { class: x.ours ? "us" : "them" },
                h("span", { class: "t" }, `${periodLabel(x.period)} · ${x.time}`),
                h(
                  "span",
                  {},
                  h("strong", {}, `${x.ours ? "" : "(adv.) "}${titleCase(x.scorer)}`),
                  x.assists.length ? ` (${x.assists.map((a) => titleCase(a.name)).join(", ")})` : " (sans aide)",
                  x.pp && h("span", { class: "flag" }, "AN"),
                  x.sh && h("span", { class: "flag" }, "DN"),
                  x.en && h("span", { class: "flag" }, "FD")
                )
              )
            ),
            eventList("Pénalités", g.penalties, (x) =>
              h(
                "li",
                { class: x.ours ? "us" : "them" },
                h("span", { class: "t" }, `${periodLabel(x.period)} · ${x.time}`),
                h("span", {}, h("strong", {}, `${x.ours ? "" : "(adv.) "}${titleCase(x.player || "Banc")}`), ` – ${x.infraction} (${(x.duration || "").toLowerCase()})`)
              )
            )
          )
        );
      }
      return h("li", { class: `game ${g.result || ""}` }, row, details);
    }

    function renderGames() {
      const status = $("#filter-status").value;
      const list = ofType(games).filter((g) => !status || (status === "played" ? g.played : !g.played && g.date >= today));
      $("#games-list").replaceChildren(...(list.length ? list.map(gameItem) : [h("li", { class: "empty" }, "Aucun match pour ces filtres.")]));
    }
    $("#filter-status").addEventListener("change", renderGames);

    /* ---------- Global "Type" filter (tab bar), reflected in ?type= ---------- */
    const RECORD_SCOPE = { "": "tous les matchs", Saison: "saison", Tournoi: "tournois", Séries: "séries" };
    const typeSlug = (t) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    const typeFilter = $("#type-filter");
    const typeSwitch = typeFilter.closest("label");

    function renderFiltered() {
      const filtered = ofType(games);
      const played = filtered.filter((g) => g.played);
      const upcoming = filtered.filter((g) => !g.played && g.date >= today);
      const stats = computeStats(played);
      const { w, l, t } = record(played);
      $("#team-record").textContent = `${w}-${l}-${t}`;
      $("#record-label").textContent = `V-D-N · ${RECORD_SCOPE[currentType] ?? currentType.toLowerCase()}`;
      renderKpis(played);
      renderFormAndUpcoming(played, upcoming);
      renderLeaders(stats);
      renderGoalsChart(played);
      renderScorers(stats.skaters);
      renderPlayers(stats);
      renderAdvanced(played);
      renderGames();
    }

    typeFilter.append(...TYPES.map((t) => h("option", { value: t }, t)));
    // Season games are shown by default; ?type=tous shows all games, ?type=tournoi tournaments only.
    const DEFAULT_TYPE = TYPES.includes("Saison") ? "Saison" : "";
    const requestedType = new URLSearchParams(location.search).get("type");
    currentType = requestedType === "tous" ? "" : TYPES.find((t) => typeSlug(t) === requestedType) ?? DEFAULT_TYPE;
    typeFilter.value = currentType;
    typeFilter.addEventListener("change", () => {
      currentType = typeFilter.value;
      const url = new URL(location.href);
      if (currentType === DEFAULT_TYPE) url.searchParams.delete("type");
      else url.searchParams.set("type", currentType ? typeSlug(currentType) : "tous");
      history.replaceState(null, "", url);
      renderFiltered();
    });
    renderFiltered();

    /* ---------- Standings tab ---------- */
    const standingsSelect = $("#standings-select");
    data.standings.forEach((s, i) => standingsSelect.append(h("option", { value: i }, s.name)));
    standingsSelect.value = String(Math.max(0, data.standings.findIndex((s) => s.rows.some((r) => r.gp > 0))));

    function renderStandings() {
      const s = data.standings[Number(standingsSelect.value)];
      if (!s) return;
      $("#standings-caption").textContent = `${s.name} – ${titleCase(s.league)}`;
      const pct = (v) => (v == null ? "–" : `${new Intl.NumberFormat("fr-CA", { maximumFractionDigits: 1 }).format(v)} %`);
      $("#standings-table tbody").replaceChildren(
        ...s.rows.map((r) =>
          h(
            "tr",
            { class: r.teamId === team.id ? "us" : null },
            h("td", {}, r.rank),
            h(
              "th",
              { scope: "row" },
              h(
                "span",
                { class: "team-cell", title: titleCase(r.team) },
                r.logo && h("img", { class: "mini-logo", src: r.logo, alt: "", loading: "lazy", referrerpolicy: "no-referrer", width: 22, height: 22 }),
                h("span", { class: "team-name" }, titleCase(r.team))
              )
            ),
            h("td", {}, r.gp),
            h("td", {}, r.w),
            h("td", {}, r.l),
            h("td", {}, r.t),
            h("td", { class: "col-pts" }, r.pts),
            h("td", {}, r.gf),
            h("td", {}, r.ga),
            h("td", {}, (r.diff > 0 ? "+" : "") + r.diff),
            h("td", {}, pct(r.ppPct)),
            h("td", {}, pct(r.pkPct)),
            h("td", {}, r.pim)
          )
        )
      );
    }
    standingsSelect.addEventListener("change", renderStandings);
    renderStandings();

    /* ---------- Tabs ---------- */
    (function setupTabs() {
      const tablist = $(".tablist");
      const tabs = [...tablist.querySelectorAll("button")];
      const panels = tabs.map((t) => document.querySelector(`[role="tabpanel"][aria-labelledby="${t.id}"]`));
      const nativeFocusgroup = Object.hasOwn(HTMLElement.prototype, "focusGroup");

      if (!nativeFocusgroup) {
        tablist.setAttribute("role", "tablist");
        tabs.forEach((t) => t.setAttribute("role", "tab"));
      }

      // All panels share one scroll container, so remember each tab's position.
      const scroller = $("#tab-scroller");
      const scrollPositions = new Map();

      function select(tab, { focus = false } = {}) {
        const previous = tabs.find((t) => t.getAttribute("aria-selected") === "true");
        if (previous && previous !== tab) scrollPositions.set(previous, scroller.scrollTop);
        tabs.forEach((t, i) => {
          const on = t === tab;
          t.setAttribute("aria-selected", String(on));
          t.toggleAttribute("focusgroupstart", on);
          if (!nativeFocusgroup) t.tabIndex = on ? 0 : -1;
          if (on) {
            panels[i].removeAttribute("hidden");
            panels[i].tabIndex = 0;
          } else {
            panels[i].hidden = "until-found";
            panels[i].removeAttribute("tabindex");
          }
        });
        if (previous !== tab) scroller.scrollTop = scrollPositions.get(tab) ?? 0;
        // Standings only cover the league season, so the type filter does not apply there.
        const filterApplies = tab.id !== "tab-standings";
        typeFilter.disabled = !filterApplies;
        typeSwitch.title = typeFilter.title = filterApplies ? "" : "Le classement porte uniquement sur la saison";
        if (focus) tab.focus();
        tab.scrollIntoView({ block: "nearest", inline: "nearest", container: "nearest" });
        history.replaceState(null, "", `#${tab.id.replace("tab-", "")}`);
      }

      tabs.forEach((t) => t.addEventListener("click", () => select(t)));
      // With native focusgroup, arrow keys move focus; selection follows focus.
      tablist.addEventListener("focusin", (e) => {
        if (tabs.includes(e.target) && e.target.getAttribute("aria-selected") !== "true") select(e.target);
      });
      if (!nativeFocusgroup) {
        tablist.addEventListener("keydown", (e) => {
          const i = tabs.indexOf(document.activeElement);
          if (i < 0) return;
          const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
          if (next === undefined) return;
          e.preventDefault();
          select(tabs[(next + tabs.length) % tabs.length], { focus: true });
        });
      }
      panels.forEach((p, i) => p.addEventListener("beforematch", () => select(tabs[i])));

      const initial = tabs.find((t) => t.id === `tab-${location.hash.slice(1)}`) || tabs[0];
      select(initial);
    })();
  }
})();
