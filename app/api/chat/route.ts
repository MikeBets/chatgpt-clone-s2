import { NextRequest } from "next/server";
import { GoogleGenerativeAI } from "@google/generative-ai";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const { prompt } = (await req.json()) as { prompt?: string };
    const content = (prompt ?? "").trim();

    if (!content) {
      return Response.json({ reply: "请输入内容后再发送。" }, { status: 400 });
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
      const result = await model.generateContent(content);
      return result.response.text();
    }

    try {
      const text = await generateWith(preferred);
      return Response.json({ reply: text, model: preferred });
    } catch (err: any) {
      const message = String(err?.message ?? err);
      const isQuota = err?.status === 429 || /Too Many Requests|quota/i.test(message);
      if (!isQuota) throw err;

      for (const m of fallbacks) {
        try {
          const text = await generateWith(m);
          return Response.json({ reply: text, model: m, note: `使用备用模型：${m}` });
        } catch (_) {
          // try next
        }
      }
      throw err;
    }
  } catch (e: unknown) {
    const err = e as any;
    const msg = err?.message || err?.statusText || err?.toString?.() || "服务端处理失败。";
    return Response.json({ reply: `错误：${msg}` }, { status: 500 });
  }
}
