import { NextResponse } from "next/server";
import {
  isAlreadySeenArticle,
  rememberSeenArticle,
  seenLinksAfterDelivery,
  type DeliveryAlert,
} from "@/lib/breaking-select";
import {
  getKstTimeParts,
  getPushStorageInfo,
  getSubscriptions,
  getVapidKeys,
  hasSentSlot,
  isCronAuthorized,
  markCronChecked,
  markSentSlot,
  matchesKeyword,
  recordDeliveryResult,
  markSubscriptionExpired,
  removeSubscription,
  setSeenArticleLinks,
  type PushSubscriptionRecord,
} from "@/lib/push-storage";
import {
  SELECTABLE_NEWS_HOURS,
  STOCK_HOURS,
  normalizeScheduledNewsHours,
  slotsForScheduledPush,
  type ScheduledPushSlot,
} from "@/lib/alert-schedule";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type NotificationPayload = {
  title: string;
  body: string;
  tag: string;
  url?: string;
  slotKey?: string;
  hourSlot?: string;
  view?: "alerts";
  focus?: "news" | "stock" | "keyword";
  recordId?: string;
  seenTitle?: string;
  source?: string;
  articles?: Array<{ title?: string; link?: string; description?: string; source?: string }>;
};

/** 이 시각(KST) 전에는 푸시 크론이 아무 일도 하지 않는다. */
const QUIET_UNTIL_HOUR = 6;

const ALERT_BOARD_NEWS_URL = "/?view=alerts&focus=news#recent-scheduled-alerts";
const ALERT_BOARD_STOCK_URL = "/?view=alerts&focus=stock#recent-scheduled-alerts";
const ALERT_BOARD_URL = "/?view=alerts#recent-scheduled-alerts";

async function buildScheduledNotifications(
  force: boolean,
  test: boolean,
  slot: ScheduledPushSlot,
  breakingNews: Array<{
    title?: string;
    link?: string;
    description?: string;
    source?: string;
  }>,
  marketData: Array<{ key?: string; value?: string; change?: string }>,
): Promise<NotificationPayload[]> {
  const notifications: NotificationPayload[] = [];
  const { hours, hourSlot, dateStr } = slot;
  const isNewsTime = SELECTABLE_NEWS_HOURS.includes(hourSlot);
  const isStockTime = STOCK_HOURS.includes(hourSlot);

  if (force || test || isNewsTime) {
    const slotKey = `${dateStr}-${hourSlot}-news`;
    const alreadySent = !force && !test && (await hasSentSlot(slotKey));

    if (!alreadySent) {
      const top5 = breakingNews.slice(0, 5);
      if (top5.length > 0) {
        notifications.push({
          title: `📰 [정기 뉴스 알림] ${hours}시 최신 뉴스 5선`,
          body: top5
            .map((art, idx) => `${idx + 1}. ${art.title || "제목 없음"}`)
            .join("\n"),
          tag: `scheduled-news-${hours}`,
          url: ALERT_BOARD_NEWS_URL,
          view: "alerts",
          focus: "news",
          articles: top5.map((art) => ({
            title: art.title,
            link: art.link,
            description: art.description,
            source: art.source,
          })),
          slotKey,
          hourSlot,
          recordId: slotKey,
        });
      }
    }
  }

  if (force || test || isStockTime) {
    const slotKey = `${dateStr}-${hourSlot}-stock`;
    const alreadySent = !force && !test && (await hasSentSlot(slotKey));

    if (!alreadySent) {
      const kospi = marketData.find((m) => m.key === "kospi");
      const kosdaq = marketData.find((m) => m.key === "kosdaq");
      const usMarket = marketData.find((m) => m.key === "us-market");

      if (hours === 7 || force || test) {
        notifications.push({
          title: "📊 [아침 증시 알림] 전일 KOSPI 및 미 증시 현황",
          body: [
            `· KOSPI: ${kospi?.value || "-"} (${kospi?.change || "-"})`,
            `· 미 증시 (DOW/NASDAQ/S&P500): ${usMarket?.value || "로딩 실패"}`,
          ].join("\n"),
          tag: `scheduled-stock-${hours}`,
          url: ALERT_BOARD_STOCK_URL,
          view: "alerts",
          focus: "stock",
          slotKey,
          hourSlot,
          recordId: slotKey,
        });
      } else {
        notifications.push({
          title: `📊 [${hours}시 증시 알림] KOSPI · KOSDAQ 현황`,
          body: [
            `· KOSPI: ${kospi?.value || "-"} (${kospi?.change || "-"})`,
            `· KOSDAQ: ${kosdaq?.value || "-"} (${kosdaq?.change || "-"})`,
          ].join("\n"),
          tag: `scheduled-stock-${hours}`,
          url: ALERT_BOARD_STOCK_URL,
          view: "alerts",
          focus: "stock",
          slotKey,
          hourSlot,
          recordId: slotKey,
        });
      }
    }
  }

  return notifications;
}

