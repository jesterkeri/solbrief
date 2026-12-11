import { expect, it } from "vitest";
import { scanPage } from "../src/collectors/discovery";

// Adversary r24's three proven cases. Its original file also asserted, with parse5 (a WHATWG HTML
// parser), that a browser shows none of these words, and held a differential fuzz test against
// parse5; that file depends on a parse5 copy outside this repo and is archived with the review notes.
// parse5 showed no visible words for each page below (adversary r24, 2026-12-11).
const PAGES: [string, string][] = [
  ["a </form> with an open inline element does not close the form's subtree", "<body><form hidden><a></form> w0 </a>"],
  ["a <dt> start tag implies the end of <dd>, so </dd> is ignored", "<body><dd hidden><dt style=\"display:none\"></dd> w0 </dt>"],
  ["an <optgroup> start tag implies the end of <option>, so </option> is ignored", "<body><option hidden><optgroup style=\"display:none\"></option> w0 </optgroup>"],
];
it.each(PAGES)("scanPage hides what a browser hides: %s", (_n, html) => {
  expect(scanPage(html).text).not.toContain("w0");
});
