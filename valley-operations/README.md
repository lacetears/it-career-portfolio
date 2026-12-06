# Valley Operations

Two independent Rio Grande Valley portfolio projects that share a Node.js and SQLite operations service.

| Project | Public interactive demo | Staff workflow |
| --- | --- | --- |
| Valley Transit Access | [Trip planner](https://valley-field-guide-it-support.caleb890890.chatgpt.site/transit/) · [Service comparison](https://valley-field-guide-it-support.caleb890890.chatgpt.site/compare/) | Save a transit scenario, submit frozen evidence, and record a decision from a separate reviewer account. |
| Permit Packet RGV | [Bilingual checklist](https://valley-field-guide-it-support.caleb890890.chatgpt.site/permit/) · [Rule review](https://valley-field-guide-it-support.caleb890890.chatgpt.site/review/) | Create a sample case, request corrections as a reviewer, and review the vendor’s resubmission. |

The public forms use published schedule and guidance data. The shared account and case workflows are available in the runnable server here. The pilot is independent of Metro McAllen and the City of McAllen and accepts fictional permit information.

## Run the operational software

Use Node.js 24. Runtime packages are built into Node.

```sh
node operations/operations.mjs
```

Open http://localhost:3000/operations/ and create a workspace. Save the generated sign-in key privately. From the planner queue, create a one-time invite for a transit reviewer, vendor, or permit reviewer. Open the invite in a separate browser profile by entering the code in the Join form. Each role receives a unique sign-in key. Records persist in SQLite and are scoped to the workspace and role.

The planner and transit reviewer can submit and decide a service plan. The vendor and permit reviewer can submit, return, revise, and close a fictional preparation case. The history records state changes, reviewer notes, and submitted evidence. A preparation review does not issue a permit.

The server defaults to port 3000 and creates an ignored local database. Set `PORT` and `OPERATIONS_DB` for a different port or database location. The pilot is intended for local or access-controlled use.

## Test

With Playwright and Chromium available, start an isolated instance on port 3109 and run `node operations/smoke.cjs`. Set `CHROMIUM` if using a system browser or `TEST_URL` to point at a different test instance. The suite tests transit approval, permit correction and resubmission, account return, and cross-workspace and cross-role access denial.

The included [Metro McAllen schedule snapshot](https://mcallen.net/metro/assets/resources/GTFS%20-%20TransLoc.zip) is versioned and covers dates through December 31, 2026. Permit sources are linked from the application. Destination walking times are estimates.
