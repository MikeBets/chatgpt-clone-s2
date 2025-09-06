"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations?: string[];
};

export default function Home() {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "m1",
      role: "assistant",
      content:
        "你好！这是一个已初始化的 Next.js + Tailwind + shadcn/ui 项目。现在可以输入内容来测试 API 接口。",
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSend() {
    const text = input.trim();
    if (!text) return;
    setInput("");
    const userMsg: Message = { id: crypto.randomUUID(), role: "user", content: text };
    setMessages((prev) => [...prev, userMsg]);
    setLoading(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: text }),
      });
      const data = await res.json();
      const reply: Message = {
        id: crypto.randomUUID(),
        role: "assistant",
        content: data.reply ?? "(No response)",
        citations: Array.isArray(data.citations) ? data.citations : undefined,
      };
      setMessages((prev) => [...prev, reply]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { id: crypto.randomUUID(), role: "assistant", content: "请求失败，请稍后重试。" },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      onSend();
    }
  }

  return (
    <div className="min-h-screen w-full flex items-center justify-center p-6">
      <Card className="w-full max-w-2xl">
        <CardHeader>
          <CardTitle>ChatGPT Clone Starter</CardTitle>
        </CardHeader>
        <CardContent>
          <ScrollArea className="h-[50vh] pr-4">
            <div className="space-y-4">
              {messages.map((m) => (
                <div key={m.id} className="text-sm">
                  <span className="font-semibold mr-2">
                    {m.role === "user" ? "你" : "助手"}
                  </span>
                  <span className="text-foreground/80 whitespace-pre-wrap break-words">
                    {m.content}
                  </span>
                  {m.citations && m.citations.length > 0 && (
                    <div className="mt-1 text-xs text-muted-foreground space-x-2">
                      <span>来源:</span>
                      {m.citations.slice(0, 5).map((href, i) => (
                        <a
                          key={href + i}
                          href={href}
                          target="_blank"
                          rel="noreferrer"
                          className="underline underline-offset-2 hover:text-foreground"
                        >
                          {new URL(href).hostname}
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </ScrollArea>
          <div className="mt-4 flex gap-2">
            <Input
              placeholder="输入你的问题..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKeyDown}
              disabled={loading}
            />
            <Button onClick={onSend} disabled={loading}>
              {loading ? "发送中" : "发送"}
            </Button>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            提示：要对接真实大模型，请设置环境变量并在 <code className="px-1 py-0.5 rounded bg-muted">app/api/chat/route.ts</code> 内接入 OpenAI / DeepSeek / 其他提供商。
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
