// jobicy.js
// Jobicy's public remote-jobs API, no key needed.
// https://github.com/Jobicy/remote-jobs-api
// Jobicy's rules: do not poll more than once an hour (a daily run is fine),
// and keep each job's own Jobicy link, which is what we store.
// industry=engineering narrows the feed to developer and engineering roles.

import { safeGet, makeJob } from "./base.js";

const API_URL = "https://jobicy.com/api/v2/remote-jobs";

export function parseJobicy(body) {
  return ((body && body.jobs) || []).map((item) =>
    makeJob({
      title: item.jobTitle || "",
      company: item.companyName || "",
      // Every Jobicy job is remote. jobGeo says who may apply ("Anywhere",
      // "USA", "Europe"...), so it goes after the word Remote.
      location: `Remote, ${item.jobGeo || "Anywhere"}`,
      employmentType: Array.isArray(item.jobType)
        ? item.jobType.join(", ")
        : item.jobType || "",
      link: item.url || "",
      description: item.jobDescription || item.jobExcerpt || "",
      source: "jobicy",
    }),
  );
}

export async function fetchJobicy() {
  const res = await safeGet(API_URL, { count: 100, industry: "engineering" });
  if (!res) return [];
  return parseJobicy(await res.json());
}
