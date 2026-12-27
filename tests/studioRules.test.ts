import test from "node:test";
import assert from "node:assert/strict";
import { brandCheck, byKind, chain, clock, mainNumber, numbersDue, readyPost, readyScript, sceneLate, speakSeconds, totals, totalSeconds, winner } from "../src/lib/studioRules.ts";

const s = (from: number, to: number, voice = "", see = "x") => ({ from, to, see, words: "", voice });
test("the reading clock", () => {
  assert.equal(speakSeconds("one two three four five"), 2);
  assert.equal(speakSeconds("  "), 0);
  assert.equal(sceneLate(s(0, 1, "one two three four five")), 1);
  assert.deepEqual(chain([s(5, 8), s(0, 2)]).map((x) => [x.from, x.to]), [[0, 3], [3, 5]]);
  assert.equal(totalSeconds(chain([s(5, 8), s(0, 2)])), 5);
});
test("what our brand never says", () => {
  assert.equal(brandCheck("We are moving Kigali").length, 1);
  assert.equal(brandCheck("Remove the fog and enjoy the movie").length, 0);
  assert.equal(brandCheck("Always on time, 100%").length, 1);
  assert.equal(brandCheck("Only 3,000 RWF").length, 1);
  assert.equal(brandCheck("Call 6023 or 0799 526 171").length, 0);
  assert.equal(brandCheck("#a #b #c #d #e #f").length, 1);
});
test("nothing is asked before it is complete", () => {
  const p = { medium: "video" as const, kind: "teaser" as const, purpose: "known" as const, one_thing: "Soon", scenes: [s(0, 2)], captions: { rw: "a", en: "b" }, cover: "x.jpg", files: [], post_date: "2027-01-06", people_in: false, consent_ok: false, platforms: ["Instagram"] };
  assert.ok(readyScript(p).every((x) => x.ok) && readyPost(p).every((x) => x.ok));
  assert.ok(!readyScript({ ...p, scenes: [] }).every((x) => x.ok));
  assert.equal(readyPost({ ...p, people_in: true }).find((x) => !x.ok)?.label, "Everyone in it agreed");
});
test("each purpose has its own number", () => {
  const n = (platform: string, at: string, views: number, shares = 0) => ({ platform, at, views, likes: 1, comments: 2, shares, saves: 3 });
  const t = totals([n("Instagram", "2027-01-08", 50), n("Instagram", "2027-01-10", 90, 4), n("TikTok", "2027-01-08", 10, 1)]);
  assert.equal(t.views, 100);
  assert.equal(mainNumber("known", t)?.n, 100);
  assert.equal(mainNumber("talk", t)?.n, 9);
  assert.equal(mainNumber("ride", t), null);
  assert.deepEqual(mainNumber("ride", t, { chats: 3, chats_usual: 0.5, trips: 12, trips_usual: 9.5, applied: 0, applied_usual: 0 }), { n: 15, usual: 10, label: "ride requests and new chats in one day" });
});
test("numbers after two and seven days", () => {
  assert.equal(numbersDue("2027-01-04", [], "2027-01-05"), null);
  assert.equal(numbersDue("2027-01-04", [], "2027-01-06"), 2);
  assert.equal(numbersDue("2027-01-04", ["2027-01-06"], "2027-01-08"), null);
  assert.equal(numbersDue("2027-01-04", ["2027-01-06"], "2027-01-11"), 7);
  assert.equal(numbersDue("2027-01-04", ["2027-01-11"], "2027-01-20"), null);
});
test("too early before three posts, and the winner", () => {
  const p = (id: string, kind: "line" | "how") => ({ id, kind, purpose: null });
  const r = byKind([p("1", "line"), p("2", "line"), p("3", "line"), p("4", "how")], () => 30);
  assert.deepEqual(r.map((x) => [x.kind, x.early]), [["line", false], ["how", true]]);
  const v = (post_id: string, voter_id: string) => ({ week_start: "w", post_id, voter_id });
  const l = [{ id: "a", views: 5, at: "1" }, { id: "b", views: 9, at: "2" }];
  assert.equal(winner(l, [v("a", "1"), v("b", "2")], "w")?.id, "b");
  assert.equal(winner(l, [], "w"), null);
});
test("the clock keeps parts of a second", () => {
  assert.deepEqual([0, 3, 6.75, 12, 55, 61.5].map(clock), ["0:00", "0:03", "0:06.75", "0:12", "0:55", "1:01.5"]);
});
