# Agent Performance Monitoring and Case Management Framework

Version 1.0. Platform-neutral (Power BI, Power Automate, ServiceNow, Dynamics 365, Salesforce or this CRM).
All thresholds are starting values. Calibrate them on 8 weeks of real data before they affect pay or HR action.

---

## 0. Design principles

1. Every score is computed from system timestamps, not self-reports.
2. Every metric has one owner, one formula, one source table, one refresh time.
3. A score never double counts. Each event feeds one category only (see 2.3).
4. Scores use the agent's own cases and tasks only. Reassigned or system-blocked work is excluded (see 2.4).
5. Every score, override and escalation is written to an append-only audit log.
6. Working hours, holidays, weekends and approved leave pause all SLA clocks (business-hours calendar, per site).

---

## 1. Role definitions

| Role | Core responsibilities | KPIs | Performance expectation | Accountability metrics | Escalation ownership | Reports to |
|---|---|---|---|---|---|---|
| Agent | Work assigned cases, reply to emails, send reminders and follow-ups, log notes, close tasks on time | Score, SLA %, follow-up compliance, QA score | Score >= 75, no red flags | Missed follow-ups, overdue tasks, rework rate | Raises L1 escalations | Team Lead |
| Senior Agent | Agent duties plus complex cases, peer coaching, first-pass review of juniors | Agent KPIs plus coaching hours, peer QA pass rate | Score >= 85 | Quality of juniors reviewed | L1 owner for complex cases | Team Lead |
| Team Lead | Daily queue control, workload balancing, coaching, L2 escalations | Team average score, team SLA %, backlog age | Team score >= 80, red agents < 10% | Team breaches, unactioned alerts | L2 | Supervisor |
| Supervisor | Multi-team oversight, weekly performance review, warning letters, L3 escalations | Supervisor-group score, attrition, QA calibration variance | Group SLA >= 92% | Unresolved L2 items older than 48h | L3 | Operations Manager |
| Operations Manager | Capacity, targets, process compliance, L4 decisions | Portfolio SLA, cost per case, recovery or closure rate | Portfolio SLA >= 95% | L3 items older than 72h | L4 | Senior Management |
| Quality Analyst | Audit sampled cases, score with the QA scorecard, calibrate | Audits per week, calibration variance <= 5 pts | Sample coverage >= 5% of closed cases per agent per month | Audit turnaround <= 3 days | Raises quality red flags | Process Manager |
| Workforce Analyst | Forecast volume, rosters, attendance data, capacity model | Forecast accuracy >= 90%, schedule adherence | Report on time, no unexplained gaps | Data defects in attendance feed | Flags capacity risk to Ops Manager | Operations Manager |
| Escalation Manager | Owns L3 and L4 cases, customer or stakeholder complaints, root cause | Escalation closure time, repeat escalations | L3 closure <= 3 days | Aged escalations | Owns L3/L4 closure | Operations Manager |
| Process Manager | Owns SOPs, SLA definitions, scorecard design, change control | SOP review cycle, process defect rate | SOP reviewed every 6 months | Unapproved process changes | Escalates systemic breaches | Operations Manager |
| Business Analyst | Requirements, KPI definitions, data model, report specs | Requirement turnaround, report defect rate | Specs signed off before build | Metric definition drift | None (advisory) | Process Manager |
| Automation Administrator | Runs flows, rules, alerts, integrations, access | Automation uptime >= 99%, failed runs resolved <= 4h | No silent failures | Failed runs, rule change log | Escalates system outages | Process Manager |

Segregation of duties: the person who builds or changes scoring rules cannot approve them. The person who audits a case cannot be that case's owner or Team Lead.

---

## 2. Agent performance scoring engine (100 points)

### 2.1 Categories and weights

Merges the 10-category and 14-category specifications. Total = 100.

| # | Category | Weight | Primary source |
|---|---|---|---|
| A | Attendance and Compliance | 5 | Attendance feed, policy acknowledgements |
| B | Email Response (first response and average) | 10 | Mail log |
| C | Email Backlog Management | 5 | Mail log, open items |
| D | Reminder Effectiveness | 5 | Reminder log |
| E | Follow-up Compliance (incl. DXB Dual) | 12 | Follow-up schedule |
| F | Task Completion | 8 | Task table |
| G | Case Closure Rate | 8 | Case table |
| H | Case Accuracy | 8 | Daily case log, QA |
| I | Productivity | 6 | Daily case log |
| J | Quality (QA scorecard) | 10 | QA audits |
| K | SLA Adherence (cases and tasks) | 8 | SLA engine |
| L | Tracing Management | 6 | Tracing table |
| M | Customer Feedback | 4 | Response classification |
| N | Manager Feedback | 5 | Monthly structured review |

