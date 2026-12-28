import test from "node:test";
import assert from "node:assert/strict";
import {
  calendarCells,
  inclusiveDateSpan,
  weightProgressSummary,
  formatWeight,
  maximumWeightInput,
  normalizeWeightUnit,
  recordsWithDeltas,
  parseDateKey,
  toDateKey,
  unitToGrams,
  weightUnitSymbol,
} from "./calendar.js";

test("calendar starts on Monday and keeps full weeks", () => {
  const cells = calendarCells(new Date(2026, 6, 1));
  assert.equal(cells.length, 35);
  assert.equal(cells[0], null);
  assert.equal(cells[1], null);
  assert.equal(cells[2].key, "2026-07-01");
  assert.equal(cells.filter(Boolean).at(-1).key, "2026-07-31");
});

test("record deltas always follow chronological order", () => {
  const result = recordsWithDeltas([
    { date: "2026-07-03", weightGrams: 59700 },
    { date: "2026-07-01", weightGrams: 61000 },
    { date: "2026-07-02", weightGrams: 59900 },
  ]);
  assert.deepEqual(
    result.map((item) => [item.date, item.deltaGrams]),
    [
      ["2026-07-01", 0],
      ["2026-07-02", -1100],
      ["2026-07-03", -200],
    ],
  );
  assert.deepEqual(result.map((item) => item.isFirstRecord), [true, false, false]);
});

test("unchanged weights are not treated as extra starting points", () => {
  const result = recordsWithDeltas([
    { date: "2026-07-01", weightGrams: 61000 },
    { date: "2026-07-02", weightGrams: 61000 },
  ]);
  assert.equal(result[0].isFirstRecord, true);
  assert.equal(result[1].isFirstRecord, false);
  assert.equal(result[1].deltaGrams, 0);
});

test("date keys reject impossible dates", () => {
  assert.equal(toDateKey(new Date(2026, 8, 3)), "2026-09-03");
  assert.equal(parseDateKey("2026-02-30"), null);
  assert.equal(parseDateKey("hello"), null);
});

test("weight units convert from the same stored grams without changing the source data", () => {
  assert.equal(formatWeight(60000, "kg"), "60");
  assert.equal(formatWeight(60000, "jin"), "120");
  assert.equal(formatWeight(60000, "lb"), "132.28");
  assert.equal(formatWeight(60000, "st"), "9.45");
  assert.equal(unitToGrams(120, "jin"), 60000);
  assert.equal(unitToGrams(132.3, "lb"), 60010);
  assert.equal(weightUnitSymbol("lb"), "lb");
});

test("weight unit validation and input limits use kilograms as a safe fallback", () => {
  assert.equal(normalizeWeightUnit("unknown"), "kg");
  assert.equal(maximumWeightInput("kg"), 999);
  assert.equal(maximumWeightInput("jin"), 1998);
  assert.equal(maximumWeightInput("lb"), 2202.41);
  assert.equal(maximumWeightInput("st"), 157.31);
});

 test("hundredths round trip and target input ceilings", () => {
  assert.equal(unitToGrams(60.23,"kg"),60230);
  assert.equal(formatWeight(60230,"kg"),"60.23");
  assert.equal(formatWeight(60200,"kg"),"60.2");
  assert.equal(unitToGrams(121.35,"jin"),60675);
  assert.equal(maximumWeightInput("kg",300000),300);
  assert.ok(unitToGrams(maximumWeightInput("lb",300000),"lb")<=300000);
  assert.ok(unitToGrams(maximumWeightInput("st",300000),"st")<=300000);
});

test("inclusive calendar record span ignores viewing time zone and includes both endpoints", () => {
  assert.equal(inclusiveDateSpan("2026-07-01","2026-12-26"),179);
  assert.equal(inclusiveDateSpan("2026-12-26","2026-12-26"),1);
  assert.equal(inclusiveDateSpan("2026-03-07","2026-03-09"),3);
  assert.equal(inclusiveDateSpan("2024-02-28","2024-03-01"),3);
  assert.equal(inclusiveDateSpan("2026-12-31","2027-01-01"),2);
  assert.equal(inclusiveDateSpan("2026-02-30","2026-03-03"),null);
  assert.equal(inclusiveDateSpan("2026-12-27","2026-12-26"),null);
  assert.equal(inclusiveDateSpan(null,"2026-12-26"),null);
});

test("weight goal distance handles loss, gain, passed targets, maintenance and missing values", () => {
  assert.deepEqual(weightProgressSummary(64000,58000,56000),{first:64000,latest:58000,target:56000,change:-6000,gap:2000,achieved:false,remaining:2000});
  assert.equal(weightProgressSummary(64000,55000,56000).achieved,true);
  assert.equal(weightProgressSummary(64000,55000,56000).remaining,0);
  assert.equal(weightProgressSummary(52000,55000,58000).remaining,3000);
  assert.equal(weightProgressSummary(52000,59000,58000).achieved,true);
  assert.equal(weightProgressSummary(58000,57000,58000).remaining,1000);
  assert.equal(weightProgressSummary(58000,58000,58000).achieved,true);
  assert.equal(weightProgressSummary(58000,58000,null).gap,null);
  assert.equal(weightProgressSummary(58000,null,54000).change,null);
});
