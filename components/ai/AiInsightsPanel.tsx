import React, { useState, useEffect, useMemo } from 'react';
import { aiApi, RecoveryScore, FraudAssessment, AllocationSuggestion } from '../../src/api';
import RecoveryScoreBadge from './RecoveryScoreBadge';
import { TabBar } from '../shared/TabBar';
import { KPI_GRID_CLASS } from '../shared/KpiCell';
import { EnrichedCase, Role } from '../../types';
import { generateCaseBriefing, getNegotiationCoach } from '../../src/ai/brain';
import { profileDebtor, predictWriteOffRisk, suggestBestCallTime, suggestBestChannel } from '../../src/ai/engines';

type InsightTab = 'briefing' | 'recovery' | 'coach' | 'fraud' | 'allocation';

interface AiInsightsPanelProps {
  caseData: EnrichedCase;
  currentUser: { id: string; role: Role };
}

const SECTION_LABEL_CLASS = 'mb-1 text-[12px] font-medium text-text-tertiary';
const BOX_CLASS = 'rounded-md border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] p-2.5';
const CHIP_CLASS = 'rounded-sm border border-[var(--color-border)] px-1.5 py-0.5 text-[11px] text-text-secondary';

/**
 * brain.ts labels two rule scores as chances and prints them with a percent sign. They are weighted
 * rule scores out of 100, not measured probabilities, so the panel says so.
 */
const RULE_SCORE_LABELS: Record<string, string> = {
  'Recovery Chance': 'Payment score',
  'Write-Off Risk': 'Write-off risk score',
};
const METRIC_LABELS: Record<string, string> = {
  Priority: 'Priority score',
  DPD: 'Days past due',
  Attempts: 'Call attempts',
};
const asRuleScore = (value: string) => value.replace('%', ' / 100');