If an agent has no tracing cases, redistribute L's 6 points pro rata across the other categories (rescale to 100). Same rule for any category with zero eligible volume in the period.

### 2.2 Formulas

Every category score = weight x category percentage (0 to 100%).

```
Overall = SUM(weight_i x pct_i) / SUM(weight_i of applicable categories) x 100
```

| Cat | Percentage formula |
|---|---|
| A | `100 - (unapproved_absence_days x 25) - (late_arrivals x 5) - (policy_breaches x 20)`, floor 0 |
| B | `0.6 x FirstResponseScore + 0.4 x AvgResponseScore` (scoring bands in 3.3) |
| C | `100 x (1 - overdue_emails / MAX(inbound_emails_in_period,1))`, minus 10 per email older than 48h, floor 0 |
| D | `100 x reminders_with_response_within_window / MAX(reminders_sent,1)`, then `x ReminderDisciplineFactor` (section 4.3) |
| E | `100 x (on_time_followups + 0.5 x late_followups) / MAX(required_followups,1)`, cap 60 if any DXB Dual follow-up missed |
| F | `100 x SUM(task_points) / (tasks_due x 100)` (task points in section 6.2) |
| G | `MIN(100, 100 x cases_closed / MAX(closure_target,1))` |
| H | `100 x correct_attempts / MAX(attempts,1)`, minus 5 per duplicate-effort case |
| I | `MIN(120, 100 x cases_processed / MAX(daily_target x working_days,1))`, then cap at 100 for scoring (see 2.5) |
| J | Mean of QA scorecard totals for audited cases in the period (section 8) |
| K | `100 x (cases_within_SLA + tasks_within_SLA) / MAX(cases_due + tasks_due,1)` |
| L | `0.30 x Timeliness + 0.25 x Documentation + 0.25 x InvestigationQuality + 0.20 x ClosureQuality` (section 12) |
| M | Agent Impact Score (section 11) |
| N | Structured 5-question form, each 1 to 5, `100 x (sum - 5) / 20` |

### 2.3 No double counting

- Email response timing lives in B only. K excludes emails.
- Follow-up timing lives in E only. K excludes follow-ups.
- DXB follow-ups count in E only. DXB case SLA (section 13) counts in K only for case closure, not for follow-ups.

### 2.4 Exclusions and fairness

- Exclude cases reassigned to the agent less than 24 business hours before breach.
- Exclude items blocked by a documented external dependency (status `Blocked-External`, approved by Team Lead).
- Exclude approved leave days from all denominators.
- New joiners: 30-day ramp, targets at 50%, 60%, 80%, 100% by week.
- Minimum volume: a category with fewer than 5 eligible events is shown but not scored for ranking.

### 2.5 Anti-gaming controls

- Productivity is capped at 100% so volume cannot buy back poor accuracy.
- Closing cases without QA-valid notes is penalised in H and J.
- Bulk-closing more than 10 cases in 5 minutes triggers an audit flag.
- Sending reminders to cases that already replied does not count as a reminder (see 4.3).
- Task due dates cannot be edited by the task owner. Edits need Team Lead approval and are logged.

### 2.6 Pass, fail and bands

| Band | Score | Action |
|---|---|---|
| Outstanding | 90 to 100 | Recognition, eligible for Senior Agent track |
| Strong | 80 to 89.9 | Normal |
| Meets | 70 to 79.9 | Monitor, coaching on lowest 2 categories |
| Watch | 60 to 69.9 | Written action plan, weekly review |
| Fail | below 60 | Performance improvement plan |

Hard gates (override the score):
- Any category percentage below 40% for 2 consecutive months = Watch at best.
- Any compliance breach (data privacy, DNC, contact window, falsified note) = automatic QA investigation, score frozen until closed.

### 2.7 Red flags

| Flag | Trigger | Level |
|---|---|---|
| RF1 | Overall score below 60 for 2 consecutive weeks | L3 |
| RF2 | 2 or more DXB follow-ups missed in a month | L3 |
| RF3 | Overdue emails > 10 or any email older than 72h | L2 |
| RF4 | SLA Red on more than 15% of cases | L2 |
| RF5 | QA audit below 70 on 3 consecutive audits | L3 |
| RF6 | Rework rate above 20% | L2 |
| RF7 | Closure notes missing or copy-pasted (detected by QA or text similarity > 90%) | L3 |
| RF8 | Reminders sent on cases where the customer already replied | L1 |
| RF9 | Score jump of more than +25 week on week | Audit |
| RF10 | Any compliance breach | L4 |

### 2.8 Warning levels

