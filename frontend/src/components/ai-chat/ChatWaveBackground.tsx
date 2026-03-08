/**
 * Light purple/blue gradient with subtle SVG wave overlay for AI Counsellor chat.
 * Matches landing aesthetic and spec: from-blue-50 via-purple-50 to-blue-100.
 */
export function ChatWaveBackground() {
  return (
    <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-gradient-to-br from-blue-50 via-purple-50 to-blue-100" aria-hidden>
      {/* Subtle wavy line overlay */}
      <svg
        className="absolute bottom-0 left-0 w-full opacity-20"
        viewBox="0 0 1200 120"
        preserveAspectRatio="none"
        style={{ height: '180px' }}
      >
        <path
          fill="none"
          stroke="#4F46E5"
          strokeWidth="1.5"
          strokeDasharray="8 4"
          d="M0 60 Q300 20 600 60 T1200 60"
          style={{ animation: 'wave-drift 12s ease-in-out infinite' }}
        />
        <path
          fill="none"
          stroke="#8B5CF6"
          strokeWidth="1"
          strokeDasharray="6 6"
          d="M0 80 Q300 40 600 80 T1200 80"
          style={{ animation: 'wave-drift 15s ease-in-out infinite 0.5s' }}
        />
      </svg>
      <style>{`
        @keyframes wave-drift {
          0%, 100% { transform: translateX(0); }
          50% { transform: translateX(-20px); }
        }
      `}</style>
    </div>
  );
}
