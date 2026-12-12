import { NextResponse } from "next/server";
import { createRssParser, withTtlCache } from "@/lib/rss";

export const dynamic = "force-dynamic";

/** 새 영상을 모아 볼 유튜브 채널. 채널을 더하려면 여기에 id(UC…)와 이름을 넣는다. */
const CHANNELS = [{ id: "UCiG1LefXmwmxUxbC23cUNyQ", name: "부동산이광수" }];

const PER_CHANNEL = 10;
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const CACHE_TTL_MS = 10 * 60 * 1000;

const parser = createRssParser();

type Video = {
  title: string;
  link: string;
  pubDate: string;
  description: string;
  source: string;
  imageUrl?: string;
};

async function fetchChannel(channel: (typeof CHANNELS)[number]): Promise<Video[]> {
  try {
    const feed = await parser.parseURL(
      `https://www.youtube.com/feeds/videos.xml?channel_id=${channel.id}`,
    );
    const videos: Video[] = [];

    for (const item of feed.items) {
      const videoId = String((item as { id?: string }).id || "").replace("yt:video:", "");
      const published = Date.parse(item.isoDate || item.pubDate || "");
      if (!item.link || !item.title || Number.isNaN(published)) continue;
      if (Date.now() - published > MAX_AGE_MS) continue;

      videos.push({
        title: item.title,
        link: item.link,
        pubDate: new Date(published).toISOString(),
        description: "",
        source: channel.name,
        imageUrl: videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : undefined,
      });
    }

    return videos.slice(0, PER_CHANNEL);
  } catch (error) {
    console.error(`유튜브 채널 수집 실패 (${channel.name}):`, error);
    return [];
  }
}

export async function GET() {
  const payload = await withTtlCache("youtube-v1", CACHE_TTL_MS, async () => {
    const results = await Promise.all(CHANNELS.map(fetchChannel));
    const articles = results
      .flat()
      .sort((left, right) => Date.parse(right.pubDate) - Date.parse(left.pubDate));
    return { articles, channels: CHANNELS.map((channel) => channel.name) };
  });

  return NextResponse.json(payload, {
    headers: { "Cache-Control": "public, s-maxage=600, stale-while-revalidate=60" },
  });
}
