import { test } from "node:test";
import assert from "node:assert/strict";
import { parseJobicy, fetchJobicy } from "../lib/fetchers/jobicy.js";
import { parseArbeitnow, fetchArbeitnow } from "../lib/fetchers/arbeitnow.js";
import {
  parseHiringThread,
  fetchHackerNews,
} from "../lib/fetchers/hackernews.js";
import { filterJobs } from "../lib/filters.js";
import { scoreAll } from "../lib/scorer.js";
import { findApplyEmail } from "../lib/emailApply.js";

// Replaces fetch for one test. routes: [[urlPart, body, status?], ...]
function useFakeFetch(t, routes) {
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const hit = routes.find(([part]) => String(url).includes(part));
    const [, body, status = 200] = hit || ["", {}, 404];
    return { ok: status === 200, status, json: async () => body };
  };
  t.after(() => {
    globalThis.fetch = real;
  });
}

const reactText =
  "We build with React, TypeScript, Next.js and Tailwind on a web application. ";

test("jobicy: fields are mapped and every job is marked remote", () => {
  const jobs = parseJobicy({
    jobs: [
      {
        jobTitle: "Frontend Engineer",
        companyName: "Acme",
        jobGeo: "Anywhere",
        jobType: ["Full-Time"],
        url: "https://jobicy.com/jobs/1",
        jobDescription: "<p>React</p>",
      },
      {
        jobTitle: "React Developer",
        companyName: "Beta",
        jobGeo: "USA",
        jobType: "Contract",
        url: "https://jobicy.com/jobs/2",
        jobExcerpt: "short",
      },
    ],
  });
  assert.equal(jobs.length, 2);
  assert.equal(jobs[0].location, "Remote, Anywhere");
  assert.equal(jobs[0].employmentType, "Full-Time");
  assert.equal(jobs[1].location, "Remote, USA");
  assert.equal(jobs[1].description, "short");
  assert.equal(jobs[0].source, "jobicy");
});

test("jobicy: a USA-only job is flagged, an Anywhere job is not", () => {
  const out = filterJobs(
    parseJobicy({
      jobs: [
        { jobTitle: "Dev", jobGeo: "USA", url: "a" },
        { jobTitle: "Dev", jobGeo: "Anywhere", url: "b" },
      ],
    }),
  );
  assert.equal(out.length, 2);
  assert.equal(out[0].locationRestricted, true);
  assert.equal(out[1].locationRestricted, false);
});

test("jobicy: handles an empty or failed response without crashing", async (t) => {
  assert.deepEqual(parseJobicy({}), []);
  assert.deepEqual(parseJobicy(null), []);
  useFakeFetch(t, [["jobicy.com", {}, 500]]);
  assert.deepEqual(await fetchJobicy(), []);
});

test("arbeitnow: remote jobs become Remote (Germany), on-site keep their city", () => {
  const jobs = parseArbeitnow({
    data: [
      {
        title: "Frontend Dev",
        company_name: "A",
        remote: true,
        location: "Berlin",
        job_types: ["full time"],
        url: "u1",
        description: "d",
      },
      {
        title: "Backend Dev",
        company_name: "B",
        remote: false,
        location: "Munich",
        url: "u2",
      },
    ],
  });
  assert.equal(jobs[0].location, "Remote (Germany)");
  assert.equal(jobs[1].location, "Munich");
  assert.equal(parseArbeitnow([{ title: "x", url: "u" }]).length, 1);
  assert.deepEqual(parseArbeitnow({}), []);
});

test("arbeitnow: on-site city jobs are dropped by the country filter, remote ones kept and flagged", () => {
  const out = filterJobs(
    parseArbeitnow({
      data: [
        { title: "Dev", remote: true, location: "Berlin", url: "u1" },
        { title: "Dev", remote: false, location: "Munich", url: "u2" },
      ],
    }),
  );
  assert.equal(out.length, 1);
  assert.equal(out[0].locationRestricted, true);
});

test("arbeitnow: reads pages until one comes back empty", async (t) => {
  let calls = 0;
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    calls++;
    const page = Number(new URL(url).searchParams.get("page"));
    const data = page <= 2 ? [{ title: "Dev " + page, url: "u" + page }] : [];
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
  t.after(() => {
    globalThis.fetch = real;
  });
  const jobs = await fetchArbeitnow();
  assert.equal(jobs.length, 2);
  assert.equal(calls, 3);
});

const thread = {
  children: [
    {
      id: 101,
      text: "Acme (YC S21) | Senior Frontend Engineer | REMOTE (Worldwide) | Full-time<p>We use React and TypeScript. Send your CV to jobs@acme.io &amp; we&#x27;ll reply.</p>",
    },
    { id: 102, text: "Just a comment with no pipes at all" },
    { id: 103, text: null },
    {
      id: 104,
      text: "Beta | Multiple roles | San Francisco, CA | Onsite<p>Come to the office.</p>",
    },
    {
      id: 105,
      text: "Gamma | Full-time | Remote (US only) | Staff Backend Developer",
    },
  ],
};

test("hackernews: posts become jobs, odd comments are skipped", () => {
  const jobs = parseHiringThread(thread);
  assert.equal(jobs.length, 3);
  const [a, , c] = jobs;
  assert.equal(a.company, "Acme (YC S21)");
  assert.equal(a.title, "Senior Frontend Engineer");
  assert.equal(a.location, "REMOTE (Worldwide)");
  assert.equal(a.employmentType, "Full-time");
  assert.equal(a.link, "https://news.ycombinator.com/item?id=101");
  assert.equal(c.title, "Staff Backend Developer");
});

test("hackernews: the application email in a post is found, with entities decoded", () => {
  const [a] = parseHiringThread(thread);
  assert.equal(findApplyEmail(a.description), "jobs@acme.io");
  assert.match(a.description, /we'll reply/);
});

test("hackernews: a good post survives filtering and scoring, an onsite one does not", () => {
  const strong = {
    children: [
      {
        id: 1,
        text: `Acme | Senior Frontend Engineer | REMOTE (Worldwide) | Full-time<p>${reactText.repeat(4)}</p>`,
      },
    ],
  };
  const onsite = {
    children: [
      {
        id: 2,
        text: `Beta | Frontend Engineer | San Francisco, CA | Onsite<p>${reactText.repeat(4)}</p>`,
      },
    ],
  };
  assert.equal(scoreAll(filterJobs(parseHiringThread(strong)), 55).length, 1);
  assert.equal(scoreAll(filterJobs(parseHiringThread(onsite)), 55).length, 0);
});

test("hackernews: finds the newest hiring thread, ignores the 'wants to be hired' one", async (t) => {
  useFakeFetch(t, [
    [
      "search_by_date",
      {
        hits: [
          {
            objectID: "9",
            title: "Ask HN: Who wants to be hired? (November 2026)",
          },
          { objectID: "7", title: "Ask HN: Who is hiring? (November 2026)" },
          { objectID: "3", title: "Ask HN: Who is hiring? (October 2026)" },
        ],
      },
    ],
    ["items/7", thread],
    ["items/3", { children: [] }],
  ]);
  const jobs = await fetchHackerNews();
  assert.equal(jobs.length, 3);
});

test("hackernews: no thread found or a failed request gives an empty list", async (t) => {
  useFakeFetch(t, [["search_by_date", { hits: [] }]]);
  assert.deepEqual(await fetchHackerNews(), []);
  useFakeFetch(t, [["search_by_date", {}, 500]]);
  assert.deepEqual(await fetchHackerNews(), []);
});