| Level | Condition | Owner |
|---|---|---|
| W0 | Green, no flags | none |
| W1 | Verbal coaching (1 red flag at L1/L2 or band Meets with a falling trend) | Team Lead |
| W2 | Written warning (band Watch or repeated W1) | Supervisor |
| W3 | Performance improvement plan (band Fail or RF1, RF2, RF5, RF7) | Supervisor and HR |
| W4 | Formal HR process (PIP failed or RF10) | Operations Manager and HR |

---

## 3. Email tracking framework

### 3.1 Metrics

Per agent, per case, per day. Source: mail log with message id, thread id, direction, timestamps.

| Group | Metric | Definition |
|---|---|---|
| Inbound | Total received | Count of inbound messages tied to the agent's cases |
| Outbound | Total sent | Count of outbound messages by the agent |
| Pending | Open inbound | Inbound with no outbound reply yet, within SLA |
| Overdue | Breached inbound | Open inbound past the SLA limit |
| Timing | First response time (FRT) | Reply time minus received time, business hours |
| Timing | Average response time | Mean of reply times for all replied inbound |
| Timing | Reply turnaround | Per thread, time from each inbound to the next outbound |
| Misses | Missed emails | Inbound closed without any reply or note |
| Misses | Unanswered emails | Inbound with no reply after 72 business hours |
| Chasing | Reminder emails sent | Outbound tagged `reminder` |
| Chasing | Customer follow-up emails sent | Outbound tagged `followup` |
| Escalation | Escalation emails raised | Outbound tagged `escalation` |

Inbound classification rules (automatic): auto-replies, out-of-office, newsletters and delivery failures are excluded from the inbound count.

### 3.2 Response SLA %

```
Response SLA % = emails replied within the SLA limit / total emails that required a reply x 100
```

### 3.3 Response time score

| Reply within (business hours) | Score |
|---|---|
| 2 hours | 100% |
| 4 hours | 90% |
| 8 hours | 70% |
| 24 hours | 40% |
| Beyond 24 hours or never | 0% |

```
FirstResponseScore = mean(score of each thread's first reply)
AvgResponseScore   = score of the agent's mean response time using the same bands
```

Priority overrides: Escalation or customer-complaint emails use half the limits (1h = 100%, 2h = 90%, 4h = 70%).

### 3.4 Email backlog rule

Backlog age buckets: 0 to 4h, 4 to 8h, 8 to 24h, 24 to 48h, over 48h. Over-48h items are red and raise an L2 alert.

---

## 4. Reminder management

### 4.1 Tracked data

Per reminder: case id, reminder number (1, 2, 3, Final), channel, sent timestamp, sender, template id, response timestamp (if any), case status before and after.

### 4.2 Standard cadence

| Reminder | Due after previous contact | Tone | Required content |
|---|---|---|---|
| 1st | 2 business days with no reply | Courteous | Original request, exact ask, deadline |
| 2nd | 3 business days after the 1st | Firm | Reference to 1st, consequence of no reply |
| 3rd | 3 business days after the 2nd | Urgent | Escalation warning, named alternative contact |
| Final | 2 business days after the 3rd | Formal | Last notice, next step stated, copy to Team Lead |

### 4.3 Reminder effectiveness and discipline

```
Response rate per cycle n = reminders_n_with_response_within_3_business_days / reminders_n_sent
Close-after-reminder %    = cases closed within 5 business days of a reminder / reminders sent
Ignored %                 = reminders with no response and case still open / reminders sent

ReminderDisciplineFactor  = on_cadence_reminders / reminders_due
   (reminders sent within +/- 1 business day of the cadence date)
ReminderEffectiveness (cat D pct) = 100 x (0.6 x response_rate_all + 0.4 x close_after_reminder %) x ReminderDisciplineFactor
```

An agent is not punished for a customer who never replies. The factor rewards discipline. The rate rewards outcome. A reminder sent after a reply, or more than 1 day late, scores zero for the rate and counts against discipline.

### 4.4 Reminder escalation matrix

| Situation | Action | Owner |
|---|---|---|
| 1st reminder due, not sent | Alert agent | Agent |
| 1st reminder 1 day overdue | Alert Team Lead | L2 |
| 2nd reminder missed | Auto-create task, flag case | L2 |
| 3rd reminder missed | Supervisor alert | L3 |
| Final reminder sent, no response in 2 days | Case moves to Escalation queue, Escalation Manager notified | L3 |
| 4 reminder cycles complete, case unresolved | Closure review (close, tracing, or legal path) | L3/L4 |

---

## 5. Follow-up management

### 5.1 Tracked data

Required, completed, missed and delayed follow-ups. A follow-up is `required` when a schedule rule creates it (section 5.2). It is `completed on time` if the outbound is sent at or before the due time, `late` if sent within 2 business days after, `missed` otherwise.

### 5.2 Automatic schedules

