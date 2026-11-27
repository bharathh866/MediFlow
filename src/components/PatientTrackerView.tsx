import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Loader2,
  Mic,
  Send,
  Square,
  Volume2,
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

export const PatientTrackerView: React.FC<PatientTrackerViewProps> = ({ claim, onError }) => {
  const [language, setLanguage] = useState('English');
  const [textQuery, setTextQuery] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [replies, setReplies] = useState<ChatReply[]>([]);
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
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find(
        (m) => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(m)
      );
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      const mimeType = (recorder.mimeType || preferredMime || 'audio/webm').split(';')[0].trim();
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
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
    } catch {
      onError('Microphone access is unavailable. You can type or select a quick question below.');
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
          <h3 className="text-base font-semibold text-slate-900">
            Financial Clarity: Covered vs. What You Owe
          </h3>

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
              <h4 className="text-xs font-semibold text-slate-500 mb-1">What You Owe & Why</h4>
              <p className="text-slate-700 leading-relaxed">
                {claim.patientPlainSummary.whatYouOwe}
              </p>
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
    </div>
  );
};
