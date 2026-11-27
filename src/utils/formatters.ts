import { ClaimStatus } from '../types';

export const SAMPLE_DOCUMENTS = [
  {
    id: 'sample-rx',
    title: 'Handwritten Cardiology Rx',
    docType: 'Handwritten Prescription' as const,
    path: '/src/assets/images/sample_handwritten_rx_1795789707421.jpg',
    caption: 'Dr. A.K. Sharma · Acute Coronary Syndrome · CCU & PTCA order',
  },
  {
    id: 'sample-bill',
    title: 'Scanned Itemized Hospital Bill',
    docType: 'Itemized Bill' as const,
    path: '/src/assets/images/sample_scanned_bill_1795789707417.jpg',
    caption: 'Metro Heart Hospital · ₹1,52,100 · Duplicate CBC & PPE included',
  },
  {
    id: 'sample-ds',
    title: 'Printed Discharge Summary',
    docType: 'Discharge Summary' as const,
    path: '/src/assets/images/sample_discharge_summary_1795789708163.jpg',
    caption: 'St. Jude Medical Center · Laparoscopic Cholecystectomy · 2 days',
  },
];

export function formatINR(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `₹${safe.toLocaleString('en-IN')}`;
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getStatusStyle(status: ClaimStatus): {
  textColor: string;
  label: string;
} {
  switch (status) {
    case 'Approved':
      return { textColor: 'text-[#16A34A]', label: 'Approved' };
    case 'Query Raised':
      return { textColor: 'text-[#D97706]', label: 'Query Raised' };
    case 'Rejected':
      return { textColor: 'text-[#DC2626]', label: 'Rejected' };
    case 'Human Review':
      return { textColor: 'text-[#0F766E]', label: 'Human Review' };
    case 'AI Triage':
      return { textColor: 'text-[#0284C7]', label: 'AI Triage' };
    default:
      return { textColor: 'text-[#475569]', label: 'Intake' };
  }
}
