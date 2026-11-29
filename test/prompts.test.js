import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSuggestPrompt, parseSuggestions, recentLines, MAX_LINES } from "../src/prompts.js";

test("prompt is a single turn with rules, notes and the recent transcript (English)", () => {
  const p = buildSuggestPrompt({
    lang: "en", notes: "Coffee chat with a new teammate", myName: "Kohei",
    lines: [{ who: "them", text: "How's your first week?" }, { who: "me", text: "Good so far." }, { who: "them", text: "Coming to lunch on Friday?" }]
  });
  assert.match(p, /Exactly 3 lines/);
  assert.match(p, /The user's name: Kohei/);
  assert.match(p, /Coffee chat with a new teammate/);
  assert.match(p, /Them: How's your first week\?\nMe: Good so far\.\nThem: Coming to lunch on Friday\?/);
  assert.ok(p.trim().endsWith("Now write the 3 suggestions for Me."));
});

test("Japanese prompt uses Japanese labels and rules", () => {
  const p = buildSuggestPrompt({ lang: "ja", lines: [{ who: "them", text: "金曜のランチ来ます？" }] });
  assert.match(p, /合計3行だけ/);
  assert.match(p, /相手: 金曜のランチ来ます？/);
  assert.doesNotMatch(p, /事前情報（相手・目的など）/, "no notes section when notes are empty");
});

test("only recent lines are sent (newest kept), within limits", () => {
  const lines = Array.from({ length: 30 }, (_, i) => ({ who: i % 2 ? "me" : "them", text: "line " + i }));
  const r = recentLines(lines);
  assert.equal(r.length, MAX_LINES);
  assert.equal(r.at(-1).text, "line 29");
  const long = recentLines([{ who: "them", text: "a".repeat(1000) }, { who: "them", text: "b".repeat(1000) }]);
  assert.equal(long.length, 1, "character limit drops older lines");
  assert.equal(long[0].text[0], "b");
});

test("parse suggestions: strips numbers, bullets, quotes and preambles; max 3", () => {
  const out = parseSuggestions("Here are some ideas:\n1. Sounds great!\n- \"What time does it start?\"\n• Let me check my calendar.\n4. extra");
  assert.deepEqual(out, ["Sounds great!", "What time does it start?", "Let me check my calendar."]);
  assert.deepEqual(parseSuggestions("「いいですね」\n2) 何時からですか？"), ["いいですね", "何時からですか？"]);
  assert.deepEqual(parseSuggestions(""), []);
});
