// arbeitnow.js
// Arbeitnow's free public job board API (Germany and Europe), no key needed.
// https://www.arbeitnow.com/api/job-board-api

import { safeGet, makeJob } from "./base.js";

const API_URL = "https://www.arbeitnow.com/api/job-board-api";
const PAGES = [1, 2, 3];

export function parseArbeitnow(body) {
  const list = Array.isArray(body) ? body : (body && body.data) || [];
  return list.map((item) =>
    makeJob({
      title: item.title || "",
      company: item.company_name || "",
      // Remote jobs here are almost always remote within Germany or the EU,
      // so they are labelled that way (and flagged for a location check).
      // On-site jobs keep their city and are dropped by the country filter.
      location: item.remote ? "Remote (Germany)" : (item.location || "").trim(),
      employmentType: Array.isArray(item.job_types)
        ? item.job_types.join(", ")
        : "",
      link: item.url || "",
      description: item.description || "",
      source: "arbeitnow",
    }),
  );
}

export async function fetchArbeitnow() {
  const jobs = [];
  for (const page of PAGES) {
    const res = await safeGet(API_URL, { page });
    if (!res) break;
    const batch = parseArbeitnow(await res.json());
    if (!batch.length) break;
    jobs.push(...batch);
  }
  return jobs;
}
