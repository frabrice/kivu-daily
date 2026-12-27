import test from "node:test";
import assert from "node:assert/strict";
import { endOf, freeRooms, overlap, takenBy, whereText, withRoom } from "../src/lib/roomRules.ts";

const m = (id: string, start: string, minutes: number, room: string | null = null, day = "2027-01-04") => ({ id, title: id, day, start, minutes, room });
test("the room stands in front of the meeting", () => {
  assert.equal(withRoom({ title: "Daily", place: "room", room: "204" }), "Room 204 · Daily");
  assert.equal(withRoom({ title: "Daily", place: "room", room: "room 204" }), "Room 204 · Daily");
  assert.equal(withRoom({ title: "Daily", place: "room" }), "Room soon · Daily");
  assert.equal(withRoom({ title: "Daily", place: "online" }), "Online · Daily");
  assert.equal(withRoom({ title: "Old one" }), "Old one");
  assert.equal(whereText({ place: "outside", place_note: " Kimironko " }), "Kimironko");
});
test("two meetings touch only when they share time", () => {
  assert.equal(overlap(m("a", "09:00", 30), m("b", "09:30", 30)), false);
  assert.equal(overlap(m("a", "09:00", 31), m("b", "09:30", 30)), true);
  assert.equal(overlap(m("a", "23:30", 60), m("b", "00:15", 30, null, "2027-01-05")), true);
  assert.equal(takenBy("ROOM 2 ", m("b", "09:10", 10), [m("a", "09:00", 30, "Room 2")])?.id, "a");
  assert.equal(takenBy("Room 2", m("a", "09:10", 10), [m("a", "09:00", 30, "Room 2")]), null);
});
test("the smallest free room comes first", () => {
  const r = (name: string, seats: number | null, screen = false, active = true) => ({ name, seats, screen, active });
  const want = { ...m("x", "09:00", 30), people: 4, screen: false };
  assert.deepEqual(freeRooms([r("Big", 12), r("Small", 2), r("Four", 4), r("Unknown", null), r("Old", 6, false, false)], want, []).map((x) => x.name), ["Four", "Big", "Unknown"]);
  assert.deepEqual(freeRooms([r("Four", 4), r("Six", 6, true)], { ...want, screen: true }, []).map((x) => x.name), ["Six"]);
  assert.deepEqual(freeRooms([r("Four", 4)], want, [m("y", "09:15", 30, "four")]), []);
  assert.equal(endOf("23:45", 30), "00:15");
});
