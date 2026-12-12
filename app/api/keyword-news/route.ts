import { NextResponse } from "next/server";
import { cleanDescription, createRssParser, withTtlCache } from "@/lib/rss";

export const dynamic = "force-dynamic";

const MAX_KEYWORDS = 5;
const PER_KEYWORD = 10;
const CACHE_TTL_MS = 5 * 60 * 1000;

const parser = createRssParser();

type KeywordArticle = {
  title: string;
  link: string;
  pubDate: string;
  description: string;
  source: string;
  keyword: string;
  kind: "뉴스" | "블로그";
};

/** 구글 뉴스 키워드 검색(최근 2일). 제목 끝의 " - 언론사"를 출처로 떼어 낸다. */
async function googleNews(keyword: string): Promise<KeywordArticle[]> {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(`${keyword} when:2d`)}&hl=ko&gl=KR&ceid=KR:ko`;
  try {
    const feed = await parser.parseURL(url);
    return feed.items
      .filter((item) => item.link && item.title)
      .slice(0, PER_KEYWORD)
      .map((item) => {
        const raw = item.title || "";
        const cut = raw.lastIndexOf(" - ");
        return {
          title: cut > 0 ? raw.slice(0, cut) : raw,
          link: item.link || "",
          pubDate: new Date(item.isoDate || item.pubDate || Date.now()).toISOString(),
          description: "",
          source: cut > 0 ? raw.slice(cut + 3) : "구글 뉴스",
          keyword,
          kind: "뉴스" as const,
        };
      });
  } catch (error) {
    console.error(`키워드 뉴스 수집 실패 (${keyword}):`, error);
    return [];
  }
}

/** 네이버 블로그 검색. NAVER_CLIENT_ID·NAVER_CLIENT_SECRET이 있을 때만 쓴다. */
async function naverBlog(keyword: string): Promise<KeywordArticle[]> {
  const id = process.env.NAVER_CLIENT_ID?.trim();
  const secret = process.env.NAVER_CLIENT_SECRET?.trim();
  if (!id || !secret) return [];

  try {
    const response = await fetch(
      `https://openapi.naver.com/v1/search/blog.json?query=${encodeURIComponent(keyword)}&display=${PER_KEYWORD}&sort=date`,
      {
        headers: { "X-Naver-Client-Id": id, "X-Naver-Client-Secret": secret },
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!response.ok) {
      console.warn("네이버 블로그 검색 상태:", response.status);
      return [];
    }
    const data = (await response.json()) as {
      items?: Array<{ title: string; link: string; description: string; bloggername: string; postdate: string }>;
    };
    return (data.items || []).map((item) => {
      const d = item.postdate || "";
      const date = /^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T00:00:00+09:00` : "";
      return {
        title: cleanDescription(item.title, { emptyFallback: "제목 없음" }),
        link: item.link,
        pubDate: new Date(date || Date.now()).toISOString(),
        description: cleanDescription(item.description),
        source: `블로그 · ${item.bloggername}`,
        keyword,
        kind: "블로그" as const,
      };
    });
  } catch (error) {
    console.error(`블로그 검색 실패 (${keyword}):`, error);
    return [];
  }
}

export async function GET(request: Request) {
  const keywords = Array.from(
    new Set(
      (new URL(request.url).searchParams.get("keywords") || "")
        .split(",")
        .map((keyword) => keyword.trim())
        .filter((keyword) => keyword.length > 0 && keyword.length <= 30),
    ),
  ).slice(0, MAX_KEYWORDS);

  const results = await Promise.all(
    keywords.map((keyword) =>
      withTtlCache(`keyword-news-v1:${keyword}`, CACHE_TTL_MS, async () => [
        ...(await googleNews(keyword)),
        ...(await naverBlog(keyword)),
      ]),
    ),
  );

  const seen = new Set<string>();
  const articles = results
    .flat()
    .filter((article) => /^https?:\/\//i.test(article.link) && !seen.has(article.link) && seen.add(article.link))
    .sort((left, right) => Date.parse(right.pubDate) - Date.parse(left.pubDate));

  return NextResponse.json(
    { articles, keywords, blogEnabled: Boolean(process.env.NAVER_CLIENT_ID && process.env.NAVER_CLIENT_SECRET) },
    { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=60" } },
  );
}
