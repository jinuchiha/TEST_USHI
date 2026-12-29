import React, { useState, useRef, useEffect } from 'react';
import { User } from '../../types';
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

// Scripted training drill. Personas, replies, mood changes and points are all written by hand below;
// a reply is chosen by matching keywords in what the officer types. No AI and no real debtor data.

// ── Debtor personas (fictional) ──────────────────────────────────────────────
type PersonaType = 'angry' | 'hardship' | 'evasive' | 'disputer' | 'engaged' | 'student';

interface Persona {
  type: PersonaType;
  name: string;
  bg: string;
  description: string;
  difficulty: 1 | 2 | 3 | 4 | 5;
  initialMood: number; // -100 to +100
  responses: ResponsePattern[];
}

interface ResponsePattern {
  triggers: string[];           // keywords in officer's message
  responses: string[];          // possible debtor responses
  moodDelta: number;            // how mood changes
  scoreImpact: number;          // points officer earns/loses
  hint?: string;                // optional coaching tip
}

const PERSONAS: Persona[] = [
  {
    type: 'angry', name: 'Khalid Mahmood (Angry)',
    bg: 'Lost job last month, owes AED 65,000. Hates collection calls.',
    description: 'Angry, defensive, ready to hang up.',
    difficulty: 4, initialMood: -50,
    responses: [
      {
        triggers: ['assalam', 'hello', 'hi', 'introduction', 'main'],
        responses: ['Aap kaun? Number kahan se mila? Mujhe call mat kiya karein!', 'Yaar yeh number kahan se liya tum logon ne? Block kar raha hoon.'],
        moodDelta: -5, scoreImpact: 0,
        hint: 'Stay calm. Don\'t apologize excessively. Identify yourself and the bank clearly.',
      },
      {
        triggers: ['settle', 'settlement', 'discount', 'offer'],
        responses: ['Settlement? Pehle full waiver karo, phir baat karenge.', 'Mujhe 80% discount chahiye, warna kuch nahi.'],
        moodDelta: 5, scoreImpact: 10,
        hint: 'Moving to settlement lowers the temperature. Any counter-offer needs bank approval.',
      },
      {
        triggers: ['legal', 'court', 'lawyer', '489', 'case'],
        responses: ['Karo legal! Mere paas kuch nahi hai!', 'Damaki de rahe ho? Recording kar raha hoon.'],
        moodDelta: -15, scoreImpact: -15,
        hint: 'Avoid legal threats early. This raises hostility. Focus on resolution.',
      },
      {
        triggers: ['bank', 'enbd', 'fab', 'adcb', 'snb', 'loan', 'card'],
        responses: ['Haan ek dafa loan liya tha, lekin ab bank merge ho gaya hai. Mere paisay khaye huye hain bank ne.', 'Bank ne galat charges lagaye hain. Pay nahi karunga.'],
        moodDelta: 0, scoreImpact: 5,
        hint: 'Acknowledge his concern. Offer to resolve disputes through proper channel.',
      },
      {
        triggers: ['sorry', 'apologize', 'understand', 'samjh', 'maaf'],
        responses: ['Acha bhai theek hai. Bolo kya kehna hai?', 'Hmm. 5 minute hain, jaldi bolo.'],
        moodDelta: 15, scoreImpact: 8,
        hint: 'Empathy works on angry debtors. Now stay focused and propose action.',
      },
    ],
  },
  {
    type: 'hardship', name: 'Sumera Ali (Genuine Hardship)',
    bg: 'Husband passed away 6 months ago. AED 28,000 credit card. 2 kids. No income.',
    description: 'Genuinely struggling, sympathetic.',
    difficulty: 2, initialMood: 0,
    responses: [
      {
        triggers: ['assalam', 'hello', 'main', 'bank', 'recovery'],
        responses: ['Ji, bolein. Lekin pehle bata doon — meri situation kharab hai.', 'Aap ko meri situation samajhna chahiye.'],
        moodDelta: 5, scoreImpact: 5,
      },
      {
        triggers: ['why', 'kyun', 'reason', 'kyo'],
        responses: ['Mere shohar 6 mahine pehle inteqal kar gaye. Mai ghar pe hoon, 2 bachay hain. Koi job nahi mil rahi.', 'Mai aapko jhooth nahi keh rahi. Aap khud check kar sakte ho.'],
        moodDelta: 10, scoreImpact: 8,
        hint: 'Listen genuinely. Document hardship for hardship review.',
      },
      {
        triggers: ['settle', 'pay', 'discount', 'kitna'],
        responses: ['Mai 5,000 AED de sakti hoon, woh bhi family help mangne ke baad.', 'Agar discount mil jaye to kuch arrange kar sakti hoon.'],
        moodDelta: 5, scoreImpact: 15,
        hint: 'Record the offer. Any settlement terms need bank approval.',
      },
      {
        triggers: ['document', 'death', 'certificate', 'proof'],
        responses: ['Death certificate hai mere paas. Bank ko nahi diya kabhi.', 'Aap ko kya documents chahiye?'],
        moodDelta: 8, scoreImpact: 12,
        hint: 'Crucial — collect death certificate, this changes case classification entirely.',
      },
      {
        triggers: ['family', 'walid', 'bhai', 'support'],
        responses: ['Mere walid retired hain, 50,000 PKR pension hai. Bhai unemployed hai.', 'Ghar walay help kar rahe hain magar ye amount bohat zyada hai.'],
        moodDelta: 5, scoreImpact: 5,
      },
    ],
  },
  {
    type: 'evasive', name: 'Tariq Hussain (Evasive)',
    bg: 'AED 45,000 personal loan. Has money but plays dumb. Always "out of station".',
    description: 'Slippery, makes excuses, never commits.',
    difficulty: 5, initialMood: 10,
    responses: [
      {
        triggers: ['assalam', 'hello', 'bank'],
        responses: ['Acha haan haan. Mai abhi out of station hoon, baad mein call karna.', 'Yaar abhi busy hoon, weekend mein milte hain.'],
        moodDelta: 0, scoreImpact: 0,
        hint: 'He delays. Don\'t accept vague timing. Pin a specific time TODAY.',
      },
      {
        triggers: ['when', 'kab', 'specific', 'today', 'aaj', 'time'],
        responses: ['Hmm... agle hafte? Mai dekhta hoon.', 'Pakka time abhi nahi de sakta yaar.'],
        moodDelta: -3, scoreImpact: 5,
        hint: 'Push harder. Offer 2 specific time slots ("4 PM ya 6 PM?"). Make him pick.',
      },
      {
        triggers: ['settlement', 'discount', '50', '60', '70', 'kitna'],
        responses: ['Settlement to mujhe karna hi nahi. Bank ko bolo extra time de.', 'Discount itna kam hai? Mai 70% off pe sochon ga.'],
        moodDelta: 0, scoreImpact: 5,
        hint: 'He plays for time. Set a 7-day deadline. After that, escalate.',
      },
      {
        triggers: ['final', 'last', 'deadline', 'legal', 'escalate'],
        responses: ['Yaar dramatic mat ho. Hum log dost hain.', 'Theek hai theek hai, kal payment kar deta hoon.'],
        moodDelta: 5, scoreImpact: 12,
        hint: 'Firmness works. But "kal" is still vague — get bank reference at moment of call.',
      },
      {
        triggers: ['employer', 'office', 'job', 'work', 'company'],
        responses: ['Job change ho gayi hai, naya company ka address nahi de sakta.', 'Mere office ko mat call karna please.'],
        moodDelta: -10, scoreImpact: 8,
        hint: 'He reacts strongly when the employer is mentioned. Follow the conduct rules on third-party contact.',
      },
    ],
  },
  {
    type: 'disputer', name: 'Imran Sheikh (Disputer)',
    bg: 'AED 18,000 credit card. Claims charges are fraudulent. Says he never used it.',
    description: 'Disputes everything, demands paperwork.',
    difficulty: 3, initialMood: -10,
    responses: [
      {
        triggers: ['assalam', 'hello', 'bank'],
        responses: ['Han bolo, lekin pehle bata doon — yeh charges meray nahi hain.', 'Mujhe pehle proof do kya kya charges hain.'],
        moodDelta: 0, scoreImpact: 5,
      },
      {
        triggers: ['statement', 'proof', 'dispute', 'document'],
        responses: ['Bilkul, mai dispute file karna chahta hoon. Form bhejo.', 'Statement bhejo email pe, mai check karunga.'],
        moodDelta: 8, scoreImpact: 12,
        hint: 'Engage the dispute process formally. Bank handles disputes — log this.',
      },
      {
        triggers: ['fraud', 'cyber', 'identity', 'theft'],
        responses: ['Haan exactly! Card chori ho gaya tha, FIR bhi ki thi.', 'Iska matlab cyber crime case banta hai.'],
        moodDelta: 10, scoreImpact: 10,
        hint: 'Cyber/fraud claim = case classification change. Document FIR if real.',
      },
      {
        triggers: ['settle', 'discount', 'pay', 'amount'],
        responses: ['Settle kyun karoon, mera kuch nahi hai!', 'Pehle dispute resolve karo, phir baat karenge.'],
        moodDelta: -5, scoreImpact: -5,
        hint: 'Don\'t push settlement before dispute resolves. He\'ll dig in.',
      },
      {
        triggers: ['investigation', 'audit', 'verify', 'check'],
        responses: ['Bilkul, investigation karo. Mai cooperation karunga.', 'Bank ko bolo audit kare.'],
        moodDelta: 5, scoreImpact: 15,
        hint: 'Excellent — cooperation tone. Forward to bank dispute team.',
      },
    ],
  },
  {
    type: 'engaged', name: 'Ahmed Raza (Engaged but cash-flow problem)',
    bg: 'Salaried IT pro, AED 35,000 personal loan. Lost overtime, salary cut by 30%.',
    description: 'Wants to pay, just needs flexibility.',
    difficulty: 1, initialMood: 30,
    responses: [
      {
        triggers: ['assalam', 'hello', 'bank', 'recovery'],
        responses: ['Haan bhai, mai khud aap se contact karna chahta tha. Salary kam ho gayi hai.', 'Aap ka phone aagaya, accha hua. Plan banate hain.'],
        moodDelta: 5, scoreImpact: 10,
      },
      {
        triggers: ['installment', 'plan', 'qist', 'monthly'],
        responses: ['Mai 5,000 monthly afford kar sakta hoon, 7 mahine mein.', 'Installment plan agar bana lein to perfect.'],
        moodDelta: 10, scoreImpact: 20,
        hint: 'Capture this — get bank reference for first installment immediately.',
      },
      {
        triggers: ['salary', 'income', 'job', 'employer'],
        responses: ['IT firm mein hoon, 7 saal se. Salary slip de sakta hoon.', '120,000 PKR le ke aata tha, ab 85,000 hai.'],
        moodDelta: 5, scoreImpact: 8,
      },
      {
        triggers: ['settle', 'discount', 'one-time', 'lumpsum'],
        responses: ['Lumpsum ke liye paisa nahi hai. Installments mein kar sakta hoon.', 'Agar 30% off ka offer ho to family se le ke ek shot mein de doon.'],
        moodDelta: 5, scoreImpact: 15,
        hint: 'He is open to a lump sum. Settlement terms need bank approval.',
      },
      {
        triggers: ['date', 'when', 'kab', 'kal', 'today'],
        responses: ['Aaj sham tak bank account number bhejo, mai online transfer kar deta hoon.', 'Kal subah branch jaaunga.'],
        moodDelta: 5, scoreImpact: 18,
        hint: 'Excellent — make sure transfer reference comes back to you same day.',
      },
    ],
  },
  {
    type: 'student', name: 'Omar Saeed (Student/Young)',
    bg: 'AED 12,000 credit card. Used as student in UAE, came back to PK without job.',
    description: 'Young, defensive, parents don\'t know about debt.',
    difficulty: 3, initialMood: -20,
    responses: [
      {
        triggers: ['assalam', 'hello', 'bank'],
        responses: ['Aap mere ghar pe call mat karein please. Mere walid ko nahi pata.', 'Bhai chup chup bolein, ghar mein hoon.'],
        moodDelta: 0, scoreImpact: 0,
        hint: 'He fears family disclosure. Use ethically — never threaten to tell family.',
      },
      {
        triggers: ['parents', 'walid', 'family', 'disclose'],
        responses: ['Plz family ko mat batayein! Mai khud hi solution nikaalta hoon.', 'Yeh personal hai mera, ghar walay involve mat karein.'],
        moodDelta: -10, scoreImpact: -20,
        hint: 'Never threaten to tell the family. It is a conduct violation.',
      },
      {
        triggers: ['job', 'work', 'career', 'income'],
        responses: ['Job dhoondh raha hoon, ek mahine mein lag jayegi shayad.', 'Freelance kar raha hoon, monthly 50k PKR aata hai.'],
        moodDelta: 5, scoreImpact: 8,
      },
      {
        triggers: ['settle', 'discount', 'help', 'small'],
        responses: ['Yaar mai 5000 AED arrange kar sakta hoon ek dafa, baqi waiver kar do?', 'Mai itna kama nahi sakta turant.'],
        moodDelta: 10, scoreImpact: 15,
        hint: 'Record the offer. Settlement terms need bank approval.',
      },
      {
        triggers: ['plan', 'installment', 'qist', 'monthly'],
        responses: ['Monthly 1500 AED de sakta hoon, 8 mahine mein settle ho jayega.', 'Plan banate hain to commit kar sakta hoon.'],
        moodDelta: 8, scoreImpact: 18,
      },
    ],
  },
];

