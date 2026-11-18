// hackernews.js
// The monthly "Ask HN: Who is hiring?" thread on Hacker News, read through
// Algolia's free public HN API (no key). Every top-level comment in the thread
// is one job post, usually written as "Company | Role | Location | Remote".
// Many of these posts end with an email address to apply to, which the
// email-apply detector picks up.

import { safeGet, makeJob } from "./base.js";

const SEARCH_URL = "https://hn.algolia.com/api/v1/search_by_date";
const ITEM_URL = "https://hn.algolia.com/api/v1/items/";

const ROLE_RE =
  /engineer|developer|programmer|software|front-?end|back-?end|full[- ]?stack|designer|devops|sre|data|scientist|architect|mobile|ios|android|react|lead|manager/i;
const LOCATION_RE =
  /remote|on-?site|hybrid|worldwide|anywhere|global|europe|emea|apac|latam|usa|\bus\b|\buk\b|canada|germany|australia/i;
const TYPE_RE = /full[- ]?time|part[- ]?time|contract|intern/i;

function htmlToText(html) {
  return String(html || "")
    .replace(/<p>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&#x2F;/g, "/")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .trim();
}

// One comment becomes one job, or null when it is not a normal job post.
export function parseHiringComment(comment) {
  if (!comment || !comment.text) return null; // deleted comments have no text
  const plain = htmlToText(comment.text);
  const header = plain.split("\n")[0];
  const parts = header
    .split("|")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2) return null; // not the usual "Company | Role | ..." format

  const rest = parts.slice(1);
  return makeJob({
    company: parts[0],
    title: rest.find((p) => ROLE_RE.test(p)) || rest[0],
    location: rest.filter((p) => LOCATION_RE.test(p)).join(", "),
    employmentType: rest.find((p) => TYPE_RE.test(p)) || "",
    link: `https://news.ycombinator.com/item?id=${comment.id}`,
    description: plain,
    source: "hackernews",
  });
}

export function parseHiringThread(thread) {
  return ((thread && thread.children) || [])
    .map(parseHiringComment)
    .filter(Boolean);
}

export async function fetchHackerNews() {
  // The newest "Who is hiring?" thread, posted by the user whoishiring.
  const search = await safeGet(SEARCH_URL, {
    tags: "story,author_whoishiring",
    hitsPerPage: 6,
  });
  if (!search) return [];
  const hits = (await search.json()).hits || [];
  const thread = hits.find((h) => /who is hiring/i.test(h.title || ""));
  if (!thread) return [];

  // One request returns the whole thread with every comment under .children
  const res = await safeGet(ITEM_URL + thread.objectID);
  if (!res) return [];
  return parseHiringThread(await res.json());
}