| Case type | Rule |
|---|---|
| Standard open case | Every 5 business days since last contact |
| Promise-to-pay | 1 day before the promise date and 1 day after if unpaid |
| Awaiting third party | Every 3 business days |
| Tracing case | Weekly status update to stakeholders |
| DXB Dual | Every Monday and every Friday (section 9) |
| Escalated case | Every 2 business days until closed |

### 5.3 Scoring

| Outcome | Points |
|---|---|
| On time | 100 |
| Late (within 2 business days) | 50 |
| Missed | 0 |
| Follow-up sent with no substantive content (QA failed) | 25 |

Follow-up quality: a QA flag on content (specific ask, correct case reference, correct recipient). Quality below standard caps that follow-up at 50.

---

## 6. Task monitoring

### 6.1 Task record

Task id, case id, type, owner, assigned date, due date, completed date, delay days (business), status (`Open`, `In Progress`, `Blocked-External`, `Completed`, `Cancelled`), source (manual or auto-rule), priority.

### 6.2 Task scoring

| Outcome | Points |
|---|---|
| Completed before due date (at least 1 business day early) | 110 (capped so category pct <= 100) |
| Completed on time | 100 |
| Completed 1 business day late | 70 |
| Completed 2 to 3 days late | 40 |
| Completed over 3 days late | 10 |
| Not completed | 0 |
| Blocked-External, approved | excluded |

`TaskCompletionRate = completed tasks / tasks due`. Completion % per task = checklist items done / total items.

---

## 7. Daily case management

### 7.1 Daily case log (one row per agent per day)

| Field | Meaning |
|---|---|
| Received | New and reassigned cases that day |
| Attempted | Cases with at least 1 logged contact attempt |
| Processed | Attempts that moved case to its next correct state |
| Rejected | Cases returned by QA or the customer side |
| Reworked | Cases reopened after being marked done |
| Pending | Open cases with no attempt that day |
| Missed | Cases that were due an action that day and had none |

### 7.2 Classification

- Correct attempt: right contact, right channel, right script, allowed time, logged.
- Incorrect attempt: wrong number or person, wrong script, outside contact window, DNC breach, missing log.
- Duplicate work: two agents act on the same case within 24 hours, or the same action repeated with no new information.
- Missed case: a case with a due action and no attempt by end of day.

### 7.3 Productivity formulas

```
Attempt rate        = attempted / (received + carried_over)
Processing rate     = processed / attempted
First-time-right %  = (processed - reworked) / processed
Rework rate         = reworked / processed
Missed-case rate    = missed / due_today
Duplicate rate      = duplicate_actions / total_actions
Productivity score  = 100 x (0.5 x processing_rate + 0.3 x attempt_rate + 0.2 x (1 - missed_case_rate))
```

Productivity gap = target minus actual processed, shown per agent per day and as a 4-week trend.

---

## 8. Case quality audit

### 8.1 Sampling

Minimum 5 closed cases per agent per month, plus all escalated cases and all cases with a customer complaint. Weight sampling to risk: new joiners 10 cases, red-flag agents 15.

### 8.2 QA scorecard (100 points)

| Criterion | Points | What the auditor checks |
|---|---|---|
| Accuracy | 25 | Facts, amounts, dates, and the contact details are correct |
| Correct resolution | 20 | Outcome follows the SOP and customer agreement |
| Documentation | 15 | Every action logged, attachments present, audit trail complete |
| Notes quality | 15 | Clear, specific, factual, no copy-paste, no opinion |
| SLA compliance | 15 | Response and follow-up timings met |
| Compliance and tone | 10 | Contact window, DNC, privacy, professional tone |

Critical fail (auto 0 for the audit): a falsified note, a compliance breach, a wrong-person disclosure.

Auditor calibration: 2 auditors score the same 5 cases each month. Variance above 5 points triggers a calibration session.

Dispute: the agent can dispute within 3 business days. A second auditor reviews and the result stands.

---

## 9. DXB Dual case management

### 9.1 Identification

A case is a DXB Dual Case when the rule `case.market = DXB AND case.dual_flag = true` evaluates true (rule owner: Process Manager). The flag and its change history are audited. If the flag is changed by anyone other than a Supervisor or Process Manager, alert the Process Manager.

### 9.2 Mandatory process

| Step | Rule |
|---|---|
| Schedule | Follow-up due every Monday and every Friday, 09:00 local site time |
| Holidays | If Monday or Friday is a non-working day, due on the next working day (Monday) or the previous working day (Friday) |
| Auto-task | A task `DXB follow-up` is created for the case owner 1 business day before each due date and due at 09:00 on the day |
| Auto-email | A draft email is generated from the DXB template. Send mode is configurable: auto-send or agent-confirm. Default: agent-confirm, so the agent adds case context |
| Logging | Date sent, follow-up number, recipient, response received (Y/N), pending status, response summary |
| Tracking | Weeks open, last response date, next follow-up due |
| Escalation | If a follow-up is not sent by 17:00 on the due date, escalate (9.5) |