const AiInsightsPanel: React.FC<AiInsightsPanelProps> = ({ caseData, currentUser }) => {
  const [recoveryScore, setRecoveryScore] = useState<RecoveryScore | null>(null);
  const [fraudAssessment, setFraudAssessment] = useState<FraudAssessment | null>(null);
  const [allocationSuggestions, setAllocationSuggestions] = useState<AllocationSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<InsightTab>('briefing');

  // Scores come from the server only. A failed call leaves the value empty and the tab says so:
  // the panel never invents a score.
  useEffect(() => {
    let isCurrent = true;
    const canSeeRisk = currentUser.role === Role.MANAGER || currentUser.role === Role.ADMIN || currentUser.role === Role.CEO;
    const canAssign = currentUser.role === Role.MANAGER || currentUser.role === Role.ADMIN;
    setLoading(true);
    setRecoveryScore(null);
    setFraudAssessment(null);
    setAllocationSuggestions([]);
    Promise.allSettled([
      aiApi.getRecoveryScore(caseData.id).then(r => { if (isCurrent) setRecoveryScore(r.data); }),
      canSeeRisk ? aiApi.fraudCheck(caseData.debtorId).then(r => { if (isCurrent) setFraudAssessment(r.data); }) : Promise.resolve(),
      canAssign ? aiApi.suggestOfficer(caseData.id).then(r => { if (isCurrent) setAllocationSuggestions(r.data); }) : Promise.resolve(),
    ]).finally(() => { if (isCurrent) setLoading(false); });
    return () => { isCurrent = false; };
  }, [caseData.id, caseData.debtorId, currentUser.role]);

  // Browser-side rule engines (src/ai/brain.ts, engines.ts): fixed weights applied to the case history.
  // No model and no server call. Must be before any early return (hooks rules).
  const briefing = useMemo(() => { try { return generateCaseBriefing(caseData, [caseData]); } catch { return null; } }, [caseData]);
  const coach = useMemo(() => { try { return getNegotiationCoach(caseData, [caseData]); } catch { return null; } }, [caseData]);
  const profile = useMemo(() => { try { return profileDebtor(caseData); } catch { return null; } }, [caseData]);
  const writeOffRisk = useMemo(() => { try { return predictWriteOffRisk(caseData); } catch { return null; } }, [caseData]);
  const callTime = useMemo(() => { try { return suggestBestCallTime(caseData); } catch { return null; } }, [caseData]);
  const channel = useMemo(() => { try { return suggestBestChannel(caseData); } catch { return null; } }, [caseData]);

  if (loading) {
    return (
      <div className="p-4 text-center text-sm text-text-secondary">
        Loading case insights
      </div>
    );
  }

  const tabs = [
    { id: 'briefing' as const, label: 'Brief' },
    { id: 'coach' as const, label: 'Call guide' },
    { id: 'recovery' as const, label: 'Score' },
    ...(currentUser.role !== Role.OFFICER && currentUser.role !== Role.FINANCE
      ? [
          { id: 'fraud' as const, label: 'Risk' },
          { id: 'allocation' as const, label: 'Assign' },
        ]
      : []),
  ];
  const hasBriefing = Boolean(briefing && profile && callTime && channel && writeOffRisk);

  return (
    <div className="overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]">
      <div className="border-b border-[var(--color-border)] px-4 pt-3">
        <h3 className="text-[13px] font-medium text-text-primary">Case insights</h3>
        <p className="mb-2.5 mt-0.5 text-[12px] text-text-tertiary">
          Rule-based estimates from this case's history. Fixed weights, not a trained model.
        </p>
        {tabs.length > 1 && (
          <TabBar<InsightTab> tabs={tabs} active={activeTab} onChange={setActiveTab} label="Case insight sections" />
        )}
      </div>

      <div className="p-4">
        {activeTab === 'briefing' && briefing && profile && callTime && channel && writeOffRisk && (
          <div className="space-y-3 text-[12px]">
            <div className={`${KPI_GRID_CLASS} grid-cols-3`}>
              {briefing.keyMetrics.map(m => {
                const isRuleScore = m.label in RULE_SCORE_LABELS;
                return (
                  <div key={m.label} className="min-w-0 bg-[var(--color-bg-secondary)] px-2.5 py-2">
                    <p className="truncate text-[11px] text-text-tertiary">{RULE_SCORE_LABELS[m.label] ?? METRIC_LABELS[m.label] ?? m.label}</p>
                    <p className="mt-0.5 truncate font-mono text-[13px] font-medium text-text-primary">{isRuleScore ? asRuleScore(m.value) : m.value}</p>
                  </div>
                );
              })}
            </div>
            <div className={BOX_CLASS}>
              <p className={SECTION_LABEL_CLASS}>Summary</p>
              <p className="leading-relaxed text-text-secondary">{briefing.summary}</p>
            </div>
            <div className={BOX_CLASS}>
              <p className={SECTION_LABEL_CLASS}>Debtor type (rule-based): <span className="text-text-primary">{profile.type}</span></p>
              <p className="text-text-secondary">{profile.suggestedStrategy}</p>
              <div className="mt-1.5 flex flex-wrap gap-1">{profile.traits.map(t => <span key={t} className={CHIP_CLASS}>{t}</span>)}</div>
            </div>
            <div>
              <p className={SECTION_LABEL_CLASS}>Suggested actions</p>
              <ul className="list-disc space-y-0.5 pl-4 text-text-secondary">
                {briefing.recommendedActions.map((a, i) => <li key={i}>{a}</li>)}
              </ul>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <span className={CHIP_CLASS}>Channel: {channel.primaryChannel}</span>
              <span className={CHIP_CLASS}>Call time: {callTime.bestTimeSlot}</span>
              <span className={CHIP_CLASS}>Write-off risk score: <span className="font-mono text-text-primary">{writeOffRisk.probability} / 100</span></span>
            </div>
          </div>
        )}
        {activeTab === 'briefing' && !hasBriefing && (
          <p className="text-[13px] text-text-secondary">The brief could not be built for this case.</p>
        )}

        {activeTab === 'coach' && coach && (
          <div className="space-y-3 text-[12px]">
            <div className={BOX_CLASS}>
              <p className={SECTION_LABEL_CLASS}>Opening script template ({coach.debtorType})</p>
              <p className="leading-relaxed text-text-secondary">{coach.openingScript}</p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className={BOX_CLASS}>
                <p className={SECTION_LABEL_CLASS}>Do</p>
                <ul className="list-disc space-y-0.5 pl-4 text-text-secondary">
                  {coach.doList.map((d, i) => <li key={i}>{d}</li>)}
                </ul>
              </div>
              <div className={BOX_CLASS}>
                <p className={SECTION_LABEL_CLASS}>Avoid</p>
                <ul className="list-disc space-y-0.5 pl-4 text-text-secondary">
                  {coach.dontList.map((d, i) => <li key={i}>{d}</li>)}
                </ul>
              </div>
            </div>
            <div className={BOX_CLASS}>
              <p className={SECTION_LABEL_CLASS}>Settlement guide (rule-based)</p>
              <dl className="space-y-1 text-text-secondary">
                <div className="flex gap-2"><dt className="w-12 flex-shrink-0 text-text-tertiary">Open</dt><dd>{coach.settlementGuide.opening}</dd></div>
                <div className="flex gap-2"><dt className="w-12 flex-shrink-0 text-text-tertiary">Mid</dt><dd>{coach.settlementGuide.midpoint}</dd></div>
                <div className="flex gap-2"><dt className="w-12 flex-shrink-0 text-text-tertiary">Floor</dt><dd>{coach.settlementGuide.floor}</dd></div>
              </dl>
            </div>
            <div>
              <p className={SECTION_LABEL_CLASS}>Closing lines</p>
              <ul className="list-disc space-y-0.5 pl-4 text-text-secondary">
                {coach.closingTechniques.map((t, i) => <li key={i}>{t}</li>)}
              </ul>
            </div>
          </div>
        )}
        {activeTab === 'coach' && !coach && (
          <p className="text-[13px] text-text-secondary">The call guide could not be built for this case.</p>
        )}

        {activeTab === 'recovery' && recoveryScore && (
          <RecoveryTab score={recoveryScore} />
        )}
        {activeTab === 'recovery' && !recoveryScore && (
          <p className="text-[13px] text-text-secondary">The recovery score could not be loaded.</p>
        )}
        {activeTab === 'fraud' && fraudAssessment && (
          <FraudTab assessment={fraudAssessment} />
        )}
        {activeTab === 'allocation' && allocationSuggestions.length > 0 && (
          <AllocationTab suggestions={allocationSuggestions} />
        )}
        {activeTab === 'fraud' && !fraudAssessment && (
          <p className="text-[13px] text-text-secondary">The risk check could not be loaded.</p>
        )}
        {activeTab === 'allocation' && allocationSuggestions.length === 0 && (
          <p className="text-[13px] text-text-secondary">No assignment suggestions are available for this case.</p>
        )}
      </div>
    </div>
  );
};

