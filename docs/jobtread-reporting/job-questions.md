# Job questions in Slack (Dexter live job tools)

People can ask Baxter about one job's money or the team's timecards, for example "What's the
margin on Kelley?" or "Has the concrete bill been paid?". Baxter hands these to Dexter. Dexter
answers from **live JobTread**, not from the nightly cache, and every answer ends with the job,
the job number, the time of the data, and a link to the job in JobTread.

## Tools

| Tool                     | Answers                                                           | Source          |
| ------------------------ | ----------------------------------------------------------------- | --------------- |
| `jobtread_job_budget`    | Price, cost, profit, margin; costing once the agreement is signed | Job Budget page |
| `jobtread_job_costs`     | "Permit costs", "framing" — matching budget lines and totals      | Job Budget page |
| `jobtread_what_if`       | Margin before → after if a trade's cost changes by X%             | Job Budget page |
| `jobtread_vendor_bills`  | Bill paid / unpaid / draft; POs that have no bill yet             | Job documents   |
| `jobtread_team_workload` | Hours per person per week; who is overworked                      | Time entries    |

The code is in `src/lib/agents/job-tools.ts`. The math is in `src/lib/jobtread/budget-math.ts`,
`job-bills.ts`, and `workload.ts`, and it is pure and unit-tested. The live JobTread reads are in
`src/lib/jobtread/job-live.ts`.

## Definitions (same as JobTread's Budget page)

- **Budget lines** are the job's cost items that are not on a document.
- **Estimate**: extended price and cost. Option groups (`minSelectionsRequired` /
  `maxSelectionsAllowed`) make totals a range until the customer selects an option.
  `tests/unit/jobtread-budget-math.test.ts` checks this against Acton Internal's Budget page to
  the cent.
- **Margin** = (price − cost) / price.
- **Costing**, from each budget line's linked document lines:
  - **Budgeted cost** = approved customer orders.
  - **Committed** = pending or approved vendor orders (POs).
  - **Unpaid bills** = vendor bills with status `pending`.
  - **Paid bills** = vendor bills with status `approved`.
  - **Actual cost** = time-entry cost plus all bills.
  - Draft bills are not counted.
- **Bill paid?** JobTread and QuickBooks sync both ways. In Acton's data, every `approved` bill
  with an amount is fully paid and every `pending` bill carries its full balance.
- **JobTread projection**: Dexter passes through JobTread's own `projectedPrice` and
  `projectedCost` and does not recompute them.

## Overworked rule

The default is **more than 40 hours a week for 2 weeks in a row**. Weeks run Monday to Sunday,
Pacific time. You can change it in three places, from narrowest to broadest:

1. **Per question**: a user who asks with a different rule ("over 45 hours") gets it applied to
   that answer.
2. **Per deployment**: set `BAXTER_OVERWORK_WEEKLY_HOURS` and `BAXTER_OVERWORK_CONSECUTIVE_WEEKS`
   in Vercel.
3. **Default**: edit `DEFAULT_WORKLOAD_POLICY` in `src/lib/jobtread/workload.ts`.

Only people who clock in through JobTread appear.

## Access

Any employee who can use Reports can ask. Financial access is not required, and answers may post
in public channels. This was the owner's decision on 2026-12-04. To restrict access later, add
`needFinancial` to the tools and set Dexter's `allowPublicChannelResults` back to false.

## Sync health alert

The monitoring check `jobtread-sync-health` (`src/lib/monitoring/checks/`) raises a finding when
any enabled JobTread dataset fails or hasn't synced for 30 hours. It names the grant key when
JobTread returns no data. The alert only reaches Slack when Process Monitoring is enabled and has
a channel.