### 9.3 DXB tracking record

| Field | Notes |
|---|---|
| case_id, owner | |
| opened_date | weeks_open = whole weeks since opened |
| followup_no | Running number |
| due_at, sent_at | |
| status | Due, Sent, Missed, Late |
| response_received_at | Null until reply |
| response_class | See 9.4 |
| agent_action_after_response | See 9.4 |
| last_response_date, next_followup_due | Derived |

### 9.4 Response classification and agent action scoring

Each inbound DXB response is classified by rules first, with an LLM or Quality Analyst review for low-confidence items.

| Class | Detection cues | Required agent action | Action SLA |
|---|---|---|---|
| Positive Response | Confirms, agrees, payment made or scheduled | Update case, confirm to DXB, move to next stage | 1 business day |
| Awaiting Information | Asks for documents or details | Send the requested items or request internal support | 1 business day |
| Action Required | DXB requests an action from us | Complete the action, log it, confirm back | 1 business day |
| No Update | Reply with no new information | Log it, continue schedule | Same day |
| Escalation Required | Complaint, dispute, legal threat, deadline | Escalate to L3 immediately | 4 business hours |
| Case Ready for Closure | Confirms resolution | Send for closure review, close with QA-valid notes | 2 business days |

Agent action score per response: 100 if the required action is done in SLA, 50 if late, 0 if missed. Averaged into E (follow-up compliance) as the DXB quality factor.

### 9.5 DXB escalation

| Event | Level |
|---|---|
| Follow-up not sent by 17:00 on the due day | L2 (Team Lead) |
| 1 follow-up missed entirely | L3 and RF2 counter +1 |
| 2 follow-ups missed in 30 days | L3, written warning review |
| No response from DXB for 3 weeks | L2 to contact DXB via a different channel |
| No response from DXB for 6 weeks | L4 review |

### 9.6 Controls

- A DXB case cannot be closed unless the last follow-up is sent and the last response is classified.
- Weekly reconciliation report: all DXB cases against the follow-up log. Any case with no log entry in the last 5 business days is a control failure.

---

## 10. Auto task creation

| Trigger | Task created | Owner | Due |
|---|---|---|---|
| New case assigned | `Initial review and first contact` | Assigned agent | 1 business day (4h if priority) |
| Follow-up due | `Send follow-up #n` | Case owner | The follow-up due time |
| SLA breach risk (80% of limit consumed) | `Resolve before breach` | Case owner, copy Team Lead | 20% of SLA remaining |
| Customer response received | `Review and act on response` | Case owner | Per response class (9.4) |
| Dual case identified | `Set up DXB schedule` | Case owner | Same day |
| Reminder due | `Send reminder #n` | Case owner | Cadence date |
| Reassignment | `Handover review` | New owner | 1 business day |

Rules: one open task per (case, type, cadence date). Duplicates are suppressed. Tasks are never auto-deleted, only auto-closed with a reason. Tracked fields: status, completion % (checklist), overdue flag (due passed and not complete).

---

## 11. Feedback management

### 11.1 Capture and classify

Every inbound response from customers and stakeholders is stored and classified.

| Class | Meaning |
|---|---|
| Positive | Cooperative, confirms or commits |
| Negative | Complaint, refusal, hostile, dispute |
| Partial | Some information or commitment, incomplete |
| No Response | None after reminder cycle |

Measures per response: Response quality (1 to 5: completeness and clarity), Customer cooperation (1 to 5), Action required (Y/N, with type).

### 11.2 Agent Impact Score (category M)

```
Impact per case = 0.4 x CooperationScore + 0.3 x ResponseQualityScore + 0.3 x ActionTakenScore
```

- Cooperation and quality are the customer's side. To stop agents being punished for hard customers, normalise by portfolio: `ImpactNormalised = agent impact / portfolio average impact for the same segment`, capped at 120%.
- ActionTakenScore = share of action-required responses handled in SLA.
- Negative feedback tied to an agent behaviour breach (rude, wrong info) is a QA matter, not an impact matter.

---

## 12. Tracing and investigation management

### 12.1 Tracked events

Investigation started (date), external team contacted (date, who), status updates sent (cadence), resolution progress (stage), closure (outcome, notes).

### 12.2 Scoring

