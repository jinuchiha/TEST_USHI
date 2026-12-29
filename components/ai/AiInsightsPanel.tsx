import React, { useState, useEffect, useMemo } from 'react';
import { aiApi, RecoveryScore, FraudAssessment, AllocationSuggestion } from '../../src/api';
import RecoveryScoreBadge from './RecoveryScoreBadge';
import { EnrichedCase, Role, ActionType } from '../../types';
import { ICONS } from '../../constants';
import { generateCaseBriefing, getNegotiationCoach } from '../../src/ai/brain';
import { profileDebtor, predictWriteOffRisk, suggestBestCallTime, suggestBestChannel } from '../../src/ai/engines';
import { runAllMLModels } from '../../src/ai/ml-models';

interface AiInsightsPanelProps {
  caseData: EnrichedCase;
  currentUser: { id: string; role: Role };
}

const AiInsightsPanel: React.FC<AiInsightsPanelProps> = ({ caseData, currentUser }) => {
  const [recoveryScore, setRecoveryScore] = useState<RecoveryScore | null>(null);
  const [fraudAssessment, setFraudAssessment] = useState<FraudAssessment | null>(null);
  const [allocationSuggestions, setAllocationSuggestions] = useState<AllocationSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'briefing' | 'recovery' | 'coach' | 'fraud' | 'allocation'>('briefing');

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

  // Compute AI intelligence from brain.ts — must be before any early return (hooks rules)
  const briefing = useMemo(() => { try { return generateCaseBriefing(caseData, [caseData]); } catch { return null; } }, [caseData]);
  const coach = useMemo(() => { try { return getNegotiationCoach(caseData, [caseData]); } catch { return null; } }, [caseData]);
  const profile = useMemo(() => { try { return profileDebtor(caseData); } catch { return null; } }, [caseData]);
  const writeOffRisk = useMemo(() => { try { return predictWriteOffRisk(caseData); } catch { return null; } }, [caseData]);
  const callTime = useMemo(() => { try { return suggestBestCallTime(caseData); } catch { return null; } }, [caseData]);
  const channel = useMemo(() => { try { return suggestBestChannel(caseData); } catch { return null; } }, [caseData]);

  if (loading) {
    return (
      <div className="p-4 text-center text-text-secondary text-sm">
        Analyzing case data...
      </div>
    );
  }

  const tabs = [
    { id: 'briefing' as const, label: 'AI Brief' },
    { id: 'coach' as const, label: 'Coach' },
    { id: 'recovery' as const, label: 'Score' },
    ...(currentUser.role !== Role.OFFICER && currentUser.role !== Role.FINANCE
      ? [
          { id: 'fraud' as const, label: 'Risk' },
          { id: 'allocation' as const, label: 'Assign' },
        ]
      : []),
  ];

  return (
    <div className="border border-[var(--color-border)] rounded-lg overflow-hidden">
      {/* Header */}
      <div className="bg-gradient-to-r from-indigo-500/10 to-purple-500/10 px-4 py-3 border-b border-[var(--color-border)]">
        <div className="flex items-center gap-2">
          <span className="text-indigo-500">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
            </svg>
          </span>
          <h3 className="text-sm font-semibold text-text-primary">AI Insights</h3>
        </div>
      </div>

      {/* Tabs */}
      {tabs.length > 1 && (
        <div className="flex border-b border-[var(--color-border)]">
          {tabs.map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 px-3 py-2 text-xs font-medium transition ${
                activeTab === tab.id
                  ? 'text-primary border-b-2 border-primary bg-primary/5'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {/* Content */}
      <div className="p-4">
        {/* AI BRIEFING TAB */}
        {activeTab === 'briefing' && briefing && profile && callTime && channel && writeOffRisk && (
          <div className="space-y-3 text-xs">
            {/* Key Metrics */}
            <div className="grid grid-cols-3 gap-2">
              {briefing.keyMetrics.map(m => (
                <div key={m.label} className="text-center p-2 rounded-lg bg-[var(--color-bg-tertiary)]">
                  <p className="text-[10px] text-[var(--color-text-tertiary)]">{m.label}</p>
                  <p className="font-bold mt-0.5" style={{ color: m.color }}>{m.value}</p>
                </div>
              ))}
            </div>
            {/* Summary */}
            <div className="p-2.5 rounded-lg bg-[var(--color-bg-tertiary)]">
              <p className="text-[10px] font-bold text-[var(--color-text-tertiary)] uppercase mb-1">Summary</p>
              <p className="text-[11px] text-[var(--color-text-secondary)] leading-relaxed">{briefing.summary}</p>
            </div>
            {/* Debtor Profile */}
            <div className="p-2.5 rounded-lg" style={{ background: 'rgba(242,140,40,0.05)', border: '1px solid rgba(242,140,40,0.15)' }}>
              <p className="text-[10px] font-bold uppercase" style={{ color: '#F28C28' }}>Debtor Type: {profile.type}</p>
              <p className="text-[11px] text-[var(--color-text-secondary)] mt-1">{profile.suggestedStrategy}</p>
              <div className="flex gap-1 mt-1.5">{profile.traits.map(t => <span key={t} className="text-[9px] px-1.5 py-0.5 rounded bg-white/50 text-[var(--color-text-tertiary)]">{t}</span>)}</div>
            </div>
            {/* Recommended Actions */}
            <div>
              <p className="text-[10px] font-bold text-[var(--color-text-tertiary)] uppercase mb-1">Recommended Actions</p>
              {briefing.recommendedActions.map((a, i) => (
                <p key={i} className="text-[11px] text-[var(--color-text-secondary)] py-0.5">→ {a}</p>
              ))}
            </div>
            {/* Quick Intel */}
            <div className="flex gap-2">
              <span className="text-[10px] px-2 py-1 rounded-md bg-blue-50 text-blue-700">📞 {channel.primaryChannel}</span>
              <span className="text-[10px] px-2 py-1 rounded-md bg-purple-50 text-purple-700">🕐 {callTime.bestTimeSlot}</span>
              <span className="text-[10px] px-2 py-1 rounded-md bg-red-50 text-red-700">⚠ WO Risk: {writeOffRisk.probability}%</span>
            </div>
          </div>
        )}

        {/* NEGOTIATION COACH TAB */}
        {activeTab === 'coach' && coach && (
          <div className="space-y-3 text-xs">
            <div className="p-2.5 rounded-lg" style={{ background: '#1B2A4A' }}>
              <p className="text-[10px] font-bold text-orange-300 uppercase mb-1">Opening Script ({coach.debtorType})</p>
              <p className="text-[11px] text-blue-100/80 leading-relaxed italic">{coach.openingScript}</p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="p-2 rounded-lg bg-emerald-50">
                <p className="text-[10px] font-bold text-emerald-700 mb-1">✓ DO</p>
                {coach.doList.map((d, i) => <p key={i} className="text-[10px] text-emerald-600">• {d}</p>)}
              </div>
              <div className="p-2 rounded-lg bg-red-50">
                <p className="text-[10px] font-bold text-red-700 mb-1">✗ DON'T</p>
                {coach.dontList.map((d, i) => <p key={i} className="text-[10px] text-red-600">• {d}</p>)}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-[var(--color-bg-tertiary)]">
              <p className="text-[10px] font-bold text-[var(--color-text-tertiary)] uppercase mb-1">Settlement Guide</p>
              <div className="space-y-1">
                <p className="text-[11px]"><span className="text-emerald-600 font-bold">Open:</span> {coach.settlementGuide.opening}</p>
                <p className="text-[11px]"><span className="text-amber-600 font-bold">Mid:</span> {coach.settlementGuide.midpoint}</p>
                <p className="text-[11px]"><span className="text-red-600 font-bold">Floor:</span> {coach.settlementGuide.floor}</p>
              </div>
            </div>
            <div>
              <p className="text-[10px] font-bold text-[var(--color-text-tertiary)] uppercase mb-1">Closing Techniques</p>
              {coach.closingTechniques.map((t, i) => <p key={i} className="text-[10px] text-[var(--color-text-secondary)] py-0.5 italic">{t}</p>)}
            </div>
          </div>
        )}

        {activeTab === 'recovery' && recoveryScore && (
          <RecoveryTab score={recoveryScore} />
        )}
        {activeTab === 'recovery' && !recoveryScore && (
          <p className="text-sm text-text-secondary">The recovery score could not be loaded.</p>
        )}
        {activeTab === 'fraud' && fraudAssessment && (
          <FraudTab assessment={fraudAssessment} />
        )}
        {activeTab === 'allocation' && allocationSuggestions.length > 0 && (
          <AllocationTab suggestions={allocationSuggestions} />
        )}
        {activeTab === 'fraud' && !fraudAssessment && (
          <p className="text-xs text-text-tertiary text-center py-4">
            Risk analysis could not be loaded.
          </p>
        )}
        {activeTab === 'allocation' && allocationSuggestions.length === 0 && (
          <p className="text-xs text-text-tertiary text-center py-4">
            Assignment suggestions could not be loaded.
          </p>
        )}
      </div>
    </div>
  );
};

const RecoveryTab: React.FC<{ score: RecoveryScore }> = ({ score }) => (
  <div className="space-y-4">
    <div className="flex items-center justify-between">
      <RecoveryScoreBadge score={score.score} size="lg" />
      <div className="text-right">
        <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
          score.confidence === 'High' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400' :
          score.confidence === 'Medium' ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400' :
          'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
        }`}>
          {score.confidence} confidence
        </span>
        {score.predictedRecoveryDays && (
          <p className="text-xs text-text-tertiary mt-1">
            Est. {score.predictedRecoveryDays < 60 ? `${score.predictedRecoveryDays} days` : `${Math.round(score.predictedRecoveryDays / 30)} months`}
          </p>
        )}
      </div>
    </div>

    <p className="text-xs text-text-secondary bg-[var(--color-bg-tertiary)] p-2.5 rounded-md">
      {score.recommendation}
    </p>

    <div className="space-y-2">
      <h4 className="text-xs font-semibold text-text-secondary uppercase">Score Breakdown</h4>
      {score.factors.map((f, i) => (
        <div key={i} className="flex items-center gap-2 text-xs">
          <span className={`w-2 h-2 rounded-full flex-shrink-0 ${
            f.impact === 'positive' ? 'bg-emerald-500' :
            f.impact === 'negative' ? 'bg-red-500' : 'bg-gray-400'
          }`} />
          <span className="text-text-secondary flex-1">{f.name}</span>
          <div className="w-20 h-1.5 rounded-full bg-[var(--color-border)] overflow-hidden">
            <div
              className={`h-full rounded-full ${
                f.rawScore >= 60 ? 'bg-emerald-500' :
                f.rawScore >= 30 ? 'bg-amber-500' : 'bg-red-500'
              }`}
              style={{ width: `${f.rawScore}%` }}
            />
          </div>
          <span className="text-text-tertiary w-6 text-right">{f.rawScore}</span>
        </div>
      ))}
    </div>
  </div>
);

const FraudTab: React.FC<{ assessment: FraudAssessment }> = ({ assessment }) => (
  <div className="space-y-3">
    <div className="flex items-center justify-between">
      <span className={`text-sm font-bold ${
        assessment.overallRisk === 'Critical' ? 'text-red-600' :
        assessment.overallRisk === 'High' ? 'text-orange-600' :
        assessment.overallRisk === 'Medium' ? 'text-amber-600' : 'text-emerald-600'
      }`}>
        {assessment.overallRisk} Risk
      </span>
      {assessment.requiresManualReview && (
        <span className="text-xs px-2 py-0.5 rounded-full bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400 font-medium">
          Manual Review Required
        </span>
      )}
    </div>

    {assessment.flags.length === 0 ? (
      <p className="text-xs text-emerald-600 bg-emerald-50 dark:bg-emerald-900/20 p-3 rounded-md">
        No fraud indicators detected
      </p>
    ) : (
      <div className="space-y-2">
        {assessment.flags.map((flag, i) => (
          <div key={i} className={`text-xs p-2.5 rounded-md border-l-3 ${
            flag.severity === 'Critical' ? 'bg-red-50 dark:bg-red-900/10 border-red-500 text-red-700 dark:text-red-400' :
            flag.severity === 'Warning' ? 'bg-amber-50 dark:bg-amber-900/10 border-amber-500 text-amber-700 dark:text-amber-400' :
            'bg-blue-50 dark:bg-blue-900/10 border-blue-500 text-blue-700 dark:text-blue-400'
          }`}>
            <span className="font-semibold">{flag.severity}:</span> {flag.message}
          </div>
        ))}
      </div>
    )}
  </div>
);

const AllocationTab: React.FC<{ suggestions: AllocationSuggestion[] }> = ({ suggestions }) => (
  <div className="space-y-2">
    <p className="text-xs text-text-tertiary mb-2">AI-recommended officers for this case:</p>
    {suggestions.slice(0, 5).map((s, i) => (
      <div key={s.officerId} className={`flex items-center justify-between text-xs p-2 rounded-md ${
        i === 0 ? 'bg-primary/5 border border-primary/20' : 'bg-[var(--color-bg-tertiary)]'
      }`}>
        <div className="flex items-center gap-2">
          {i === 0 && <span className="text-primary font-bold text-[10px]">BEST</span>}
          <span className="font-medium text-text-primary">{s.officerName}</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-text-tertiary">{s.currentLoad} cases</span>
          <span className={`font-semibold ${s.score >= 70 ? 'text-emerald-600' : s.score >= 50 ? 'text-amber-600' : 'text-red-600'}`}>
            {s.score}%
          </span>
        </div>
      </div>
    ))}
    {suggestions.length > 0 && suggestions[0].reasons.length > 0 && (
      <div className="mt-2 text-[10px] text-text-tertiary">
        {suggestions[0].reasons.map((r, i) => (
          <span key={i} className="inline-block mr-2">- {r}</span>
        ))}
      </div>
    )}
  </div>
);

export default AiInsightsPanel;
