import { NextRequest } from "next/server";
import {
  GoogleGenerativeAI,
  type EnhancedGenerateContentResponse,
  type GroundingMetadata,
} from "@google/generative-ai";

// Basic in-memory rate limiter (best-effort; per-instance only)
const windowMs = 60_000; // 1 minute
const maxPerWindow = 10; // 10 requests per IP per minute
const ipBuckets = new Map<string, { count: number; resetAt: number }>();

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    // Rate limit by IP (best-effort)
    const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
    const now = Date.now();
    const bucket = ipBuckets.get(ip);
    if (!bucket || now > bucket.resetAt) {
      ipBuckets.set(ip, { count: 1, resetAt: now + windowMs });
    } else {
      bucket.count += 1;
      if (bucket.count > maxPerWindow) {
        const retryAfter = Math.ceil((bucket.resetAt - now) / 1000);
        return new Response(JSON.stringify({ reply: "请求过于频繁，请稍后再试。" }), {
          status: 429,
          headers: {
            "Content-Type": "application/json",
            "Retry-After": String(retryAfter),
          },
        });
      }
    }

    const { prompt } = (await req.json()) as { prompt?: string };
    const content = (prompt ?? "").trim();

    if (!content) {
      return Response.json({ reply: "请输入内容后再发送。" }, { status: 400 });
    }

    // Limit prompt length to mitigate abuse & cost
    const MAX_PROMPT_CHARS = Number(process.env.MAX_PROMPT_CHARS || 4000);
    if (content.length > MAX_PROMPT_CHARS) {
      return Response.json(
        { reply: `输入过长，最大允许 ${MAX_PROMPT_CHARS} 个字符。` },
        { status: 413 }
      );
    }

    const apiKey = process.env.GOOGLE_API_KEY;
    if (!apiKey) {
      return Response.json(
        { reply: "后端未配置 GOOGLE_API_KEY，请先在 .env.local 中设置。" },
        { status: 500 }
      );
    }

    const preferred = process.env.GEMINI_MODEL || "gemini-1.5-pro";
    const fallbacks = [
      "gemini-2.0-flash",
      "gemini-1.5-flash-8b",
      "gemini-1.5-flash",
    ];

    const genAI = new GoogleGenerativeAI(apiKey);

    async function generateWith(modelName: string) {
      const model = genAI.getGenerativeModel({ model: modelName });
      const enableSearch = String(process.env.ENABLE_SEARCH ?? "true").toLowerCase() === "true";
      const result = await model.generateContent({
        contents: [
          {
            role: "user",
            parts: [{ text: content }],
          },
        ],
        // Use Google Search retrieval tool when enabled
        ...(enableSearch ? { tools: [{ googleSearchRetrieval: {} }] } : {}),
      });

      const text = result.response.text();
      const resp: EnhancedGenerateContentResponse = result.response as EnhancedGenerateContentResponse;
      const firstCandidate = resp.candidates?.[0];
      const gm: GroundingMetadata | undefined = firstCandidate?.groundingMetadata;

      const citationUris: string[] =
        firstCandidate?.citationMetadata?.citationSources
          ?.map((c) => c.uri)
          .filter((u): u is string => Boolean(u)) ?? [];

      const chunkUris: string[] =
        gm?.groundingChunks
          ?.map((ch) => ch.web?.uri)
          .filter((u): u is string => Boolean(u)) ?? [];

      const all = Array.from(new Set<string>([...citationUris, ...chunkUris]));
      return { text, citations: all, grounding: gm };
    }

    try {
      const { text, citations, grounding } = await generateWith(preferred);
      const dev = process.env.NODE_ENV !== "production";
      const body = { reply: text, model: preferred, citations, search: true as const, dev, ...(dev && { grounding }) };
      return Response.json(body);
    } catch (err) {
      type HttpLike = { status?: number; message?: string };
      const httpErr = err as HttpLike;
      const message = String(httpErr?.message ?? err);
      const isQuota = httpErr?.status === 429 || /Too Many Requests|quota/i.test(message);
      if (!isQuota) throw err;

      for (const m of fallbacks) {
        try {
          const { text, citations, grounding } = await generateWith(m);
          const dev = process.env.NODE_ENV !== "production";
          const body = { reply: text, model: m, citations, note: `使用备用模型：${m}` as const, search: true as const, dev, ...(dev && { grounding }) };
          return Response.json(body);
        } catch {
          // try next
        }
      }
      throw err;
    }
  } catch (e: unknown) {
    const dev = process.env.NODE_ENV !== "production";
    const maybe = e as { message?: string; statusText?: string; toString?: () => string };
    const msg = maybe?.message || maybe?.statusText || (typeof maybe?.toString === "function" ? maybe.toString() : undefined) || "服务端处理失败。";
    const publicMsg = dev ? `错误：${msg}` : "服务暂时不可用，请稍后再试。";
    return Response.json({ reply: publicMsg }, { status: 500 });
  }
}
