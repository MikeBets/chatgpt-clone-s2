import { NextRequest } from "next/server";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const { prompt } = (await req.json()) as { prompt?: string };
    const content = (prompt ?? "").trim();

    if (!content) {
      return Response.json({ reply: "请输入内容后再发送。" }, { status: 400 });
    }

    // Starter reply. Wire up your LLM provider here.
    const reply = `这是示例回复（未连接真实大模型）。你说：${content}`;

    return Response.json({ reply });
  } catch (e) {
    return Response.json({ reply: "服务端处理失败。" }, { status: 500 });
  }
}