const formatRecoveryEstimate = (days: number) => (days < 60 ? `${days} days` : `${Math.round(days / 30)} months`);

const RecoveryTab: React.FC<{ score: RecoveryScore }> = ({ score }) => (
  <div className="space-y-4">
    <div className="flex items-center justify-between gap-3">
      <RecoveryScoreBadge score={score.score} size="lg" />
      <div className="text-right text-[12px] text-text-tertiary">
        <p>Data behind the score: <span className="text-text-primary">{score.confidence.toLowerCase()}</span></p>
        {score.predictedRecoveryDays && (
          <p className="mt-0.5">Rule estimate: <span className="font-mono text-text-primary">{formatRecoveryEstimate(score.predictedRecoveryDays)}</span></p>
        )}
      </div>
    </div>

    <p className={`${BOX_CLASS} text-[12px] text-text-secondary`}>
      {score.recommendation}
    </p>

    <div className="space-y-2">
      <h4 className="text-[12px] font-medium text-text-tertiary">Score breakdown, each factor out of 100</h4>
      {score.factors.map((f, i) => (
        <div key={i} className="flex items-center gap-2 text-[12px]">
          <span className="flex-1 text-text-secondary">{f.name}</span>
          <div className="h-1.5 w-20 overflow-hidden rounded-sm bg-[var(--color-bg-tertiary)]">
            <div className="h-full bg-[var(--color-primary)]" style={{ width: `${f.rawScore}%` }} />
          </div>
          <span className="w-7 text-right font-mono text-text-primary">{f.rawScore}</span>
        </div>
      ))}
    </div>
  </div>
);