| Component | Weight | Measure |
|---|---|---|
| Timeliness | 30% | Investigation started within 1 business day of assignment, updates every 5 business days, turnaround inside tracing SLA |
| Documentation | 25% | Every contact logged with date, person, outcome, evidence attached |
| Investigation quality | 25% | Relevant sources used, no dead-end repetition, QA rated |
| Closure quality | 20% | Outcome justified, handover or next action recorded, customer or stakeholder informed |

`TracingScore = 0.30 x Timeliness + 0.25 x Documentation + 0.25 x InvestigationQuality + 0.20 x ClosureQuality`

Controls: no tracing case closes without Team Lead sign-off. Stale tracing (no update for 10 days) is L2.

---

## 13. SLA framework

Time is in business hours unless stated.

| Object | Green | Amber | Red |
|---|---|---|---|
| Email, first response | <= 4h | 4 to 8h | > 8h |
| Email, reply to a customer thread | <= 8h | 8 to 24h | > 24h |
| Case, first contact | <= 1 business day | 1 to 2 days | > 2 days |
| Case, working SLA (no action) | action within 3 days | 3 to 5 days | > 5 days |
| Task | on or before due | 0 to 1 day late | > 1 day late |
| Follow-up | on or before due | within 2 days late | missed |
| DXB follow-up | sent by 12:00 on due day | 12:00 to 17:00 | after 17:00 or missed |
| DXB response action | within SLA (9.4) | up to 2x SLA | beyond 2x SLA |
| Investigation (tracing) | update within 5 days | 5 to 7 days | > 7 days |

Entity health: Green if 90%+ of items Green, Amber 75 to 89.9%, Red below 75%.
Breach-risk alert fires when 80% of the SLA clock is used.

---

## 14. Management dashboards

### 14.1 Metric list per agent row

Agent name, overall score, band, cases owned, cases closed, tasks pending, emails pending, follow-ups due, follow-ups missed, DXB cases open, DXB follow-ups pending, SLA breaches, QA score, productivity score, tracing score, trend (4 weeks), red-flag count.

### 14.2 Views

| View | Audience | Content |
|---|---|---|
| Agent | Agent | Own score breakdown, today's due list, open tasks, next follow-ups, coaching notes |
| Team | Team Lead | Team table with colour bands, backlog age chart, heat map (agent x category), alerts feed |
| Manager | Supervisor, Ops Manager | Teams ranked, SLA by object, QA calibration, escalation ageing, capacity versus forecast |
| Executive | Senior Management | Portfolio SLA %, closure rate trend, risk indicators, escalation counts, cost per case, top 5 risks |

### 14.3 Dashboard rules

- Show the denominator next to every percentage.
- Colour is never the only signal (use labels or icons).
- Every number drills down to the source records.
- Data freshness timestamp is visible on every page.
- Ranking tables hide agents with fewer than 5 eligible events per category.

---

## 15. Escalation matrix

| Level | Role | Trigger examples | Response time | Authority |
|---|---|---|---|---|
| L1 | Agent (self-correct) | Task due today, follow-up due, email amber | Immediate | Act, log |
| L2 | Team Lead | Email overdue > 24h, follow-up late, SLA Red on a case, RF3, RF4, RF6, RF8 | 4 business hours | Reassign work, coach |
| L3 | Supervisor | DXB follow-up missed, RF1, RF2, RF5, RF7, stale tracing, 3rd reminder missed | 1 business day | Warning, case takeover |
| L4 | Operations Manager | Compliance breach, 4 reminders failed, 6-week DXB silence, L3 unresolved 72h | 1 business day | HR process, policy waiver |
| L5 | Senior Management | Regulatory risk, high-value case failure, portfolio SLA below 85% for 2 weeks, L4 unresolved 5 days | 2 business days | Decision, external action |

Auto-escalation rule: an alert unacknowledged for its response time moves up one level. Each escalation records who, when, why and outcome. Escalations cannot be closed by the person being escalated.

---

## 16. Automation requirements

| Workflow | Trigger | Steps | Failure handling |
|---|---|---|---|
| Email reminders | Cadence date reached and no reply | Generate reminder draft, create task, send after agent confirm or auto-send, log | Retry 3 times, then alert Automation Administrator |
| Follow-ups | Schedule rule fires | Create task, draft email, set due timer, escalate on miss | Same |
| DXB tracking | Dual flag set, Monday or Friday 06:00 | Create task and draft, log sent state, classify replies, update tracker | Missing run = control failure alert |
| Task creation | Triggers in section 10 | De-duplicate, create, notify | Dead-letter queue, daily review |
| SLA alerts | Clock reaches 80% and 100% | Notify owner, then Team Lead | Alert on alert-engine silence |
| Escalations | Alert unacknowledged or rule breached | Raise next level, notify, log | Manual override path |
| Performance monitoring | Nightly 01:00 | Recompute scores, red flags, bands, dashboards | Do not publish a partial run, keep previous version |

