import { ConverseCommand, ConverseStreamCommand } from '@aws-sdk/client-bedrock-runtime';
import { getBedrockRuntimeClient } from './awsClients.js';

type RequestPayload = {
    contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>;
    systemInstruction?: string;
    generationConfig?: Record<string, unknown>;
    tools?: unknown[];
};

type ModelResponse = {
    response: {
        candidates: Array<{
            content: { parts: Array<{ text: string }> };
            finishReason?: string;
            groundingMetadata?: unknown;
        }>;
        usageMetadata?: {
            promptTokenCount?: number;
            candidatesTokenCount?: number;
            totalTokenCount?: number;
        };
    };
};

const DEFAULT_CHAT_MODEL = 'anthropic.claude-3-5-sonnet-20240620-v1:0';
const DEFAULT_CHAT_FALLBACK_MODEL = 'anthropic.claude-3-haiku-20240307-v1:0';

class BedrockModelAdapter {
    constructor(private readonly modelId: string) {}

    async generateContent(payload: RequestPayload): Promise<ModelResponse> {
        const client = getBedrockRuntimeClient();
        const messages = normalizeMessagesForBedrock(payload.contents);
        const command = new ConverseCommand({
            modelId: this.modelId,
            system: payload.systemInstruction ? [{ text: payload.systemInstruction }] : undefined,
            messages: messages.map((msg) => ({
                role: msg.role === 'model' ? 'assistant' : 'user',
                content: msg.parts.map((p) => ({ text: p.text })),
            })),
            inferenceConfig: {
                maxTokens: Number(payload.generationConfig?.maxOutputTokens || 1200),
                temperature: Number(payload.generationConfig?.temperature ?? 0.5),
                topP: Number(payload.generationConfig?.topP ?? 0.9),
            },
        });
        const out = await client.send(command);
        const textParts = (out.output?.message?.content || [])
            .map((part: any) => part?.text || '')
            .filter(Boolean);
        const text = textParts.join('');

        return {
            response: {
                candidates: [{
                    content: { parts: [{ text }] },
                    finishReason: String(out.stopReason || ''),
                    groundingMetadata: undefined,
                }],
                usageMetadata: {
                    promptTokenCount: out.usage?.inputTokens,
                    candidatesTokenCount: out.usage?.outputTokens,
                    totalTokenCount: (out.usage?.inputTokens || 0) + (out.usage?.outputTokens || 0),
                },
            },
        };
    }

    async generateContentStream(payload: RequestPayload): Promise<{ stream: AsyncGenerator<any> }> {
        const client = getBedrockRuntimeClient();
        const messages = normalizeMessagesForBedrock(payload.contents);
        const command = new ConverseStreamCommand({
            modelId: this.modelId,
            system: payload.systemInstruction ? [{ text: payload.systemInstruction }] : undefined,
            messages: messages.map((msg) => ({
                role: msg.role === 'model' ? 'assistant' : 'user',
                content: msg.parts.map((p) => ({ text: p.text })),
            })),
            inferenceConfig: {
                maxTokens: Number(payload.generationConfig?.maxOutputTokens || 1200),
                temperature: Number(payload.generationConfig?.temperature ?? 0.5),
                topP: Number(payload.generationConfig?.topP ?? 0.9),
            },
        });

        const out = await client.send(command);
        const eventStream = out.stream;

        async function* toLegacyStream() {
            if (!eventStream) return;
            for await (const event of eventStream) {
                const text = event.contentBlockDelta?.delta?.text;
                if (!text) continue;
                yield {
                    candidates: [{
                        content: {
                            parts: [{ text }],
                        },
                    }],
                };
            }
        }

        return { stream: toLegacyStream() };
    }
}

