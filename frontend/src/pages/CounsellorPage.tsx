import { useEffect, useState, useRef, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { getAuthHeaders, getToken } from '../utils/auth';
import { useRecalc } from '../context/RecalcContext';
import { Layout } from '../components/layout/Layout';
import { ChatWaveBackground } from '../components/ai-chat/ChatWaveBackground';
import { useVoice } from '../hooks/useVoice';
import { API_BASE } from '../config/api';
const CHATS_STORAGE_KEY = 'counsellor-chats';
const PERSONA_STORAGE_KEY = 'counsellor-persona';
const ACTIVE_CHAT_ID_KEY = 'counsellor-active-chat-id';
const COUNSELLOR_PENDING_KEY = 'counsellor-pending';

export type PersonaId = 'counsellor' | 'mock_interviewer';

const PERSONAS: Record<PersonaId, { label: string; welcomeContent: string; welcomeHeading: string; welcomeSub: string }> = {
    counsellor: {
        label: 'Counsellor',
        welcomeHeading: 'Welcome to Counsellor',
        welcomeSub: 'Your personal guide to university selection',
        welcomeContent: "Hi, I'm your Counsellor. Ask me anything about your study-abroad plan—I'll suggest tasks or universities when it helps.",
    },
    mock_interviewer: {
        label: 'Mock Interviewer',
        welcomeHeading: 'Welcome to Mock Interviewer',
        welcomeSub: 'Practice admissions interviews for your target universities',
        welcomeContent: "I'm your Mock Interviewer. Tell me which university you're preparing for (e.g. 'Prepare me for MIT mock interview') and I'll ask you practice questions.",
    },
};

/** Renders message content with **text** as bold (asterisks hidden), with spacing around bold segments */
function MessageContent({ content }: { content: string }) {
    const parts = content.split('**');
    return (
        <span className="leading-relaxed whitespace-pre-wrap">
            {parts.map((part, i) =>
                i % 2 === 1 ? (
                    <strong key={i} className="font-semibold mx-0.5">
                        {part}
                    </strong>
                ) : (
                    part
                )
            )}
        </span>
    );
}

/** Renders message with extra vertical space between bullet sections (e.g. Why it Fits / Key Risks) */
function MessageContentWithBlockSpacing({ content }: { content: string }) {
    const blocks = content.split(/\n\n+/);
    return (
        <div className="text-base font-normal">
            {blocks.map((block, i) => (
                <div key={i} className={i > 0 ? 'mt-5' : ''}>
                    <MessageContent content={block.trim()} />
                </div>
            ))}
        </div>
    );
}

function getWelcomeMessage(persona: PersonaId): ChatMessage {
    return { role: 'assistant', content: PERSONAS[persona].welcomeContent };
}

/** Grounding metadata from backend (Google Search citations) */
type GroundingMetadata = {
    webSearchQueries?: string[];
    groundingChunks?: Array<{ web?: { uri?: string }; retrievedContext?: { uri?: string }; title?: string }>;
    groundingSupports?: unknown[];
};

type RecommendationRec = {
    university: string;
    universityId: string;
    category: 'Dream' | 'Target' | 'Safe';
    fitScore: number;
    whyItFits: string;
    risks: string[];
    acceptanceChance: 'Low' | 'Medium' | 'High';
    costLevel: 'Low' | 'Medium' | 'High';
};

/** Collapsible "Thinking Process" section */
const ThinkingProcessSection = ({ text }: { text: string }) => {
    const [expanded, setExpanded] = useState(false);
    return (
        <div className="mb-3 antialiased">
            <button
                type="button"
                onClick={() => setExpanded((e) => !e)}
                className="flex items-center gap-2 text-sm font-medium text-gray-500 hover:text-gray-900 transition"
                aria-expanded={expanded}
            >
                <span aria-hidden>{expanded ? '▼' : '▶'}</span>
                <span>Thinking process</span>
            </button>
            {expanded && (
                <p className="mt-1.5 pl-5 text-sm text-gray-600 leading-relaxed border-l-2 border-blue-200"><MessageContent content={text} /></p>
            )}
        </div>
    );
};

/** Sources from grounding (citations) */
const SourcesSection = ({ metadata }: { metadata: GroundingMetadata }) => {
    const queries = metadata.webSearchQueries ?? [];
    const chunks = metadata.groundingChunks ?? [];
    const uris = chunks
        .map((c) => (c.web as { uri?: string })?.uri ?? (c.retrievedContext as { uri?: string })?.uri)
        .filter(Boolean) as string[];
    if (queries.length === 0 && uris.length === 0) return null;
    return (
        <div className="mb-3 text-sm text-gray-600 space-y-1 antialiased">
            {queries.length > 0 && (
                <>
                    <p className="font-medium text-gray-900">Search queries used:</p>
                    <ul className="list-disc list-inside">{queries.map((q, i) => <li key={i}>{q}</li>)}</ul>
                </>
            )}
            {uris.length > 0 && (
                <>
                    <p className="font-medium text-gray-900 mt-2">Sources:</p>
                    <ul className="space-y-0.5">
                        {uris.slice(0, 8).map((uri, i) => (
                            <li key={i}>
                                <a href={uri} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline truncate block max-w-full" title={uri}>{uri}</a>
                            </li>
                        ))}
                    </ul>
                </>
            )}
        </div>
    );
};

/** Follow-up suggested reply */
const FollowUpSection = ({ followUp, followUpPrompt, onUse }: { followUp: string; followUpPrompt?: string; onUse: (text: string) => void }) => {
    const prompt = (followUpPrompt || 'yes').trim();
    return (
        <div className="mt-4 pt-3 border-t border-gray-200 antialiased">
            <p className="text-base text-gray-900 mb-2 leading-relaxed">{followUp}</p>
            <button
                type="button"
                onClick={() => onUse(prompt)}
                className="px-4 py-2 rounded-lg bg-blue-100 hover:bg-blue-200 border border-blue-200 text-sm font-medium text-gray-900 transition-colors"
            >
                Say &ldquo;{prompt}&rdquo;
            </button>
        </div>
    );
};

/** Delete chat confirmation modal (in-page, not browser alert) */
const DeleteChatModal = ({ chatTitle, onClose, onConfirm }: { chatTitle: string; onClose: () => void; onConfirm: () => void }) => (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="delete-chat-title">
        <div className="rounded-xl bg-gray-800 border border-gray-700 shadow-xl max-w-md w-full p-5" onClick={(e) => e.stopPropagation()}>
            <h2 id="delete-chat-title" className="text-lg font-semibold text-white mb-2">Delete chat?</h2>
            <p className="text-sm text-gray-300 mb-1">
                This will delete <strong className="font-semibold text-white">{chatTitle}</strong>.
            </p>
            <p className="text-sm text-gray-400 mb-5">This cannot be undone.</p>
            <div className="flex justify-end gap-2">
                <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg bg-gray-700 text-white text-sm font-medium hover:bg-gray-600 transition">
                    Cancel
                </button>
                <button type="button" onClick={onConfirm} className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-500 transition">
                    Delete
                </button>
            </div>
        </div>
    </div>
);

/** Compare recommendations modal */
const ComparisonModal = ({ recs, onClose }: { recs: RecommendationRec[]; onClose: () => void }) => {
    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm antialiased" onClick={onClose} role="dialog" aria-modal="true" aria-label="Compare recommendations">
            <div className="bg-white border border-gray-200 rounded-2xl max-w-5xl w-full max-h-[85vh] overflow-hidden flex flex-col shadow-xl" onClick={(e) => e.stopPropagation()}>
                <div className="p-4 border-b border-gray-200 flex items-center justify-between">
                    <h3 className="text-xl font-semibold text-gray-900">Compare recommendations</h3>
                    <button type="button" onClick={onClose} className="p-2 rounded-lg hover:bg-gray-100 text-gray-600" aria-label="Close">✕</button>
                </div>
                <div className="overflow-x-auto overflow-y-auto flex-1 p-4">
                    <div className="grid gap-4" style={{ gridTemplateColumns: `repeat(${recs.length}, minmax(240px, 1fr))` }}>
                        {recs.map((rec, idx) => (
                            <div key={idx} className="p-6 rounded-xl bg-white border border-gray-200 shadow-sm hover:shadow-md transition-shadow space-y-3">
                                <h4 className="text-xl font-bold text-gray-900">{rec.university}</h4>
                                <div className="flex flex-wrap items-center gap-3">
                                    <span className={`px-3 py-1 rounded-full text-sm font-medium ${rec.category === 'Dream' ? 'bg-blue-100 text-blue-700' : rec.category === 'Target' ? 'bg-indigo-100 text-indigo-700' : 'bg-green-100 text-green-700'}`}>{rec.category}</span>
                                    <span className="text-sm text-gray-600">Fit: {rec.fitScore}/100</span>
                                    <span className="text-gray-400">•</span>
                                    <span className="text-sm text-gray-600">Acceptance: {rec.acceptanceChance}</span>
                                    <span className="text-gray-400">•</span>
                                    <span className="text-sm text-gray-600">Cost: {rec.costLevel}</span>
                                </div>
                                <p className="text-gray-700 leading-relaxed text-base">{rec.whyItFits}</p>
                                {rec.risks && rec.risks.length > 0 && (
                                    <div>
                                        <p className="font-semibold text-gray-900 mb-2">Key Considerations</p>
                                        <ul className="text-sm text-gray-600 leading-relaxed space-y-1">
                                            {rec.risks.map((r, i) => <li key={i}>• {r}</li>)}
                                        </ul>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
};

type ChatMessage = {
    role: 'user' | 'assistant';
    content: string;
    thoughtProcess?: string;
    followUp?: string;
    followUpPrompt?: string;
    groundingMetadata?: GroundingMetadata;
    meta?: string[];
    shortlistConfirm?: { displayName: string; country?: string } | null;
    /** Ask before adding all remaining tasks from a previous message */
    addRemainingConfirm?: {
        toDashboard: boolean;
        university?: string;
        msgIdx: number;
        tasks: Array<{ title: string; description?: string; priority?: string; taskType?: 'profile' | 'application'; university?: string }>;
    } | null;
    suggestedActions?: {
        showRecommendationCards?: boolean;
        recommendations?: RecommendationRec[];
        addTodos?: Array<{ id?: string; title: string; description?: string; priority?: string; taskType?: 'profile' | 'application'; university?: string; added?: boolean }>;
        shortlist?: Array<{ university: string; universityId: string }>;
        lock?: Array<{ university: string; universityId: string }>;
    };
    /** True while streaming response is in progress */
    isStreaming?: boolean;
};

type QuickPrompt = { label: string; icon: 'chart' | 'list' | 'shortlist' | 'calendar' | 'mic' | 'message' | 'university' | 'feedback' };

const QUICK_PROMPTS: Record<PersonaId, QuickPrompt[]> = {
    counsellor: [
        { label: 'Analyze my university fit', icon: 'chart' },
        { label: 'Suggest next steps for my applications', icon: 'list' },
        { label: 'Review my shortlist', icon: 'shortlist' },
        { label: 'Help with application timeline', icon: 'calendar' },
    ],
    mock_interviewer: [
        { label: 'Prepare me for MIT mock interview', icon: 'university' },
        { label: 'Start behavioral questions', icon: 'message' },
        { label: 'Practice for Stanford interview', icon: 'university' },
        { label: 'Give me feedback on my answers', icon: 'feedback' },
    ],
};

function QuickPromptIcon({ icon }: { icon: QuickPrompt['icon'] }) {
    const className = 'w-5 h-5 text-blue-600 shrink-0';
    switch (icon) {
        case 'chart':
            return <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" /></svg>;
        case 'list':
            return <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" /></svg>;
        case 'shortlist':
            return <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" /></svg>;
        case 'calendar':
            return <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>;
        case 'mic':
            return <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v7m0-9a7 7 0 0114 0z" /></svg>;
        case 'message':
            return <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" /></svg>;
        case 'university':
            return <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" /></svg>;
        case 'feedback':
            return <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z" /></svg>;
        default:
            return null;
    }
}

type Chat = {
    id: string;
    title: string;
    messages: ChatMessage[];
    persona: PersonaId;
    pinned?: boolean;
    createdAt: number;
    updatedAt: number;
};

function getChatTitleFromMessages(messages: ChatMessage[]): string {
    const firstUser = messages.find((m) => m.role === 'user');
    if (!firstUser) return 'New conversation';
    const trimmed = firstUser.content.trim().slice(0, 40);
    return trimmed + (firstUser.content.length > 40 ? '…' : '');
}

function formatChatTime(ts: number): string {
    const d = new Date(ts);
    const now = Date.now();
    const diff = now - ts;
    if (diff < 60 * 60 * 1000) return 'Just now';
    if (diff < 24 * 60 * 60 * 1000) return `${Math.floor(diff / (60 * 60 * 1000))} hours ago`;
    if (diff < 48 * 60 * 60 * 1000) return 'Yesterday';
    return d.toLocaleDateString();
}

function generateId(): string {
    return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

const CounsellorPage = () => {
    const navigate = useNavigate();
    const { invalidateDashboard } = useRecalc();
    const [searchParams] = useSearchParams();
    const [chats, setChats] = useState<Chat[]>([]);
    const [activeChatId, setActiveChatId] = useState<string | null>(null);
    const [input, setInput] = useState('');
    const [loading, setLoading] = useState(false);
    const [loadingHistory, setLoadingHistory] = useState(true);
    const [showComparisonModal, setShowComparisonModal] = useState(false);
    const [comparisonRecs, setComparisonRecs] = useState<RecommendationRec[]>([]);
    const [addingAllForMsgIndex, setAddingAllForMsgIndex] = useState<number | null>(null);
    const [addingOneShortlist, setAddingOneShortlist] = useState<{ messageIndex: number; universityId: string } | null>(null);
    const [addingTodo, setAddingTodo] = useState<{ messageIndex: number; title: string; university?: string } | null>(null);
    const [sidebarOpen, setSidebarOpen] = useState(true);
    const [persona, setPersona] = useState<PersonaId>(() => {
        try {
            const s = localStorage.getItem(PERSONA_STORAGE_KEY);
            if (s === 'counsellor' || s === 'mock_interviewer') return s;
        } catch { /* ignore */ }
        return 'counsellor';
    });
    const [personaDropdownOpen, setPersonaDropdownOpen] = useState(false);
    const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
    const [deleteConfirmChat, setDeleteConfirmChat] = useState<{ id: string; title: string } | null>(null);
    const [editingChatId, setEditingChatId] = useState<string | null>(null);
    const [editingTitle, setEditingTitle] = useState('');
    const messagesEndRef = useRef<HTMLDivElement | null>(null);
    const inputRef = useRef<HTMLTextAreaElement | null>(null);
    const voice = useVoice();
    const wasListeningRef = useRef(false);
    const sidebarRef = useRef<HTMLElement | null>(null);
    const personaDropdownRef = useRef<HTMLDivElement | null>(null);
    const pendingPromptAfterEnsureChatRef = useRef<string | null>(null);
    const createdChatIdForPendingRef = useRef<string | null>(null);
    const chatsRef = useRef<Chat[]>([]);
    const activeChatIdRef = useRef<string | null>(null);

    useEffect(() => {
        chatsRef.current = chats;
        activeChatIdRef.current = activeChatId;
    }, [chats, activeChatId]);

    useEffect(() => {
        try {
            localStorage.setItem(PERSONA_STORAGE_KEY, persona);
        } catch { /* ignore */ }
    }, [persona]);

    // Persist last opened chat so when user navigates away and back, the same chat is shown
    useEffect(() => {
        if (!activeChatId) return;
        try {
            localStorage.setItem(ACTIVE_CHAT_ID_KEY, activeChatId);
        } catch { /* ignore */ }
    }, [activeChatId]);

    useEffect(() => {
        const chat = activeChatId ? chats.find((c) => c.id === activeChatId) : null;
        if (chat && (chat.persona === 'counsellor' || chat.persona === 'mock_interviewer')) setPersona(chat.persona);
    }, [activeChatId, chats]);

    const activeChat = activeChatId ? chats.find((c) => c.id === activeChatId) : null;
    const messages = activeChat?.messages ?? [];
    const showWelcome = !loadingHistory && messages.length <= 1 && messages.every((m) => m.role === 'assistant');

    const persistChats = useCallback((next: Chat[]) => {
        try {
            localStorage.setItem(CHATS_STORAGE_KEY, JSON.stringify(next.map((c) => ({ ...c, messages: c.messages }))));
        } catch {
            // ignore
        }
    }, []);

    useEffect(() => {
        if (!getToken()) navigate('/login');
    }, [navigate]);

    // When arriving from Application Hub "Mock Interview": open with a new conversation (mock_interviewer persona)
    const interviewHandledRef = useRef(false);
    useEffect(() => {
        if (loadingHistory) return;
        const mode = searchParams.get('mode');
        const university = searchParams.get('university');
        const focus = searchParams.get('focus');
        if (mode === 'interview' && !interviewHandledRef.current) {
            interviewHandledRef.current = true;
            setPersona('mock_interviewer');
            const newChat: Chat = {
                id: generateId(),
                title: 'New conversation',
                messages: [getWelcomeMessage('mock_interviewer')],
                persona: 'mock_interviewer',
                pinned: false,
                createdAt: Date.now(),
                updatedAt: Date.now(),
            };
            setChats((prev) => {
                const next = [...prev, newChat];
                try {
                    localStorage.setItem(CHATS_STORAGE_KEY, JSON.stringify(next.map((c) => ({ ...c, messages: c.messages }))));
                } catch { /* ignore */ }
                return next;
            });
            setActiveChatId(newChat.id);
            const uni = university ? decodeURIComponent(university) : '';
            const focusLabel = focus ? decodeURIComponent(focus) : '';
            setInput(
                uni
                    ? `I'm preparing for a mock interview for ${uni}${focusLabel ? ` with focus on ${focusLabel}` : ''}. Let's start.`
                    : "Let's start a mock interview."
            );
            navigate('/counsellor', { replace: true });
        }
    }, [loadingHistory, searchParams, navigate]);

    // Auto-resize textarea when input changes (e.g. pre-filled from mock interview)
    useEffect(() => {
        const el = inputRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
    }, [input]);

    // Live transcript in message bar while speaking; keep final transcript when dictate ends (same as onboarding)
    useEffect(() => {
        if (voice.isListening) {
            setInput(voice.transcript);
        } else if (wasListeningRef.current && voice.transcript.trim()) {
            setInput(voice.transcript.trim());
        }
        wasListeningRef.current = voice.isListening;
    }, [voice.isListening, voice.transcript]);

    useEffect(() => {
        const fromDashboard = searchParams.get('from') === 'dashboard';
        const load = async () => {
            try {
                const raw = localStorage.getItem(CHATS_STORAGE_KEY);
                let list: Chat[] = raw ? JSON.parse(raw) : [];
                if (list.length === 0) {
                    const res = await fetch(`${API_BASE}/chat/history`, { headers: getAuthHeaders() });
                    if (res.ok) {
                        const data = await res.json();
                        if (data.messages && data.messages.length > 0) {
                            const formatted: ChatMessage[] = data.messages.map((msg: { role: string; content: string }) => ({
                                role: msg.role === 'assistant' ? 'assistant' : 'user',
                                content: msg.content,
                            }));
                            const first = {
                                id: generateId(),
                                title: getChatTitleFromMessages(formatted),
                                messages: formatted,
                                persona: 'counsellor' as PersonaId,
                                pinned: false,
                                createdAt: Date.now(),
                                updatedAt: Date.now(),
                            };
                            list = [first];
                            persistChats(list);
                        }
                    }
                }
                const savedPersona = ((): PersonaId => {
                    try {
                        const s = localStorage.getItem(PERSONA_STORAGE_KEY);
                        if (s === 'counsellor' || s === 'mock_interviewer') return s;
                    } catch { /* ignore */ }
                    return 'counsellor';
                })();
                list = list.map((c) => ({
                    ...c,
                    persona: c.persona === 'mock_interviewer' ? 'mock_interviewer' : 'counsellor',
                    pinned: c.pinned === true,
                }));
                if (list.length === 0) {
                    const first: Chat = {
                        id: generateId(),
                        title: 'New conversation',
                        messages: [getWelcomeMessage(savedPersona)],
                        persona: savedPersona,
                        pinned: false,
                        createdAt: Date.now(),
                        updatedAt: Date.now(),
                    };
                    list = [first];
                    persistChats(list);
                }
                if (fromDashboard) {
                    const newChat: Chat = {
                        id: generateId(),
                        title: 'New conversation',
                        messages: [getWelcomeMessage(savedPersona)],
                        persona: savedPersona,
                        pinned: false,
                        createdAt: Date.now(),
                        updatedAt: Date.now(),
                    };
                    const nextList = [...list, newChat];
                    persistChats(nextList);
                    setChats(nextList);
                    setActiveChatId(newChat.id);
                    navigate('/counsellor', { replace: true });
                } else {
                    setChats(list);
                    // Restore last opened chat so returning to the page shows the same conversation
                    const savedActiveId = (() => {
                        try {
                            return localStorage.getItem(ACTIVE_CHAT_ID_KEY);
                        } catch {
                            return null;
                        }
                    })();
                    const candidate = savedActiveId && list.some((c) => c.id === savedActiveId) ? savedActiveId : null;
                    setActiveChatId(candidate ?? list[0]?.id ?? null);
                }
            } catch {
                const fallback: Chat = {
                    id: generateId(),
                    title: 'New conversation',
                    messages: [getWelcomeMessage('counsellor')],
                    persona: 'counsellor',
                    pinned: false,
                    createdAt: Date.now(),
                    updatedAt: Date.now(),
                };
                setChats([fallback]);
                setActiveChatId(fallback.id);
            } finally {
                setLoadingHistory(false);
            }
        };
        load();
    }, []);

    // When returning to the page: if a response was pending (user navigated away while "Thinking..."), show "Thinking..." and poll until the reply appears
    useEffect(() => {
        if (loadingHistory || !activeChatId) return;
        let raw: string | null = null;
        try {
            raw = sessionStorage.getItem(COUNSELLOR_PENDING_KEY);
        } catch { /* ignore */ }
        if (!raw) return;
        let pending: { chatId: string; startedAt: number };
        try {
            pending = JSON.parse(raw);
        } catch {
            try {
                sessionStorage.removeItem(COUNSELLOR_PENDING_KEY);
            } catch { /* ignore */ }
            return;
        }
        if (Date.now() - pending.startedAt > 120000) {
            try {
                sessionStorage.removeItem(COUNSELLOR_PENDING_KEY);
            } catch { /* ignore */ }
            return;
        }
        const chat = chats.find((c) => c.id === pending.chatId);
        if (!chat || chat.id !== activeChatId) return;
        const lastMsg = chat.messages[chat.messages.length - 1];
        if (!lastMsg || lastMsg.role !== 'user') return;
        setLoading(true);
        const interval = setInterval(() => {
            try {
                const stored = localStorage.getItem(CHATS_STORAGE_KEY);
                if (!stored) return;
                const list: Chat[] = JSON.parse(stored);
                const updatedChat = list.find((c) => c.id === pending.chatId);
                if (!updatedChat || updatedChat.messages.length <= chat.messages.length) return;
                clearInterval(interval);
                setChats(list);
                setLoading(false);
                sessionStorage.removeItem(COUNSELLOR_PENDING_KEY);
            } catch { /* ignore */ }
        }, 2000);
        return () => clearInterval(interval);
    }, [loadingHistory, activeChatId, chats]);

    const updateActiveChat = useCallback(
        (updater: (chat: Chat) => Chat) => {
            if (!activeChatId) return;
            setChats((prev) => {
                const next = prev.map((c) => (c.id === activeChatId ? updater({ ...c, updatedAt: Date.now() }) : c));
                persistChats(next);
                return next;
            });
        },
        [activeChatId, persistChats]
    );

    const setMessages = useCallback(
        (updater: ChatMessage[] | ((prev: ChatMessage[]) => ChatMessage[])) => {
            updateActiveChat((chat) => {
                const newMessages = typeof updater === 'function' ? updater(chat.messages) : updater;
                return { ...chat, messages: newMessages, title: getChatTitleFromMessages(newMessages) };
            });
        },
        [updateActiveChat]
    );

    const sendMessageWithPayload = useCallback(
        (content: string) => {
            if (!content || loading) return;
            if (!activeChatId) {
                const newChat: Chat = {
                    id: generateId(),
                    title: 'New conversation',
                    messages: [getWelcomeMessage(persona)],
                    persona,
                    pinned: false,
                    createdAt: Date.now(),
                    updatedAt: Date.now(),
                };
                setChats((prev) => {
                    const next = [...prev, newChat];
                    persistChats(next);
                    return next;
                });
                setActiveChatId(newChat.id);
                pendingPromptAfterEnsureChatRef.current = content;
                createdChatIdForPendingRef.current = newChat.id;
                return;
            }
            const userMsg: ChatMessage = { role: 'user', content };
            const historyPayload = [...messages, userMsg].map((m) => ({ role: m.role, content: m.content }));
            setMessages((prev) => [...prev, userMsg]);
            setInput('');
            setLoading(true);
            try {
                sessionStorage.setItem(COUNSELLOR_PENDING_KEY, JSON.stringify({ chatId: activeChatId, startedAt: Date.now() }));
            } catch { /* ignore */ }
            (async () => {
                // Parse "1", "1st", "2nd", "3rd", "4th", "5th" to 1-based index
                const parseTaskOrdinal = (s: string): number => {
                    if (!s) return 0;
                    const n = parseInt(s, 10);
                    if (!Number.isNaN(n)) return n;
                    const lower = s.toLowerCase();
                    if (lower === '1st') return 1;
                    if (lower === '2nd') return 2;
                    if (lower === '3rd') return 3;
                    if (lower === '4th') return 4;
                    if (lower === '5th') return 5;
                    return 0;
                };
                const ordinalGroup = '(\\d+|1st|2nd|3rd|4th|5th)';
                // Intercept: "add the remaining" / "add remaining" to dashboard or [University] — use most recent message with addTodos, ask before adding
                const remainingToDashboard = /add\s+(?:the\s+)?remaining\s+(?:tasks?\s+)?to\s+(?:my\s+)?dashboard\s*$/i.test(content.trim());
                let remainingToUniversity: string | undefined;
                const remainingUniMatch = content.match(/add\s+(?:the\s+)?remaining\s+(?:tasks?\s+)?to\s+(?:my\s+)?(.+?)\s+(?:tasks?|application)s?(?:\s+as\s+well)?\s*$/i);
                if (remainingUniMatch) remainingToUniversity = remainingUniMatch[1].trim().replace(/^my\s+/i, '').trim() || remainingUniMatch[1].trim();
                if (!remainingToUniversity && !remainingToDashboard) {
                    const remainingUniEnd = content.match(/add\s+(?:the\s+)?remaining\s+(?:tasks?\s+)?to\s+(?:my\s+)?(.+)$/i);
                    if (remainingUniEnd && !/^my\s+dashboard\s*$/i.test(remainingUniEnd[1].trim())) remainingToUniversity = remainingUniEnd[1].trim().replace(/^my\s+/i, '').trim() || remainingUniEnd[1].trim();
                }
                if (remainingToDashboard || remainingToUniversity) {
                    let msgIdx = -1;
                    for (let i = messages.length - 1; i >= 0; i--) {
                        if (messages[i].role === 'assistant' && messages[i].suggestedActions?.addTodos?.length) {
                            msgIdx = i;
                            break;
                        }
                    }
                    const addTodos = msgIdx >= 0 ? messages[msgIdx].suggestedActions?.addTodos ?? [] : [];
                    const toRunNew = addTodos.filter((t) => !(typeof t === 'object' && t && (t as { added?: boolean }).added));
                    if (toRunNew.length === 0) {
                        setMessages((prev) => [...prev, { role: 'assistant', content: addTodos.length > 0 ? 'Those tasks are already added.' : "I don't see any suggested tasks in this conversation. Ask for **next steps** first; I'll show tasks you can add." }]);
                        setLoading(false);
                        try { sessionStorage.removeItem(COUNSELLOR_PENDING_KEY); } catch { /* ignore */ }
                        return;
                    }
                    const where = remainingToDashboard ? 'dashboard' : (remainingToUniversity ? `${remainingToUniversity} application` : '');
                    setMessages((prev) => [...prev, {
                        role: 'assistant',
                        content: `Add the remaining ${toRunNew.length} task(s) to your ${where}?`,
                        addRemainingConfirm: {
                            toDashboard: !!remainingToDashboard,
                            university: remainingToUniversity,
                            msgIdx,
                            tasks: toRunNew.map((t) => ({
                                title: typeof t === 'string' ? t : t.title,
                                description: typeof t === 'object' && t && 'description' in t ? (t as { description?: string }).description : undefined,
                                priority: typeof t === 'object' && t && 'priority' in t ? (t as { priority?: string }).priority : undefined,
                                taskType: (typeof t === 'object' && t && (t as { taskType?: string }).taskType === 'application' ? 'application' : 'profile') as 'profile' | 'application',
                                university: typeof t === 'object' && t && 'university' in t ? (t as { university?: string }).university : remainingToUniversity,
                            })),
                        },
                    }]);
                    setLoading(false);
                    try { sessionStorage.removeItem(COUNSELLOR_PENDING_KEY); } catch { /* ignore */ }
                    return;
                }
                // Intercept: add N (and M) to dashboard / to [University] tasks — use last message's addTodos and confirm-action API (same DB as dashboard)
                const dashboardMatch = content.match(new RegExp(`add\\s+(?:todo\\s+)?${ordinalGroup}(?:\\s+and\\s+${ordinalGroup})?\\s+to\\s+(?:my\\s+)?dashboard(?:\\s+todo)?`, 'i'));
                // Match "add todo N to [University] tasks/application" OR "add todo N to [University]" at end (no trailing "tasks")
                let universityMatch = content.match(new RegExp(`add\\s+(?:todo\\s+)?${ordinalGroup}(?:\\s+and\\s+${ordinalGroup})?\\s+to\\s+(.+?)\\s+(?:tasks?|application)s?`, 'i'));
                if (!universityMatch) {
                    const fallback = content.match(new RegExp(`add\\s+(?:todo\\s+)?${ordinalGroup}(?:\\s+and\\s+${ordinalGroup})?\\s+to\\s+(.+)$`, 'i'));
                    if (fallback && !/^my\s+dashboard\s*$/i.test(fallback[3].trim())) universityMatch = fallback;
                }
                const toDashboard = !!dashboardMatch;
                const toUniversity = !toDashboard && !!universityMatch;
                if (toDashboard || toUniversity) {
                    const indices: number[] = [];
                    if (dashboardMatch) {
                        const a = parseTaskOrdinal(dashboardMatch[1]);
                        if (a) indices.push(a);
                        if (dashboardMatch[2]) { const b = parseTaskOrdinal(dashboardMatch[2]); if (b) indices.push(b); }
                    } else if (universityMatch) {
                        const a = parseTaskOrdinal(universityMatch[1]);
                        if (a) indices.push(a);
                        if (universityMatch[2]) { const b = parseTaskOrdinal(universityMatch[2]); if (b) indices.push(b); }
                    }
                    let msgIdx = -1;
                    for (let i = messages.length - 1; i >= 0; i--) {
                        if (messages[i].role === 'assistant' && messages[i].suggestedActions?.addTodos?.length) {
                            msgIdx = i;
                            break;
                        }
                    }
                    const addTodos = msgIdx >= 0 ? messages[msgIdx].suggestedActions?.addTodos ?? [] : [];
                    const taskType = toDashboard ? 'profile' : 'application';
                    const universityRaw = toUniversity && universityMatch ? universityMatch[3].trim() : undefined;
                    const university = universityRaw ? universityRaw.replace(/^my\s+/i, '').trim() || universityRaw : undefined;
                    const toRun = indices.map((oneBased) => addTodos[oneBased - 1]).filter(Boolean);
                    const toRunNew = toRun.filter((t) => !(typeof t === 'object' && t && (t as { added?: boolean }).added));
                    const alreadyAddedCount = toRun.length - toRunNew.length;
                    if (toRun.length > 0) {
                        if (toRunNew.length === 0) {
                            setMessages((prev) => [...prev, { role: 'assistant', content: alreadyAddedCount === 1 ? 'That task has already been added.' : 'Those tasks have already been added.' }]);
                            setLoading(false);
                            try { sessionStorage.removeItem(COUNSELLOR_PENDING_KEY); } catch { /* ignore */ }
                            return;
                        }
                        try {
                            let added = 0;
                            for (const t of toRunNew) {
                                const title = typeof t === 'string' ? t : t.title;
                                const desc = typeof t === 'object' && t && 'description' in t ? (t as { description?: string }).description : undefined;
                                const priority = typeof t === 'object' && t && 'priority' in t ? (t as { priority?: string }).priority : undefined;
                                const uni = typeof t === 'object' && t && 'university' in t ? (t as { university?: string }).university : university;
                                const res = await fetch(`${API_BASE}/chat/confirm-action`, {
                                    method: 'POST',
                                    headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ actionType: 'addTodo', data: { title, description: desc, taskType, university: uni, priority } }),
                                });
                                const data = await res.json().catch(() => ({}));
                                if (res.ok && data.message) added += 1;
                            }
                            const where = toDashboard ? 'dashboard' : (university ? `${university} tasks` : 'university tasks');
                            const addedTitles = toRunNew.map((t) => (typeof t === 'string' ? t : t.title));
                            const addedUnis = toRunNew.map((t) => (typeof t === 'object' && t && 'university' in t ? (t as { university?: string }).university : university));
                            setMessages((prev) =>
                                prev.map((msg, i) => {
                                    if (i !== msgIdx || !msg.suggestedActions?.addTodos) return msg;
                                    const nextTodos = msg.suggestedActions.addTodos.map((t) => {
                                        const idx = addedTitles.indexOf(t.title);
                                        const match = idx !== -1 && (taskType !== 'application' || addedUnis[idx] === t.university);
                                        return match ? { ...t, added: true } : t;
                                    });
                                    return { ...msg, suggestedActions: { ...msg.suggestedActions, addTodos: nextTodos } };
                                })
                            );
                            setMessages((prev) => [...prev, { role: 'assistant', content: added > 0 ? `Done. I've added ${added} task(s) to your ${where}. You can see them on your Dashboard${toUniversity ? ' and in that university’s Application Hub' : ''}.` : 'Failed to add one or more tasks. Please use the "Add to dashboard" or "Add to [University] tasks" buttons below the message, or try again.' }]);
                        } catch {
                            setMessages((prev) => [...prev, { role: 'assistant', content: 'Failed to add one or more tasks. Please use the "Add to dashboard" or "Add to [University] tasks" buttons below the message, or try again.' }]);
                        }
                        setLoading(false);
                        try { sessionStorage.removeItem(COUNSELLOR_PENDING_KEY); } catch { /* ignore */ }
                        return;
                    }
                    // Matched "add N to dashboard" but no suggested todos in the last message — avoid sending to chat so AI doesn't say "I added it" without doing it
                    setMessages((prev) => [...prev, { role: 'assistant', content: "I don't see any suggested tasks in this conversation to add. Ask me for **next steps** or **what to do for your applications** first; I'll show numbered tasks you can add, then say e.g. **Add 1 to my dashboard** or use the buttons below a message." }]);
                    setLoading(false);
                    try { sessionStorage.removeItem(COUNSELLOR_PENDING_KEY); } catch { /* ignore */ }
                    return;
                }
                // Intercept: "add X to shortlist" / "shortlist X" — backend AI extracts university name, checks shortlist, adds + enriches
                const addShortlistIntent = /(\badd\s+.+\s+to\s+(?:my\s+)?shortlist\s*[.!?]*\s*$|\bshortlist\s+.+\s*$)/i.test(content.trim())
                    && !/\b(add\s+all|shortlist\s+all|add\s+all\s+of|shortlist\s+all\s+of)\b/i.test(content);
                if (addShortlistIntent) {
                    try {
                        const res = await fetch(`${API_BASE}/shortlist/add-from-message`, {
                            method: 'POST',
                            headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
                            body: JSON.stringify({ message: content }),
                        });
                        const data = await res.json().catch(() => ({}));
                        if (data.needsConfirmation) {
                            setMessages((prev) => [...prev, { role: 'assistant', content: data.country ? `Are you talking about **${data.displayName}** (located in ${data.country})? Confirm to add to your shortlist.` : `Are you talking about **${data.displayName}**? Confirm to add to your shortlist.`, shortlistConfirm: { displayName: data.displayName, country: data.country } }]);
                        } else if (data.alreadyShortlisted) {
                            setMessages((prev) => [...prev, { role: 'assistant', content: data.message ?? `${data.displayName ?? 'That university'} is already in your shortlist.` }]);
                            invalidateDashboard();
                        } else if (res.ok && data.added) {
                            setMessages((prev) => [...prev, { role: 'assistant', content: data.message ?? 'Done.' }]);
                            invalidateDashboard();
                        } else {
                            setMessages((prev) => [...prev, { role: 'assistant', content: (data as { message?: string }).message || "Could not add to shortlist. Try: 'Add University of Waterloo to my shortlist'." }]);
                        }
                        setLoading(false);
                        try { sessionStorage.removeItem(COUNSELLOR_PENDING_KEY); } catch { /* ignore */ }
                        return;
                    } catch {
                        setMessages((prev) => [...prev, { role: 'assistant', content: 'Failed to add to shortlist. Please try again.' }]);
                        setLoading(false);
                        try { sessionStorage.removeItem(COUNSELLOR_PENDING_KEY); } catch { /* ignore */ }
                        return;
                    }
                }
                // Helper to process chat result (shared by streaming and non-streaming)
                const processChatResult = (result: { reply?: string; thoughtProcess?: string; followUp?: string; followUpPrompt?: string; groundingMetadata?: unknown; suggestedActions?: unknown; shortlistNeedsConfirmation?: Array<{ displayName?: string; country?: string }>; message?: string }, streamingText?: string) => {
                    const assistantMsg: ChatMessage = {
                        role: 'assistant',
                        content: result.reply || streamingText || 'Got it.',
                        thoughtProcess: result.thoughtProcess,
                        followUp: result.followUp,
                        followUpPrompt: result.followUpPrompt,
                        groundingMetadata: result.groundingMetadata as GroundingMetadata | undefined,
                        suggestedActions: result.suggestedActions ? { ...(result.suggestedActions as object), shortlist: undefined, lock: undefined } : undefined,
                    };
                    return assistantMsg;
                };

                try {
                    // Try streaming endpoint first for smooth UX
                    let useStreaming = true;
                    let result: { reply?: string; thoughtProcess?: string; followUp?: string; followUpPrompt?: string; groundingMetadata?: unknown; suggestedActions?: unknown; shortlistNeedsConfirmation?: Array<{ displayName?: string; country?: string }>; message?: string } = {};
                    let streamingText = '';
                    let streamingMsgAdded = false;

                    try {
                        const res = await fetch(`${API_BASE}/chat/stream`, {
                            method: 'POST',
                            headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
                            body: JSON.stringify({ message: content, history: historyPayload, persona }),
                        });

                        if (!res.ok || !res.body) {
                            useStreaming = false;
                        } else {
                            const reader = res.body.getReader();
                            const decoder = new TextDecoder();
                            let buffer = '';
                            let currentEvent = '';

                            while (true) {
                                const { done, value } = await reader.read();
                                if (done) break;

                                buffer += decoder.decode(value, { stream: true });
                                const lines = buffer.split('\n');
                                buffer = lines.pop() || '';

                                for (const line of lines) {
                                    if (line.startsWith('event: ')) {
                                        currentEvent = line.slice(7).trim();
                                    } else if (line.startsWith('data: ')) {
                                        try {
                                            const data = JSON.parse(line.slice(6));
                                            if (currentEvent === 'done' || data.reply !== undefined) {
                                                result = data;
                                            } else if (currentEvent === 'token' && data.text) {
                                                streamingText += data.text;
                                                if (!streamingMsgAdded) {
                                                    setMessages((prev) => [...prev, { role: 'assistant', content: streamingText, isStreaming: true }]);
                                                    streamingMsgAdded = true;
                                                } else {
                                                    setMessages((prev) => {
                                                        const lastIdx = prev.length - 1;
                                                        if (lastIdx >= 0 && prev[lastIdx].isStreaming) {
                                                            const updated = [...prev];
                                                            updated[lastIdx] = { ...updated[lastIdx], content: streamingText };
                                                            return updated;
                                                        }
                                                        return prev;
                                                    });
                                                }
                                            } else if (currentEvent === 'error') {
                                                throw new Error(data.message || 'Stream error');
                                            }
                                        } catch { /* ignore parse errors */ }
                                        currentEvent = '';
                                    }
                                }
                            }

                            // If we got no result from streaming, fall back
                            if (!result.reply && !streamingText) {
                                useStreaming = false;
                                // Remove streaming message if added
                                if (streamingMsgAdded) {
                                    setMessages((prev) => prev.filter((m) => !m.isStreaming));
                                    streamingMsgAdded = false;
                                }
                            }
                        }
                    } catch {
                        useStreaming = false;
                        // Remove streaming message if added
                        if (streamingMsgAdded) {
                            setMessages((prev) => prev.filter((m) => !m.isStreaming));
                            streamingMsgAdded = false;
                        }
                    }

                    // Fallback to non-streaming endpoint if streaming failed
                    if (!useStreaming) {
                        const res = await fetch(`${API_BASE}/chat`, {
                            method: 'POST',
                            headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
                            body: JSON.stringify({ message: content, history: historyPayload, persona }),
                        });
                        const text = await res.text();
                        if (text && text.trim()) result = JSON.parse(text);
                        if (!res.ok) throw new Error(res.status === 401 ? 'Please sign in again.' : res.status === 403 ? 'Complete onboarding first.' : result.message || res.statusText || 'Server error');
                    }

                    const assistantMsg = processChatResult(result, streamingText);
                    
                    if (streamingMsgAdded) {
                        setMessages((prev) => {
                            const lastIdx = prev.length - 1;
                            if (lastIdx >= 0 && prev[lastIdx].isStreaming) {
                                const updated = [...prev];
                                updated[lastIdx] = assistantMsg;
                                return updated;
                            }
                            return [...prev, assistantMsg];
                        });
                    } else {
                        setMessages((prev) => [...prev, assistantMsg]);
                    }
                    
                    const nextMessages = [...messages, userMsg, assistantMsg];
                    const nextChats = (chatsRef.current || []).map((c) =>
                        c.id === activeChatIdRef.current
                            ? { ...c, messages: nextMessages, title: getChatTitleFromMessages(nextMessages), updatedAt: Date.now() }
                            : c
                    );
                    if (nextChats.length > 0) persistChats(nextChats);
                    if (result.shortlistNeedsConfirmation && Array.isArray(result.shortlistNeedsConfirmation) && result.shortlistNeedsConfirmation.length > 0) {
                        for (const item of result.shortlistNeedsConfirmation) {
                            const displayName = typeof item === 'object' && item && typeof (item as { displayName?: string }).displayName === 'string' ? (item as { displayName: string }).displayName : String((item as { displayName?: string })?.displayName ?? item ?? '');
                            const country = typeof item === 'object' && item && 'country' in item ? (item as { country?: string }).country : undefined;
                            const confirmContent = country ? `Are you talking about **${displayName}** (located in ${country})? Confirm to add to your shortlist.` : `Are you talking about **${displayName}**? Confirm to add to your shortlist.`;
                            setMessages((prev) => [...prev, { role: 'assistant', content: confirmContent, shortlistConfirm: { displayName, country } }]);
                        }
                    }
                } catch (err: unknown) {
                    const msg = err instanceof Error ? err.message : 'Something went wrong. Please try again.';
                    const errorMsg: ChatMessage = { role: 'assistant', content: msg };
                    setMessages((prev) => [...prev, errorMsg]);
                    const nextMessages = [...messages, userMsg, errorMsg];
                    const nextChats = (chatsRef.current || []).map((c) =>
                        c.id === activeChatIdRef.current
                            ? { ...c, messages: nextMessages, title: getChatTitleFromMessages(nextMessages), updatedAt: Date.now() }
                            : c
                    );
                    if (nextChats.length > 0) persistChats(nextChats);
                } finally {
                    setLoading(false);
                    try {
                        sessionStorage.removeItem(COUNSELLOR_PENDING_KEY);
                    } catch { /* ignore */ }
                }
            })();
        },
        [loading, messages, setMessages, persona, activeChatId, invalidateDashboard]
    );

    useEffect(() => {
        if (!activeChatId || !pendingPromptAfterEnsureChatRef.current || activeChatId !== createdChatIdForPendingRef.current) return;
        const content = pendingPromptAfterEnsureChatRef.current;
        pendingPromptAfterEnsureChatRef.current = null;
        createdChatIdForPendingRef.current = null;
        sendMessageWithPayload(content);
    }, [activeChatId, sendMessageWithPayload]);

    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages, loading]);

    useEffect(() => {
        if (!menuOpenId) return;
        const close = (e: MouseEvent) => {
            if (sidebarRef.current && !sidebarRef.current.contains(e.target as Node)) setMenuOpenId(null);
        };
        document.addEventListener('click', close);
        return () => document.removeEventListener('click', close);
    }, [menuOpenId]);

    useEffect(() => {
        if (!personaDropdownOpen) return;
        const close = (e: MouseEvent) => {
            if (personaDropdownRef.current && !personaDropdownRef.current.contains(e.target as Node)) setPersonaDropdownOpen(false);
        };
        document.addEventListener('click', close);
        return () => document.removeEventListener('click', close);
    }, [personaDropdownOpen]);

    const sendMessage = useCallback(() => {
        const text = input.trim();
        if (!text || loading) return;
        setInput('');
        sendMessageWithPayload(text);
    }, [input, loading, sendMessageWithPayload]);

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendMessage();
        }
    };

    const addOneToShortlist = useCallback(
        async (messageIndex: number, rec: RecommendationRec) => {
            setAddingOneShortlist({ messageIndex, universityId: rec.universityId });
            try {
                const res = await fetch(`${API_BASE}/chat/confirm-action`, {
                    method: 'POST',
                    headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
                    body: JSON.stringify({ actionType: 'shortlist', data: { universityId: rec.universityId, universityName: rec.university } }),
                });
                const result = await res.json();
                if (!res.ok) throw new Error(result.message || 'Failed to add to shortlist');
                setMessages((prev) =>
                    prev.map((msg, i) => {
                        if (i !== messageIndex || !msg.suggestedActions?.recommendations) return msg;
                        const nextShortlist = [...(msg.suggestedActions.shortlist || []), { university: rec.university, universityId: rec.universityId }];
                        const nextActions = {
                            ...msg.suggestedActions,
                            shortlist: nextShortlist,
                            showRecommendationCards: true,
                        };
                        return { ...msg, suggestedActions: nextActions };
                    })
                );
                invalidateDashboard(); // so dashboard stage can move 2 → 3 when shortlist gains an item
            } catch (err) {
                alert((err as Error).message || 'Failed to add to shortlist.');
            } finally {
                setAddingOneShortlist(null);
            }
        },
        [setMessages, invalidateDashboard]
    );

    const addAllToShortlist = useCallback(
        async (messageIndex: number, recs: RecommendationRec[]) => {
            if (recs.length === 0) return;
            setAddingAllForMsgIndex(messageIndex);
            const successful: Array<{ university: string; universityId: string }> = [];
            const failed: string[] = [];
            for (const rec of recs) {
                try {
                    const res = await fetch(`${API_BASE}/chat/confirm-action`, {
                        method: 'POST',
                        headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
                        body: JSON.stringify({ actionType: 'shortlist', data: { universityId: rec.universityId, universityName: rec.university } }),
                    });
                    await res.json().catch(() => ({}));
                    if (res.ok) {
                        successful.push({ university: rec.university, universityId: rec.universityId });
                    } else {
                        failed.push(rec.university);
                    }
                } catch {
                    failed.push(rec.university);
                }
            }
            if (successful.length > 0) {
                setMessages((prev) =>
                    prev.map((msg, i) =>
                        i === messageIndex && msg.suggestedActions?.recommendations?.length
                            ? {
                                  ...msg,
                                  suggestedActions: {
                                      ...msg.suggestedActions,
                                      shortlist: [...(msg.suggestedActions.shortlist || []), ...successful],
                                      showRecommendationCards: true,
                                  },
                              }
                            : msg
                    )
                );
                invalidateDashboard();
            }
            if (failed.length > 0) {
                alert(`Could not add to shortlist: ${failed.join(', ')}. ${successful.length > 0 ? 'The rest were added.' : ''}`);
            }
            setAddingAllForMsgIndex(null);
        },
        [setMessages, invalidateDashboard]
    );

    const addOneTodo = useCallback(
        async (messageIndex: number, task: { title: string; description?: string; taskType?: 'profile' | 'application'; university?: string; priority?: string }) => {
            setAddingTodo({ messageIndex, title: task.title, university: task.university });
            try {
                const res = await fetch(`${API_BASE}/chat/confirm-action`, {
                    method: 'POST',
                    headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        actionType: 'addTodo',
                        data: { title: task.title, description: task.description, taskType: task.taskType ?? 'profile', university: task.university, priority: task.priority },
                    }),
                });
                const result = await res.json();
                if (!res.ok) throw new Error(result.message || 'Failed to add task');
                setMessages((prev) =>
                    prev.map((msg, i) => {
                        if (i !== messageIndex || !msg.suggestedActions?.addTodos) return msg;
                        const nextTodos = msg.suggestedActions.addTodos.map((t) =>
                            t.title === task.title && (task.taskType !== 'application' || t.university === task.university) ? { ...t, added: true } : t
                        );
                        const nextActions = { ...msg.suggestedActions, addTodos: nextTodos };
                        return { ...msg, suggestedActions: nextActions };
                    })
                );
            } catch (err) {
                alert((err as Error).message || 'Failed to add task.');
            } finally {
                setAddingTodo(null);
            }
        },
        [setMessages]
    );

    const startNewChat = useCallback((overridePersona?: PersonaId) => {
        const p = overridePersona ?? persona;
        const newChat: Chat = {
            id: generateId(),
            title: 'New conversation',
            messages: [getWelcomeMessage(p)],
            persona: p,
            pinned: false,
            createdAt: Date.now(),
            updatedAt: Date.now(),
        };
        setChats((prev) => [...prev, newChat]);
        setActiveChatId(newChat.id);
        persistChats([...chats, newChat]);
        setMenuOpenId(null);
    }, [chats, persistChats, persona]);

    const switchChat = useCallback((id: string) => {
        setActiveChatId(id);
        setMenuOpenId(null);
    }, []);

    const deleteChat = useCallback(
        (id: string) => {
            setChats((prev) => {
                const next = prev.filter((c) => c.id !== id);
                persistChats(next);
                if (activeChatId === id) setActiveChatId(next[0]?.id ?? null);
                return next;
            });
            setMenuOpenId(null);
        },
        [activeChatId, persistChats]
    );

    const renameChat = useCallback(
        (id: string, title: string) => {
            const t = title.trim();
            if (!t) return;
            setChats((prev) => {
                const next = prev.map((c) => (c.id === id ? { ...c, title: t, updatedAt: Date.now() } : c));
                persistChats(next);
                return next;
            });
            setMenuOpenId(null);
            setEditingChatId(null);
            setEditingTitle('');
        },
        [persistChats]
    );

    const startRename = useCallback((chat: Chat) => {
        setEditingChatId(chat.id);
        setEditingTitle(chat.title);
        setMenuOpenId(null);
    }, []);

    const togglePin = useCallback(
        (id: string) => {
            setChats((prev) => {
                const next = prev.map((c) => (c.id === id ? { ...c, pinned: !c.pinned, updatedAt: Date.now() } : c));
                persistChats(next);
                return next;
            });
            setMenuOpenId(null);
        },
        [persistChats]
    );

    const sortedChats = [...chats].sort((a, b) => {
        if (a.pinned && !b.pinned) return -1;
        if (!a.pinned && b.pinned) return 1;
        return b.updatedAt - a.updatedAt;
    });

    const sendStarterPrompt = useCallback(
        (prompt: string) => {
            if (prompt.trim() && !loading) sendMessageWithPayload(prompt.trim());
        },
        [loading, sendMessageWithPayload]
    );

    return (
        <Layout>
            <ChatWaveBackground />
            <div className="flex h-screen w-full max-h-screen overflow-hidden bg-transparent">
                {/* Left sidebar – collapsible chat history, scrolls independently */}
                <aside
                    ref={sidebarRef}
                    className={`shrink-0 border-r border-gray-200 bg-white shadow-sm transition-all duration-200 ease-in-out overflow-hidden flex flex-col min-h-0 antialiased ${sidebarOpen ? 'w-[280px]' : 'w-0 border-r-0'}`}
                    aria-label="Chat history"
                >
                    {sidebarOpen && (
                        <>
                            <div className="shrink-0 p-3 border-b border-gray-200">
                                <span className="text-base font-semibold text-gray-900">Chats</span>
                            </div>
                            <button
                                type="button"
                                onClick={() => startNewChat()}
                                className="shrink-0 m-3 rounded-lg bg-blue-600 text-white px-4 py-2.5 text-sm font-medium hover:bg-blue-700 transition shadow-sm w-[calc(100%-1.5rem)]"
                            >
                                + New Chat
                            </button>
                            <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-2 space-y-1 custom-scrollbar">
                                {sortedChats.map((c) => (
                                    <div
                                        key={c.id}
                                        className={`group relative rounded-lg border-l-2 transition-all duration-200 ${c.id === activeChatId
                                            ? 'bg-blue-50 border-blue-600'
                                            : 'border-transparent hover:bg-gray-100'
                                            }`}
                                    >
                                        {editingChatId === c.id ? (
                                            <div className="px-3 py-2 space-y-2">
                                                <input
                                                    type="text"
                                                    value={editingTitle}
                                                    onChange={(e) => setEditingTitle(e.target.value)}
                                                    onKeyDown={(e) => {
                                                        if (e.key === 'Enter') renameChat(c.id, editingTitle);
                                                        if (e.key === 'Escape') { setEditingChatId(null); setEditingTitle(''); }
                                                    }}
                                                    className="w-full rounded border border-gray-300 px-2 py-1.5 text-sm text-gray-900 bg-white outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 antialiased"
                                                    autoFocus
                                                    aria-label="Rename chat"
                                                />
                                                <div className="flex gap-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => renameChat(c.id, editingTitle)}
                                                        className="px-2 py-1 text-xs font-medium bg-blue-600 text-white rounded hover:bg-blue-700"
                                                    >
                                                        Save
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => { setEditingChatId(null); setEditingTitle(''); }}
                                                        className="px-2 py-1 text-xs font-medium bg-gray-100 text-gray-700 rounded hover:bg-gray-200"
                                                    >
                                                        Cancel
                                                    </button>
                                                </div>
                                            </div>
                                        ) : (
                                            <>
                                                <button
                                                    type="button"
                                                    onClick={() => switchChat(c.id)}
                                                    className="w-full rounded-lg p-3 text-left min-h-[52px]"
                                                >
                                                    <span className="flex items-center gap-1.5">
                                                        {c.pinned && (
                                                            <span className="shrink-0 text-gray-500" aria-label="Pinned">
                                                                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}><path d="M16 12V4h1V2H7v2h1v8l-2 2v2h5.2v6h1.6v-6H18v-2l-2-2z" /></svg>
                                                            </span>
                                                        )}
                                                        <span className="block truncate font-medium text-gray-900 text-sm pr-8" title={c.title}>{c.title}</span>
                                                    </span>
                                                    <span className="text-xs text-gray-500 mt-1 block">{formatChatTime(c.updatedAt)}</span>
                                                </button>
                                                <div className="absolute right-2 top-2 opacity-0 group-hover:opacity-100 transition-opacity flex items-center">
                                                    <button
                                                        type="button"
                                                        onClick={(e) => { e.stopPropagation(); setMenuOpenId(menuOpenId === c.id ? null : c.id); }}
                                                        className="p-1.5 rounded-md hover:bg-gray-100 text-gray-500"
                                                        aria-label="Chat options"
                                                    >
                                                        <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><circle cx="12" cy="6" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="12" cy="18" r="1.5" /></svg>
                                                    </button>
                                                </div>
                                                {menuOpenId === c.id && (
                                                    <div className="absolute right-2 top-10 z-20 rounded-lg border border-gray-200 bg-white shadow-lg py-1 min-w-[160px]">
                                                        <button
                                                            type="button"
                                                            onClick={() => togglePin(c.id)}
                                                            className="w-full px-3 py-2 text-left text-sm text-gray-900 hover:bg-gray-100 flex items-center gap-2"
                                                        >
                                                            <svg className="w-4 h-4 shrink-0 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}><path d="M16 12V4h1V2H7v2h1v8l-2 2v2h5.2v6h1.6v-6H18v-2l-2-2z" /></svg>
                                                            {c.pinned ? 'Unpin' : 'Pin chat'}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => startRename(c)}
                                                            className="w-full px-3 py-2 text-left text-sm text-gray-900 hover:bg-gray-100 flex items-center gap-2"
                                                        >
                                                            <svg className="w-4 h-4 shrink-0 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" /></svg>
                                                            Rename
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => { setMenuOpenId(null); setDeleteConfirmChat({ id: c.id, title: c.title }); }}
                                                            className="w-full px-3 py-2 text-left text-sm text-red-600 hover:bg-gray-100 flex items-center gap-2"
                                                        >
                                                            <svg className="w-4 h-4 shrink-0 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                                                            Delete
                                                        </button>
                                                    </div>
                                                )}
                                            </>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </>
                    )}
                </aside>

                {/* Main chat area – scrolls independently from sidebar */}
                <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden antialiased">
                    {/* Top header – sidebar toggle + logo + persona dropdown (no badge) */}
                    <header className="shrink-0 flex items-center justify-between px-4 sm:px-6 py-4 border-b border-gray-200 bg-white gap-2">
                        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                            <button
                                type="button"
                                onClick={() => setSidebarOpen((o) => !o)}
                                className="shrink-0 p-2 rounded-lg hover:bg-gray-100 text-gray-600 transition"
                                aria-label={sidebarOpen ? 'Collapse sidebar' : 'Open sidebar'}
                            >
                                {sidebarOpen ? (
                                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 19l-7-7 7-7m8 14l-7-7 7-7" /></svg>
                                ) : (
                                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" /></svg>
                                )}
                            </button>
                            <div className="relative min-w-0" ref={personaDropdownRef}>
                                <button
                                    type="button"
                                    onClick={() => setPersonaDropdownOpen((o) => !o)}
                                    className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 hover:bg-gray-100 text-left transition"
                                    aria-expanded={personaDropdownOpen}
                                    aria-haspopup="listbox"
                                >
                                    <span className="text-xl font-bold text-gray-900 truncate">{PERSONAS[persona].label}</span>
                                    <svg className="w-4 h-4 text-gray-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                                </button>
                                {personaDropdownOpen && (
                                    <div className="absolute left-0 top-full mt-1 z-40 rounded-lg border border-gray-200 bg-white shadow-lg py-1 min-w-[180px]">
                                        {(Object.keys(PERSONAS) as PersonaId[]).map((id) => (
                                            <button
                                                key={id}
                                                type="button"
                                                onClick={() => {
                                                    if (id === persona) {
                                                        setPersonaDropdownOpen(false);
                                                        return;
                                                    }
                                                    setPersona(id);
                                                    setPersonaDropdownOpen(false);
                                                    if (showWelcome) {
                                                        updateActiveChat((chat) => ({
                                                            ...chat,
                                                            messages: [getWelcomeMessage(id)],
                                                            persona: id,
                                                            title: 'New conversation',
                                                        }));
                                                    } else {
                                                        startNewChat(id);
                                                    }
                                                }}
                                                className={`w-full px-4 py-2.5 text-left text-sm font-medium transition ${id === persona ? 'bg-blue-50 text-blue-700' : 'text-gray-900 hover:bg-gray-100'}`}
                                            >
                                                {PERSONAS[id].label}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    </header>

                    {/* Message area */}
                    <div className="flex-1 overflow-y-auto p-4 min-h-0 custom-scrollbar">
                        {loadingHistory ? (
                            <div className="flex items-center justify-center h-full text-gray-600 font-normal antialiased">Loading...</div>
                        ) : showWelcome ? (
                            <div className="max-w-2xl mx-auto pt-8 pb-4 text-center antialiased">
                                <h2 className="text-3xl sm:text-4xl font-bold text-gray-900 mb-2">{PERSONAS[persona].welcomeHeading}</h2>
                                <p className="text-base text-gray-600 leading-relaxed">{PERSONAS[persona].welcomeSub}</p>
                            </div>
                        ) : (
                            <div className="max-w-3xl mx-auto flex flex-col gap-4">
                                {messages.map((msg, idx) => (
                                    <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                                        <div
                                            className={`rounded-2xl shadow-sm ${msg.role === 'assistant'
                                                ? 'mr-auto max-w-3xl bg-blue-50 p-4 text-gray-900'
                                                : 'ml-auto max-w-2xl bg-blue-600 px-4 py-3 text-white'
                                                }`}
                                        >
                                            {msg.role === 'assistant' && msg.thoughtProcess && <ThinkingProcessSection text={msg.thoughtProcess} />}
                                            {msg.role === 'assistant' && msg.groundingMetadata && <SourcesSection metadata={msg.groundingMetadata} />}
                                            <MessageContentWithBlockSpacing content={msg.content} />
                                            {msg.role === 'assistant' && msg.followUp && (
                                                <FollowUpSection followUp={msg.followUp} followUpPrompt={msg.followUpPrompt} onUse={(text) => sendMessageWithPayload(text)} />
                                            )}
                                            {msg.meta && msg.meta.length > 0 && (
                                                <ul className="mt-2 space-y-1 text-sm text-gray-600 leading-relaxed antialiased">
                                                    {msg.meta.map((m, i) => <li key={i}>• {m}</li>)}
                                                </ul>
                                            )}
                                            {msg.shortlistConfirm && (
                                                <div className="mt-3 pt-3 border-t border-gray-200 antialiased">
                                                    <button
                                                        type="button"
                                                        onClick={async () => {
                                                            const { displayName, country } = msg.shortlistConfirm!;
                                                            try {
                                                                const res = await fetch(`${API_BASE}/shortlist/add-from-message`, {
                                                                    method: 'POST',
                                                                    headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
                                                                    body: JSON.stringify({ confirmed: true, displayName, country }),
                                                                });
                                                                const data = await res.json().catch(() => ({}));
                                                                if (res.ok && data.added) {
                                                                    setMessages((prev) => [...prev, { role: 'assistant', content: data.message || `${displayName} has been added to your shortlist.` }]);
                                                                    setMessages((prev) => prev.map((m, i) => (i === idx ? { ...m, shortlistConfirm: null } : m)));
                                                                    invalidateDashboard();
                                                                } else if (data.alreadyShortlisted) {
                                                                    setMessages((prev) => [...prev, { role: 'assistant', content: data.message || `${displayName} is already in your shortlist.` }]);
                                                                    setMessages((prev) => prev.map((m, i) => (i === idx ? { ...m, shortlistConfirm: null } : m)));
                                                                    invalidateDashboard();
                                                                } else {
                                                                    setMessages((prev) => [...prev, { role: 'assistant', content: data.message || 'Could not add to shortlist.' }]);
                                                                }
                                                            } catch {
                                                                setMessages((prev) => [...prev, { role: 'assistant', content: 'Failed to add to shortlist. Please try again.' }]);
                                                            }
                                                        }}
                                                        className="px-4 py-2.5 text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors"
                                                    >
                                                        Add to Shortlist
                                                    </button>
                                                </div>
                                            )}
                                            {msg.addRemainingConfirm && (
                                                <div className="mt-3 pt-3 border-t border-gray-200 antialiased flex flex-wrap gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={async () => {
                                                            const { toDashboard, university, msgIdx, tasks } = msg.addRemainingConfirm!;
                                                            const taskType = toDashboard ? 'profile' : 'application';
                                                            let added = 0;
                                                            try {
                                                                for (const t of tasks) {
                                                                    const res = await fetch(`${API_BASE}/chat/confirm-action`, {
                                                                        method: 'POST',
                                                                        headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
                                                                        body: JSON.stringify({
                                                                            actionType: 'addTodo',
                                                                            data: { title: t.title, description: t.description, taskType, university: toDashboard ? undefined : (t.university ?? university), priority: t.priority },
                                                                        }),
                                                                    });
                                                                    const data = await res.json().catch(() => ({}));
                                                                    if (res.ok && data.message) added += 1;
                                                                }
                                                                const where = toDashboard ? 'dashboard' : (university ? `${university} application` : '');
                                                                setMessages((prev) => prev.map((m, i) => (i === idx ? { ...m, content: `Done. I've added ${added} task(s) to your ${where}.`, addRemainingConfirm: null } : m)));
                                                                setMessages((prev) => prev.map((m, i) => {
                                                                    if (i !== msgIdx || !m.suggestedActions?.addTodos) return m;
                                                                    const nextTodos = m.suggestedActions.addTodos.map((t) => {
                                                                        const title = typeof t === 'string' ? t : t.title;
                                                                        const tUni = typeof t === 'object' && t && 'university' in t ? (t as { university?: string }).university : undefined;
                                                                        const wasAdded = tasks.some((r) => r.title === title && (taskType !== 'application' || (r.university ?? university) === tUni));
                                                                        return wasAdded ? { ...(typeof t === 'object' ? t : { title: t }), added: true } : t;
                                                                    });
                                                                    return { ...m, suggestedActions: { ...m.suggestedActions, addTodos: nextTodos } };
                                                                }));
                                                            } catch {
                                                                setMessages((prev) => prev.map((m, i) => (i === idx ? { ...m, content: 'Failed to add one or more tasks. Please try again.', addRemainingConfirm: null } : m)));
                                                            }
                                                        }}
                                                        className="px-4 py-2.5 text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors"
                                                    >
                                                        Add all
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setMessages((prev) => prev.map((m, i) => (i === idx ? { ...m, content: 'Cancelled.', addRemainingConfirm: null } : m)))}
                                                        className="px-4 py-2.5 text-sm font-medium bg-gray-200 hover:bg-gray-300 text-gray-800 rounded-lg transition-colors"
                                                    >
                                                        Cancel
                                                    </button>
                                                </div>
                                            )}
                                            {msg.suggestedActions?.addTodos && msg.suggestedActions.addTodos.length > 0 && !/added.*to your|I've added|added \d+ task/i.test(msg.content) && !msg.addRemainingConfirm && (
                                                <div className="mt-4 pt-3 border-t border-gray-200 antialiased">
                                                    <p className="text-base font-medium text-gray-900 mb-2">Suggested tasks:</p>
                                                    <ul className="space-y-2 mb-2">
                                                        {msg.suggestedActions.addTodos.map((t) => {
                                                            const isAdded = !!t.added;
                                                            const isAdding = !isAdded && addingTodo?.messageIndex === idx && addingTodo?.title === t.title && (t.taskType === 'application' ? addingTodo?.university === t.university : !addingTodo?.university);
                                                            return (
                                                                <li key={`${t.title}-${t.university ?? ''}`} className="flex flex-wrap items-center gap-2">
                                                                    <span className="text-sm text-gray-700 flex-1 min-w-0">{t.title}</span>
                                                                    <span className="flex gap-1 shrink-0">
                                                                        {isAdded ? (
                                                                            <span className="px-3 py-1.5 text-xs font-medium bg-gray-200 text-gray-600 rounded-lg cursor-default">Added</span>
                                                                        ) : t.taskType === 'application' && t.university ? (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => addOneTodo(idx, { title: t.title, description: t.description, taskType: 'application', university: t.university, priority: t.priority })}
                                                                                disabled={isAdding}
                                                                                className="px-3 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg disabled:opacity-70"
                                                                            >
                                                                                {isAdding ? 'Adding...' : `Add to ${t.university.split(',')[0].trim()}`}
                                                                            </button>
                                                                        ) : (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => addOneTodo(idx, { title: t.title, description: t.description, taskType: 'profile', priority: t.priority })}
                                                                                disabled={isAdding}
                                                                                className="px-3 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg disabled:opacity-70"
                                                                            >
                                                                                {isAdding ? 'Adding...' : 'Add to dashboard'}
                                                                            </button>
                                                                        )}
                                                                    </span>
                                                                </li>
                                                            );
                                                        })}
                                                    </ul>
                                                    <p className="text-sm text-gray-500">Tasks are saved to your Dashboard or to the university&apos;s Application Hub when you click the button.</p>
                                                </div>
                                            )}
                                            {msg.suggestedActions?.shortlist && msg.suggestedActions.shortlist.length > 0 && (
                                                <div className="mt-6 pt-4 border-t border-gray-200">
                                                    <p className="text-base text-gray-700 mb-3">Shortlisted successfully. Go to your University shortlist page to review and decide.</p>
                                                    <button
                                                        type="button"
                                                        onClick={() => navigate('/shortlist')}
                                                        className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors"
                                                    >
                                                        View shortlist
                                                    </button>
                                                </div>
                                            )}
                                            {msg.suggestedActions?.showRecommendationCards && msg.suggestedActions?.recommendations && msg.suggestedActions.recommendations.length > 0 && (
                                                <div className="mt-6 space-y-4 pt-4 border-t border-gray-200">
                                                    <div className="flex items-center justify-between gap-3 flex-wrap">
                                                        <p className="text-xl font-semibold text-gray-900">University Recommendations</p>
                                                        <div className="flex items-center gap-2">
                                                            <button
                                                                type="button"
                                                                onClick={() => addAllToShortlist(idx, msg.suggestedActions!.recommendations!)}
                                                                disabled={addingAllForMsgIndex === idx}
                                                                className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 transition-colors"
                                                            >
                                                                {addingAllForMsgIndex === idx ? 'Adding...' : 'Add all to shortlist'}
                                                            </button>
                                                            {msg.suggestedActions.recommendations.length >= 2 && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => { setComparisonRecs(msg.suggestedActions!.recommendations!); setShowComparisonModal(true); }}
                                                                    className="px-4 py-2 text-sm font-medium border border-blue-600 text-blue-600 rounded-lg hover:bg-blue-50 transition-colors"
                                                                >
                                                                    Compare
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <div className="space-y-4">
                                                        {msg.suggestedActions.recommendations.map((rec) => (
                                                            <div key={rec.universityId} className="p-6 rounded-xl border border-gray-200 bg-white shadow-sm hover:shadow-md transition-shadow mb-4">
                                                                <h4 className="text-xl font-bold text-gray-900 mb-3">{rec.university}</h4>
                                                                <div className="flex flex-wrap items-center gap-3 mb-4">
                                                                    <span className={`px-3 py-1 rounded-full text-sm font-medium ${rec.category === 'Dream' ? 'bg-blue-100 text-blue-700' : rec.category === 'Target' ? 'bg-indigo-100 text-indigo-700' : 'bg-green-100 text-green-700'}`}>{rec.category}</span>
                                                                    <span className="text-sm text-gray-600">Fit: {rec.fitScore}/100</span>
                                                                    <span className="text-gray-400" aria-hidden>•</span>
                                                                    <span className="text-sm text-gray-600">Acceptance: {rec.acceptanceChance}</span>
                                                                    <span className="text-gray-400" aria-hidden>•</span>
                                                                    <span className="text-sm text-gray-600">Cost: {rec.costLevel}</span>
                                                                </div>
                                                                <p className="text-gray-700 leading-relaxed mb-4">{rec.whyItFits}</p>
                                                                {rec.risks && rec.risks.length > 0 && (
                                                                    <>
                                                                        <p className="font-semibold text-gray-900 mb-2">Key Considerations</p>
                                                                        <ul className="space-y-1 text-sm text-gray-600 leading-relaxed">
                                                                            {rec.risks.map((r, ri) => (
                                                                                <li key={ri}>• {r}</li>
                                                                            ))}
                                                                        </ul>
                                                                        <div className="mt-4" />
                                                                    </>
                                                                )}
                                                                {(() => {
                                                                    const inShortlist = msg.suggestedActions?.shortlist?.some((s) => s.universityId === rec.universityId);
                                                                    return inShortlist ? (
                                                                        <div className="w-full py-3 rounded-lg bg-gray-100 text-gray-600 font-medium flex items-center justify-center gap-2">
                                                                            <span>Added</span>
                                                                            <button type="button" onClick={() => navigate('/shortlist')} className="text-blue-600 hover:underline">View shortlist</button>
                                                                        </div>
                                                                    ) : (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => addOneToShortlist(idx, rec)}
                                                                            disabled={addingOneShortlist?.messageIndex === idx && addingOneShortlist?.universityId === rec.universityId}
                                                                            className="w-full py-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium transition-colors disabled:opacity-70"
                                                                        >
                                                                            {addingOneShortlist?.messageIndex === idx && addingOneShortlist?.universityId === rec.universityId ? 'Adding...' : 'Add to Shortlist'}
                                                                        </button>
                                                                    );
                                                                })()}
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                ))}
                                {loading && (
                                    <div className="flex justify-start">
                                        <div className="mr-auto max-w-3xl rounded-2xl bg-blue-50 p-4 shadow-sm flex items-center gap-2 text-base text-gray-600">
                                            <span className="w-2 h-2 bg-blue-600 rounded-full animate-pulse" aria-hidden />
                                            Thinking...
                                        </div>
                                    </div>
                                )}
                                <div ref={messagesEndRef} />
                            </div>
                        )}
                    </div>

                    {/* Starter prompts (above input when welcome) */}
                    {showWelcome && (
                        <div className="shrink-0 px-4 pb-6 antialiased">
                            <div className="max-w-2xl mx-auto grid grid-cols-2 gap-3 mb-6">
                                {QUICK_PROMPTS[persona].map((prompt) => (
                                    <button
                                        key={prompt.label}
                                        type="button"
                                        onClick={() => sendStarterPrompt(prompt.label)}
                                        disabled={loading}
                                        className="rounded-lg border border-gray-200 bg-white p-4 text-sm font-medium text-gray-700 hover:border-blue-500 hover:shadow-md transition-all cursor-pointer text-left disabled:opacity-60 flex items-center gap-3"
                                    >
                                        <span className="flex-shrink-0 w-10 h-10 rounded-lg bg-blue-50 flex items-center justify-center">
                                            <QuickPromptIcon icon={prompt.icon} />
                                        </span>
                                        <span>{prompt.label}</span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Input bar – text input, dictate (mic), send (same logic as onboarding: speak then click Send) */}
                    <div className="shrink-0 border-t border-gray-200 bg-white p-4 antialiased">
                        <div className="max-w-3xl mx-auto flex items-end gap-2 rounded-2xl border border-gray-300 bg-gray-100 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/30 pl-4 pr-2 py-2">
                            <textarea
                                ref={inputRef}
                                value={input}
                                onChange={(e) => {
                                    setInput(e.target.value);
                                    const el = e.target;
                                    el.style.height = 'auto';
                                    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
                                }}
                                onKeyDown={handleKeyDown}
                                placeholder="Ask about universities, documents, timelines, or next steps..."
                                rows={1}
                                className="flex-1 min-h-[44px] max-h-[240px] py-2.5 px-2 text-base text-gray-900 placeholder-gray-500 bg-transparent resize-none overflow-hidden outline-none border-0"
                                aria-label="Message"
                                style={{ overflow: 'hidden' }}
                                disabled={loading}
                            />
                            {voice.isSupported && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (voice.isListening) voice.stopListening();
                                        else voice.startListening();
                                    }}
                                    className={`group relative shrink-0 w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                                        voice.isListening ? 'bg-red-100 text-red-600 hover:bg-red-200' : 'text-gray-600 hover:bg-gray-200 hover:text-gray-900'
                                    }`}
                                    aria-label="Dictate"
                                >
                                    <span className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 px-2.5 py-1 rounded-md bg-gray-800 text-white text-xs font-medium whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity shadow-lg">
                                        Dictate
                                    </span>
                                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" /><path d="M19 10v2a7 7 0 0 1-14 0v-2" /><line x1="12" y1="19" x2="12" y2="23" /><line x1="8" y1="23" x2="16" y2="23" /></svg>
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => sendMessage()}
                                disabled={loading || !input.trim()}
                                className="group relative shrink-0 w-9 h-9 rounded-full bg-white border border-gray-300 flex items-center justify-center text-gray-900 shadow-sm hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                                aria-label="Send"
                            >
                                <span className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 px-2.5 py-1 rounded-md bg-gray-800 text-white text-xs font-medium whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity shadow-lg">
                                    Send
                                </span>
                                <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M12 4l-8 8h5v8h6v-8h5L12 4z" /></svg>
                            </button>
                        </div>
                    </div>
                </main>
            </div>

            {deleteConfirmChat && (
                <DeleteChatModal
                    chatTitle={deleteConfirmChat.title}
                    onClose={() => setDeleteConfirmChat(null)}
                    onConfirm={() => { deleteChat(deleteConfirmChat.id); setDeleteConfirmChat(null); }}
                />
            )}
            {showComparisonModal && comparisonRecs.length > 0 && (
                <ComparisonModal recs={comparisonRecs} onClose={() => { setShowComparisonModal(false); setComparisonRecs([]); }} />
            )}

            <style>{`
        .custom-scrollbar::-webkit-scrollbar { width: 6px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: hsl(var(--muted)); border-radius: 10px; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: hsl(var(--border)); border-radius: 10px; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: hsl(var(--muted-foreground) / 0.4); }
      `}</style>
        </Layout>
    );
};

export default CounsellorPage;