Platform notes: Power Automate (scheduled and trigger flows plus approvals), ServiceNow (Flow Designer and SLA definitions), Dynamics 365 (SLA KPIs and business rules), Salesforce (Flow plus Entitlements and Milestones), Power BI (scores, dashboards, row-level security).

Automation controls: all flows version-controlled, change needs Process Manager approval, run history retained 13 months, service account has least privilege, quarterly access review.

---

## 17. Reporting

| Report | Schedule | Audience | Content |
|---|---|---|---|
| Daily | By 08:00, previous business day | Team Lead | Agent ranking, overdue emails, missed follow-ups, overdue cases, due-today list, SLA Red list, DXB status |
| Weekly | Monday 09:00 | Supervisor, Ops Manager | Score breakdown by category, week-on-week change, missed follow-ups, productivity analysis, SLA by object, QA results, escalations |
| Monthly | 3rd business day | Senior Management | Ranking and band distribution, trend, email performance, SLA analysis, productivity analysis, quality and calibration, risks, actions, headcount and capacity |

All reports include: period, data cut-off time, denominators, excluded items and reasons, and the report version.

---

## 18. Deliverables

### 18.1 BRD summary

- Objective: one fair, auditable view of agent performance, backed by system data.
- Scope: email, reminders, follow-ups, tasks, cases, quality, tracing, DXB, SLA, feedback, dashboards, escalations.
- Out of scope (v1): payroll integration, speech analytics, customer satisfaction surveys outside case replies.
- Functional requirements: sections 2 to 17 (each rule is a testable requirement; give each an id `FR-<section>-<n>`).
- Non-functional: nightly run under 30 min, dashboard load under 5 s, 13-month history, role-based access, full audit trail, 99% automation uptime.
- Assumptions: mail and case systems record reliable timestamps, a business-hours calendar exists, attendance feed available.
- Risks: poor timestamp quality, agents gaming metrics, scoring seen as unfair, platform limits on mail integration.
- Acceptance: parallel run of 4 weeks, score reconciliation to a manual sample of 30 cases within +/- 3 points.

### 18.2 KPI framework (one line per KPI)

| KPI | Formula | Target | Owner |
|---|---|---|---|
| Response SLA % | 3.2 | >= 95% | Team Lead |
| First response time | 3.3 | <= 2h median | Team Lead |
| Follow-up compliance | 5.3 | >= 95% | Supervisor |
| DXB follow-up compliance | sent on time / due | 100% | Supervisor |
| Task completion rate | 6.2 | >= 95% | Team Lead |
| First-time-right % | 7.3 | >= 92% | Quality Analyst |
| QA average | 8.2 | >= 85 | Quality Analyst |
| Rework rate | 7.3 | <= 8% | Team Lead |
| Case SLA adherence | 13 | >= 92% | Ops Manager |
| Tracing turnaround | 12 | per tracing SLA | Escalation Manager |
| Reminder response rate | 4.3 | >= 40% (baseline then tune) | Process Manager |

### 18.3 Data model (tables)

| Table | Key columns |
|---|---|
| agent | agent_id, name, role, team_id, start_date, status |
| team | team_id, lead_id, supervisor_id |
| calendar_business | site, date, is_working, start, end |
| case | case_id, owner_id, market, dual_flag, type, status, opened_at, closed_at, priority |
| case_event | event_id, case_id, agent_id, type, outcome, occurred_at, correct_flag, duplicate_flag |
| email_msg | msg_id, thread_id, case_id, direction, agent_id, tag (reminder, followup, escalation), received_at, sent_at, class |
| reminder | reminder_id, case_id, seq (1, 2, 3, Final), sent_at, response_at, case_status_after |
| followup | followup_id, case_id, rule, due_at, sent_at, status, quality_score |
| task | task_id, case_id, type, owner_id, assigned_at, due_at, completed_at, delay_days, status, source, completion_pct |
| dxb_tracker | case_id, followup_no, due_at, sent_at, status, response_at, response_class, action_taken_at, weeks_open |
| feedback | feedback_id, case_id, class, quality, cooperation, action_required, handled_at |
| tracing | tracing_id, case_id, started_at, last_update_at, stage, closure_at, closure_quality |
| qa_audit | audit_id, case_id, auditor_id, scores per criterion, critical_fail, disputed |
| sla_clock | clock_id, object_type, object_id, start, due, paused_secs, status (G, A, R) |
| score_daily | agent_id, date, category, raw, weight, points |
| score_period | agent_id, period, overall, band, version |
| alert | alert_id, level, rule_id, object, raised_at, ack_at, closed_at |
| escalation | esc_id, level, from_user, to_user, reason, outcome |
| audit_log | log_id, actor, action, object, before, after, at (append-only) |
| config_rule | rule_id, version, owner, approved_by, effective_from |

