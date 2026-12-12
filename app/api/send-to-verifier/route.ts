import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const VERIFIER_INBOX = "https://ai-verifier.vercel.app/api/inbox";
/** 서버 인스턴스별 1분당 최대 전송 수(남용 방지용) */
const PER_MINUTE = 20;
let recent: number[] = [];

/** 기사 주소를 AI 검증기 수신함에 넣는다. 토큰은 서버에만 있고 브라우저에는 내려가지 않는다. */
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || new URL(origin).host !== request.headers.get("host")) {
    return NextResponse.json({ ok: false, error: "요청 권한이 없습니다." }, { status: 403 });
  }

  const token = process.env.AIV_INBOX_TOKEN?.trim();
  if (!token) {
    return NextResponse.json({ ok: false, error: "AI 검증기 연결 설정이 없습니다." }, { status: 503 });
  }

  const now = Date.now();
  recent = recent.filter((at) => now - at < 60_000);
  if (recent.length >= PER_MINUTE) {
    return NextResponse.json({ ok: false, error: "잠시 후 다시 시도해 주세요." }, { status: 429 });
  }

  const body = (await request.json().catch(() => null)) as { url?: unknown; title?: unknown } | null;
  const url = typeof body?.url === "string" ? body.url.trim() : "";
  if (!/^https?:\/\//i.test(url) || url.length > 2000) {
    return NextResponse.json({ ok: false, error: "기사 주소가 올바르지 않습니다." }, { status: 400 });
  }
  recent.push(now);

  try {
    const response = await fetch(VERIFIER_INBOX, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        url,
        title: typeof body?.title === "string" ? body.title.slice(0, 300) : "",
        source: "NewsFlash",
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      console.warn("verifier inbox status:", response.status);
      return NextResponse.json({ ok: false, error: `AI 검증기가 받지 않았습니다 (${response.status}).` }, { status: 502 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.warn("verifier inbox error:", (error as Error)?.message);
    return NextResponse.json({ ok: false, error: "AI 검증기에 연결하지 못했습니다." }, { status: 502 });
  }
}