// ── Component ────────────────────────────────────────────────────────────────
interface NegotiationSimProps {
  currentUser: User;
}

interface SimMessage {
  role: 'officer' | 'debtor' | 'system';
  text: string;
  hint?: string;
  scoreImpact?: number;
  timestamp: string;
}

const PANEL_CLASS = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const KEYWORD_EXAMPLES = ['assalam', 'salary', 'settlement', 'installment', 'employer', 'family', 'why', 'when', 'discount', 'plan'];

const moodLabel = (mood: number): string => (mood > 30 ? 'Engaged' : mood > -30 ? 'Neutral' : 'Hostile');
const signed = (n: number): string => `${n > 0 ? '+' : ''}${n}`;

const NegotiationSim: React.FC<NegotiationSimProps> = ({ currentUser }) => {
  const [persona, setPersona] = useState<Persona | null>(null);
  const [messages, setMessages] = useState<SimMessage[]>([]);
  const [input, setInput] = useState('');
  const [mood, setMood] = useState(0);
  const [score, setScore] = useState(0);
  const [turnCount, setTurnCount] = useState(0);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages.length]);

  const startSession = (p: Persona) => {
    setPersona(p);
    setMood(p.initialMood);
    setScore(0);
    setTurnCount(0);
    setMessages([
      { role: 'system', text: `Session started: ${p.name}\nDifficulty: ${p.difficulty} of 5\nBackground (fictional): ${p.bg}\n\n${currentUser.name}, type your opening line.`, timestamp: new Date().toISOString() },
    ]);
  };

  const send = () => {
    if (!input.trim() || !persona) return;
    const officerMsg: SimMessage = { role: 'officer', text: input, timestamp: new Date().toISOString() };

    // Find matching response pattern
    const lower = input.toLowerCase();
    const matches = persona.responses.filter(r => r.triggers.some(t => lower.includes(t)));
    const pattern = matches.length > 0 ? matches[Math.floor(Math.random() * matches.length)] : null;

    let debtorMsg: SimMessage;
    if (pattern) {
      const pick = pattern.responses[Math.floor(Math.random() * pattern.responses.length)];
      debtorMsg = {
        role: 'debtor',
        text: pick,
        hint: pattern.hint,
        scoreImpact: pattern.scoreImpact,
        timestamp: new Date().toISOString(),
      };
      setMood(prev => Math.max(-100, Math.min(100, prev + pattern.moodDelta)));
      setScore(prev => prev + pattern.scoreImpact);
    } else {
      // No keyword match — generic response based on mood
      const generic = mood > 30
        ? ['Hmm. Aage bolein.', 'Kya kehna hai aap ka?']
        : mood > -30
          ? ['Theek hai sun raha hoon...', 'Acha?']
          : ['Yaar yeh sab waste of time hai.', 'Mai kya kahun aap se?'];
      debtorMsg = {
        role: 'debtor',
        text: generic[Math.floor(Math.random() * generic.length)],
        hint: 'No scripted reply matched. Try keywords: settlement, installment, employer, dispute, family, salary, why.',
        timestamp: new Date().toISOString(),
      };
    }

    setMessages(prev => [...prev, officerMsg, debtorMsg]);
    setInput('');
    setTurnCount(t => t + 1);
  };

  const endSession = () => {
    if (!persona) return;
    setMessages(prev => [...prev, {
      role: 'system',
      text: `Session ended.\n\nTurns: ${turnCount}\nFinal mood: ${signed(mood)} (${moodLabel(mood).toLowerCase()})\nScript points: ${signed(score)}\n\nPoints come from the scripted replies you triggered. They are a drill score, not a performance rating.`,
      timestamp: new Date().toISOString(),
    }]);
  };

  return (
    <div className="space-y-5 animate-page-enter">
      <PageHeader
        title="Negotiation practice"
        meta="Scripted training drill with fictional debtors. Replies are picked by keyword from a fixed script. No AI and no real debtor data."
        actions={persona && (
          <>
            <HeaderButton onClick={endSession}>End session</HeaderButton>
            <HeaderButton primary onClick={() => { setPersona(null); setMessages([]); }}>Change persona</HeaderButton>
          </>
        )}
      />

      {!persona ? (
        <>
          <p className="max-w-3xl text-[13px] leading-relaxed text-text-secondary">
            Pick a persona. Each one has a hand-written set of replies triggered by keywords in what you type,
            with a mood change, a points value and sometimes a hint attached. Nothing here is saved.
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {PERSONAS.map(p => (
              <button
                key={p.type}
                type="button"
                onClick={() => startSession(p)}
                className={`${PANEL_CLASS} space-y-2 p-4 text-left hover:border-[var(--color-border-strong)] hover:bg-[var(--color-bg-tertiary)]`}
              >
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="text-[14px] font-semibold text-text-primary">{p.name}</h3>
                  <span className="shrink-0 font-mono text-[12px] text-text-tertiary">{p.difficulty}/5</span>
                </div>
                <p className="text-[13px] text-text-secondary">{p.description}</p>
                <p className="border-t border-[var(--color-border)] pt-2 text-[12px] text-text-tertiary">{p.bg}</p>
              </button>
            ))}
          </div>
        </>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
          <div className="space-y-3">
            <div className={`${PANEL_CLASS} p-3.5`}>
              <p className="text-[12px] text-text-tertiary">Persona (fictional)</p>
              <p className="mt-1 text-[14px] font-medium text-text-primary">{persona.name}</p>
              <p className="mt-0.5 text-[12px] text-text-tertiary">
                Difficulty <span className="font-mono">{persona.difficulty}/5</span>
              </p>
            </div>
            <div className={`${KPI_GRID_CLASS} grid-cols-3 lg:grid-cols-1`}>
              <KpiCell label="Mood" value={signed(mood)} sub={moodLabel(mood)} />
              <KpiCell label="Script points" value={signed(score)} />
              <KpiCell label="Turns" value={turnCount} />
            </div>
            <div className={`${PANEL_CLASS} p-3.5`}>
              <p className="mb-2 text-[12px] text-text-tertiary">Keywords the script responds to</p>
              <div className="flex flex-wrap gap-1">
                {KEYWORD_EXAMPLES.map(k => (
                  <span key={k} className="rounded-sm bg-[var(--color-bg-tertiary)] px-1.5 py-0.5 font-mono text-[11px] text-text-secondary">{k}</span>
                ))}
              </div>
            </div>
          </div>

          <div className={`${PANEL_CLASS} flex h-[calc(100vh-220px)] flex-col lg:col-span-3`}>
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {messages.map((m, i) => (
                <div key={i}>
                  {m.role === 'system' ? (
                    <div className="mx-auto max-w-[80%] whitespace-pre-line rounded-lg border border-[var(--color-border)] px-4 py-3 text-[12px] text-text-secondary">
                      {m.text}
                    </div>
                  ) : (
                    <div className={`flex ${m.role === 'officer' ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[80%] rounded-lg border px-3 py-2 ${
                          m.role === 'officer'
                            ? 'border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)]'
                            : 'border-transparent bg-[var(--color-bg-tertiary)]'
                        }`}
                      >
                        <p className="whitespace-pre-line text-[13px] text-text-primary">{m.text}</p>
                        {m.hint && (
                          <p className="mt-2 border-t border-[var(--color-border)] pt-2 text-[12px] text-text-secondary">
                            Hint: {m.hint}
                          </p>
                        )}
                        {m.scoreImpact !== undefined && m.scoreImpact !== 0 && (
                          <p className="mt-1 font-mono text-[11px] text-text-tertiary">{signed(m.scoreImpact)} points</p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ))}
              <div ref={endRef} />
            </div>
            <div className="flex gap-2 border-t border-[var(--color-border)] p-3">
              <input
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && send()}
                placeholder={`Your reply to ${persona.name}`}
                aria-label="Your reply"
                className="flex-1 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-input)] px-3 py-2 text-[13px] text-text-primary focus:border-[var(--color-accent)] focus:outline-none"
              />
              <HeaderButton primary onClick={send} disabled={!input.trim()}>Send</HeaderButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default NegotiationSim;
