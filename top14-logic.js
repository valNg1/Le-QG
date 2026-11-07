// top14-logic.js
//
// Logique pure du module Top 14 : validation d'intégrité des données,
// état de fraîcheur, formatage des horaires en heure de Paris.
// Aucune dépendance au DOM ni au réseau : testée avec Node
// (tests/top14-logic.test.js) ET chargée telle quelle dans rugby2026.html.
//
// Principe : on n'affiche jamais un classement ou un résultat qui ne passe
// pas la validation (14 clubs, points = 4×V + 2×N + bonus, somme des
// différences nulle…). Données invalides => état « indisponible ».

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Top14Logic = factory();
})(typeof self !== "undefined" ? self : this, function () {

  const CLUB_COUNT = 14;
  const STALE_AFTER_DAYS = 21;
  const MATCH_DURATION_H = 2; // un match est présumé terminé 2 h après le coup d'envoi

  const isInt = (n) => typeof n === "number" && Number.isInteger(n);
  const isDate = (s) => typeof s === "string" && !isNaN(new Date(s).getTime()) && /^\d{4}-\d{2}-\d{2}T/.test(s);

  function validateData(d) {
    const errors = [];
    if (!d || typeof d !== "object") return { ok: false, errors: ["données absentes"] };
    if (!d.source || typeof d.source.name !== "string" || !d.source.name) errors.push("source absente");
    if (!isDate(d.updatedAt)) errors.push("date de mise à jour illisible");

    const st = Array.isArray(d.standings) ? d.standings : [];
    if (st.length !== CLUB_COUNT) errors.push("le classement doit contenir " + CLUB_COUNT + " clubs");
    const names = new Set(st.map((r) => r && r.club));
    if (names.size !== st.length) errors.push("clubs en double dans le classement");

    let sumDiff = 0, sumW = 0, sumL = 0;
    st.forEach((r, i) => {
      if (!r || !["rank", "played", "w", "d", "l", "bonus", "diff", "pts"].every((k) => isInt(r[k])) || typeof r.club !== "string") {
        errors.push("ligne de classement invalide (position " + (i + 1) + ")");
        return;
      }
      if (r.rank !== i + 1) errors.push("rang incohérent pour " + r.club);
      if (r.played !== r.w + r.d + r.l) errors.push("matchs joués incohérents pour " + r.club);
      if (r.pts !== 4 * r.w + 2 * r.d + r.bonus) errors.push("points incohérents pour " + r.club);
      if (i > 0 && st[i - 1] && isInt(st[i - 1].pts) && r.pts > st[i - 1].pts) errors.push("classement non trié par points");
      sumDiff += r.diff; sumW += r.w; sumL += r.l;
    });
    if (st.length === CLUB_COUNT && sumDiff !== 0) errors.push("la somme des différences de points doit être nulle");
    if (st.length === CLUB_COUNT && sumW !== sumL) errors.push("victoires et défaites ne se compensent pas");

    (Array.isArray(d.results) ? d.results : []).forEach((m, i) => {
      if (!m || !names.has(m.home) || !names.has(m.away) || m.home === m.away) errors.push("résultat " + (i + 1) + " : club inconnu");
      else if (!isInt(m.homeScore) || !isInt(m.awayScore) || m.homeScore < 0 || m.awayScore < 0) errors.push("résultat " + (i + 1) + " : score invalide");
    });

    const nx = d.next && Array.isArray(d.next.matches) ? d.next.matches : [];
    nx.forEach((m, i) => {
      if (!m || !isDate(m.kickoff)) errors.push("rencontre à venir " + (i + 1) + " : date invalide");
      else if (!names.has(m.home) || !names.has(m.away) || m.home === m.away) errors.push("rencontre à venir " + (i + 1) + " : club inconnu");
    });

    return { ok: errors.length === 0, errors: errors };
  }

  // code : "ok" | "in_progress" | "stale"
  function freshness(d, now) {
    const nx = d && d.next && Array.isArray(d.next.matches) ? d.next.matches : [];
    const round = d && d.next ? d.next.round : null;
    if (nx.length) {
      const t = now.getTime();
      const started = nx.filter((m) => new Date(m.kickoff).getTime() <= t);
      const finished = nx.filter((m) => new Date(m.kickoff).getTime() + MATCH_DURATION_H * 3600000 <= t);
      if (finished.length === nx.length) {
        return { code: "stale", message: "La journée " + round + " est terminée : résultats et classement en cours de mise à jour." };
      }
      if (started.length > 0) {
        return { code: "in_progress", message: "Journée " + round + " en cours : le classement ci-dessous date d'avant la journée." };
      }
      return { code: "ok", message: "" };
    }
    const ageDays = (now.getTime() - new Date(d.updatedAt).getTime()) / 86400000;
    if (ageDays > STALE_AFTER_DAYS) {
      return { code: "stale", message: "Données non mises à jour depuis plus de " + STALE_AFTER_DAYS + " jours." };
    }
    return { code: "ok", message: "" };
  }

  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  // Jour et heure d'un coup d'envoi, toujours à l'heure de Paris.
  function kickoffParts(iso) {
    const dt = new Date(iso);
    const day = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long" }).format(dt);
    const hm = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(dt);
    const h = hm.find((p) => p.type === "hour").value;
    const m = hm.find((p) => p.type === "minute").value;
    return { dayLabel: cap(day), time: h + "h" + m };
  }

  function groupByDay(matches) {
    const sorted = matches.slice().sort((a, b) => new Date(a.kickoff) - new Date(b.kickoff));
    const groups = [];
    sorted.forEach((m) => {
      const p = kickoffParts(m.kickoff);
      let g = groups[groups.length - 1];
      if (!g || g.label !== p.dayLabel) { g = { label: p.dayLabel, matches: [] }; groups.push(g); }
      g.matches.push(Object.assign({}, m, { time: p.time }));
    });
    return groups;
  }

  return { CLUB_COUNT: CLUB_COUNT, STALE_AFTER_DAYS: STALE_AFTER_DAYS, validateData: validateData, freshness: freshness, kickoffParts: kickoffParts, groupByDay: groupByDay };
});
