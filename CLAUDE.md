# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is a Next.js 15.5 ChatGPT clone using **Vercel AI SDK v5** with Google Gemini AI provider, **AI Elements UI components**, Turbopack, shadcn/ui, and Tailwind CSS v4. The application features a modern streaming chat interface with Google Search grounding support.

## Development Commands

```bash
# Start development server with Turbopack
npm run dev

# Build for production
npm run build

# Start production server
npm start

# Run linter
npm run lint
```

## Environment Setup

Required environment variables in `.env`:
- `GOOGLE_GENERATIVE_AI_API_KEY` - Google AI API key from [Google AI Studio](https://aistudio.google.com/app/apikey) (required)
- `GEMINI_MODEL` - Model name (optional, defaults to "gemini-2.0-flash-exp")

See `.env.example` for reference.

## Architecture

### API Layer (`app/api/chat/route.ts`)
- **Runtime**: Edge runtime for optimal performance
- **AI SDK**: Uses Vercel AI SDK v5 (`ai`, `@ai-sdk/google`)
- **Streaming**: Text streaming via `streamText()` and `toTextStreamResponse()`
- **Rate Limiting**: In-memory IP-based (10 requests/minute per IP)
- **Features**:
  - Google Search grounding enabled via `useSearchGrounding: true`
  - Real-time streaming responses
  - Message limit validation (max 100 messages)
  - Security headers (CSP, HSTS, etc.)

**Key Implementation Details**:
- Uses `@ai-sdk/google` provider with `streamText()`
- **CRITICAL**: Must use `convertToModelMessages()` to convert UIMessage[] to ModelMessage[]
- Returns UI message stream via `toUIMessageStreamResponse()`
- Frontend uses default `useChat` hook (no streamProtocol needed)
- HTTP 429 responses include `Retry-After` header

### Frontend (`app/page.tsx`)
- **State Management**: `useChat` hook from `@ai-sdk/react`
- **UI Components**: AI Elements (Message, Conversation) + shadcn/ui (Card, Input, Button)
- **Streaming**: Real-time text streaming with automatic UI updates
- **Features**:
  - Auto-scrolling conversation with scroll-to-bottom button
  - Loading states managed by `useChat` hook
  - Form submission handling with Enter key support
  - Empty state message when no conversation exists

### Component Library
Uses **AI Elements** + shadcn/ui "new-york" style:
- **AI Elements**: `components/ai-elements/` (Message, Conversation components)
- **shadcn/ui**: `components/ui/` (Card, Input, Button, etc.)
- Path alias: `@/` maps to project root
- Tailwind CSS v4 with CSS variables for theming
- Icons: lucide-react
- Dependencies: `use-stick-to-bottom` for auto-scroll behavior

### Security Configuration (`next.config.ts`)
Strict security headers applied globally:
- CSP with allowlist for Google APIs
- Frame protection (X-Frame-Options: DENY)
- HSTS with preload
- Permissions-Policy restricting camera/mic/geolocation

## Type Safety

This project uses TypeScript in strict mode. Key types from AI SDK:

```typescript
// Messages handled by useChat hook
type Message = {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  createdAt?: Date;
};

// API receives messages array from useChat
type ChatRequest = {
  messages: Message[];
};
```

## Important Constraints

1. **MUST use Vercel AI SDK** - This project uses `ai` and `@ai-sdk/google` packages (NOT `@google/generative-ai` or `openai`)
2. **MUST convert messages** - Always use `convertToModelMessages(messages)` in API route before passing to `streamText()`
3. **Message format** - Frontend messages use `parts` array (AI SDK 5.0), not `content` string
4. **Rate limiting is per-instance** - The in-memory rate limiter does not persist across server restarts or multiple instances
5. **Runtime is Edge** - Optimized for low latency and global distribution
6. **CSP restrictions** - Only Google APIs are whitelisted; adding new API providers requires updating `next.config.ts`
7. **Chinese UI text** - All user-facing messages are in Chinese

## Adding New Features

### To add more AI Elements components:
```bash
npx ai-elements@latest add [component-name]
# Available: reasoning-panel, code-block, action-button, etc.
```

### To add tool calling:
- Define tools in `streamText()` options
- Add `tools` parameter with function definitions
- Update Message component to render tool invocations
- Example: weather lookup, calculator, database queries

### To add conversation persistence:
- Store messages in database (e.g., Vercel Postgres, Supabase)
- Add `initialMessages` prop to `useChat`
- Implement conversation history API endpoints

### To add authentication:
- Integrate NextAuth.js or Clerk
- Add user-based rate limiting instead of IP-based
- Store conversations per user account

## Testing Strategy

No test files currently exist. When adding tests:
- Use `.spec.ts` suffix in same directory as source files
- Mock AI SDK's `streamText` function for unit tests
- Test rate limiting logic separately from API route
- Test `useChat` hook behavior with mock responses
- Consider E2E tests for streaming chat flow with Playwright

## Deployment

Optimized for Vercel deployment:
- Security headers automatically applied
- Environment variables set via Vercel dashboard
- Turbopack build optimization enabled
- Static asset optimization via Next.js Image component (if needed)

**Production checklist**:
1. Set `GOOGLE_API_KEY` in Vercel environment variables
2. Verify CSP headers don't block required resources
3. Test rate limiting behavior with multiple deployments
4. Monitor Gemini API quota usage
5. Consider implementing persistent rate limiting (Redis/database)
