import test from "node:test";
import assert from "node:assert/strict";
import { captionsFrom, cardScenes, cardsReady, carName, firstName, fullCards, stampOf, started, twice } from "../src/lib/showRules.ts";
import { brandCheck, sceneLate } from "../src/lib/studioRules.ts";
const show = { name: "The Friday 5", byline: "A report by Mr. Kivu", card_kind: "driver" as const };
const c = (name: string, x = {}) => ({ name, car: "Geely EX2", says: "Good trips, smart guy", fun: "Opens the door for you, even when you are late", ...x });
const five = ["Dominic", "Eric", "Alice", "Paul", "Yves"].map((n) => c(n));
test("names and cars as people say them", () => {
  assert.equal(firstName("UWIMANA Eric"), "Eric"); assert.equal(firstName("Jean Bosco MUGISHA"), "Jean"); assert.equal(firstName("KAGABO"), "Kagabo");
  assert.equal(carName("GEELY EX2"), "Geely EX2"); assert.equal(carName("BYD e2"), "BYD E2"); assert.equal(carName(null), "");
});
test("the script writes itself from the cards", () => {
  const { scenes, beats } = cardScenes(show, five, "Five drivers. One Friday.", "Who is your number 1?");
  assert.equal(scenes.length, 12); assert.equal(beats.length, 12);
  assert.equal(scenes[1].voice, "Number 1. Dominic! Geely EX2.");
  assert.ok(scenes.every((s, i) => s.see && sceneLate(s) <= 0 && s.from === (i ? scenes[i - 1].to : 0)));
  assert.deepEqual(brandCheck(scenes.map((s) => `${s.words} ${s.voice}`).join("\n")), []);
  assert.deepEqual(cardScenes(show, fullCards([], 5), "a", "b").scenes, []);
});
test("stars come from the app, a word from Mr. Kivu goes first", () => {
  assert.equal(stampOf(c("A", { stars: 4.7 })), "4.7 stars"); assert.equal(stampOf(c("A", { stars: 5, stamp: "Very clean" })), "Very clean"); assert.equal(stampOf(c("A")), ""); assert.equal(stampOf(c("A", { trips: 59 })), "59 trips"); assert.equal(stampOf(c("A", { trips: 4 })), "");
});
test("complete, started, twice", () => {
  assert.equal(cardsReady(five, 5).ok, true); assert.equal(cardsReady(five.slice(1), 5).ok, false); assert.equal(cardsReady([], 5).label, "All 5 cards are written (0 so far)");
  assert.equal(started({ show_id: "s", cards: [] }), false); assert.equal(started({ show_id: null }), true);
  const l = [c("A", { driver_id: "1" }), c("B", { driver_id: "1" }), c("C")]; assert.deepEqual([0, 1, 2].map((i) => twice(l, i)), [true, true, false]);
  assert.match(captionsFrom(show, five).en, /Dominic, Eric, Alice, Paul and Yves\./);
});