Retention: operational 13 months online, audit log 7 years (or per local regulation).

### 18.4 Workflow diagram (text)

```
New case -> auto-task (first contact) -> agent contact ----> reply? -- yes --> classify response -> action task -> update case
                                              |                          |
                                              no                         no after cadence
                                              v                          v
                                         schedule follow-up       Reminder 1 -> 2 -> 3 -> Final
                                                                          |
                                                                  no response after Final
                                                                          v
                                                                 Escalation queue (L3)

DXB Dual flag -> Mon/Fri task + draft -> send -> log -> reply? -> classify -> agent action -> next cycle
                       |
                  not sent by 17:00 -> L2 -> missed -> L3
```

### 18.5 Performance formula library (summary)

All formulas are in sections 2.2, 3.2, 3.3, 4.3, 5.3, 6.2, 7.3, 8.2, 9.4, 11.2 and 12.2. Maintain them in one versioned `config_rule` table. Any change creates a new version with an effective date. Scores are never recalculated retroactively, except to correct a data defect (with an audit entry).

---

## 19. Gaps and additional recommendations (governance review)

### 19.1 Missing KPIs

- Cost per case and cost per closure.
- Recovery or resolution value per agent (if the business measures value).
- Contact rate (right-party contact) and promise-kept rate.
- Aged-case ratio (cases open > 30, 60, 90 days).
- Reopen rate within 30 days of closure.
- Complaint rate per 1,000 cases and compliant-contact rate.
- Schedule adherence and occupancy (Workforce Analyst).
- Knowledge accuracy (SOP quiz score).
- Escalation quality (share of escalations that were justified).
- Time-to-competency for new joiners.

### 19.2 Governance controls

1. Metric dictionary with an owner and a version for every KPI.
2. Segregation of duties for rule authoring, approval and audit (section 1).
3. Score dispute process, 3 business days, independent reviewer.
4. Monthly QA calibration with variance tracking.
5. Fair-use rules: workload normalisation by case difficulty and portfolio mix.
6. Data-quality gates: no score publishes if mail or attendance feeds are missing more than 2% of expected records.
7. Change control: any weight or threshold change needs a 2-week notice to staff and a dry run.
8. Retention and privacy: case notes and emails follow the privacy policy, access logged, personal data masked in dashboards for roles that do not need it.

### 19.3 Risk indicators (early warning)

- Sudden drop in outbound volume with stable inbound.
- Spike in reminders sent per case (chasing instead of resolving).
- Closure rate up while QA down (cutting corners).
- Many tasks completed in the last hour of the day (batching, backdating risk).
- Reopen rate above 10%.
- Agent with a large share of Blocked-External items (possible misuse of the exclusion).
- Follow-up emails that are near-identical across cases (templates without content).
- Attendance pattern change before attrition.

### 19.4 Audit checkpoints

| Checkpoint | Frequency | Owner |
|---|---|---|
| DXB tracker vs follow-up log reconciliation | Weekly | Quality Analyst |
| Score recomputation from raw events (sample 20 agents) | Monthly | Internal Audit or Process Manager |
| Rule version and approval trail | Monthly | Process Manager |
| Access review to dashboards and mail data | Quarterly | Automation Administrator and Security |
| Exclusion review (Blocked-External, leave, reassignment) | Monthly | Supervisor |
| Alert acknowledgement ageing | Weekly | Operations Manager |
| Customer-facing template review | Quarterly | Process Manager and Legal |

### 19.5 Automation opportunities

- Auto-classify inbound email and DXB responses with human review for low confidence.
- Draft replies and follow-ups from case context (agent edits, never blind send).
- Predictive SLA-breach model (volume, backlog age, agent load).
- Smart assignment by skill, load and past performance on case type.
- Text-similarity detector for copy-paste notes.
- Auto-generated coaching suggestions from the lowest two categories.
- Self-service agent view so scores are transparent before review meetings.

### 19.6 Rollout plan

| Phase | Weeks | Output |
|---|---|---|
| 0. Data audit | 1 to 2 | Timestamp quality report, calendar, field mapping |
| 1. Build | 3 to 6 | Data model, SLA clocks, tasks, DXB tracker, reminder cadence |
| 2. Shadow run | 7 to 10 | Scores calculated and shown, no consequences, calibrate thresholds |
| 3. Go-live | 11 | Dashboards live, coaching use only |
| 4. Full governance | 14 | Bands drive actions, warnings and recognition |

Success measures at 90 days: Response SLA up, DXB compliance 100%, rework down, QA variance under 5 points, staff trust score (survey) not below baseline.
