import test from "node:test";
import assert from "node:assert/strict";
import {
  applySwipeDeletion,
  nextWeightInputValue,
  swipeDeleteCount,
} from "./weight-input.js";

test("weight keypad deletion reaches an explicit zero value", () => {
  assert.equal(nextWeightInputValue("6", "delete", 999), "0");
  assert.equal(nextWeightInputValue("60", "delete", 999), "6");
  assert.equal(nextWeightInputValue("0", "delete", 999), "0");
  assert.equal(nextWeightInputValue("64.2", "delete", 999), "64.");
});

test("weight keypad replaces existing values and avoids leading zeroes", () => {
  assert.equal(nextWeightInputValue("64.2", "delete", 999, true), "0");
  assert.equal(nextWeightInputValue("64.2", "5", 999, true), "5");
  assert.equal(nextWeightInputValue("0", "5", 999), "5");
  assert.equal(nextWeightInputValue("0", "0", 999), "0");
});

test("weight swipe can delete a decimal value in one gesture", () => {
  assert.equal(swipeDeleteCount("64.2", -40, 220), 1);
  assert.equal(swipeDeleteCount("64.2", -136, 220), 4);
  assert.equal(applySwipeDeletion("64.2", 4), "0");
});

test("fast left swipe deletes the whole visible value", () => {
  assert.equal(swipeDeleteCount("118.6", -42, 240, -900), 5);
  assert.equal(applySwipeDeletion("118.6", 5), "0");
});

test("weight keypad permits exactly two decimal places and respects maximum", () => {
  assert.equal(nextWeightInputValue("60.2","3",999),"60.23");
  assert.equal(nextWeightInputValue("60.23","4",999),"60.23");
  assert.equal(nextWeightInputValue("60.23","delete",999),"60.2");
  assert.equal(nextWeightInputValue("300",".",300),"300");
  assert.equal(nextWeightInputValue("299.9","9",300),"299.99");
});

test("body-fat keypad respects existing one-decimal storage and 60% ceiling", () => {
  assert.equal(nextWeightInputValue("24","3",60,true,1),"3");
  assert.equal(nextWeightInputValue("24.","7",60,false,1),"24.7");
  assert.equal(nextWeightInputValue("24.7","5",60,false,1),"24.7");
  assert.equal(nextWeightInputValue("60",".",60,false,1),"60");
  assert.equal(nextWeightInputValue("6","1",60,false,1),"6");
});

test("height keypad keeps the existing whole-centimetre precision", () => {
  assert.equal(nextWeightInputValue("170",".",230,true,0),"170");
  assert.equal(nextWeightInputValue("17","5",230,false,0),"175");
  assert.equal(nextWeightInputValue("175",".",230,false,0),"175");
  assert.equal(nextWeightInputValue("23","1",230,false,0),"23");
});
