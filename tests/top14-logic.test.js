// tests/top14-logic.test.js — logique pure du module Top 14.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const T = require("../top14-logic.js");
const fs = require("node:fs");

const real = () => JSON.parse(fs.readFileSync(__dirname + "/../data/top14.json", "utf8"));
const clone = (o) => JSON.parse(JSON.stringify(o));

test("le fichier de données réel est valide", () => {
  const v = T.validateData(real());
  assert.deepEqual(v.errors, []);
  assert.equal(v.ok, true);
});

test("validateData refuse un classement qui n'a pas 14 clubs", () => {
  const d = clone(real()); d.standings.pop();
  assert.equal(T.validateData(d).ok, false);
});

test("validateData refuse des points incohérents avec victoires, nuls et bonus", () => {
  const d = clone(real()); d.standings[0].pts += 1;
  const v = T.validateData(d);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some(e => /points/i.test(e)));
});

test("validateData refuse une différence de points dont la somme n'est pas nulle", () => {
  const d = clone(real()); d.standings[3].diff += 5;
  assert.equal(T.validateData(d).ok, false);
});

test("validateData refuse un classement non trié par points décroissants", () => {
  const d = clone(real()); const s = d.standings; [s[0], s[5]] = [s[5], s[0]];
  assert.equal(T.validateData(d).ok, false);
});

test("validateData refuse un score négatif, décimal ou un club inconnu", () => {
  let d = clone(real()); d.results[0].homeScore = -1;
  assert.equal(T.validateData(d).ok, false);
  d = clone(real()); d.results[0].awayScore = 3.5;
  assert.equal(T.validateData(d).ok, false);
  d = clone(real()); d.results[0].home = "Club imaginaire";
  assert.equal(T.validateData(d).ok, false);
});

test("validateData refuse une rencontre à venir sans date valide", () => {
  const d = clone(real()); d.next.matches[0].kickoff = "demain";
  assert.equal(T.validateData(d).ok, false);
});

test("validateData refuse null, une source absente ou une mise à jour illisible", () => {
  assert.equal(T.validateData(null).ok, false);
  let d = clone(real()); delete d.source;
  assert.equal(T.validateData(d).ok, false);
  d = clone(real()); d.updatedAt = "n'importe quoi";
  assert.equal(T.validateData(d).ok, false);
});

test("freshness : ok avant le premier coup d'envoi de la journée à venir", () => {
  const f = T.freshness(real(), new Date("2026-11-07T10:00:00+01:00"));
  assert.equal(f.code, "ok");
});

test("freshness : journée en cours dès le premier coup d'envoi", () => {
  const f = T.freshness(real(), new Date("2026-11-07T15:00:00+01:00"));
  assert.equal(f.code, "in_progress");
});

test("freshness : données dépassées une fois tous les matchs de la journée joués", () => {
  const f = T.freshness(real(), new Date("2026-11-09T09:00:00+01:00"));
  assert.equal(f.code, "stale");
  assert.match(f.message, /9/);
});

test("freshness : données dépassées après 21 jours sans mise à jour", () => {
  const d = clone(real()); d.next.matches = [];
  const f = T.freshness(d, new Date("2027-01-15T12:00:00+01:00"));
  assert.equal(f.code, "stale");
});

test("kickoffParts convertit un horaire en heure de Paris, y compris à l'heure d'été", () => {
  assert.equal(T.kickoffParts("2026-11-07T14:30:00+01:00").time, "14h30");
  assert.equal(T.kickoffParts("2026-07-04T19:00:00Z").time, "21h00");
  assert.match(T.kickoffParts("2026-11-07T14:30:00+01:00").dayLabel, /^Samedi 7 novembre$/);
});

test("groupByDay regroupe les rencontres par jour dans l'ordre chronologique", () => {
  const g = T.groupByDay(real().next.matches);
  assert.equal(g.length, 2);
  assert.equal(g[0].label, "Samedi 7 novembre");
  assert.equal(g[0].matches.length, 5);
  assert.equal(g[1].label, "Dimanche 8 novembre");
  assert.equal(g[1].matches.length, 2);
});