/** Risk level and flag severity are real states returned by the server's rule check. */
const RISK_TEXT_CLASS: Record<FraudAssessment['overallRisk'], string> = {
  Critical: 'text-[var(--color-danger)]',
  High: 'text-[var(--color-danger)]',
  Medium: 'text-[var(--color-warning)]',
  Low: 'text-text-primary',
};
const flagTextClass = (severity: string) =>
  severity === 'Critical' ? 'text-[var(--color-danger)]' : severity === 'Warning' ? 'text-[var(--color-warning)]' : 'text-text-primary';

const FraudTab: React.FC<{ assessment: FraudAssessment }> = ({ assessment }) => (
  <div className="space-y-3">
    <div className="flex items-center justify-between gap-2">
      <span className={`text-[13px] font-medium ${RISK_TEXT_CLASS[assessment.overallRisk] ?? 'text-text-primary'}`}>
        {assessment.overallRisk} risk
      </span>
      {assessment.requiresManualReview && (
        <span className="rounded-sm bg-[var(--color-danger-light)] px-1.5 py-0.5 text-[12px] text-[var(--color-danger)]">
          Manual review required
        </span>
      )}
    </div>
    <p className="text-[12px] text-text-tertiary">Rule checks on this debtor's records.</p>

    {assessment.flags.length === 0 ? (
      <p className="text-[13px] text-text-secondary">No rule was triggered for this debtor.</p>
    ) : (
      <ul className="divide-y divide-[var(--color-border)] rounded-md border border-[var(--color-border)]">
        {assessment.flags.map((flag, i) => (
          <li key={i} className="px-2.5 py-2 text-[12px] text-text-secondary">
            <span className={`font-medium ${flagTextClass(flag.severity)}`}>{flag.severity}:</span> {flag.message}
          </li>
        ))}
      </ul>
    )}
  </div>
);

const AllocationTab: React.FC<{ suggestions: AllocationSuggestion[] }> = ({ suggestions }) => (
  <div className="space-y-2">
    <p className="text-[12px] text-text-tertiary">Officers ranked by a rule-based fit score out of 100 (workload, past recovery, target gap).</p>
    <ul className="divide-y divide-[var(--color-border)] rounded-md border border-[var(--color-border)]">
      {suggestions.slice(0, 5).map((s, i) => (
        <li key={s.officerId} className="flex items-center justify-between gap-2 px-2.5 py-2 text-[12px]">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate font-medium text-text-primary">{s.officerName}</span>
            {i === 0 && <span className="rounded-sm border border-[var(--color-accent)] px-1 text-[11px] text-[var(--color-accent)]">Top fit</span>}
          </div>
          <div className="flex flex-shrink-0 items-center gap-3">
            <span className="text-text-tertiary"><span className="font-mono text-text-primary">{s.currentLoad}</span> cases</span>
            <span className="w-7 text-right font-mono font-medium text-text-primary">{s.score}</span>
          </div>
        </li>
      ))}
    </ul>
    {suggestions[0].reasons.length > 0 && (
      <ul className="list-disc space-y-0.5 pl-4 text-[12px] text-text-tertiary">
        {suggestions[0].reasons.map((r, i) => <li key={i}>{r}</li>)}
      </ul>
    )}
  </div>
);

export default AiInsightsPanel;
