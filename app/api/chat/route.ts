import { google } from "@ai-sdk/google";
import { streamText, convertToModelMessages } from "ai";
import { NextRequest } from "next/server";

// Basic in-memory rate limiter (best-effort; per-instance only)
const windowMs = 60_000; // 1 minute
const maxPerWindow = 10; // 10 requests per IP per minute
const ipBuckets = new Map<string, { count: number; resetAt: number }>();

export const runtime = "edge";
export const maxDuration = 30;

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
        return new Response(JSON.stringify({ error: "请求过于频繁，请稍后再试。" }), {
          status: 429,
          headers: {
            "Content-Type": "application/json",
            "Retry-After": String(retryAfter),
          },
        });
      }
    }

    const { messages } = await req.json();

    if (!messages || messages.length === 0) {
      return Response.json({ error: "请输入内容后再发送。" }, { status: 400 });
    }

    // Limit message count to mitigate abuse
    if (messages.length > 100) {
      return Response.json(
        { error: "消息过多，最大允许 100 条消息。" },
        { status: 413 }
      );
    }

    const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    if (!apiKey) {
      return Response.json(
        { error: "后端未配置 GOOGLE_GENERATIVE_AI_API_KEY，请先在 .env 中设置。" },
        { status: 500 }
      );
    }

    const modelName = process.env.GEMINI_MODEL || "gemini-2.0-flash-exp";

    const result = streamText({
      model: google(modelName),
      messages: convertToModelMessages(messages),
      temperature: 0.7,
    });

    return result.toUIMessageStreamResponse();
  } catch (e: unknown) {
    const dev = process.env.NODE_ENV !== "production";
    const maybe = e as { message?: string; statusText?: string; toString?: () => string };
    const msg = maybe?.message || maybe?.statusText || (typeof maybe?.toString === "function" ? maybe.toString() : undefined) || "服务端处理失败。";
    const publicMsg = dev ? `错误：${msg}` : "服务暂时不可用，请稍后再试。";
    return Response.json({ error: publicMsg }, { status: 500 });
  }
}
