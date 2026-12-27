import test from "node:test";
import assert from "node:assert/strict";
import { fileName, films, isOut, shapeFor, size, type Video, type VideoPlace } from "../src/lib/videoRules.ts";

const v = (film: string, language: "en" | "rw", sort: number, out: VideoPlace[] = []): Video => ({ id: film + language, film, grp: "drivers", sort, name: film, about: null, language, seconds: 80, voice: "later", cover: language === "rw" ? "c.jpg" : null, tall: "t", wide: "w", tall_bytes: 1, wide_bytes: 1, out: out.map((platform) => ({ video_id: film + language, platform, posted_on: "2027-01-05", url: null })) });
const l = [v("two", "rw", 2), v("two", "en", 2), v("one", "rw", 1, ["YouTube", "X"]), v("one", "en", 1)];

test("one film with its languages, in order", () => {
  const f = films(l, "all");
  assert.deepEqual(f.map((x) => [x.film, x.versions.map((y) => y.language)]), [["one", ["en", "rw"]], ["two", ["en", "rw"]]]);
  assert.equal(f[0].cover, "c.jpg");
});
test("posted and not posted are counted for each language", () => {
  assert.deepEqual(films(l, "posted").map((x) => x.versions.map((y) => y.id)), [["onerw"]]);
  assert.deepEqual(films(l, "not").map((x) => x.versions.length), [1, 2]);
  assert.equal(l.filter(isOut).length, 1);
});
test("the right file for each place, with a clear name", () => {
  assert.equal(shapeFor("YouTube"), "wide");
  assert.equal(shapeFor("TikTok"), "tall");
  assert.equal(fileName({ name: "Sign up: go/no?", language: "rw" }, "wide"), "Kivu Ride - Sign up gono - Kinyarwanda - YouTube.mp4");
  assert.equal(fileName({ name: "Meet Mr. Kivu", language: "any" }, "tall"), "Kivu Ride - Meet Mr. Kivu - Phone.mp4");
  assert.equal(size(31_400_000), "30 MB");
  assert.equal(size(null), "");
});