function buildKeywordNotifications(
  subscription: PushSubscriptionRecord,
  breakingNews: Array<{
    title?: string;
    description?: string;
    link?: string;
    source?: string;
  }>,
): NotificationPayload[] {
  if (!subscription.alertEnabled || !subscription.alertKeywords?.length) {
    return [];
  }

  const seenLinks = new Set(subscription.seenArticleLinks || []);
  const notifications: NotificationPayload[] = [];

  for (const article of breakingNews) {
    const link = article.link || "";
    const title = article.title || "";
    if (isAlreadySeenArticle(seenLinks, title, link)) continue;

    const textToSearch = `${title} ${article.description || ""}`;
    const matchedKeyword = subscription.alertKeywords.find((keyword) =>
      matchesKeyword(textToSearch, keyword),
    );

    if (!matchedKeyword) continue;

    rememberSeenArticle(seenLinks, title, link);
    notifications.push({
      title: `🚨 [속보 알림: ${matchedKeyword}] ${article.title || "새 속보"}`,
      body: article.description || "자세한 내용은 클릭하여 확인하세요.",
      tag: link,
      url: article.link || ALERT_BOARD_URL,
      focus: "keyword",
      recordId: `keyword:${link || title}`,
      seenTitle: title,
      source: article.source,
    });
  }

  return notifications;
}

async function recordCronCheck() {
  try {
    const at = new Date().toISOString();
    await markCronChecked(at);
    return at;
  } catch (error) {
    console.error("크론 확인 시각 저장 실패:", error);
    return null;
  }
}

