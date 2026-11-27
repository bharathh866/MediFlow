import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Loader2,
  Mic,
  Printer,
  Send,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { ClaimRecord } from '../types';
import { authFetch } from '../utils/api';
import { formatINR } from '../utils/formatters';

interface PatientTrackerViewProps {
  claim: ClaimRecord;
  onError: (msg: string) => void;
}

const LANGUAGES = [
  'English',
  'Hindi',
  'Tamil',
  'Telugu',
  'Bengali',
  'Marathi',
  'Spanish',
];

const QUICK_PROMPTS = [
  'Who currently holds my claim and why is it delayed?',
  'How much is covered and how much do I need to pay?',
  'Are any documents missing from the hospital?',
];

interface ChatReply {
  id: string;
  question: string;
  answerText: string;
  citedClauses: string[];
  language: string;
  audioBase64: string | null;
}

interface DeductionDetail {
  title: string;
  billed: number;
  admissible: number;
  difference: number;
  reason: string;
  category: string;
}

export const PatientTrackerView: React.FC<PatientTrackerViewProps> = ({ claim, onError }) => {
  const [language, setLanguage] = useState('English');
  const [textQuery, setTextQuery] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [replies, setReplies] = useState<ChatReply[]>([]);
  const [selectedDeduction, setSelectedDeduction] = useState<DeductionDetail | null>(null);
  const [showStatementModal, setShowStatementModal] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);

  const stages = [
    {
      step: '01',
      title: 'Hospital Intake',
      owner: 'Hospital Desk',
      done: true,
    },
    {
      step: '02',
      title: 'AI Completeness & Audit',
      owner: 'AI Copilot',
      done: claim.status !== 'Intake',
    },
    {
      step: '03',
      title: 'Reviewer Verification',
      owner: 'TPA Reviewer',
      done: claim.status === 'Approved' || claim.status === 'Rejected',
    },
    {
      step: '04',
      title: 'Discharge Settlement',
      owner: 'Settlement Desk',
      done: claim.status === 'Approved',
    },
  ];

  function playBase64Wav(base64: string) {
    try {
      if (audioPlayerRef.current) {
        audioPlayerRef.current.pause();
      }
      const audio = new Audio(`data:audio/wav;base64,${base64}`);
      audioPlayerRef.current = audio;
      void audio.play();
    } catch {
      // Browser autoplay restriction handled cleanly by Replay button
    }
  }

  function downloadStatementAsHtml() {
    const htmlContent = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>MediFlow Statement - ${claim.claimNumber}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; padding: 40px; color: #0f172a; max-width: 750px; margin: 0 auto; background: #f8fafc; }
    .card { background: #ffffff; padding: 30px; border-radius: 12px; border: 1px solid #e2e8f0; box-shadow: 0 4px 12px rgba(0,0,0,0.05); }
    h1 { font-size: 20px; color: #0f766e; margin-top: 0; }
    .meta { font-size: 13px; color: #475569; margin-bottom: 20px; display: flex; justify-content: space-between; border-bottom: 1px solid #e2e8f0; padding-bottom: 15px; }
    table { width: 100%; border-collapse: collapse; margin-top: 20px; font-size: 13px; }
    th, td { border: 1px solid #e2e8f0; padding: 10px 14px; text-align: left; }
    th { background: #f1f5f9; color: #334155; }
    .text-right { text-align: right; }
    .summary { background: #f0fdf4; border: 1px solid #bbf7d0; color: #166534; padding: 15px; border-radius: 8px; margin-top: 25px; font-size: 13px; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <h1>MediFlow · Patient Out-of-Pocket Payment Estimate Statement</h1>
    <div class="meta">
      <div>
        <strong>Claim #:</strong> ${claim.claimNumber}<br>
        <strong>Patient Name:</strong> ${claim.patientName}<br>
        <strong>Policy Number:</strong> ${claim.policyNumber}
      </div>
      <div style="text-align: right;">
        <strong>Hospital:</strong> ${claim.hospitalName}<br>
        <strong>Insurer:</strong> ${claim.insurerName}<br>
        <strong>Status:</strong> ${claim.status}
      </div>
    </div>
    
    <table>
      <thead>
        <tr>
          <th>Expense Category</th>
          <th class="text-right">Billed</th>
          <th class="text-right">Covered</th>
          <th class="text-right">Your Share</th>
        </tr>
      </thead>
      <tbody>
        ${claim.billItems.map(bi => `
          <tr>
            <td><strong>${bi.description}</strong><br><span style="font-size:11px; color:#64748b;">${bi.category} · ${bi.anomalyType}</span></td>
            <td class="text-right">₹${bi.billedAmount.toLocaleString('en-IN')}</td>
            <td class="text-right" style="color: #16a34a;">₹${bi.admissibleAmount.toLocaleString('en-IN')}</td>
            <td class="text-right" style="color: #d97706; font-weight: bold;">₹${(bi.billedAmount - bi.admissibleAmount).toLocaleString('en-IN')}</td>
          </tr>
        `).join('')}
      </tbody>
      <tfoot>
        <tr style="font-weight: bold; background: #f8fafc;">
          <td>Total Payable Estimate</td>
          <td class="text-right">₹${claim.claimedAmount.toLocaleString('en-IN')}</td>
          <td class="text-right" style="color: #16a34a;">₹${claim.admissibleAmount.toLocaleString('en-IN')}</td>
          <td class="text-right" style="color: #b45309; font-size: 14px;">₹${claim.estimatedPatientOwed.toLocaleString('en-IN')}</td>
        </tr>
      </tfoot>
    </table>

    <div class="summary">
      <strong>Discharge Sign-off Note:</strong><br>
      Present this statement at the hospital discharge billing counter. Insurer approved cashless amount (₹${claim.admissibleAmount.toLocaleString('en-IN')}) is remitted directly by ${claim.insurerName}. Patient estimated out-of-pocket payable is ₹${claim.estimatedPatientOwed.toLocaleString('en-IN')}.
    </div>
  </div>
</body>
</html>`;

    const blob = new Blob([htmlContent], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `MediFlow_Statement_${claim.claimNumber}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  async function sendVoiceOrTextQuery(payload: {
    textQuery?: string;
    audioBase64?: string;
    mimeType?: string;
  }) {
    setIsSending(true);
    try {
      const res = await authFetch(`/api/claims/${encodeURIComponent(claim.id)}/voice-query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          language,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Voice copilot request failed.');
      }

      const reply: ChatReply = {
        id: String(Date.now()),
        question: data.transcript,
        answerText: data.answerText,
        citedClauses: data.citedClauses || [],
        language: data.language || language,
        audioBase64: data.audioBase64 || null,
      };
      setReplies((prev) => [reply, ...prev]);
      setTextQuery('');

      if (reply.audioBase64) {
        playBase64Wav(reply.audioBase64);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to reach Voice Copilot.');
    } finally {
      setIsSending(false);
    }
  }

  async function toggleRecording() {
    if (isRecording && mediaRecorderRef.current) {
      try {
        if (mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch (e) {
        console.warn('Error stopping MediaRecorder:', e);
      }
      setIsRecording(false);
      return;
    }

    if (!navigator?.mediaDevices?.getUserMedia) {
      onError(
        'Microphone API is not accessible in this embedded preview frame. Please open the preview URL directly in a new tab (https://ais-dev-dlp4lrnhvpx47c4lbcvty3-782158522276.asia-east1.run.app) or use the text box below.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      let recorder: MediaRecorder;
      let mimeType = 'audio/webm';

      const candidateMimes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg',
        'audio/wav',
      ];
      const preferredMime = candidateMimes.find(
        (m) => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(m)
      );

      try {
        recorder = preferredMime
          ? new MediaRecorder(stream, { mimeType: preferredMime })
          : new MediaRecorder(stream);
        mimeType = (recorder.mimeType || preferredMime || 'audio/webm').split(';')[0].trim();
      } catch {
        // Fallback without mimeType option if constructor fails
        recorder = new MediaRecorder(stream);
        mimeType = (recorder.mimeType || 'audio/webm').split(';')[0].trim();
      }

      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mimeType });
        const reader = new FileReader();
        reader.onloadend = async () => {
          const result = String(reader.result || '');
          const base64 = result.split(',')[1];
          if (base64) {
            await sendVoiceOrTextQuery({ audioBase64: base64, mimeType });
          }
        };
        reader.readAsDataURL(blob);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch (err: unknown) {
      const error = err as Error;
      console.error('[Microphone Access Error]:', err);
      if (error?.name === 'NotAllowedError' || error?.name === 'PermissionDeniedError') {
        onError(
          'Microphone permission was blocked by the browser or preview frame. Please click the site settings/camera icon in your address bar to allow microphone, or open the preview URL in a new browser window.'
        );
      } else if (error?.name === 'NotFoundError' || error?.name === 'DevicesNotFoundError') {
        onError('No microphone hardware was detected on your system.');
      } else if (error?.name === 'NotReadableError' || error?.name === 'TrackStartError') {
        onError('Microphone is currently in use by another app (e.g. Zoom/Teams). Please free the mic and try again.');
      } else if (error?.name === 'SecurityError') {
        onError(
          'Microphone is restricted by iframe security. Open the preview URL directly in a new browser tab to use voice.'
        );
      } else {
        onError(
          `Microphone unavailable (${error?.name || 'Error'}: ${error?.message || 'Access failed'}). You can also type or select a question below.`
        );
      }
    }
  }

  return (
    <div className="space-y-6">
      {/* Patient Plain-Language Hero Summary & Journey Tracker */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 pb-6 border-b border-slate-100">
          <div className="max-w-3xl">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="font-mono">{claim.claimNumber}</span>
              <span aria-hidden="true">·</span>
              <span>{claim.patientName}</span>
              <span aria-hidden="true">·</span>
              <span>{claim.hospitalName}</span>
            </div>
            <h2 className="text-xl font-semibold text-slate-900 mt-1.5 text-balance">
              {claim.patientPlainSummary.headline}
            </h2>
            <p className="text-sm text-slate-600 mt-2 leading-relaxed">
              {claim.patientPlainSummary.coverageSummary}
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 shrink-0 lg:w-72">
            <div className="text-xs text-slate-500">Currently Held By</div>
            <div className="text-sm font-semibold text-[#0F766E] mt-0.5">
              {claim.currentOwner}
            </div>
            <div className="text-xs text-slate-600 mt-1 leading-relaxed">
              {claim.delayReason}
            </div>
          </div>
        </div>

        {/* 4-Step Claim Journey Stepper */}
        <div className="pt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {stages.map((st) => {
            const isCurrent = claim.currentOwner === st.owner;
            return (
              <div
                key={st.step}
                className={`p-4 rounded-lg border ${
                  isCurrent
                    ? 'bg-[#0F766E]/5 border-[#0F766E]'
                    : st.done
                      ? 'bg-white border-slate-200'
                      : 'bg-slate-50/60 border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-mono text-slate-500">{st.step}</span>
                  {st.done ? (
                    <span className="inline-flex items-center gap-1 text-[#16A34A] font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Completed
                    </span>
                  ) : isCurrent ? (
                    <span className="inline-flex items-center gap-1 text-[#0F766E] font-semibold">
                      <Clock className="w-3.5 h-3.5" />
                      In Progress
                    </span>
                  ) : (
                    <span className="text-slate-400">Upcoming</span>
                  )}
                </div>
                <div className="text-sm font-semibold text-slate-900">{st.title}</div>
                <div className="text-xs text-slate-500 mt-0.5">Owner: {st.owner}</div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Bottom Split: Financial Clarity Breakdown vs. Multilingual Voice Copilot */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 6 Cols: Plain-Language Coverage & Out-of-Pocket */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <h3 className="text-base font-semibold text-slate-900">
              Financial Clarity: Covered vs. What You Owe
            </h3>
            <button
              type="button"
              onClick={() => setShowStatementModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F766E] bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              Download Statement
            </button>
          </div>

          <div className="grid grid-cols-3 gap-4 pb-5 border-b border-slate-100">
            <div>
              <div className="text-xs text-slate-500">Total Bill</div>
              <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                {formatINR(claim.claimedAmount)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Insurer Covers</div>
              <div className="text-lg font-semibold font-mono tabular-nums text-[#16A34A] mt-0.5">
                {formatINR(claim.admissibleAmount)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Your Est. Share</div>
              <div className="text-lg font-semibold font-mono tabular-nums text-[#D97706] mt-0.5">
                {formatINR(claim.estimatedPatientOwed)}
              </div>
            </div>
          </div>

          <div className="space-y-4 text-sm">
            <div>
              <h4 className="text-xs font-semibold text-slate-500 mb-1.5">What Is Covered</h4>
              <ul className="space-y-1.5 text-slate-700 list-disc pl-4">
                {claim.patientPlainSummary.whatIsCovered.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-slate-500 mb-1">
                What You Owe &amp; Why <span className="text-[11px] font-normal text-teal-700">(Click items for breakdown)</span>
              </h4>
              <p className="text-slate-700 leading-relaxed mb-3">
                {claim.patientPlainSummary.whatYouOwe}
              </p>

              {/* Clickable Deduction Breakdown List */}
              <div className="space-y-2">
                {claim.billItems
                  .filter((bi) => bi.billedAmount > bi.admissibleAmount)
                  .map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() =>
                        setSelectedDeduction({
                          title: item.description,
                          billed: item.billedAmount,
                          admissible: item.admissibleAmount,
                          difference: item.billedAmount - item.admissibleAmount,
                          reason: item.anomalyReason,
                          category: item.category,
                        })
                      }
                      className="w-full text-left p-3 rounded-lg border border-amber-200 bg-amber-50/60 hover:bg-amber-100/70 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div>
                        <div className="text-xs font-semibold text-amber-900">{item.description}</div>
                        <div className="text-[11px] text-amber-700 mt-0.5 leading-relaxed">
                          {item.anomalyReason}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-xs font-mono font-semibold text-amber-800">
                          -{formatINR(item.billedAmount - item.admissibleAmount)}
                        </span>
                        <div className="text-[10px] font-medium text-teal-700 mt-0.5 underline">
                          View Breakdown
                        </div>
                      </div>
                    </button>
                  ))}
              </div>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-slate-500 mb-1">
                Missing Documents or Pending Steps
              </h4>
              {claim.patientPlainSummary.missingOrPending.length === 0 ? (
                <p className="text-slate-600">No missing documents — packet is complete.</p>
              ) : (
                <ul className="space-y-1 text-[#D97706] font-medium list-disc pl-4">
                  {claim.patientPlainSummary.missingOrPending.map((m, idx) => (
                    <li key={idx}>{m}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5">
              <div className="text-xs font-semibold text-slate-700 mb-0.5">Recommended Next Step</div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {claim.patientPlainSummary.nextStep}
              </p>
            </div>
          </div>
        </section>

        {/* Right 6 Cols: Multilingual Voice & Text Status Copilot */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Multilingual Voice & Status Copilot
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Ask by voice or text in your preferred language for spoken updates
              </p>
            </div>

            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              aria-label="Response Language"
              className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30"
            >
              {LANGUAGES.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>
          </div>

          {/* Quick Question Buttons */}
          <div className="flex flex-wrap gap-2 mb-4">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={isSending}
                onClick={() => void sendVoiceOrTextQuery({ textQuery: q })}
                className="text-left px-3 py-1.5 text-xs bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg text-slate-700 transition-colors cursor-pointer"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Voice + Text Input Bar */}
          <div className="flex items-center gap-2 mb-5">
            <button
              type="button"
              onClick={toggleRecording}
              disabled={isSending}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isRecording
                  ? 'bg-[#DC2626] text-white border-[#DC2626]'
                  : 'bg-[#0F766E] text-white border-[#0F766E] hover:bg-[#0D655E]'
              }`}
            >
              {isRecording ? (
                <>
                  <Square className="w-3.5 h-3.5" />
                  <span>Stop</span>
                </>
              ) : (
                <>
                  <Mic className="w-3.5 h-3.5" />
                  <span>Speak</span>
                </>
              )}
            </button>

            <input
              type="text"
              value={textQuery}
              onChange={(e) => setTextQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && textQuery.trim() && !isSending) {
                  void sendVoiceOrTextQuery({ textQuery: textQuery.trim() });
                }
              }}
              placeholder={`Ask about this claim in ${language}...`}
              className="flex-1 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30"
            />

            <button
              type="button"
              disabled={!textQuery.trim() || isSending}
              onClick={() => void sendVoiceOrTextQuery({ textQuery: textQuery.trim() })}
              className="inline-flex items-center justify-center p-2.5 bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer shrink-0"
              aria-label="Send question"
            >
              {isSending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
            </button>
          </div>

          {/* Responses Feed */}
          <div className="space-y-3 max-h-80 overflow-y-auto">
            {replies.length === 0 ? (
              <div className="text-center py-8 border border-dashed border-slate-200 rounded-lg text-xs text-slate-500">
                Press <strong className="text-slate-700">Speak</strong> or pick a question above to hear a spoken claim update in {language}.
              </div>
            ) : (
              replies.map((r) => (
                <div key={r.id} className="border border-slate-200 rounded-lg p-3.5 bg-slate-50/50">
                  <div className="text-xs text-slate-500 mb-1">
                    You asked ({r.language}): &ldquo;{r.question}&rdquo;
                  </div>
                  <p className="text-sm text-slate-900 leading-relaxed">{r.answerText}</p>
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono text-[#0F766E]">
                      {r.citedClauses.length > 0
                        ? `Cited: ${r.citedClauses.join(', ')}`
                        : 'Grounded in live claim record'}
                    </span>
                    {r.audioBase64 && (
                      <button
                        type="button"
                        onClick={() => playBase64Wav(r.audioBase64!)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] hover:underline cursor-pointer"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        Play Spoken Reply
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Click-to-Explain Deduction Modal */}
      {selectedDeduction && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <span className="text-[11px] font-mono uppercase tracking-wider text-teal-700 font-semibold">
                  {selectedDeduction.category} Deduction Breakdown
                </span>
                <h3 className="text-base font-semibold text-slate-900 mt-0.5">
                  {selectedDeduction.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDeduction(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-center">
              <div>
                <div className="text-[11px] text-slate-500">Billed Amount</div>
                <div className="text-sm font-semibold font-mono text-slate-900 mt-0.5">
                  {formatINR(selectedDeduction.billed)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Insurer Covered</div>
                <div className="text-sm font-semibold font-mono text-emerald-700 mt-0.5">
                  {formatINR(selectedDeduction.admissible)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Your Share</div>
                <div className="text-sm font-semibold font-mono text-amber-700 mt-0.5">
                  {formatINR(selectedDeduction.difference)}
                </div>
              </div>
            </div>

            <div className="space-y-2.5 text-xs text-slate-700 leading-relaxed">
              <div>
                <h4 className="font-semibold text-slate-900 mb-1">Audit Rationale &amp; Policy Reason</h4>
                <p className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-900">
                  {selectedDeduction.reason}
                </p>
              </div>
              <div>
                <h4 className="font-semibold text-slate-900 mb-1">Proration Formula &amp; Calculation</h4>
                <p className="text-slate-600">
                  Calculated by comparing the hospital billed line item against active policy schedule limits or IRDAI non-medical annexures. The uncovered portion ({formatINR(selectedDeduction.difference)}) is patient-borne at discharge.
                </p>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedDeduction(null)}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                Got It
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Downloadable Discharge Cost Statement Modal */}
      {showStatementModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full p-6 sm:p-8 shadow-2xl space-y-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <div>
                <div className="text-xs font-mono font-semibold text-teal-700 uppercase tracking-wider">
                  MediFlow Cashless &amp; Discharge Statement
                </div>
                <h3 className="text-lg font-bold text-slate-900 mt-0.5">
                  Patient Out-of-Pocket Payment Estimate Statement
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowStatementModal(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Statement Header info */}
            <div className="grid grid-cols-2 gap-4 text-xs bg-slate-50 p-4 rounded-xl border border-slate-200">
              <div>
                <span className="text-slate-500">Claim Number:</span> <strong className="font-mono">{claim.claimNumber}</strong><br />
                <span className="text-slate-500">Patient Name:</span> <strong>{claim.patientName}</strong><br />
                <span className="text-slate-500">Policy Number:</span> <strong className="font-mono">{claim.policyNumber}</strong>
              </div>
              <div className="text-right sm:text-left">
                <span className="text-slate-500">Hospital:</span> <strong>{claim.hospitalName}</strong><br />
                <span className="text-slate-500">Insurer:</span> <strong>{claim.insurerName}</strong><br />
                <span className="text-slate-500">Status:</span> <strong className="text-teal-700">{claim.status}</strong>
              </div>
            </div>

            {/* Financial Summary Table */}
            <div className="space-y-3">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Financial Summary Breakdown
              </h4>
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="py-2.5 px-3 font-medium">Expense Category</th>
                      <th className="py-2.5 px-3 font-medium text-right">Billed</th>
                      <th className="py-2.5 px-3 font-medium text-right">Covered</th>
                      <th className="py-2.5 px-3 font-medium text-right">Your Share</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {claim.billItems.map((bi) => (
                      <tr key={bi.id}>
                        <td className="py-2.5 px-3 font-sans text-slate-900">
                          <div className="font-medium">{bi.description}</div>
                          <div className="text-[10px] text-slate-500">{bi.category}</div>
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-700">{formatINR(bi.billedAmount)}</td>
                        <td className="py-2.5 px-3 text-right text-emerald-700">{formatINR(bi.admissibleAmount)}</td>
                        <td className="py-2.5 px-3 text-right text-amber-700 font-semibold">{formatINR(bi.billedAmount - bi.admissibleAmount)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100 font-semibold text-slate-900 border-t border-slate-200">
                      <td className="py-3 px-3">Total Payable Estimate</td>
                      <td className="py-3 px-3 text-right font-mono">{formatINR(claim.claimedAmount)}</td>
                      <td className="py-3 px-3 text-right font-mono text-emerald-700">{formatINR(claim.admissibleAmount)}</td>
                      <td className="py-3 px-3 text-right font-mono text-amber-800 text-sm">{formatINR(claim.estimatedPatientOwed)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            <div className="text-xs text-slate-600 bg-teal-50 border border-teal-200 rounded-xl p-3.5 space-y-1">
              <div className="font-semibold text-teal-900">Discharge Sign-off Note</div>
              <p>
                Present this statement at the hospital discharge billing counter. Insurer approved cashless amount ({formatINR(claim.admissibleAmount)}) is remitted directly by {claim.insurerName}. Patient estimated out-of-pocket payable is {formatINR(claim.estimatedPatientOwed)}.
              </p>
            </div>

            <div className="pt-2 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={downloadStatementAsHtml}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#0D655E] transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download Statement File (.html)
              </button>
              <button
                type="button"
                onClick={() => setShowStatementModal(false)}
                className="px-5 py-2 text-xs font-semibold text-white bg-[#0F766E] rounded-lg hover:bg-[#0D655E] transition-colors cursor-pointer"
              >
                Close Statement
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
