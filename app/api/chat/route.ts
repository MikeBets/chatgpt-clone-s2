import { NextRequest } from "next/server";
import { GoogleGenerativeAI } from "@google/generative-ai";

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
        ...(enableSearch ? { tools: [{ googleSearch: {} }] } : {}),
      });

      const text = result.response.text();
      const gm = (result.response as any)?.candidates?.[0]?.groundingMetadata;
      const primary: string[] = (gm?.citations || [])
        .map((c: any) => c?.uri || c?.source?.uri)
        .filter(Boolean);
      const chunkUris: string[] = (gm?.groundingChunks || [])
        .map((ch: any) => ch?.web?.uri || ch?.web?.url || ch?.uri || ch?.metadata?.url)
        .filter(Boolean);
      const supportUris: string[] = (gm?.groundingSupports || [])
        .map((s: any) => s?.support?.segments?.[0]?.source?.web?.uri || s?.support?.segments?.[0]?.source?.web?.url)
        .filter(Boolean);
      const all = Array.from(new Set<string>([...primary, ...chunkUris, ...supportUris]));
      return { text, citations: all, grounding: gm } as { text: string; citations: string[]; grounding?: any };
    }

    try {
      const { text, citations, grounding } = await generateWith(preferred);
      const dev = process.env.NODE_ENV !== "production";
      const body: any = { reply: text, model: preferred, citations, search: true, dev };
      if (dev) body.grounding = grounding;
      return Response.json(body);
    } catch (err: any) {
      const message = String(err?.message ?? err);
      const isQuota = err?.status === 429 || /Too Many Requests|quota/i.test(message);
      if (!isQuota) throw err;

      for (const m of fallbacks) {
        try {
          const { text, citations, grounding } = await generateWith(m);
          const dev = process.env.NODE_ENV !== "production";
          const body: any = { reply: text, model: m, citations, note: `使用备用模型：${m}`, search: true, dev };
          if (dev) body.grounding = grounding;
          return Response.json(body);
        } catch (_) {
          // try next
        }
      }
      throw err;
    }
  } catch (e: unknown) {
    const dev = process.env.NODE_ENV !== "production";
    const err = e as any;
    const msg = err?.message || err?.statusText || err?.toString?.() || "服务端处理失败。";
    const publicMsg = dev ? `错误：${msg}` : "服务暂时不可用，请稍后再试。";
    return Response.json({ reply: publicMsg }, { status: 500 });
  }
}