export async function GET(request: Request) {
  try {
    if (!isCronAuthorized(request)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const force = searchParams.get("force") === "true";
    const test = searchParams.get("test") === "true";

    const { hours, timeStr, dateStr } = getKstTimeParts();
    const currentSlot: ScheduledPushSlot = {
      dateStr,
      hours,
      hourSlot: `${String(hours).padStart(2, "0")}:00`,
    };
    // 야간(KST 00:00~05:59)에는 DB를 깨우지 않고 바로 끝낸다. (Neon 컴퓨트 시간 절약)
    if (!force && !test && hours < QUIET_UNTIL_HOUR) {
      return NextResponse.json({
        message: `야간 휴식 시간입니다(KST ${String(QUIET_UNTIL_HOUR).padStart(2, "0")}:00까지). 현재 KST: ${timeStr}`,
        kstTime: timeStr,
        quiet: true,
      });
    }

    const slots = force || test ? [currentSlot] : slotsForScheduledPush(new Date());
    const hourSlot = currentSlot.hourSlot;
    const shouldSendScheduled =
      force ||
      test ||
      slots.some(
        (slot) =>
          SELECTABLE_NEWS_HOURS.includes(slot.hourSlot) ||
          STOCK_HOURS.includes(slot.hourSlot),
      );

    const subscriptions = await getSubscriptions();
    const subscriberNewsHours = subscriptions.map((sub) =>
      normalizeScheduledNewsHours(sub.scheduledNewsHours),
    );
    if (subscriptions.length === 0) {
      const cronCheckedAt = await recordCronCheck();
      return NextResponse.json({
        message:
          "등록된 푸시 구독자가 없습니다. iPhone 홈 화면 PWA에서 알림을 다시 켜 주세요.",
        kstTime: timeStr,
        hourSlot,
        cronCheckedAt,
        storage: getPushStorageInfo(),
      });
    }

    const hasKeywordSubscribers = subscriptions.some(
      (sub) => sub.alertEnabled && (sub.alertKeywords?.length ?? 0) > 0,
    );

    if (!shouldSendScheduled && !hasKeywordSubscribers) {
      const cronCheckedAt = await recordCronCheck();
      return NextResponse.json({
        message: `스케줄 시간이 아니며 키워드 구독자도 없습니다. 현재 KST: ${timeStr}`,
        kstTime: timeStr,
        hourSlot,
        cronCheckedAt,
        subscriberNewsHours,
      });
    }

    const host = request.headers.get("host") || "localhost:3000";
    const protocol = host.startsWith("localhost") ? "http" : "https";

    let breakingNews: Array<{
      title?: string;
      description?: string;
      link?: string;
      source?: string;
    }> = [];
    let featuredNews: Array<{
      title?: string;
      description?: string;
      link?: string;
      source?: string;
    }> = [];

    if (shouldSendScheduled || hasKeywordSubscribers) {
      try {
        const newsRes = await fetch(`${protocol}://${host}/api/breaking`, {
          cache: "no-store",
        });
        if (newsRes.ok) {
          const newsData = await newsRes.json();
          breakingNews = Array.isArray(newsData.articles) ? newsData.articles : [];
          featuredNews =
            Array.isArray(newsData.featured) && newsData.featured.length > 0
              ? newsData.featured
              : breakingNews;
        }
      } catch (error) {
        console.error("속보 데이터 조회 실패:", error);
      }
    }

    let marketData: Array<{ key?: string; value?: string; change?: string }> = [];
    if (shouldSendScheduled) {
      try {
        const marketRes = await fetch(`${protocol}://${host}/api/market`, {
          cache: "no-store",
        });
        if (marketRes.ok) {
          const marketResponseData = await marketRes.json();
          marketData = Array.isArray(marketResponseData.markets)
            ? marketResponseData.markets
            : [];
        }
      } catch (error) {
        console.error("시장 지표 데이터 조회 실패:", error);
      }
    }

    const scheduledNotifications = shouldSendScheduled
      ? (
          await Promise.all(
            slots.map((slot) =>
              buildScheduledNotifications(
                force,
                test,
                slot,
                featuredNews,
                marketData,
              ),
            ),
          )
        ).flat()
      : [];

    const perSubscriptionNotifications: Array<{
      sub: PushSubscriptionRecord;
      notifications: NotificationPayload[];
    }> = [];

    for (const sub of subscriptions) {
      const notifications: NotificationPayload[] = [];

      if (sub.scheduledAlertEnabled !== false) {
        const userNewsHours = normalizeScheduledNewsHours(sub.scheduledNewsHours);
        for (const alert of scheduledNotifications) {
          if (alert.focus === "news") {
            if (force || test || userNewsHours.includes(alert.hourSlot || hourSlot)) {
              notifications.push(alert);
            }
          } else {
            notifications.push(alert);
          }
        }
      }

      notifications.push(...buildKeywordNotifications(sub, breakingNews));

      if (notifications.length > 0) {
        perSubscriptionNotifications.push({
          sub,
          notifications,
        });
      }
    }

    if (perSubscriptionNotifications.length === 0) {
      const cronCheckedAt = await recordCronCheck();
      return NextResponse.json({
        message: "발송할 알림 데이터가 없습니다.",
        kstTime: timeStr,
        hourSlot,
        cronCheckedAt,
        breakingNewsCount: breakingNews.length,
        subscriberNewsHours,
        matchedNewsHourCount: subscriptions.filter(
          (sub) =>
            sub.scheduledAlertEnabled !== false &&
            normalizeScheduledNewsHours(sub.scheduledNewsHours).includes(
              hourSlot,
            ),
        ).length,
      });
    }

    let sentCount = 0;
    const failedEndpoints: string[] = [];
    const errorsList: Array<{
      endpoint: string;
      statusCode?: number;
      message?: string;
    }> = [];
    const sentSlotKeys = new Set<string>();

    const webpush = require("web-push");
    const vapid = getVapidKeys();
    webpush.setVapidDetails(
      "mailto:admin@example.com",
      vapid.publicKey,
      vapid.privateKey,
    );

    for (const item of perSubscriptionNotifications) {
      const delivery: DeliveryAlert[] = [];
      let lastResult:
        | { ok: true }
        | { ok: false; statusCode?: number; message?: string }
        | null = null;
      let expired = false;

      for (const alert of item.notifications) {
        let delivered = false;

        try {
          await webpush.sendNotification(
            {
              endpoint: item.sub.endpoint,
              keys: item.sub.keys,
            },
            JSON.stringify({
              title: alert.title,
              body: alert.body,
              url: alert.url || ALERT_BOARD_URL,
              view: alert.view || "alerts",
              focus: alert.focus,
              recordId: alert.recordId,
              source: alert.source,
              articles: alert.articles,
            }),
          );
          delivered = true;
          lastResult = { ok: true };
          sentCount++;
          if (alert.slotKey) {
            sentSlotKeys.add(alert.slotKey);
          }
        } catch (error: unknown) {
          const pushError = error as { statusCode?: number; message?: string };
          console.error(`푸시 전송 실패 (${item.sub.endpoint}):`, pushError);
          errorsList.push({
            endpoint: `${item.sub.endpoint.substring(0, 40)}...`,
            statusCode: pushError.statusCode,
            message: pushError.message,
          });
          lastResult = {
            ok: false,
            statusCode: pushError.statusCode,
            message: pushError.message,
          };
          if (pushError.statusCode === 410 || pushError.statusCode === 404) {
            // Apple/Google이 "이 구독은 없어졌다"고 답한 경우. 더 보내도 소용없다.
            failedEndpoints.push(item.sub.endpoint);
            expired = true;
            break;
          }
        }

        delivery.push({
          focus: alert.focus,
          seenTitle: alert.seenTitle,
          tag: alert.tag,
          delivered,
        });
      }

      // 이 기기의 칸만 갱신한다. (다른 기기·설정은 건드리지 않음)
      try {
        if (expired) {
          await removeSubscription(item.sub.endpoint);
          await markSubscriptionExpired(item.sub.userAgent);
        } else {
          await setSeenArticleLinks(
            item.sub.endpoint,
            seenLinksAfterDelivery(item.sub.seenArticleLinks || [], delivery),
          );
          if (lastResult) await recordDeliveryResult(item.sub.endpoint, lastResult);
        }
      } catch (error) {
        console.error(`구독 상태 저장 실패 (${item.sub.endpoint.substring(0, 40)}...):`, error);
      }
    }

    for (const slotKey of sentSlotKeys) {
      await markSentSlot(slotKey);
    }

    const cronCheckedAt = await recordCronCheck();

    return NextResponse.json({
      success: true,
      sentCount,
      cronCheckedAt,
      failedCleanedCount: failedEndpoints.length,
      subscriberCount: subscriptions.length,
      kstTime: timeStr,
      hourSlot,
      subscriberNewsHours,
      breakingNewsCount: breakingNews.length,
      storage: getPushStorageInfo(),
      notificationsSent: [
        ...new Set(
          perSubscriptionNotifications.flatMap((item) =>
            item.notifications.map((notification) => notification.title),
          ),
        ),
      ],
      errors: errorsList.length > 0 ? errorsList : undefined,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("정기 푸시 API 글로벌 에러:", error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