function normalizeMessagesForBedrock(
    raw: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>
): Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> {
    const cleaned = raw
        .map((m) => ({
            role: m.role,
            parts: (m.parts || []).filter((p) => typeof p?.text === 'string' && p.text.trim().length > 0),
        }))
        .filter((m) => m.parts.length > 0);

    // Bedrock requires the first message to be from the user.
    const firstUserIdx = cleaned.findIndex((m) => m.role === 'user');
    if (firstUserIdx === -1) {
        return [{ role: 'user', parts: [{ text: 'Continue.' }] }];
    }

    const trimmed = cleaned.slice(firstUserIdx);
    return trimmed.length > 0 ? trimmed : [{ role: 'user', parts: [{ text: 'Continue.' }] }];
}

export const getChatModelPrimaryId = (): string => process.env.BEDROCK_MODEL_ID || DEFAULT_CHAT_MODEL;

export const getChatModelPrimary = () => new BedrockModelAdapter(getChatModelPrimaryId());

export const getChatModelFallback = () =>
    new BedrockModelAdapter(process.env.BEDROCK_FALLBACK_MODEL_ID || DEFAULT_CHAT_FALLBACK_MODEL);

export const getChatModel = () => getChatModelPrimary();

export const getDiscoverModelPrimaryId = (): string =>
    process.env.BEDROCK_DISCOVER_MODEL_ID || process.env.BEDROCK_MODEL_ID || DEFAULT_CHAT_MODEL;

export const getAiSearchModelPrimaryId = (): string =>
    process.env.BEDROCK_AI_SEARCH_MODEL_ID || process.env.BEDROCK_MODEL_ID || DEFAULT_CHAT_MODEL;

export const getDiscoverModel = () => new BedrockModelAdapter(getDiscoverModelPrimaryId());

export const getAiSearchModel = () => new BedrockModelAdapter(getAiSearchModelPrimaryId());

export const getGenerativeModelByIdForAiSearch = (modelId: string) => new BedrockModelAdapter(modelId);

export function isTransientModelError(err: any): boolean {
    const msg = String(err?.message ?? '').toLowerCase();
    return msg.includes('throttl') || msg.includes('timed out') || msg.includes('network');
}

export function isModelNotFound(err: any): boolean {
    const msg = String(err?.message ?? '').toLowerCase();
    const code = String(err?.name ?? err?.code ?? '').toLowerCase();
    return code.includes('notfound') || (msg.includes('model') && msg.includes('not found'));
}

export const getGroundingTools = (): unknown[] => {
    return [];
};

export const summarizeHistory = async (
    messages: Array<{ role: 'user' | 'model'; content: string }>
): Promise<string> => {
    if (messages.length <= 10) return '';
    const oldestMessages = messages.slice(0, 8);
    const summaryPrompt = `Summarize this conversation in 2 sentences, focusing on key decisions and context:\n\n${oldestMessages
        .map((m) => `${m.role}: ${m.content}`)
        .join('\n')}\n\nSummary:`;
    try {
        const model = getChatModelPrimary();
        const result = await model.generateContent({
            contents: [{ role: 'user', parts: [{ text: summaryPrompt }] }],
            generationConfig: { maxOutputTokens: 300, temperature: 0.2 },
        });
        return result.response.candidates?.[0]?.content?.parts?.[0]?.text || '';
    } catch (error: any) {
        console.error('Error summarizing history:', error);
        return '';
    }
};

// Trim history to last 4 messages (2 user, 2 model) - reduced to save tokens
export const trimChatHistory = (
    history: Array<{ role: 'user' | 'model'; content: string }>
): Array<{ role: 'user' | 'model'; content: string }> => {
    const maxMessages = Number(process.env.CHAT_MAX_RECENT_HISTORY || 4);
    return history.slice(-maxMessages);
};

/** Counsellor: keep last 10 turns (20 messages), filter out system for model compatibility. */
export const trimChatHistoryForCounsellor = (
    history: Array<{ role: 'user' | 'model' | 'system'; content: string }>
): Array<{ role: 'user' | 'model'; content: string }> => {
    const nonSystem = history.filter((h) => h.role !== 'system') as Array<{ role: 'user' | 'model'; content: string }>;
    return nonSystem.slice(-20);
};
