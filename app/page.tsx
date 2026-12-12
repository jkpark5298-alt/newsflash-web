"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import MiniTrend from "./components/MiniTrend";
import IosInstallBanner from "./components/IosInstallBanner";
import NewsClipBoard from "./components/NewsClipBoard";
import {
  BREAKING_REFRESH_MS,
  COMMUNITY_REFRESH_MS,
  CARTOON_REFRESH_MS,
  INTERNATIONAL_REFRESH_MS,
  MARKET_REFRESH_MS,
  SAVED_ARTICLES_STORAGE_KEY,
  ALERT_KEYWORDS_STORAGE_KEY,
  ALERT_ENABLED_STORAGE_KEY,
  SCHEDULED_ALERT_ENABLED_STORAGE_KEY,
  SCHEDULED_NEWS_HOURS_STORAGE_KEY,
  RECENT_SCHEDULED_NEWS_STORAGE_KEY,
  SAVED_SCHEDULED_NEWS_STORAGE_KEY,
  RECENT_SCHEDULED_STOCK_STORAGE_KEY,
  SAVED_SCHEDULED_STOCK_STORAGE_KEY,
  ECONOMY_INDICATORS,
  REGION_KEYWORDS,
  DETAIL_VIEW_OPTIONS,
} from "./lib/home-constants";
import { previewEconomyNews, selectEconomyNews, ECONOMY_TOPICS } from "@/lib/economy-select";
import {
  clearReceivedAlerts,
  deleteReceivedAlert,
  groupReceivedAlerts,
  loadReceivedAlerts,
  saveReceivedAlert,
  titleWithSource,
  type ReceivedAlert,
} from "./lib/received-alerts";
import {
  DEFAULT_NEWS_HOURS,
  SELECTABLE_NEWS_HOURS,
  STOCK_HOURS,
  STOCK_HOURS_LABEL,
  formatNewsHoursLabel,
  isCronCheckStale,
  normalizeScheduledNewsHours,
} from "@/lib/alert-schedule";
import type {
  ScheduledNewsAlertItem,
  ScheduledStockAlertItem,
  RegionFilter,
  DetailView,
  EconomyIndicator,
  CompactMarketCard,
  MarketItem,
  Article,
  Cartoon,
  CommunityIssue,
  SavedArticle,
  TranslationState,
  IssueGroup,
  PushSettings,
} from "./lib/home-types";
import {
  extractIssueTokens,
  getIssueCategory,
  countTokenOverlap,
  getIssueScore,
  pickRepresentativeArticle,
  buildIssueKeyword,
  getSpecificIssueTokens,
  normalizeIssueText,
  isPoliticalCategory,
} from "./lib/issue-clustering";
import { hasPushSubscription, serializePushSubscription } from "./lib/push-client";
import {
  isAlertKeywordValid,
  isAlreadySeenArticle,
  isKeywordMatch,
  rememberSeenArticle,
} from "@/lib/breaking-select";

function ArticleThumb({
  imageUrl,
  title,
  fallback,
}: {
  imageUrl?: string;
  title: string;
  fallback: string;
}) {
  const [failed, setFailed] = useState(false);

  return (
    <div className="flex-shrink-0 w-20 h-20 md:w-24 md:h-24 bg-gray-100 rounded-lg overflow-hidden flex items-center justify-center">
      {imageUrl && !failed ? (
        <img
          src={imageUrl}
          alt={title}
          className="w-full h-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="text-3xl md:text-4xl">{fallback}</div>
      )}
    </div>
  );
}

export type { ScheduledNewsAlertItem, ScheduledStockAlertItem } from "./lib/home-types";


export default function Home() {
  const [breakingNews, setBreakingNews] = useState<Article[]>([]);
  const [featuredBreaking, setFeaturedBreaking] = useState<Article[]>([]);
  const [breakingUpdatedAt, setBreakingUpdatedAt] = useState<string | null>(null);
  const [breakingError, setBreakingError] = useState<string | null>(null);
  const [breakingReady, setBreakingReady] = useState(false);
  const [internationalNews, setInternationalNews] = useState<Article[]>([]);
  const [economyFeed, setEconomyFeed] = useState<Article[]>([]);
  const [cartoons, setCartoons] = useState<Cartoon[]>([]);
  const [communityIssues, setCommunityIssues] = useState<CommunityIssue[]>([]);
  const [selectedRegion, setSelectedRegion] = useState<RegionFilter>("전체");
  const [selectedRegionKeyword, setSelectedRegionKeyword] = useState<
    string | null
  >(null);
  const [selectedDetailView, setSelectedDetailView] =
    useState<DetailView | null>(null);
  const [newsClipOpen, setNewsClipOpen] = useState(false);
  const [newsClipSession, setNewsClipSession] = useState(0);
  const [focusClipId, setFocusClipId] = useState<string | null>(null);
  const [savedArticles, setSavedArticles] = useState<SavedArticle[]>(() => {
    if (typeof window === "undefined") {
      return [];
    }

    try {
      const saved = window.localStorage.getItem(SAVED_ARTICLES_STORAGE_KEY);
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
      console.error("보관 기사 불러오기 에러:", err);
      return [];
    }
  });
  const [loading, setLoading] = useState(true);
  const [communityLoading, setCommunityLoading] = useState(true);
  const [internationalLoading, setInternationalLoading] = useState(true);
  /** 키워드 모아보기(구글 뉴스·네이버 블로그)와 유튜브 새 영상. 메뉴를 열 때 불러온다. */
  const [keywordFeed, setKeywordFeed] = useState<{ articles: Article[]; keywords: string[]; blogEnabled: boolean } | null>(null);
  const [keywordFeedLoading, setKeywordFeedLoading] = useState(false);
  const [youtubeFeed, setYoutubeFeed] = useState<Article[] | null>(null);
  const [youtubeLoading, setYoutubeLoading] = useState(false);
  const [marketData, setMarketData] = useState<MarketItem[]>([]);
  const [marketFetchedAt, setMarketFetchedAt] = useState<string | null>(null);
  const [marketError, setMarketError] = useState<string | null>(null);
  const [policyEditId, setPolicyEditId] = useState<"us" | "korea" | null>(null);
  const [policyDraftValue, setPolicyDraftValue] = useState("");
  const [policyDraftReason, setPolicyDraftReason] = useState("");
  const [policySaving, setPolicySaving] = useState(false);
  const [policyEditError, setPolicyEditError] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [translations, setTranslations] = useState<Record<string, TranslationState>>({});
  const [isEconomyNewsExpanded, setIsEconomyNewsExpanded] = useState(false);

  const [alertKeywords, setAlertKeywords] = useState<string[]>([]);
  const [alertEnabled, setAlertEnabled] = useState<boolean>(false);
  const [scheduledAlertEnabled, setScheduledAlertEnabled] = useState<boolean>(false);
  const [scheduledNewsHours, setScheduledNewsHours] = useState<string[]>(() => {
    if (typeof window === "undefined") return [...DEFAULT_NEWS_HOURS];
    try {
      const saved = window.localStorage.getItem(SCHEDULED_NEWS_HOURS_STORAGE_KEY);
      return normalizeScheduledNewsHours(saved ? JSON.parse(saved) : null);
    } catch {
      return [...DEFAULT_NEWS_HOURS];
    }
  });

  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission>("default");
  const [serverSubscriptionCount, setServerSubscriptionCount] = useState<number | null>(null);
  const [serverNewsHours, setServerNewsHours] = useState<string[] | null>(null);
  const [cronSecretConfigured, setCronSecretConfigured] = useState<boolean | null>(null);
  const [lastCronAt, setLastCronAt] = useState<string | null>(null);
  const [pushReady, setPushReady] = useState<boolean | null>(null);
  const [pushConnectionMessage, setPushConnectionMessage] = useState<string>("");
  const [isConnectingPush, setIsConnectingPush] = useState(false);
  const hasWebPushSubscriptionRef = useRef(false);
  /** 앱을 연 뒤 이 기기 설정을 (서버 기준으로) 다 불러오기 전에는 서버에 아무것도 쓰지 않는다. */
  const settingsHydratedRef = useRef(false);
  const [deviceRegistered, setDeviceRegistered] = useState<boolean | null>(null);
  const [deviceStatus, setDeviceStatus] = useState<{
    lastSuccessAt?: string;
    lastErrorAt?: string;
    lastStatusCode?: number;
  } | null>(null);
  const [showAdvancedDiagnostics, setShowAdvancedDiagnostics] = useState(false);
  const [showDebugTools, setShowDebugTools] = useState(false);
  const [keywordInput, setKeywordInput] = useState("");
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [recentScheduledNews, setRecentScheduledNews] = useState<ScheduledNewsAlertItem | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      const saved = window.localStorage.getItem(RECENT_SCHEDULED_NEWS_STORAGE_KEY);
      return saved ? JSON.parse(saved) : null;
    } catch (e) { return null; }
  });

  const [savedScheduledNews, setSavedScheduledNews] = useState<ScheduledNewsAlertItem[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const saved = window.localStorage.getItem(SAVED_SCHEDULED_NEWS_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch (e) { return []; }
  });

  const [recentScheduledStock, setRecentScheduledStock] = useState<ScheduledStockAlertItem | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      const saved = window.localStorage.getItem(RECENT_SCHEDULED_STOCK_STORAGE_KEY);
      return saved ? JSON.parse(saved) : null;
    } catch (e) { return null; }
  });

  const [savedScheduledStock, setSavedScheduledStock] = useState<ScheduledStockAlertItem[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const saved = window.localStorage.getItem(SAVED_SCHEDULED_STOCK_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch (e) { return []; }
  });
  const [receivedAlerts, setReceivedAlerts] = useState<ReceivedAlert[]>([]);
  /** 푸시 알림을 눌러 들어왔을 때 강조할 받은 알림 카드 */
  const [highlightedAlertId, setHighlightedAlertId] = useState<string | null>(null);

  const persistReceivedAlert = (alert: ReceivedAlert) => {
    saveReceivedAlert(alert)
      .then(setReceivedAlerts)
      .catch((error) => console.error("받은 알림 저장 실패:", error));
  };

  const triggerScheduledNewsRecord = (title: string, articlesList: Article[]) => {
    const item: ScheduledNewsAlertItem = {
      id: `news-${Date.now()}`,
      timeTitle: title,
      articles: articlesList.slice(0, 5),
      timestamp: new Date().toISOString(),
    };
    setRecentScheduledNews(item);
    try {
      window.localStorage.setItem(RECENT_SCHEDULED_NEWS_STORAGE_KEY, JSON.stringify(item));
    } catch (e) { console.error(e); }
  };

  const triggerScheduledStockRecord = (title: string, contentStr: string) => {
    const item: ScheduledStockAlertItem = {
      id: `stock-${Date.now()}`,
      timeTitle: title,
      content: contentStr,
      timestamp: new Date().toISOString(),
    };
    setRecentScheduledStock(item);
    try {
      window.localStorage.setItem(RECENT_SCHEDULED_STOCK_STORAGE_KEY, JSON.stringify(item));
    } catch (e) { console.error(e); }
  };

  const openAlertBoard = (options?: {
    alertId?: string | null;
    focus?: string | null;
    title?: string;
    body?: string;
    articles?: Array<{
      title?: string;
      link?: string;
      description?: string;
      source?: string;
      pubDate?: string;
    }>;
  }) => {
    if (typeof window === "undefined") return;

    setSelectedDetailView("알림 안내판");

    const focus = options?.focus || "news";
    if (
      focus === "news" &&
      Array.isArray(options?.articles) &&
      options.articles.length > 0
    ) {
      const articles = options.articles.map((art) => ({
        title: art.title || "제목 없음",
        link: art.link || "#",
        description: art.description || "",
        source: art.source || "NewsFlash",
        pubDate: art.pubDate || new Date().toISOString(),
      }));
      triggerScheduledNewsRecord(
        options.title || "📰 [정기 뉴스 알림]",
        articles,
      );
    } else if (focus === "stock" && options?.body) {
      triggerScheduledStockRecord(
        options.title || "📊 [증시 알림]",
        options.body,
      );
    }

    const alertId = options?.alertId;
    if (alertId) {
      // 누른 알림 카드로 바로 간다. 서비스 워커가 방금 저장했으므로 목록을 다시 읽고,
      // 카드가 화면에 그려질 때까지 잠깐 기다렸다가 스크롤한다.
      setHighlightedAlertId(alertId);
      loadReceivedAlerts().then(setReceivedAlerts).catch(console.error);
      let tries = 0;
      const scrollToCard = () => {
        const card = document.getElementById(`received-alert-${alertId}`);
        if (card) {
          card.scrollIntoView({ behavior: "smooth", block: "center" });
          return;
        }
        tries += 1;
        if (tries < 20) {
          window.setTimeout(scrollToCard, 150);
        } else {
          document
            .getElementById("received-alerts")
            ?.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      };
      window.setTimeout(scrollToCard, 120);
      window.setTimeout(() => setHighlightedAlertId(null), 8000);
      return;
    }

    window.setTimeout(() => {
      document
        .getElementById("recent-scheduled-alerts")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
      document
        .getElementById("detail-view-section")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 120);
  };

  const saveRecentScheduledNewsToPersistent = () => {
    if (!recentScheduledNews) return;
    setSavedScheduledNews((prev) => {
      if (prev.some((item) => item.id === recentScheduledNews.id)) {
        alert("이미 보관함에 저장된 기록입니다.");
        return prev;
      }
      const updated = [recentScheduledNews, ...prev];
      try {
        window.localStorage.setItem(SAVED_SCHEDULED_NEWS_STORAGE_KEY, JSON.stringify(updated));
      } catch (e) { console.error(e); }
      return updated;
    });
    alert("최근 정기 뉴스 알림이 지속 보관함에 저장되었습니다.");
  };

  const deleteRecentScheduledNews = () => {
    setRecentScheduledNews(null);
    try {
      window.localStorage.removeItem(RECENT_SCHEDULED_NEWS_STORAGE_KEY);
    } catch (e) { console.error(e); }
  };

  const deleteSavedScheduledNews = (id: string) => {
    setSavedScheduledNews((prev) => {
      const updated = prev.filter((item) => item.id !== id);
      try {
        window.localStorage.setItem(SAVED_SCHEDULED_NEWS_STORAGE_KEY, JSON.stringify(updated));
      } catch (e) { console.error(e); }
      return updated;
    });
  };

  const saveRecentScheduledStockToPersistent = () => {
    if (!recentScheduledStock) return;
    setSavedScheduledStock((prev) => {
      if (prev.some((item) => item.id === recentScheduledStock.id)) {
        alert("이미 보관함에 저장된 기록입니다.");
        return prev;
      }
      const updated = [recentScheduledStock, ...prev];
      try {
        window.localStorage.setItem(SAVED_SCHEDULED_STOCK_STORAGE_KEY, JSON.stringify(updated));
      } catch (e) { console.error(e); }
      return updated;
    });
    alert("최근 정기 주가지수 알림이 지속 보관함에 저장되었습니다.");
  };

  const deleteRecentScheduledStock = () => {
    setRecentScheduledStock(null);
    try {
      window.localStorage.removeItem(RECENT_SCHEDULED_STOCK_STORAGE_KEY);
    } catch (e) { console.error(e); }
  };

  const deleteSavedScheduledStock = (id: string) => {
    setSavedScheduledStock((prev) => {
      const updated = prev.filter((item) => item.id !== id);
      try {
        window.localStorage.setItem(SAVED_SCHEDULED_STOCK_STORAGE_KEY, JSON.stringify(updated));
      } catch (e) { console.error(e); }
      return updated;
    });
  };

  const seenArticlesRef = useRef<Set<string>>(new Set());
  const breakingCountRef = useRef(0);
  const sentScheduledAlertsRef = useRef<Set<string>>(new Set());

  // Base64 VAPID Key를 Uint8Array로 변환
  const urlBase64ToUint8Array = (base64String: string) => {
    const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  };

  const isIosStandalonePwa = () => {
    if (typeof window === "undefined") return false;
    const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent);
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: fullscreen)").matches ||
      ("standalone" in navigator && Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
    return isIos && isStandalone;
  };

  const getPushEnvironmentLabel = () => {
    if (typeof window === "undefined") return "확인 불가";
    const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (!isIos) return "iPhone 아님";
    return isIosStandalonePwa() ? "iPhone PWA (홈 화면)" : "Safari 탭 (푸시 불가)";
  };

  const getCurrentPushSettings = (overrides?: Partial<PushSettings>): PushSettings => ({
    alertEnabled: overrides?.alertEnabled ?? alertEnabled,
    scheduledAlertEnabled: overrides?.scheduledAlertEnabled ?? scheduledAlertEnabled,
    scheduledNewsHours: overrides?.scheduledNewsHours ?? scheduledNewsHours,
    alertKeywords: overrides?.alertKeywords ?? alertKeywords,
  });

  const refreshPushSubscriptionStatus = async () => {
    try {
      const subRes = await fetch("/api/push-subscriptions", { cache: "no-store" });
      if (!subRes.ok) throw new Error(`구독 상태 조회 실패 (${subRes.status})`);
      const data = await subRes.json();
      const count = typeof data.count === "number" ? data.count : 0;
      setServerSubscriptionCount(count);
      setCronSecretConfigured(Boolean(data.cronSecretConfigured));
      setLastCronAt(typeof data.lastCronAt === "string" ? data.lastCronAt : null);
      setPushReady(Boolean(data.pushReady));
      const settings = Array.isArray(data.subscriberSettings)
        ? data.subscriberSettings
        : [];
      const localHoursLabel = formatNewsHoursLabel(scheduledNewsHours);
      const matched = settings.find(
        (item: { scheduledNewsHours?: string[] }) =>
          formatNewsHoursLabel(item.scheduledNewsHours || []) ===
          localHoursLabel,
      );
      const hoursFromServer = normalizeScheduledNewsHours(
        matched?.scheduledNewsHours ?? settings[0]?.scheduledNewsHours ?? null,
      );
      setServerNewsHours(settings.length > 0 ? hoursFromServer : null);
      return count;
    } catch (error) {
      console.error("구독 상태 조회 에러:", error);
      setServerSubscriptionCount(null);
      setServerNewsHours(null);
      setLastCronAt(null);
      return null;
    }
  };

  const syncPushPreferences = async (
    subscription?: PushSubscription | null,
    settings?: PushSettings,
  ) => {
    if (typeof window === "undefined") return;
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;

    const effectiveSettings = settings ?? getCurrentPushSettings();

    try {
      const registration = await navigator.serviceWorker.ready;
      const activeSubscription =
        subscription ?? (await registration.pushManager.getSubscription());
      if (!activeSubscription) return;

      const serialized = serializePushSubscription(activeSubscription);
      const prefRes = await fetch("/api/push-preferences", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: activeSubscription.endpoint,
          keys: serialized.keys,
          alertEnabled: effectiveSettings.alertEnabled,
          scheduledAlertEnabled: effectiveSettings.scheduledAlertEnabled,
          scheduledNewsHours: effectiveSettings.scheduledNewsHours,
          alertKeywords: effectiveSettings.alertKeywords,
        }),
      });

      // 서버가 이 기기의 구독을 잃어버렸으면(403/404) 새 구독으로 다시 등록한다.
      if (prefRes.status === 403 || prefRes.status === 404) {
        await enablePushNotification(false, true, effectiveSettings, true);
      }
    } catch (e) {
      console.error("알림 설정 서버 동기화 실패:", e);
    }
  };

  // 백엔드 백그라운드 웹 푸시 알림 등록
  const enablePushNotification = async (
    requestPermission = true,
    forceResubscribe = false,
    settingsOverride?: Partial<PushSettings>,
    silent = false,
  ) => {
    if (typeof window === "undefined") return false;
    // 앱이 스스로 복구할 때(silent)는 팝업을 띄우지 않는다.
    const alert = (message: string) =>
      silent ? console.warn(message) : window.alert(message);
    if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      console.warn("이 브라우저는 백그라운드 웹 푸시 알림을 지원하지 않습니다.");
      alert("이 브라우저/실행 방식에서는 백그라운드 푸시를 지원하지 않습니다.");
      return false;
    }

    const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (isIos && !isIosStandalonePwa()) {
      alert(
        "iPhone에서는 Safari 탭이 아니라 홈 화면에 추가한 NewsFlash 앱(PWA)에서 '설정 저장'을 눌러야 푸시 구독(count)이 등록됩니다.",
      );
      return false;
    }

    let permission = Notification.permission;
    if (permission !== "granted") {
      if (!requestPermission) return false;
      permission = await Notification.requestPermission();
      setNotificationPermission(permission);
      if (permission !== "granted") {
        alert("알림 권한이 허용되지 않았습니다. iPhone 설정 → 알림 → NewsFlash에서 허용해 주세요.");
        return false;
      }
    }

    const effectiveSettings = getCurrentPushSettings(settingsOverride);

    try {
      await navigator.serviceWorker.register("/sw.js");
      const registration = await navigator.serviceWorker.ready;

      const keyRes = await fetch("/api/push-subscriptions");
      if (!keyRes.ok) throw new Error("VAPID 키 조회 실패");
      const { vapidPublicKey } = await keyRes.json();
      if (!vapidPublicKey) throw new Error("VAPID 공개키가 비어 있습니다.");

      let subscription = await registration.pushManager.getSubscription();

      if (forceResubscribe && subscription) {
        // 옛 구독을 서버에서 먼저 지운다. (안 지우면 서버에 쓰지 않는 구독이 계속 남는다)
        try {
          await fetch("/api/push-subscriptions", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              endpoint: subscription.endpoint,
              keys: serializePushSubscription(subscription).keys,
            }),
          });
        } catch (error) {
          console.warn("옛 구독 서버 삭제 실패(무시하고 계속):", error);
        }
        await subscription.unsubscribe();
        subscription = null;
      }

      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
        });
      }

      const serializedSubscription = serializePushSubscription(subscription);
      if (!serializedSubscription.keys?.p256dh || !serializedSubscription.keys?.auth) {
        throw new Error("iPhone 구독 키 생성에 실패했습니다. PWA를 삭제 후 홈 화면에 다시 추가해 주세요.");
      }

      const saveRes = await fetch("/api/push-subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subscription: serializedSubscription,
          userAgent: navigator.userAgent,
          alertEnabled: effectiveSettings.alertEnabled,
          scheduledAlertEnabled: effectiveSettings.scheduledAlertEnabled,
          scheduledNewsHours: effectiveSettings.scheduledNewsHours,
          alertKeywords: effectiveSettings.alertKeywords,
        }),
      });

      if (!saveRes.ok) {
        const errData = await saveRes.json().catch(() => ({}));
        const detail =
          typeof errData.detail === "string" && errData.detail.trim()
            ? errData.detail
            : "";
        throw new Error(
          detail ||
            errData.error ||
            `서버 저장 실패 (상태 코드: ${saveRes.status})`,
        );
      }

      const saveData = await saveRes.json().catch(() => ({}));
      const savedCount =
        typeof saveData.count === "number" ? saveData.count : null;
      if (savedCount === null || savedCount < 1) {
        throw new Error(
          `서버 저장 응답 count가 0입니다. storage=${JSON.stringify(saveData.storage ?? null)}`,
        );
      }

      setDeviceRegistered(true);
      setDeviceStatus(null);
      setServerSubscriptionCount(savedCount);

      let latestCount = await refreshPushSubscriptionStatus();
      if (latestCount === null || latestCount < savedCount) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        latestCount = await refreshPushSubscriptionStatus();
      }

      console.log("백그라운드 웹 푸시 구독이 안전하게 백엔드에 연동되었습니다.", saveData);

      if (latestCount === null || latestCount < savedCount) {
        setPushConnectionMessage(
          `서버 저장 완료 (count=${savedCount}). 목록 조회는 잠시 후 반영될 수 있습니다.`,
        );
      }

      return true;
    } catch (e) {
      console.error("백그라운드 웹 푸시 연동 실패:", e);
      alert("백그라운드 알림 연동 실패: " + (e instanceof Error ? e.message : String(e)));
      return false;
    }
  };

  const connectIphonePush = async () => {
    setIsConnectingPush(true);
    setPushConnectionMessage("iPhone 푸시 연결 중...");

    const nextSettings: PushSettings = {
      alertEnabled: true,
      scheduledAlertEnabled: true,
      scheduledNewsHours,
      alertKeywords,
    };

    setAlertEnabled(true);
    setScheduledAlertEnabled(true);
    try {
      window.localStorage.setItem(ALERT_ENABLED_STORAGE_KEY, "true");
      window.localStorage.setItem(SCHEDULED_ALERT_ENABLED_STORAGE_KEY, "true");
      window.localStorage.setItem(ALERT_KEYWORDS_STORAGE_KEY, JSON.stringify(alertKeywords));
    } catch (e) {
      console.error(e);
    }

    try {
      const registered = await enablePushNotification(true, true, nextSettings);
      if (!registered) {
        setPushConnectionMessage("연결 실패: iPhone PWA에서 다시 시도해 주세요.");
        return;
      }

      const latestCount = await refreshPushSubscriptionStatus();
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      let sentCount = 0;
      let testData: { message?: string } = {};

      if (subscription) {
        const testRes = await fetch("/api/push-self-test", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          body: JSON.stringify({
            subscription: serializePushSubscription(subscription),
          }),
        });
        testData = await testRes.json().catch(() => ({}));
        sentCount =
          testRes.ok && typeof (testData as { sentCount?: number }).sentCount === "number"
            ? (testData as { sentCount: number }).sentCount
            : 0;
      }
      const countLabel = latestCount ?? "?";

      if ((latestCount ?? 0) < 1) {
        setPushConnectionMessage(
          `연결 실패: 서버 구독 count=${countLabel}. 서버 저장소(Upstash Redis) 연결을 확인해 주세요.`,
        );
        alert("서버 구독이 0입니다. 홈 화면 PWA에서 다시 연결해 주세요.");
        return;
      }

      if (sentCount > 0) {
        setPushConnectionMessage(
          `연결 완료! 서버 count=${countLabel}, 테스트 푸시 ${sentCount}건 발송됨.`,
        );
        alert("iPhone 푸시 연결 완료! 잠시 후 알림 팝업을 확인해 주세요.");
      } else {
        setPushConnectionMessage(
          `서버 count=${countLabel} 이지만 테스트 발송 sentCount=${sentCount}. ${testData.message || ""}`,
        );
        alert(`구독은 저장됐지만 테스트 발송이 ${sentCount}건입니다. 잠시 후 다시 확인해 주세요.`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setPushConnectionMessage(`연결 실패: ${message}`);
    } finally {
      setIsConnectingPush(false);
      await refreshPushSubscriptionStatus();
    }
  };

  // 백엔드 백그라운드 웹 푸시 알림 해제
  const disablePushNotification = async () => {
    if (typeof window === "undefined") return;
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;

    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();

      if (subscription) {
        // 1. 서버 측 구독 데이터 삭제 (소유권 증명용 keys 포함)
        await fetch("/api/push-subscriptions", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            endpoint: subscription.endpoint,
            keys: serializePushSubscription(subscription).keys,
          }),
        });

        // 2. 브라우저 구독 해제
        await subscription.unsubscribe();
        setDeviceRegistered(false);
        setDeviceStatus(null);
        console.log("백그라운드 웹 푸시 구독이 해제되었습니다.");
      }
    } catch (e) {
      console.error("백그라운드 웹 푸시 해제 에러:", e);
    }
  };

  /**
   * 이 기기의 서버 구독 상태를 확인하고 맞춘다. (앱을 열 때, 알림 안내판을 열 때)
   * - 서버에 등록돼 있으면: 서버에 저장된 설정을 화면·기기에 반영한다. (서버가 기준)
   * - 폰에는 구독이 있는데 서버에 없으면: 팝업 없이 새 구독으로 다시 등록한다.
   * - 서버가 "키가 안 맞는다(403)"고 기록했으면: 새 구독으로 다시 등록한다.
   * 끝나면 settingsHydratedRef를 켜서, 그 뒤의 변경만 서버로 보내게 한다.
   */
  const reconcileDevicePush = async (localSettings: PushSettings) => {
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        setDeviceRegistered(false);
        return;
      }

      await navigator.serviceWorker.register("/sw.js");
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();

      if (!subscription) {
        // iPhone이 구독을 만료시키면(서버는 410을 받고 명단에서 지움) 폰에도 구독이 사라진다.
        // 알림 권한이 있고 알림을 켜 둔 상태라면, 팝업 없이 새 구독으로 다시 등록한다.
        const wantsAlerts = localSettings.alertEnabled || localSettings.scheduledAlertEnabled;
        if (wantsAlerts && Notification.permission === "granted") {
          console.warn("이 기기에 푸시 구독이 없습니다. 다시 등록합니다.");
          const healed = await enablePushNotification(false, false, localSettings, true);
          setDeviceRegistered(healed);
        } else {
          setDeviceRegistered(false);
        }
        return;
      }

      const serialized = serializePushSubscription(subscription);
      const res = await fetch("/api/push-device", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ endpoint: serialized.endpoint, keys: serialized.keys }),
      });
      if (!res.ok) throw new Error(`기기 구독 확인 실패 (${res.status})`);
      const data = await res.json();

      const keyMismatch = data.registered && data.status?.lastStatusCode === 403;

      if (!data.registered || keyMismatch) {
        console.warn(
          keyMismatch
            ? "서버 키와 맞지 않는 구독입니다. 새로 연결합니다."
            : "서버에 이 기기 구독이 없습니다. 다시 등록합니다.",
        );
        if (Notification.permission === "granted") {
          const healed = await enablePushNotification(false, true, localSettings, true);
          setDeviceRegistered(healed);
        } else {
          setDeviceRegistered(false);
        }
        return;
      }

      const server = data.settings as PushSettings;
      setAlertEnabled(server.alertEnabled);
      setScheduledAlertEnabled(server.scheduledAlertEnabled);
      setScheduledNewsHours(normalizeScheduledNewsHours(server.scheduledNewsHours));
      setAlertKeywords(server.alertKeywords);
      try {
        window.localStorage.setItem(ALERT_ENABLED_STORAGE_KEY, JSON.stringify(server.alertEnabled));
        window.localStorage.setItem(
          SCHEDULED_ALERT_ENABLED_STORAGE_KEY,
          JSON.stringify(server.scheduledAlertEnabled),
        );
        window.localStorage.setItem(
          SCHEDULED_NEWS_HOURS_STORAGE_KEY,
          JSON.stringify(normalizeScheduledNewsHours(server.scheduledNewsHours)),
        );
        window.localStorage.setItem(ALERT_KEYWORDS_STORAGE_KEY, JSON.stringify(server.alertKeywords));
      } catch {}
      setDeviceRegistered(true);
      setDeviceStatus(data.status ?? null);
    } catch (error) {
      console.warn("기기 푸시 상태 확인 실패:", error);
    } finally {
      settingsHydratedRef.current = true;
    }
  };

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("clip");
    if (!id) return;
    setFocusClipId(id);
    setNewsClipOpen(true);
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const localSettings: PushSettings = {
        alertEnabled: false,
        scheduledAlertEnabled: true,
        scheduledNewsHours: [...DEFAULT_NEWS_HOURS],
        alertKeywords: [],
      };
      try {
        const savedKeywords = window.localStorage.getItem(ALERT_KEYWORDS_STORAGE_KEY);
        if (savedKeywords) {
          const parsed = JSON.parse(savedKeywords);
          if (Array.isArray(parsed)) {
            setAlertKeywords(parsed);
            localSettings.alertKeywords = parsed;
          }
        }

        const savedAlert = window.localStorage.getItem(ALERT_ENABLED_STORAGE_KEY);
        if (savedAlert !== null) {
          setAlertEnabled(JSON.parse(savedAlert));
          localSettings.alertEnabled = JSON.parse(savedAlert);
        }

        const savedScheduled = window.localStorage.getItem(SCHEDULED_ALERT_ENABLED_STORAGE_KEY);
        if (savedScheduled !== null) {
          setScheduledAlertEnabled(JSON.parse(savedScheduled));
          localSettings.scheduledAlertEnabled = JSON.parse(savedScheduled);
        }

        const savedHours = window.localStorage.getItem(SCHEDULED_NEWS_HOURS_STORAGE_KEY);
        if (savedHours) {
          const hours = normalizeScheduledNewsHours(JSON.parse(savedHours));
          setScheduledNewsHours(hours);
          localSettings.scheduledNewsHours = hours;
        }
      } catch (e) {
        console.error("알림 설정 복원 에러:", e);
      }

      if ("Notification" in window) {
        setNotificationPermission(Notification.permission);
      }

      // 폰의 구독을 서버와 맞춘다. (서버 설정이 기준, 빠졌으면 자동 재등록)
      reconcileDevicePush(localSettings).catch(console.error);
    }
  }, []);

  useEffect(() => {
    if (selectedDetailView !== "알림 안내판") return;
    refreshPushSubscriptionStatus().catch(console.error);
    if (settingsHydratedRef.current) {
      reconcileDevicePush(getCurrentPushSettings()).catch(console.error);
    }
  }, [selectedDetailView]);

  useEffect(() => {
    if (typeof window === "undefined" || loading) return;

    const params = new URLSearchParams(window.location.search);
    if (params.get("view") === "alerts") {
      openAlertBoard({
        alertId: params.get("alert"),
        focus: params.get("focus") || "news",
      });
    }
  }, [loading]);

  useEffect(() => {
    loadReceivedAlerts().then(setReceivedAlerts).catch(console.error);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

    const onMessage = (event: MessageEvent) => {
      const data = event.data;
      if (data?.type === "ALERT_RECEIVED") {
        loadReceivedAlerts().then(setReceivedAlerts).catch(console.error);
        return;
      }

      if (!data || data.type !== "OPEN_ALERT_BOARD") return;
      openAlertBoard({
        alertId: typeof data.alertId === "string" ? data.alertId : null,
        focus: data.focus || "news",
        title: data.title,
        body: data.body,
        articles: Array.isArray(data.articles) ? data.articles : [],
      });
    };

    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => {
      navigator.serviceWorker.removeEventListener("message", onMessage);
    };
  }, []);

  const toggleScheduledAlertEnabled = () => {
    const nextState = !scheduledAlertEnabled;
    setScheduledAlertEnabled(nextState);
    try {
      window.localStorage.setItem(SCHEDULED_ALERT_ENABLED_STORAGE_KEY, JSON.stringify(nextState));
    } catch (err) {
      console.error("정기 알림 상태 저장 에러:", err);
    }

    if (nextState) {
      enablePushNotification(true, false, {
        alertEnabled,
        scheduledAlertEnabled: nextState,
        scheduledNewsHours,
        alertKeywords,
      }).catch(console.error);
    } else if (!alertEnabled) {
      disablePushNotification().catch(console.error);
    }
  };

  const sendArticleNotification = (article: Article) => {
    if (typeof window === "undefined") return;

    if (!("Notification" in window)) {
      alert("이 브라우저는 알림 기능을 지원하지 않습니다.");
      return;
    }

    const translation = translations[getTranslationKey(article)]?.result;
    const displayTitle = translation ? translation.titleKo : article.title;
    const displayBody = translation ? translation.summaryKo : article.description;

    const showNotification = () => {
      try {
        const options: NotificationOptions = {
          body: displayBody || "자세한 내용은 클릭하여 확인하세요.",
          icon: article.imageUrl || "/icons/icon-192.png",
          tag: article.link || article.title,
          data: {
            url: article.link
          }
        };

        const notification = new Notification(displayTitle, options);
        notification.onclick = () => {
          window.focus();
          window.open(article.link, "_blank");
        };
      } catch (e) {
        console.error("알림 발송 실패:", e);
        if ("serviceWorker" in navigator) {
          navigator.serviceWorker.ready.then((registration) => {
            registration.showNotification(displayTitle, {
              body: displayBody || "자세한 내용은 클릭하여 확인하세요.",
              icon: article.imageUrl || "/icons/icon-192.png",
              tag: article.link || article.title,
              data: {
                url: article.link
              }
            });
          }).catch(err => console.error("서비스 워커 알림 실패:", err));
        }
      }
    };

    if (Notification.permission === "granted") {
      showNotification();
    } else if (Notification.permission !== "denied") {
      Notification.requestPermission().then((permission) => {
        setNotificationPermission(permission);
        if (permission === "granted") {
          showNotification();
        }
      });
    } else {
      alert("알림 권한이 거부되어 있습니다. 브라우저 설정에서 알림 권한을 허용해주세요.");
    }
  };

  const checkNewArticlesForKeywords = async (articles: Article[]) => {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    if (!alertEnabled || alertKeywords.length === 0 || Notification.permission !== "granted") return;
    if (await hasPushSubscription()) {
      hasWebPushSubscriptionRef.current = true;
      return;
    }

    const newArticles = articles.filter(
      (art) => !isAlreadySeenArticle(seenArticlesRef.current, art.title, art.link),
    );
    if (newArticles.length === 0) return;

    newArticles.forEach(article => {
      const textToSearch = `${article.title} ${article.description}`.toLowerCase();
      
      const matchedKeyword = alertKeywords.find((kw) =>
        isKeywordMatch(textToSearch, kw),
      );

      if (matchedKeyword) {
        try {
          const displayTitle = `🚨 [속보 알림: ${matchedKeyword}] ${article.title}`;
          const options: NotificationOptions = {
            body: article.description || "자세한 내용은 클릭하여 확인하세요.",
            icon: article.imageUrl || "/icons/icon-192.png",
            tag: article.link || article.title,
            data: {
              url: article.link
            }
          };

          const notification = new Notification(displayTitle, options);
          notification.onclick = () => {
            window.focus();
            window.open(article.link, "_blank");
          };
          persistReceivedAlert({
            id: `keyword:${article.link || article.title}`,
            kind: "keyword",
            title: displayTitle,
            body: article.description || "자세한 내용은 클릭하여 확인하세요.",
            url: article.link,
            source: article.source,
            receivedAt: new Date().toISOString(),
          });
        } catch (e) {
          console.error("자동 속보 알림 전송 실패:", e);
        }
      }
    });
  };

  const handleAddOrEditKeyword = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = keywordInput.trim();
    if (!trimmed) return;

    if (!isAlertKeywordValid(trimmed)) {
      alert("키워드는 2글자 이상으로 등록해 주세요. 예: 환율, 금리+한국");
      return;
    }

    if (editingIndex !== null) {
      setAlertKeywords((current) => {
        const updated = [...current];
        updated[editingIndex] = trimmed;
        return updated;
      });
      setEditingIndex(null);
    } else {
      if (alertKeywords.includes(trimmed)) {
        alert("이미 등록된 키워드입니다.");
        return;
      }
      setAlertKeywords((current) => [...current, trimmed]);
    }
    setKeywordInput("");
  };

  const startEditingKeyword = (index: number) => {
    setKeywordInput(alertKeywords[index]);
    setEditingIndex(index);
  };

  const cancelEditing = () => {
    setKeywordInput("");
    setEditingIndex(null);
  };

  const deleteKeyword = (index: number) => {
    setAlertKeywords((current) => current.filter((_, idx) => idx !== index));
    if (editingIndex === index) {
      setKeywordInput("");
      setEditingIndex(null);
    }
  };

  const saveKeywordSettings = async () => {
    try {
      window.localStorage.setItem(ALERT_KEYWORDS_STORAGE_KEY, JSON.stringify(alertKeywords));
      window.localStorage.setItem(ALERT_ENABLED_STORAGE_KEY, JSON.stringify(alertEnabled));
      window.localStorage.setItem(SCHEDULED_ALERT_ENABLED_STORAGE_KEY, JSON.stringify(scheduledAlertEnabled));
      window.localStorage.setItem(
        SCHEDULED_NEWS_HOURS_STORAGE_KEY,
        JSON.stringify(normalizeScheduledNewsHours(scheduledNewsHours)),
      );

      if (alertEnabled || scheduledAlertEnabled) {
        const registered = await enablePushNotification(true, false, {
          alertEnabled,
          scheduledAlertEnabled,
          scheduledNewsHours,
          alertKeywords,
        });
        if (registered) {
          alert("알림 설정이 저장되었고 푸시가 연동되었습니다.");
        } else if (Notification.permission !== "granted") {
          alert("알림 설정은 저장되었으나, 알림 권한이 허용되지 않았습니다. iPhone 설정 → 알림 → NewsFlash에서 확인해 주세요.");
        } else {
          alert("알림 설정은 저장되었으나 푸시 연결에 실패했습니다. 홈 화면 앱에서 '푸시 연결하기'를 다시 눌러 주세요.");
        }
        await refreshPushSubscriptionStatus();
        return;
      }

      await syncPushPreferences();
      alert("알림 설정이 정상적으로 저장되었습니다.");
    } catch (err) {
      console.error("알림 설정 저장 오류:", err);
      alert("설정을 저장하는데 오류가 발생했습니다.");
    }
  };

  const toggleAlertEnabled = () => {
    const nextState = !alertEnabled;
    setAlertEnabled(nextState);

    if (nextState) {
      enablePushNotification(true, false, {
        alertEnabled: nextState,
        scheduledAlertEnabled,
        scheduledNewsHours,
        alertKeywords,
      }).catch(console.error);
    } else if (!scheduledAlertEnabled) {
      disablePushNotification().catch(console.error);
    }
  };

  async function fetchMarketData() {
    try {
      setMarketError(null);

      const marketResponse = await fetch("/api/market", {
        cache: "no-store",
      });

      if (!marketResponse.ok) {
        throw new Error("경제 지표를 불러오는데 실패했습니다.");
      }

      const marketResponseData = await marketResponse.json();
      setMarketData(
        Array.isArray(marketResponseData.markets)
          ? marketResponseData.markets
          : [],
      );
      setMarketFetchedAt(marketResponseData.fetchedAt || null);
    } catch (err) {
      console.error("경제 지표 로딩 에러:", err);
      setMarketData([]);
      setMarketFetchedAt(null);
      setMarketError("경제 지표 연동 지연");
    }
  }

  const startPolicyEdit = (item: CompactMarketCard) => {
    if (!item.policyId) return;
    setPolicyEditId(item.policyId);
    setPolicyDraftValue(item.value);
    setPolicyDraftReason("");
    setPolicyEditError("");
  };

  const savePolicyRate = async () => {
    if (!policyEditId) return;
    setPolicySaving(true);
    setPolicyEditError("");

    try {
      const response = await fetch("/api/policy-rates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: policyEditId,
          value: policyDraftValue,
          reason: policyDraftReason,
        }),
      });
      const payload = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(payload.error || "기준금리를 저장하지 못했습니다.");
      }

      setPolicyEditId(null);
      await fetchMarketData();
    } catch (error) {
      setPolicyEditError(error instanceof Error ? error.message : "기준금리를 저장하지 못했습니다.");
    } finally {
      setPolicySaving(false);
    }
  };

  async function fetchBreakingNews() {
    try {
      const breakingResponse = await fetch("/api/breaking", {
        cache: "no-store",
      });

      if (!breakingResponse.ok) {
        throw new Error("주요 속보를 불러오는데 실패했습니다.");
      }

      const breakingData = await breakingResponse.json();
      const articles = breakingData.articles || [];
      const featured = Array.isArray(breakingData.featured) && breakingData.featured.length > 0
        ? breakingData.featured
        : articles;

      if (seenArticlesRef.current.size === 0) {
        articles.forEach((art: Article) =>
          rememberSeenArticle(seenArticlesRef.current, art.title, art.link),
        );
      } else {
        await checkNewArticlesForKeywords(articles);
        articles.forEach((art: Article) =>
          rememberSeenArticle(seenArticlesRef.current, art.title, art.link),
        );
      }

      breakingCountRef.current = articles.length;
      setBreakingNews(articles);
      setFeaturedBreaking(featured);
      setBreakingUpdatedAt(breakingData.lastUpdated || new Date().toISOString());
      setBreakingError(null);
    } catch (err) {
      console.error("주요 속보 로딩 에러:", err);
      setBreakingError(
        breakingCountRef.current > 0
          ? "주요 속보를 갱신하지 못했습니다. 이전 목록을 보여 줍니다."
          : "주요 속보를 불러오지 못했습니다.",
      );
      if (breakingCountRef.current === 0) {
        setError("일부 뉴스 데이터 연동이 지연되고 있습니다.");
      }
    } finally {
      setBreakingReady(true);
    }
  }

  async function fetchEconomyNews() {
    try {
      const economyResponse = await fetch("/api/economy", {
        cache: "no-store",
      });

      if (!economyResponse.ok) {
        return;
      }

      const economyData = await economyResponse.json();
      setEconomyFeed(Array.isArray(economyData.articles) ? economyData.articles : []);
    } catch (err) {
      console.error("경제 뉴스 로딩 에러:", err);
    }
  }

  async function fetchInternationalNews() {
    try {
      setInternationalLoading(true);

      const internationalResponse = await fetch("/api/international", {
        cache: "no-store",
      });

      if (!internationalResponse.ok) {
        return;
      }

      const internationalData = await internationalResponse.json();
      setInternationalNews(internationalData.articles || []);
    } catch (err) {
      console.error("국제 뉴스 로딩 에러:", err);
      setInternationalNews([]);
    } finally {
      setInternationalLoading(false);
    }
  }

  async function fetchCartoons() {
    try {
      const cartoonsResponse = await fetch("/api/cartoons", {
        cache: "no-store",
      });

      if (!cartoonsResponse.ok) {
        return;
      }

      const cartoonsData = await cartoonsResponse.json();
      setCartoons(cartoonsData.cartoons || []);
    } catch (err) {
      console.error("시사만평 로딩 에러:", err);
      setCartoons([]);
    }
  }

  async function fetchCommunityIssues() {
    try {
      setCommunityLoading(true);

      const communityResponse = await fetch("/api/community", {
        cache: "no-store",
      });

      if (!communityResponse.ok) {
        return;
      }

      const communityData = await communityResponse.json();
      setCommunityIssues(communityData.issues || []);
    } catch (err) {
      console.error("커뮤니티 반응 로딩 에러:", err);
      setCommunityIssues([]);
    } finally {
      setCommunityLoading(false);
    }
  }

  useEffect(() => {
    setLoading(false);

    void fetchMarketData();
    void fetchBreakingNews();
    void fetchEconomyNews();
    void fetchCartoons();
    void fetchInternationalNews();
    void fetchCommunityIssues();

    const breakingInterval = setInterval(
      () => void fetchBreakingNews(),
      BREAKING_REFRESH_MS,
    );
    const economyInterval = setInterval(
      () => void fetchEconomyNews(),
      BREAKING_REFRESH_MS,
    );
    const cartoonInterval = setInterval(
      () => void fetchCartoons(),
      CARTOON_REFRESH_MS,
    );
    const communityInterval = setInterval(
      () => void fetchCommunityIssues(),
      COMMUNITY_REFRESH_MS,
    );
    const internationalInterval = setInterval(
      () => void fetchInternationalNews(),
      INTERNATIONAL_REFRESH_MS,
    );
    const marketInterval = setInterval(
      () => void fetchMarketData(),
      MARKET_REFRESH_MS,
    );

    return () => {
      clearInterval(breakingInterval);
      clearInterval(economyInterval);
      clearInterval(cartoonInterval);
      clearInterval(communityInterval);
      clearInterval(internationalInterval);
      clearInterval(marketInterval);
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        SAVED_ARTICLES_STORAGE_KEY,
        JSON.stringify(savedArticles),
      );
    } catch (err) {
      console.error("보관 기사 저장 에러:", err);
    }
  }, [savedArticles]);

  const breakingUpdatedLabel = useMemo(() => {
    if (!breakingUpdatedAt) {
      return "";
    }

    const date = new Date(breakingUpdatedAt);

    if (Number.isNaN(date.getTime())) {
      return "";
    }

    return date.toLocaleTimeString("ko-KR", {
      hour: "2-digit",
      minute: "2-digit",
    });
  }, [breakingUpdatedAt]);

  const breakingEmptyMessage = breakingError
    ? breakingError
    : breakingReady
      ? "표시할 주요 속보가 없습니다."
      : "주요 속보를 불러오는 중...";

  const todayText = useMemo(() => {
    return new Date().toLocaleDateString("ko-KR", {
      year: "numeric",
      month: "long",
      day: "numeric",
      weekday: "long",
    });
  }, []);

  const economyIndicators = useMemo<EconomyIndicator[]>(() => {
    return ECONOMY_INDICATORS.map((indicator) => {
      const marketItem = marketData.find(
        (item) => item.key === indicator.key && item.status === "ok",
      );

      if (!marketItem) {
        return indicator;
      }

      const changeText = `${marketItem.change} (${marketItem.changeRate})`;

      return {
        ...indicator,
        value: marketItem.value,
        change: changeText,
        status: marketItem.status,
      };
    });
  }, [marketData]);

  const koreanMarketCards = useMemo<CompactMarketCard[]>(() => {
    return ["kospi", "kosdaq"].map((key) => {
      const indicator = economyIndicators.find((item) => item.key === key);

      return {
        label: indicator?.label || key.toUpperCase(),
        value: indicator?.value || "준비 중",
        change: indicator?.change || "-",
        changeTone: (indicator?.change || "").startsWith("-")
          ? "down"
          : (indicator?.change || "") === "-"
            ? "neutral"
            : "up",
      };
    });
  }, [economyIndicators]);

  const usMarketCards = useMemo<CompactMarketCard[]>(() => {
    const marketItem = marketData.find(
      (item) => item.key === "us-market" && item.status === "ok",
    );

    if (!marketItem) {
      return ["DOW", "NASDAQ", "S&P500"].map((label) => ({
        label,
        value: "준비 중",
        change: "-",
        changeTone: "neutral",
      }));
    }

    const valueEntries = [marketItem.value, ...marketItem.change.split(" · ")];
    const changeEntries = marketItem.changeRate.split(" · ");
    const valueMap = new Map<string, string>();
    const changeMap = new Map<string, string>();

    valueEntries.forEach((entry) => {
      const trimmed = entry.trim();
      const firstSpaceIndex = trimmed.indexOf(" ");

      if (firstSpaceIndex > 0) {
        valueMap.set(
          trimmed.slice(0, firstSpaceIndex),
          trimmed.slice(firstSpaceIndex + 1),
        );
      }
    });

    changeEntries.forEach((entry) => {
      const trimmed = entry.trim();
      const firstSpaceIndex = trimmed.indexOf(" ");

      if (firstSpaceIndex > 0) {
        changeMap.set(
          trimmed.slice(0, firstSpaceIndex),
          trimmed.slice(firstSpaceIndex + 1),
        );
      }
    });

    return ["DOW", "NASDAQ", "S&P500"].map((label) => {
      const changeText = changeMap.get(label) || "-";

      return {
        label,
        value: valueMap.get(label) || "준비 중",
        change: changeText,
        changeTone: changeText.startsWith("-")
          ? "down"
          : changeText === "-"
            ? "neutral"
            : "up",
      };
    });
  }, [marketData]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    setShowDebugTools(params.get("debug") === "1");
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    // 기기 설정을 다 불러오기 전(기본값 상태)에는 서버에 쓰지 않는다.
    if (!settingsHydratedRef.current) return;

    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          ALERT_KEYWORDS_STORAGE_KEY,
          JSON.stringify(alertKeywords),
        );
        window.localStorage.setItem(
          ALERT_ENABLED_STORAGE_KEY,
          JSON.stringify(alertEnabled),
        );
        window.localStorage.setItem(
          SCHEDULED_ALERT_ENABLED_STORAGE_KEY,
          JSON.stringify(scheduledAlertEnabled),
        );
        window.localStorage.setItem(
          SCHEDULED_NEWS_HOURS_STORAGE_KEY,
          JSON.stringify(normalizeScheduledNewsHours(scheduledNewsHours)),
        );
      } catch (error) {
        console.error(error);
      }

      syncPushPreferences(undefined, {
        alertEnabled,
        scheduledAlertEnabled,
        scheduledNewsHours,
        alertKeywords,
      }).catch(console.error);
    }, 600);

    return () => window.clearTimeout(timer);
  }, [alertKeywords, alertEnabled, scheduledAlertEnabled, scheduledNewsHours]);

  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

    const refreshWebPushFlag = async () => {
      try {
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.getSubscription();
        hasWebPushSubscriptionRef.current = Boolean(subscription);
      } catch {
        hasWebPushSubscriptionRef.current = false;
      }
    };

    refreshWebPushFlag();
    const timer = window.setInterval(refreshWebPushFlag, 60_000);
    return () => window.clearInterval(timer);
  }, [scheduledAlertEnabled, serverSubscriptionCount]);

  useEffect(() => {
    if (typeof window === "undefined" || !("Notification" in window)) return;

    const checkScheduledAlerts = () => {
      if (!scheduledAlertEnabled || Notification.permission !== "granted") return;

      const now = new Date();
      const kstOffset = 9 * 60 * 60 * 1000;
      const kstDate = new Date(now.getTime() + kstOffset);
      const year = kstDate.getUTCFullYear();
      const month = String(kstDate.getUTCMonth() + 1).padStart(2, "0");
      const date = String(kstDate.getUTCDate()).padStart(2, "0");
      const hours = String(kstDate.getUTCHours()).padStart(2, "0");
      const minutes = kstDate.getUTCMinutes();
      const timeStr = `${hours}:${String(minutes).padStart(2, "0")}`;
      const dateStr = `${year}-${month}-${date}`;
      const hourSlot = `${hours}:00`;
      // Prefer server Web Push when subscribed to avoid duplicate popups.
      const useClientPopup = !hasWebPushSubscriptionRef.current;

      // 1. 정기 뉴스 알림 (사용자 선택 슬롯)
      const newsHours = normalizeScheduledNewsHours(scheduledNewsHours);
      if (newsHours.includes(hourSlot)) {
        const alertKey = `${dateStr}-${hourSlot}-news`;
        if (!sentScheduledAlertsRef.current.has(alertKey) && (featuredBreaking.length > 0 || breakingNews.length > 0)) {
          sentScheduledAlertsRef.current.add(alertKey);
          
          const pool = featuredBreaking.length > 0 ? featuredBreaking : breakingNews;
          const top5 = pool.slice(0, 5);
          const title = `📰 [정기 뉴스 알림] ${hours}시 최신 뉴스 5선`;
          const body = top5.map((art, idx) => `${idx + 1}. ${art.title}`).join("\n");
          
          if (useClientPopup) {
            try {
              const notification = new Notification(title, {
                body,
                icon: top5[0]?.imageUrl || "/icons/icon-192.png",
                tag: alertKey,
                data: {
                  url: "/?view=alerts&focus=news#recent-scheduled-alerts",
                  focus: "news",
                },
              });
              notification.onclick = () => {
                window.focus();
                openAlertBoard({
                  focus: "news",
                  title,
                  articles: top5,
                });
              };
              persistReceivedAlert({
                id: alertKey,
                kind: "news",
                title,
                body,
                url: "/?view=alerts&focus=news#recent-scheduled-alerts",
                receivedAt: new Date().toISOString(),
                articles: top5.map((art) => ({
                  title: art.title,
                  link: art.link,
                  source: art.source,
                })),
              });
            } catch (e) {
              console.error("정기 뉴스 알림 발송 실패:", e);
            }
          }
          triggerScheduledNewsRecord(title, top5);
        }
      }

      // 2. 정기 주가지수 알림
      const stockHours = [...STOCK_HOURS];
      if (stockHours.includes(hourSlot)) {
        const alertKey = `${dateStr}-${hourSlot}-stock`;
        if (!sentScheduledAlertsRef.current.has(alertKey)) {
          sentScheduledAlertsRef.current.add(alertKey);

          let title = "";
          let body = "";

          if (timeStr === "07:00" || hourSlot === "07:00") {
            title = `📊 [아침 증시 알림] 전일 KOSPI 및 미 증시 현황`;
            const kospiCard = koreanMarketCards.find(c => c.label.toUpperCase() === "KOSPI");
            const dowCard = usMarketCards.find(c => c.label.toUpperCase() === "DOW");
            const nasdaqCard = usMarketCards.find(c => c.label.toUpperCase() === "NASDAQ");
            const spCard = usMarketCards.find(c => c.label.toUpperCase() === "S&P500");

            body = [
              `· KOSPI: ${kospiCard?.value || "-"} (${kospiCard?.change || "-"})`,
              `· DOW: ${dowCard?.value || "-"} (${dowCard?.change || "-"})`,
              `· NASDAQ: ${nasdaqCard?.value || "-"} (${nasdaqCard?.change || "-"})`,
              `· S&P500: ${spCard?.value || "-"} (${spCard?.change || "-"})`,
            ].join("\n");
          } else {
            title = `📊 [${hours}시 증시 알림] KOSPI · KOSDAQ 현황`;
            const kospiCard = koreanMarketCards.find(c => c.label.toUpperCase() === "KOSPI");
            const kosdaqCard = koreanMarketCards.find(c => c.label.toUpperCase() === "KOSDAQ");

            body = [
              `· KOSPI: ${kospiCard?.value || "-"} (${kospiCard?.change || "-"})`,
              `· KOSDAQ: ${kosdaqCard?.value || "-"} (${kosdaqCard?.change || "-"})`,
            ].join("\n");
          }

          if (useClientPopup) {
            try {
              const notification = new Notification(title, {
                body,
                icon: "/icons/icon-192.png",
                tag: alertKey,
                data: {
                  url: "/?view=alerts&focus=stock#recent-scheduled-alerts",
                  focus: "stock",
                },
              });
              notification.onclick = () => {
                window.focus();
                openAlertBoard({
                  focus: "stock",
                  title,
                  body,
                });
              };
              persistReceivedAlert({
                id: alertKey,
                kind: "stock",
                title,
                body,
                url: "/?view=alerts&focus=stock#recent-scheduled-alerts",
                receivedAt: new Date().toISOString(),
              });
            } catch (e) {
              console.error("정기 증시 알림 발송 실패:", e);
            }
          }
          triggerScheduledStockRecord(title, body);
        }
      }
    };

    const timer = setInterval(checkScheduledAlerts, 20000);
    return () => clearInterval(timer);
  }, [scheduledAlertEnabled, scheduledNewsHours, breakingNews, featuredBreaking, koreanMarketCards, usMarketCards]);

  const fxRateCard = useMemo<CompactMarketCard>(() => {
    const indicator = economyIndicators.find((item) => item.key === "usdkrw");

    return {
      label: indicator?.label || "USD/KRW",
      value: indicator?.value || "준비 중",
      change: indicator?.change || "-",
      changeTone: (indicator?.change || "").startsWith("-")
        ? "down"
        : (indicator?.change || "") === "-"
          ? "neutral"
          : "up",
    };
  }, [economyIndicators]);

  const rateCards = useMemo<CompactMarketCard[]>(() => {
    const marketItem = marketData.find(
      (item) => item.key === "rates" && item.status === "ok",
    );

    if (!marketItem) {
      return [
        { label: "미국 기준금리", value: "준비 중", change: "-", changeTone: "neutral" },
        { label: "한국 기준금리", value: "준비 중", change: "-", changeTone: "neutral" },
        { label: "미국 10년물", value: "준비 중", change: "-", changeTone: "neutral" },
      ];
    }

    if (Array.isArray(marketItem.details) && marketItem.details.length > 0) {
      return marketItem.details.map((detail) => ({
        label: detail.label,
        value: detail.value,
        change: detail.changeRate || "-",
        changeTone: detail.id
          ? "neutral"
          : detail.changeRate?.startsWith("-")
            ? "down"
            : detail.changeRate?.startsWith("+")
              ? "up"
              : "neutral",
        policyId: detail.id,
        updatedAt: detail.updatedAt,
        reason: detail.reason,
      }));
    }

    const secondaryEntries = marketItem.change.split(" · ").map((entry) => entry.trim());

    return [
      {
        label: "미국 기준금리",
        value: marketItem.value.replace("미국 ", ""),
        change: "수동 기준값",
        changeTone: "neutral",
      },
      {
        label: "한국 기준금리",
        value: (secondaryEntries.find((entry) => entry.startsWith("한국 ")) || "한국 준비 중").replace("한국 ", ""),
        change: "수동 기준값",
        changeTone: "neutral",
      },
      {
        label: "미국 10년물",
        value: (secondaryEntries.find((entry) => entry.startsWith("미국 10년물 ")) || "미국 10년물 준비 중").replace("미국 10년물 ", ""),
        change: marketItem.changeRate || "-",
        changeTone: "up",
      },
    ];
  }, [marketData]);

  const topIssues = useMemo<IssueGroup[]>(() => {
    const articles = [...breakingNews, ...internationalNews];
    const groups: Array<{
      category: string;
      tokens: string[];
      anchorTokens: string[];
      articles: Article[];
    }> = [];

    articles.forEach((article) => {
      const category = getIssueCategory(article);
      const tokens = extractIssueTokens(article);
      const specificTokens = getSpecificIssueTokens(tokens, category);
      const normalizedTitleKey = normalizeIssueText(article.title).replace(/\s/g, "");

      const existingGroup = groups.find((group) => {
        const sameCategory = group.category === category;
        const groupSpecificTokens = group.anchorTokens.length > 0
          ? group.anchorTokens
          : getSpecificIssueTokens(group.tokens, group.category);
        const overlapCount = countTokenOverlap(
          specificTokens.slice(0, 6),
          groupSpecificTokens.slice(0, 6),
        );
        const hasSameLeadToken =
          specificTokens.length > 0 &&
          groupSpecificTokens.length > 0 &&
          specificTokens[0] === groupSpecificTokens[0];
        const similarTitle = group.articles.some((item) => {
          const itemTitleKey = normalizeIssueText(item.title).replace(/\s/g, "");
          return (
            normalizedTitleKey.length > 14 &&
            itemTitleKey.length > 14 &&
            (normalizedTitleKey.includes(itemTitleKey.slice(0, 16)) ||
              itemTitleKey.includes(normalizedTitleKey.slice(0, 16)))
          );
        });

        if (!sameCategory) {
          return similarTitle && overlapCount >= 2;
        }

        if (isPoliticalCategory(category)) {
          return similarTitle || overlapCount >= 2 || (hasSameLeadToken && overlapCount >= 1 && group.articles.length < 8);
        }

        return similarTitle || overlapCount >= 2 || (hasSameLeadToken && overlapCount >= 1);
      });

      if (existingGroup) {
        if (
          !existingGroup.articles.some(
            (item) => item.link === article.link || item.title === article.title,
          )
        ) {
          existingGroup.articles.push(article);
          existingGroup.tokens = Array.from(
            new Set([...existingGroup.tokens, ...tokens]),
          ).slice(0, 12);
        }

        return;
      }

      groups.push({
        category,
        tokens,
        anchorTokens: specificTokens.slice(0, 6),
        articles: [article],
      });
    });

    return groups
      .map((group) => {
        const relatedArticles = group.articles;
        const representativeArticle = pickRepresentativeArticle(relatedArticles);
        const relatedSources = Array.from(
          new Set(relatedArticles.map((article) => article.source)),
        ).slice(0, 5);
        const issueKeyword = buildIssueKeyword(group.category, group.tokens);
        const score = getIssueScore(relatedArticles, relatedSources, group.category);

        return {
          ...representativeArticle,
          issueKeyword,
          relatedCount: relatedArticles.length,
          relatedSources,
          relatedArticles: relatedArticles.slice(0, 4),
          score,
        };
      })
      .sort((a, b) => {
        const scoreDiff = (b.score || 0) - (a.score || 0);

        if (scoreDiff !== 0) {
          return scoreDiff;
        }

        return new Date(b.pubDate).getTime() - new Date(a.pubDate).getTime();
      })
      .slice(0, 10);
  }, [breakingNews, internationalNews]);

  const loadKeywordFeed = async (keywords: string[]) => {
    setKeywordFeedLoading(true);
    try {
      const response = await fetch(`/api/keyword-news?keywords=${encodeURIComponent(keywords.join(","))}`, {
        cache: "no-store",
      });
      const data = await response.json();
      setKeywordFeed({
        articles: Array.isArray(data.articles) ? data.articles : [],
        keywords: Array.isArray(data.keywords) ? data.keywords : [],
        blogEnabled: Boolean(data.blogEnabled),
      });
    } catch (error) {
      console.error("키워드 모아보기 로딩 에러:", error);
      setKeywordFeed({ articles: [], keywords, blogEnabled: false });
    } finally {
      setKeywordFeedLoading(false);
    }
  };

  const loadYoutubeFeed = async () => {
    setYoutubeLoading(true);
    try {
      const response = await fetch("/api/youtube", { cache: "no-store" });
      const data = await response.json();
      setYoutubeFeed(Array.isArray(data.articles) ? data.articles : []);
    } catch (error) {
      console.error("유튜브 로딩 에러:", error);
      setYoutubeFeed([]);
    } finally {
      setYoutubeLoading(false);
    }
  };

  const economicNews = useMemo(() => {
    return selectEconomyNews([...economyFeed, ...breakingNews]);
  }, [economyFeed, breakingNews]);

  const regionArticles = useMemo(() => {
    const matchesKeyword = (article: Article, keyword: string) => {
      const text = `${article.title} ${article.description}`;
      return text.includes(keyword);
    };

    if (selectedRegionKeyword) {
      return breakingNews.filter((article) =>
        matchesKeyword(article, selectedRegionKeyword),
      );
    }

    if (selectedRegion === "전체") {
      return breakingNews.filter((article) => {
        return Object.values(REGION_KEYWORDS).some((keywords) =>
          keywords.some((keyword) => matchesKeyword(article, keyword)),
        );
      });
    }

    const keywords = REGION_KEYWORDS[selectedRegion];

    return breakingNews.filter((article) => {
      return keywords.some((keyword) => matchesKeyword(article, keyword));
    });
  }, [breakingNews, selectedRegion, selectedRegionKeyword]);

  const activeRegionKeywords = useMemo(() => {
    if (selectedRegion === "전체") {
      return Array.from(new Set(Object.values(REGION_KEYWORDS).flat()));
    }

    return REGION_KEYWORDS[selectedRegion];
  }, [selectedRegion]);

  const getMatchedRegionKeywords = (article: Article) => {
    const text = `${article.title} ${article.description}`;

    return activeRegionKeywords
      .filter((keyword) => text.includes(keyword))
      .slice(0, 5);
  };

  const clienDealIssues = useMemo(() => {
    return communityIssues
      .filter(
        (issue) => issue.source === "클리앙" && issue.category.includes("알뜰"),
      )
      .slice(0, 5);
  }, [communityIssues]);

  const clienForumIssues = useMemo(() => {
    return communityIssues
      .filter(
        (issue) =>
          issue.source === "클리앙" &&
          (issue.category.includes("모두") ||
            issue.category.includes("공원") ||
            issue.category.includes("광장")),
      )
      .slice(0, 5);
  }, [communityIssues]);

  const ppomppuFreeIssues = useMemo(() => {
    return communityIssues
      .filter(
        (issue) => issue.source === "뽐뿌" && issue.category.includes("자유"),
      )
      .slice(0, 5);
  }, [communityIssues]);

  const iphoneFreeAppIssues = useMemo(() => {
    return communityIssues
      .filter(
        (issue) => issue.source === "무료앱" && issue.category.includes("오늘만무료"),
      )
      .slice(0, 5);
  }, [communityIssues]);

  const getSourceEmoji = (source: string) => {
    switch (source) {
      case "SBS":
      case "SBS 주요뉴스":
        return "📺";
      case "MBC":
        return "📡";
      case "연합뉴스":
      case "연합뉴스TV":
        return "📰";
      case "뉴시스":
        return "📰";
      case "YTN 최신뉴스":
        return "📡";
      case "JTBC":
        return "📡";
      case "경향신문":
      case "조선일보":
      case "아시아경제":
        return "📰";
      case "구글 뉴스":
        return "🔎";
      case "한겨레":
      case "동아일보":
      case "세계일보":
      case "한국경제":
      case "머니투데이":
        return "📰";
      case "BBC News":
      case "New York Times":
      case "Al Jazeera":
      case "The Guardian":
      case "Washington Post":
        return "🌍";
      case "부동산이광수":
        return "▶️";
      case "한국은행":
        return "🏦";
      case "클리앙":
        return "💬";
      case "뽐뿌":
        return "🔥";
      case "무료앱":
        return "📱";
      default:
        return "📄";
    }
  };

  const getSourceColor = (source: string) => {
    switch (source) {
      case "SBS":
      case "SBS 주요뉴스":
        return "text-blue-600";
      case "MBC":
        return "text-purple-600";
      case "연합뉴스":
      case "연합뉴스TV":
      case "뉴시스":
        return "text-green-600";
      case "YTN 최신뉴스":
        return "text-indigo-600";
      case "JTBC":
        return "text-red-600";
      case "경향신문":
      case "조선일보":
        return "text-purple-600";
      case "아시아경제":
        return "text-teal-700";
      case "구글 뉴스":
        return "text-blue-700";
      case "한겨레":
        return "text-indigo-600";
      case "BBC News":
      case "New York Times":
      case "Al Jazeera":
      case "The Guardian":
      case "Washington Post":
        return "text-sky-700";
      case "클리앙":
        return "text-orange-600";
      case "뽐뿌":
        return "text-pink-600";
      case "무료앱":
        return "text-emerald-600";
      default:
        return "text-gray-600";
    }
  };

  const getRelativeTime = (dateString: string): string => {
    const now = new Date();
    const past = new Date(dateString);

    if (Number.isNaN(past.getTime())) {
      return "시간 정보 없음";
    }

    const diffMs = now.getTime() - past.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) {
      return "방금 전";
    }

    if (diffMins < 60) {
      return `${diffMins}분 전`;
    }

    if (diffHours < 24) {
      return `${diffHours}시간 전`;
    }

    if (diffDays < 7) {
      return `${diffDays}일 전`;
    }

    return past.toLocaleDateString("ko-KR");
  };

  const getFormattedTime = (dateString: string) => {
    const date = new Date(dateString);

    if (Number.isNaN(date.getTime())) {
      return "시간 정보 없음";
    }

    return date.toLocaleTimeString("ko-KR", {
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const getOptionalDate = (dateString?: string) => {
    if (!dateString) {
      return null;
    }

    const date = new Date(dateString);

    if (Number.isNaN(date.getTime())) {
      return null;
    }

    return date.toLocaleDateString("ko-KR", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  };

  const isKoreanText = (text: string) => {
    return /[가-힣]/.test(text);
  };

  const needsTranslation = (article: Article) => {
    const text = `${article.title} ${article.description}`;
    return !isKoreanText(text);
  };

  const renderArticleMeta = (article: Article) => {
    return (
      <div className="flex items-center gap-2 mb-2">
        <span className={`font-bold text-sm ${getSourceColor(article.source)}`}>
          {getSourceEmoji(article.source)} {article.source}
        </span>
        <span className="text-gray-400 text-sm">
          {getRelativeTime(article.pubDate)}
        </span>
        {article.topic ? (
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
              article.topic === "증권"
                ? "bg-blue-50 text-blue-700"
                : article.topic === "부동산"
                  ? "bg-amber-50 text-amber-800"
                  : article.topic === "수출"
                    ? "bg-teal-50 text-teal-800"
                    : article.topic === "화장품"
                      ? "bg-pink-50 text-pink-700"
                      : article.topic === "경제통계"
                        ? "bg-slate-100 text-slate-700"
                        : "bg-indigo-50 text-indigo-700"
            }`}
          >
            {article.topic}
          </span>
        ) : article.category ? (
          <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-semibold text-gray-600">
            {article.category}
          </span>
        ) : null}
      </div>
    );
  };

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const toggleSaveArticle = (article: Article) => {
    setSavedArticles((currentArticles) => {
      const alreadySaved = currentArticles.some(
        (savedArticle) => savedArticle.link === article.link,
      );

      if (alreadySaved) {
        return currentArticles.filter(
          (savedArticle) => savedArticle.link !== article.link,
        );
      }

      return [
        {
          ...article,
          savedAt: new Date().toISOString(),
        },
        ...currentArticles,
      ].slice(0, 100);
    });
  };

  /** AI 검증기 수신함으로 보낸 기사 주소의 상태 */
  const [verifierState, setVerifierState] = useState<Record<string, "sending" | "sent">>({});

  const sendToVerifier = async (link: string, title: string) => {
    setVerifierState((current) => ({ ...current, [link]: "sending" }));
    try {
      const res = await fetch("/api/send-to-verifier", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: link, title }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || `보내지 못했습니다 (${res.status})`);
      setVerifierState((current) => ({ ...current, [link]: "sent" }));
    } catch (error) {
      setVerifierState((current) => {
        const next = { ...current };
        delete next[link];
        return next;
      });
      window.alert(error instanceof Error ? error.message : "AI 검증기로 보내지 못했습니다.");
    }
  };

  /** 기사 1건을 AI 검증기 수신함으로 보내는 버튼 */
  const renderVerifierButton = (item: { title: string; link: string }, className = "") => {
    if (!/^https?:\/\//i.test(item.link)) return null;
    const state = verifierState[item.link];

    return (
      <span className={`inline-flex flex-shrink-0 flex-wrap items-center gap-1.5 ${className}`}>
        <button
          type="button"
          disabled={state !== undefined}
          onClick={() => void sendToVerifier(item.link, item.title)}
          className="whitespace-nowrap rounded-full bg-violet-50 px-2.5 py-1 text-[11px] font-semibold text-violet-700 hover:bg-violet-100 disabled:opacity-70"
          title="이 기사 주소를 AI 검증기 수신함으로 보냅니다."
        >
          {state === "sending" ? "보내는 중..." : state === "sent" ? "✓ AI 검증기로 보냄" : "🔎 AI 검증기로 보내기"}
        </button>
        {state === "sent" ? (
          <a
            href="https://ai-verifier.vercel.app/"
            target="_blank"
            rel="noopener noreferrer"
            className="whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold text-violet-700 underline"
          >
            검증기 열기
          </a>
        ) : null}
      </span>
    );
  };

  const renderLinkedArticleTitle = (
    article: Article,
    className = "font-bold text-gray-900 line-clamp-2",
  ) => {
    return (
      <div className="flex items-start gap-2">
        <a
          href={article.link}
          target="_blank"
          rel="noopener noreferrer"
          className={`${className} hover:text-blue-600`}
          title="제목을 누르면 원문으로 이동합니다."
        >
          {article.title}
        </a>
        {renderVerifierButton(article, "ml-2")}
      </div>
    );
  };

  const getTranslationKey = (article: Article) => article.link || article.title;

  const requestArticleTranslation = async (article: Article) => {
    const key = getTranslationKey(article);

    setTranslations((current) => ({
      ...current,
      [key]: { loading: true },
    }));

    try {
      const response = await fetch("/api/translate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: article.title,
          description: article.description,
          source: article.source,
        }),
      });

      if (!response.ok) {
        throw new Error("번역 요청에 실패했습니다.");
      }

      const data = await response.json();

      setTranslations((current) => ({
        ...current,
        [key]: {
          loading: false,
          result: {
            titleKo: data.titleKo || "번역 제목을 불러오지 못했습니다.",
            summaryKo: data.summaryKo || "번역 요약을 불러오지 못했습니다.",
            notice: data.notice,
          },
        },
      }));
    } catch (err) {
      setTranslations((current) => ({
        ...current,
        [key]: {
          loading: false,
          error: err instanceof Error ? err.message : "번역을 불러오지 못했습니다.",
        },
      }));
    }
  };

  const renderTranslationPanel = (article: Article) => {
    const translation = translations[getTranslationKey(article)];

    if (!translation) {
      return null;
    }

    if (translation.loading) {
      return (
        <div className="mt-3 rounded-xl border border-blue-100 bg-blue-50 p-3 text-sm text-blue-700">
          번역을 불러오는 중입니다...
        </div>
      );
    }

    if (translation.error) {
      return (
        <div className="mt-3 rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-600">
          {translation.error}
        </div>
      );
    }

    if (!translation.result) {
      return null;
    }

    return (
      <div className="mt-3 rounded-xl border border-blue-100 bg-blue-50 p-3">
        <p className="mb-1 text-xs font-bold text-blue-700">번역 결과</p>
        <p className="text-sm font-semibold text-gray-900">
          {translation.result.titleKo}
        </p>
        <p className="mt-2 text-sm leading-relaxed text-gray-700">
          {translation.result.summaryKo}
        </p>
        {translation.result.notice && (
          <p className="mt-2 text-xs text-gray-500">{translation.result.notice}</p>
        )}
      </div>
    );
  };

  const getArticleSearchUrl = (article: Article) => {
    return `https://www.google.com/search?q=${encodeURIComponent(article.title)}`;
  };

  const renderArticleActions = (article: Article) => {
    const translation = translations[getTranslationKey(article)];

    return (
      <>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {needsTranslation(article) && (
            <>
              <button
                type="button"
                onClick={() => requestArticleTranslation(article)}
                disabled={translation?.loading}
                className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-60"
                title="기사 제목과 요약을 한국어로 확인합니다."
              >
                {translation?.loading ? "번역 중..." : "번역하기"}
              </button>
              <a
                href={getArticleSearchUrl(article)}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-200"
                title="원문 사이트가 차단될 때 기사 제목으로 검색합니다."
              >
                제목 검색
              </a>
            </>
          )}
        </div>
        {renderTranslationPanel(article)}
      </>
    );
  };

  const renderIssueGroupBadge = (issue: IssueGroup) => {
    return (
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700">
          이슈 묶음
        </span>
        <span className="text-sm text-gray-600">
          {issue.issueKeyword}
          {issue.relatedCount > 1 ? ` · 관련 기사 ${issue.relatedCount}건` : ""}
        </span>
      </div>
    );
  };

  const renderNewsList = (
    articles: Article[],
    emptyMessage: string,
    limit = 6,
  ) => {
    if (articles.length === 0) {
      return (
        <div className="bg-white rounded-xl shadow-md p-8 text-center">
          <p className="text-gray-500">{emptyMessage}</p>
        </div>
      );
    }

    return (
      <div className="bg-white rounded-2xl shadow-md overflow-hidden">
        {articles.slice(0, limit).map((article, index) => (
          <article
            key={`${article.source}-${article.link}-${index}`}
            className="border-b border-gray-100 p-4 last:border-b-0"
          >
            <div className="flex gap-4">
              <ArticleThumb
                imageUrl={article.imageUrl}
                title={article.title}
                fallback={getSourceEmoji(article.source)}
              />

              <div className="flex-1 min-w-0">
                {renderArticleMeta(article)}

                {renderLinkedArticleTitle(
                  article,
                  "text-base font-bold text-gray-900 mb-2 line-clamp-2 leading-snug",
                )}

                <p className="text-sm text-gray-600 line-clamp-2 leading-relaxed">
                  {article.description}
                </p>
                {renderArticleActions(article)}
              </div>
            </div>
          </article>
        ))}
      </div>
    );
  };

  const renderCommunityGroup = (
    title: string,
    issues: CommunityIssue[],
    emptyMessage: string,
  ) => {
    return (
      <div className="bg-white rounded-xl shadow-md p-5">
        <h3 className="font-bold text-gray-900 mb-4">{title}</h3>

        {issues.length > 0 ? (
          <div className="space-y-4">
            {issues.map((issue, index) => (
              <article
                key={`${issue.id}-${issue.link}-${index}`}
                className="border-b border-gray-100 pb-4 last:border-b-0"
              >
                <div className="flex items-center gap-2 mb-2">
                  <span
                    className={`text-xs font-semibold ${getSourceColor(issue.source)}`}
                  >
                    {getSourceEmoji(issue.source)} {issue.source}
                  </span>
                  <span className="text-gray-300 text-xs">·</span>
                  <span className="text-gray-500 text-xs">
                    {issue.category}
                  </span>
                  <span className="text-gray-300 text-xs">·</span>
                  <span className="text-gray-400 text-xs">
                    {getFormattedTime(issue.pubDate)}
                  </span>
                </div>

                <a
                  href={issue.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block font-semibold text-gray-800 line-clamp-2 mb-2 hover:text-blue-600"
                  title="제목을 누르면 원문으로 이동합니다."
                >
                  {issue.title}
                </a>
                <p className="text-sm text-gray-600 line-clamp-2">
                  {issue.summary}
                </p>
              </article>
            ))}
          </div>
        ) : (
          <p className="text-sm text-gray-500">{emptyMessage}</p>
        )}
      </div>
    );
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-50 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-blue-600 mx-auto mb-4"></div>
          <p className="text-gray-600">뉴스를 불러오는 중...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-50">
      <IosInstallBanner
        onOpenAlerts={() => setSelectedDetailView("알림 안내판")}
      />
      <header className="bg-white shadow-md sticky top-0 z-50">
        <div className="max-w-6xl mx-auto px-4 py-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <div className="flex items-center gap-3">
                <Image
                  src="/cover.png"
                  alt="NewsFlash LIVE NEWS"
                  width={56}
                  height={48}
                  className="h-12 w-auto object-contain"
                  priority
                />
                <h1 className="text-3xl font-bold text-gray-800">NewsFlash</h1>
              </div>
              <p className="text-gray-600 mt-2">
                뉴스·경제·커뮤니티·지역 이슈 확인
              </p>
            </div>

            <div className="text-sm text-gray-500 md:text-right flex flex-col items-end gap-2 md:flex-row md:items-center">
              <p>{todayText}</p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDetailView("알림 안내판");
                    setTimeout(() => {
                      document.getElementById("detail-view-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }, 50);
                  }}
                  className="rounded-full bg-amber-500 px-4 py-1.5 text-xs font-bold text-white hover:bg-amber-600 shadow-sm transition flex items-center gap-1 cursor-pointer"
                >
                  <span>🔔</span>
                  <span>알림 안내판</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="rounded-full bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
                >
                  새로고침
                </button>
              </div>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6">
        {error && (
          <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-700">
            ⚠️ {error} 화면은 먼저 표시하고, 가능한 데이터부터 순차 갱신합니다.
          </div>
        )}

        <section className="mb-8">
          <div className="bg-white rounded-2xl shadow-md p-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
              {[
                { label: "경제 현황판", targetId: "economy-dashboard", action: "scroll" },
                { label: "뉴스 저장", targetId: "news-clip-board", action: "clip" },
                { label: "TOP 3", targetId: "top-issues", action: "scroll" },
                { label: "주요 속보", targetId: "breaking-news", action: "scroll" },
                { label: "경제 뉴스", targetId: "economy-news", action: "scroll" },
                { label: "커뮤니티 반응", targetId: "community-reactions", action: "scroll" },
                { label: "시사만평", targetId: "cartoon-section", action: "scroll" },
              ].map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => {
                    if (item.action === "clip") {
                      setNewsClipOpen(true);
                      setNewsClipSession((current) => current + 1);
                      window.setTimeout(() => {
                        document
                          .getElementById(item.targetId)
                          ?.scrollIntoView({ behavior: "smooth", block: "start" });
                      }, 50);
                      return;
                    }
                    document
                      .getElementById(item.targetId)
                      ?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                  className={`flex min-w-0 items-center justify-center rounded-xl px-3 py-3 text-center text-sm font-bold leading-tight transition ${
                    item.action === "clip" && newsClipOpen
                      ? "bg-blue-600 text-white shadow-sm"
                      : "bg-gray-50 text-gray-800 hover:bg-blue-50 hover:text-blue-700"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section
          id="news-clip-board"
          className={`mb-8 scroll-mt-32 ${newsClipOpen ? "" : "hidden"}`}
        >
          <NewsClipBoard
            active={newsClipOpen}
            openSession={newsClipSession}
            focusClipId={focusClipId}
            onClose={() => setNewsClipOpen(false)}
          />
        </section>

        <section className="mb-8">
          <div className="bg-white rounded-2xl shadow-md p-5">
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div>
                <div className="flex items-center gap-3">
                  <span className="text-3xl">🗂️</span>
                  <h2 className="text-3xl font-bold text-gray-800">전체보기</h2>
                </div>
                <p className="text-sm text-gray-500 mt-2">
                  속보·핵심 이슈·국제 뉴스·지역 이슈·보관함을 선택해서
                  조회합니다.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {DETAIL_VIEW_OPTIONS.map((view) => (
                  <button
                    key={view}
                    type="button"
                    onClick={() => {
                      setSelectedDetailView(view);
                      if (view === "키워드 모아보기" && !keywordFeed && alertKeywords.length > 0) {
                        void loadKeywordFeed(alertKeywords);
                      }
                      if (view === "유튜브" && !youtubeFeed) void loadYoutubeFeed();
                    }}
                    className={`rounded-full px-4 py-2 text-sm font-semibold ${
                      selectedDetailView === view
                        ? "bg-blue-600 text-white"
                        : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                    }`}
                  >
                    {view}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {selectedDetailView && (
          <section id="detail-view-section" className="mb-12 scroll-mt-32">
            {selectedDetailView === "속보" && (
              <div>
                <div className="flex items-center gap-3 mb-5">
                  <span className="text-3xl">🚨</span>
                  <div>
                    <h2 className="text-3xl font-bold text-gray-800">
                      속보 전체보기
                    </h2>
                    <p className="text-sm text-gray-500 mt-1">
                      같은 사건은 하나로 묶은 최신 국내 속보입니다.
                    </p>
                  </div>
                </div>
                {renderNewsList(breakingNews, breakingEmptyMessage, 20)}
              </div>
            )}

            {selectedDetailView === "핵심 이슈" && (
              <div>
                <div className="flex items-center justify-between mb-5">
                  <div className="flex items-center gap-3">
                    <span className="text-3xl">⭐</span>
                    <div>
                      <h2 className="text-3xl font-bold text-gray-800">
                        오늘의 핵심 이슈 TOP 10
                      </h2>
                      <p className="text-sm text-gray-500 mt-1">
                        키워드 기반으로 유사 이슈를 묶어 관련 기사 수를 함께
                        표시합니다.
                      </p>
                    </div>
                  </div>
                </div>
                {topIssues.length > 0 ? (
                  <div className="bg-white rounded-2xl shadow-md overflow-hidden">
                    {topIssues.map((issue, index) => (
                      <article
                        key={`${issue.link}-${index}`}
                        className="border-b border-gray-100 p-4 last:border-b-0"
                      >
                        <div className="flex gap-4">
                          <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-blue-50 text-sm font-bold text-blue-700">
                            {index + 1}
                          </div>
                          <div className="min-w-0 flex-1">
                            {renderArticleMeta(issue)}
                            {renderLinkedArticleTitle(issue)}
                            {renderIssueGroupBadge(issue)}
                            {issue.relatedSources.length > 1 && (
                              <p className="text-xs text-gray-400 mt-1">
                                관련 출처: {issue.relatedSources.join(" · ")}
                              </p>
                            )}
                            {renderArticleActions(issue)}
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="bg-white rounded-xl shadow-md p-8 text-center">
                    <p className="text-gray-500">
                      오늘의 핵심 이슈를 불러오는 중...
                    </p>
                  </div>
                )}
              </div>
            )}

            {selectedDetailView === "국제 뉴스" && (
              <div>
                <div className="flex items-center justify-between mb-5">
                  <div className="flex items-center gap-3">
                    <span className="text-3xl">🌍</span>
                    <div>
                      <h2 className="text-3xl font-bold text-gray-800">
                        국제 뉴스
                      </h2>
                      <p className="text-sm text-gray-500 mt-1">
                        영문 외신은 필요 시 번역하고, 원문이 열리지 않으면 제목
                        검색으로 확인합니다.
                      </p>
                    </div>
                  </div>
                  <Link
                    href="/international"
                    className="text-blue-600 hover:text-blue-800 font-semibold flex items-center gap-1"
                  >
                    더보기 →
                  </Link>
                </div>

                {internationalLoading ? (
                  <div className="bg-white rounded-xl shadow-md p-8 text-center">
                    <p className="text-gray-500">국제 뉴스를 불러오는 중...</p>
                  </div>
                ) : internationalNews.length > 0 ? (
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {internationalNews.slice(0, 8).map((article, index) => (
                      <article
                        key={`${article.source}-${article.link}-${index}`}
                        className="bg-white rounded-xl shadow-md p-5"
                      >
                        {renderArticleMeta(article)}
                        {renderLinkedArticleTitle(
                          article,
                          "font-bold text-gray-900 line-clamp-2 mb-2",
                        )}
                        <p className="text-sm text-gray-600 line-clamp-3">
                          {article.description}
                        </p>
                        {renderArticleActions(article)}
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="bg-white rounded-xl shadow-md p-8 text-center">
                    <p className="text-gray-500">
                      국제 뉴스를 불러오지 못했습니다.
                    </p>
                  </div>
                )}
              </div>
            )}

            {selectedDetailView === "경제 뉴스" && (
              <div>
                <div className="flex items-center justify-between mb-5">
                  <div className="flex items-center gap-3">
                    <span className="text-3xl">💰</span>
                    <div>
                      <h2 className="text-3xl font-bold text-gray-800">
                        경제 뉴스
                      </h2>
                      <p className="text-sm text-gray-500 mt-1">
                        증권, 부동산, 수출, 화장품, 경제지표, 경제통계. 최근 36시간.
                      </p>
                    </div>
                  </div>
                </div>
                {renderNewsList(
                  economicNews,
                  "최근 36시간 안에 해당 경제 기사가 없습니다.",
                  36,
                )}
              </div>
            )}

            {selectedDetailView === "키워드 모아보기" && (
              <div>
                <div className="flex items-center justify-between gap-3 mb-5">
                  <div className="flex items-center gap-3">
                    <span className="text-3xl">🔖</span>
                    <div>
                      <h2 className="text-3xl font-bold text-gray-800">
                        키워드 모아보기
                      </h2>
                      <p className="text-sm text-gray-500 mt-1">
                        알림 설정의 키워드(최대 5개)로 최근 2일 뉴스
                        {keywordFeed?.blogEnabled ? "와 네이버 블로그 글" : ""}을 모읍니다.
                        {keywordFeed && keywordFeed.keywords.length > 0
                          ? ` 키워드: ${keywordFeed.keywords.join(", ")}`
                          : ""}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={keywordFeedLoading || alertKeywords.length === 0}
                    onClick={() => void loadKeywordFeed(alertKeywords)}
                    className="shrink-0 rounded-full bg-gray-100 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-200 disabled:opacity-50"
                  >
                    {keywordFeedLoading ? "불러오는 중..." : "새로고침"}
                  </button>
                </div>
                {alertKeywords.length === 0 ? (
                  <div className="bg-white rounded-xl shadow-md p-8 text-center text-gray-500">
                    알림 안내판의 키워드 알림에 키워드를 먼저 등록해 주세요.
                  </div>
                ) : keywordFeedLoading && !keywordFeed ? (
                  <div className="bg-white rounded-xl shadow-md p-8 text-center text-gray-500">불러오는 중...</div>
                ) : (
                  renderNewsList(keywordFeed?.articles || [], "최근 2일 안에 키워드 기사가 없습니다.", 40)
                )}
              </div>
            )}

            {selectedDetailView === "유튜브" && (
              <div>
                <div className="flex items-center justify-between gap-3 mb-5">
                  <div className="flex items-center gap-3">
                    <span className="text-3xl">▶️</span>
                    <div>
                      <h2 className="text-3xl font-bold text-gray-800">
                        유튜브 새 영상
                      </h2>
                      <p className="text-sm text-gray-500 mt-1">
                        구독한 채널(부동산이광수)의 최근 30일 영상입니다.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={youtubeLoading}
                    onClick={() => void loadYoutubeFeed()}
                    className="shrink-0 rounded-full bg-gray-100 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-200 disabled:opacity-50"
                  >
                    {youtubeLoading ? "불러오는 중..." : "새로고침"}
                  </button>
                </div>
                {youtubeLoading && !youtubeFeed ? (
                  <div className="bg-white rounded-xl shadow-md p-8 text-center text-gray-500">불러오는 중...</div>
                ) : (
                  renderNewsList(youtubeFeed || [], "최근 30일 안에 올라온 영상이 없습니다.", 20)
                )}
              </div>
            )}

            {selectedDetailView === "지역 이슈" && (
              <div>
                <div className="flex flex-col gap-4 mb-5 md:flex-row md:items-end md:justify-between">
                  <div>
                    <div className="flex items-center gap-3">
                      <span className="text-3xl">📍</span>
                      <h2 className="text-3xl font-bold text-gray-800">
                        지역 이슈
                      </h2>
                    </div>
                    <p className="text-sm text-gray-500 mt-2">
                      기사 제목과 요약의 지역 키워드를 기준으로 분류합니다.
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {(["전체", "서울", "경기도", "부산"] as RegionFilter[]).map(
                      (region) => (
                        <button
                          key={region}
                          type="button"
                          onClick={() => {
                            setSelectedRegion(region);
                            setSelectedRegionKeyword(null);
                          }}
                          className={`rounded-full px-4 py-2 text-sm font-semibold ${
                            selectedRegion === region
                              ? "bg-blue-600 text-white"
                              : "bg-white text-gray-700 shadow-sm hover:bg-gray-50"
                          }`}
                        >
                          {region}
                        </button>
                      ),
                    )}
                  </div>
                </div>
                <div className="mb-4 rounded-2xl border border-blue-100 bg-white p-4 shadow-sm">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-gray-800">
                      현재 필터:
                    </span>
                    <span className="rounded-full bg-blue-600 px-3 py-1 text-xs font-bold text-white">
                      {selectedRegion}
                    </span>
                    <span className="text-sm font-bold text-gray-800">
                      선택 키워드:
                    </span>
                    <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-bold text-gray-700">
                      {selectedRegionKeyword || "전체 키워드"}
                    </span>
                  </div>
                  <p className="mb-3 text-xs text-gray-500">
                    아래 판별 키워드를 누르면 해당 키워드가 포함된 기사만
                    조회합니다.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedRegionKeyword(null)}
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        selectedRegionKeyword === null
                          ? "bg-blue-600 text-white"
                          : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                      }`}
                    >
                      전체 키워드
                    </button>
                    {activeRegionKeywords.map((keyword) => (
                      <button
                        key={`${selectedRegion}-${keyword}`}
                        type="button"
                        onClick={() => setSelectedRegionKeyword(keyword)}
                        className={`rounded-full px-3 py-1 text-xs font-semibold ${
                          selectedRegionKeyword === keyword
                            ? "bg-blue-600 text-white"
                            : "bg-blue-50 text-blue-700 hover:bg-blue-100"
                        }`}
                      >
                        {keyword}
                      </button>
                    ))}
                  </div>
                </div>

                {regionArticles.length > 0 ? (
                  <div className="bg-white rounded-2xl shadow-md overflow-hidden">
                    {regionArticles.slice(0, 10).map((article, index) => {
                      const matchedKeywords = getMatchedRegionKeywords(article);

                      return (
                        <article
                          key={`${article.source}-${article.link}-region-${index}`}
                          className="border-b border-gray-100 p-4 last:border-b-0"
                        >
                          <div className="flex gap-4">
                            <div className="flex-shrink-0 w-20 h-20 md:w-24 md:h-24 bg-gray-100 rounded-lg overflow-hidden flex items-center justify-center">
                              {article.imageUrl ? (
                                <img
                                  src={article.imageUrl}
                                  alt={article.title}
                                  className="w-full h-full object-cover"
                                  onError={(event) => {
                                    event.currentTarget.style.display = "none";
                                  }}
                                />
                              ) : (
                                <div className="text-3xl md:text-4xl">
                                  {getSourceEmoji(article.source)}
                                </div>
                              )}
                            </div>

                            <div className="flex-1 min-w-0">
                              {renderArticleMeta(article)}
                              {renderLinkedArticleTitle(
                                article,
                                "text-base font-bold text-gray-900 mb-2 line-clamp-2 leading-snug",
                              )}

                              {matchedKeywords.length > 0 && (
                                <div className="mb-2 flex flex-wrap gap-2">
                                  <span className="rounded-full bg-rose-50 px-3 py-1 text-xs font-bold text-rose-700">
                                    지역 키워드
                                  </span>
                                  {matchedKeywords.map((keyword) => (
                                    <span
                                      key={`${article.link}-${keyword}`}
                                      className="rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-700"
                                    >
                                      {keyword}
                                    </span>
                                  ))}
                                </div>
                              )}

                              <p className="text-sm text-gray-600 line-clamp-2 leading-relaxed">
                                {article.description}
                              </p>
                              {renderArticleActions(article)}
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <div className="bg-white rounded-xl shadow-md p-8 text-center">
                    <p className="text-gray-500">
                      선택한 지역 이슈가 아직 없습니다.
                    </p>
                    <p className="mt-2 text-sm text-gray-400">
                      현재 선택한 지역 또는 세부 키워드와 일치하는 기사 제목
                      또는 요약이 없을 때 표시됩니다.
                    </p>
                  </div>
                )}
              </div>
            )}

            {selectedDetailView === "보관함" && (
              <div>
                <div className="flex items-center gap-3 mb-5">
                  <span className="text-3xl">📌</span>
                  <div>
                    <h2 className="text-3xl font-bold text-gray-800">
                      주요 기사 보관함
                    </h2>
                    <p className="text-sm text-gray-500 mt-1">
                      보관한 기사를 다시 확인하고 필요 없는 기사는 해제할 수
                      있습니다.
                    </p>
                  </div>
                </div>

                {savedArticles.length > 0 ? (
                  <div className="bg-white rounded-2xl shadow-md overflow-hidden">
                    {savedArticles.map((article, index) => (
                      <article
                        key={`${article.link}-saved-${index}`}
                        className="border-b border-gray-100 p-4 last:border-b-0"
                      >
                        <div className="flex gap-4">
                          <div className="flex-shrink-0 w-20 h-20 md:w-24 md:h-24 bg-gray-100 rounded-lg overflow-hidden flex items-center justify-center">
                            {article.imageUrl ? (
                              <img
                                src={article.imageUrl}
                                alt={article.title}
                                className="w-full h-full object-cover"
                                onError={(event) => {
                                  event.currentTarget.style.display = "none";
                                }}
                              />
                            ) : (
                              <div className="text-3xl md:text-4xl">
                                {getSourceEmoji(article.source)}
                              </div>
                            )}
                          </div>

                          <div className="flex-1 min-w-0">
                            {renderArticleMeta(article)}
                            {renderLinkedArticleTitle(
                              article,
                              "text-base font-bold text-gray-900 mb-2 line-clamp-2 leading-snug",
                            )}
                            <p className="text-sm text-gray-600 line-clamp-2 leading-relaxed">
                              {article.description}
                            </p>
                            {renderArticleActions(article)}
                            <button
                              type="button"
                              onClick={() => toggleSaveArticle(article)}
                              className="mt-2 rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-600 hover:bg-gray-200"
                            >
                              보관 해제
                            </button>
                            <p className="mt-2 text-xs text-gray-400">
                              보관일:{" "}
                              {new Date(article.savedAt).toLocaleString(
                                "ko-KR",
                              )}
                            </p>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="bg-white rounded-2xl shadow-md p-8 text-center">
                    <p className="text-gray-600 font-semibold">
                      아직 보관한 기사가 없습니다.
                    </p>
                    <p className="mt-2 text-sm text-gray-400">
                      기사 제목 옆의 보관 버튼을 누르면 이곳에 저장됩니다.
                    </p>
                  </div>
                )}

                <div className="mt-4 rounded-2xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-700">
                  현재 보관함은 브라우저 저장 방식입니다. 같은 PC와
                  브라우저에서는 새로고침 후에도 유지되며, 추후 Supabase와
                  Notion 내보내기로 확장할 수 있습니다.
                </div>
              </div>
            )}

            {selectedDetailView === "알림 안내판" && (
              <div>
                <div className="flex items-center gap-3 mb-5">
                  <span className="text-3xl">🔔</span>
                  <div>
                    <h2 className="text-3xl font-bold text-gray-800">
                      속보 알림 안내판
                    </h2>
                    <p className="text-sm text-gray-500 mt-1">
                      원하는 단어(키워드)를 등록해두시면 관련 속보 기사가 발생할 때 즉시 알림을 보내드립니다.
                    </p>
                  </div>
                </div>

                <div className="bg-white rounded-2xl shadow-md p-6 mb-5 border border-rose-100">
                  <h3 className="font-bold text-gray-900 mb-2">푸시 연결</h3>
                  <p className="text-sm text-gray-600 mb-4">
                    홈 화면에 추가한 NewsFlash 앱에서 연결하면, 앱을 닫아도 알림을 받을 수 있습니다.
                  </p>
                  <div className="mb-4 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-700">
                    {deviceRegistered === null
                      ? "이 기기 연결 상태 확인 중..."
                      : deviceRegistered
                        ? `이 기기 알림 연결됨${
                            deviceStatus?.lastSuccessAt
                              ? ` · 마지막 수신 ${new Date(deviceStatus.lastSuccessAt).toLocaleString("ko-KR")}`
                              : ""
                          }`
                        : "이 기기는 서버에 연결되어 있지 않습니다. 아래 버튼으로 연결해 주세요."}
                    {deviceRegistered &&
                    deviceStatus?.lastErrorAt &&
                    (!deviceStatus.lastSuccessAt ||
                      deviceStatus.lastErrorAt > deviceStatus.lastSuccessAt) ? (
                      <span className="mt-1 block text-xs text-rose-700">
                        최근 발송 실패 ({new Date(deviceStatus.lastErrorAt).toLocaleString("ko-KR")}
                        {deviceStatus.lastStatusCode ? `, 코드 ${deviceStatus.lastStatusCode}` : ""}) — &apos;푸시 연결하기&apos;를 다시 눌러 주세요.
                      </span>
                    ) : null}
                    {pushConnectionMessage ? (
                      <span className="mt-1 block text-xs text-amber-800">
                        {pushConnectionMessage}
                      </span>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => connectIphonePush().catch(console.error)}
                    disabled={isConnectingPush}
                    className="w-full md:w-auto px-5 py-3 rounded-xl bg-rose-600 text-white font-bold text-sm hover:bg-rose-700 transition cursor-pointer disabled:opacity-60"
                  >
                    {isConnectingPush ? "연결 중..." : "푸시 연결하기"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAdvancedDiagnostics((v) => !v)}
                    className="mt-3 block text-xs font-semibold text-slate-500 hover:text-slate-700"
                  >
                    {showAdvancedDiagnostics ? "고급 · 진단 닫기" : "고급 · 진단 보기"}
                  </button>
                  {showAdvancedDiagnostics ? (
                    <div className="mt-3 space-y-1 rounded-xl border border-slate-100 bg-slate-50 px-4 py-3 text-xs text-slate-600">
                      <p>· 실행 환경: {typeof window !== "undefined" ? getPushEnvironmentLabel() : "확인 중"}</p>
                      <p>· 알림 권한: {notificationPermission}</p>
                      <p>
                        · 이 기기:{" "}
                        {deviceRegistered === null
                          ? "확인 중"
                          : deviceRegistered
                            ? "서버 등록됨"
                            : "서버 미등록"}
                      </p>
                      <p>· 서버 구독(전체 기기): {serverSubscriptionCount ?? "확인 중"}</p>
                      <p>
                        · 서버 뉴스 시간:{" "}
                        {serverNewsHours
                          ? `${formatNewsHoursLabel(serverNewsHours)}시`
                          : "확인 중"}
                      </p>
                      <p>
                        · 백그라운드 cron:{" "}
                        {cronSecretConfigured === null
                          ? "확인 중"
                          : cronSecretConfigured
                            ? "설정됨"
                            : "미설정"}
                        {lastCronAt
                          ? ` · 마지막 확인 ${new Date(lastCronAt).toLocaleString("ko-KR")}${isCronCheckStale(lastCronAt) ? " · 지연" : ""}`
                          : " · 마지막 확인 없음"}
                      </p>
                      <p>
                        · 푸시 저장소:{" "}
                        {pushReady === null
                          ? "확인 중"
                          : pushReady
                            ? "준비됨"
                            : "미준비"}
                      </p>
                    </div>
                  ) : null}
                </div>

                <div className="bg-white rounded-2xl shadow-md p-6">
                  {/* 1. Notification Permission Status & Enable Toggle */}
                  <div className="flex flex-col md:flex-row md:items-center justify-between mb-6 pb-6 border-b border-gray-100 gap-4">
                    <div>
                      <h3 className="font-semibold text-gray-800">실시간 키워드 알림 상태</h3>
                      <p className="text-xs text-gray-500 mt-1">
                        {notificationPermission === "granted"
                          ? "알림 권한이 허용되었습니다."
                          : notificationPermission === "denied"
                          ? "알림 권한이 거부되었습니다. 브라우저 설정에서 권한을 허용해주세요."
                          : "알림 권한 요청이 필요합니다."}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={toggleAlertEnabled}
                      className={`px-4 py-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
                        alertEnabled && notificationPermission === "granted"
                          ? "bg-green-600 text-white hover:bg-green-700"
                          : "bg-gray-200 text-gray-700 hover:bg-gray-300"
                      }`}
                    >
                      {alertEnabled && notificationPermission === "granted" ? "알림 ON" : "알림 OFF"}
                    </button>
                  </div>

                  {/* 1-2. Scheduled Alert Status & Enable Toggle */}
                  <div className="mb-6 pb-6 border-b border-gray-100">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div>
                        <h3 className="font-semibold text-gray-800 flex items-center gap-1.5">
                          <span>⏰</span>
                          <span>정기 시간대 뉴스 및 주가지수 알림</span>
                        </h3>
                        <p className="text-xs text-gray-500 mt-1 leading-relaxed">
                          · <b>뉴스 5선</b>: 아래에서 받을 시간(KST)을 선택하세요<br/>
                          · <b>주가지수</b>: {STOCK_HOURS_LABEL} (KST)<br/>
                          · <b>iPhone</b>: 홈 화면에 추가한 PWA에서만 백그라운드 푸시가 옵니다.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={toggleScheduledAlertEnabled}
                        className={`px-4 py-2 rounded-xl text-sm font-semibold transition cursor-pointer whitespace-nowrap ${
                          scheduledAlertEnabled && notificationPermission === "granted"
                            ? "bg-blue-600 text-white hover:bg-blue-700"
                            : "bg-gray-200 text-gray-700 hover:bg-gray-300"
                        }`}
                      >
                        {scheduledAlertEnabled && notificationPermission === "granted" ? "정기알림 ON" : "정기알림 OFF"}
                      </button>
                    </div>

                    <div className="mt-4">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-gray-800">
                          뉴스 알림 시간 (선택: {formatNewsHoursLabel(scheduledNewsHours)}시)
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            setScheduledNewsHours([...DEFAULT_NEWS_HOURS])
                          }
                          className="text-xs font-semibold text-blue-600 hover:text-blue-800"
                        >
                          추천 시간으로
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {SELECTABLE_NEWS_HOURS.map((slot) => {
                          const selected = scheduledNewsHours.includes(slot);
                          return (
                            <button
                              key={slot}
                              type="button"
                              onClick={() => {
                                setScheduledNewsHours((current) => {
                                  const next = selected
                                    ? current.filter((h) => h !== slot)
                                    : [...current, slot];
                                  return normalizeScheduledNewsHours(
                                    next.length > 0 ? next : DEFAULT_NEWS_HOURS,
                                  );
                                });
                              }}
                              className={`rounded-full px-3 py-1.5 text-xs font-bold border transition ${
                                selected
                                  ? "bg-rose-600 text-white border-rose-600"
                                  : "bg-white text-gray-600 border-gray-200 hover:border-rose-300"
                              }`}
                            >
                              {slot.slice(0, 2)}시
                            </button>
                          );
                        })}
                      </div>
                      {serverNewsHours ? (
                        <p
                          className={`mt-3 text-xs leading-relaxed ${
                            formatNewsHoursLabel(serverNewsHours) ===
                            formatNewsHoursLabel(scheduledNewsHours)
                              ? "text-gray-500"
                              : "rounded-xl bg-amber-50 px-3 py-2 font-semibold text-amber-800"
                          }`}
                        >
                          서버 발송 시간: {formatNewsHoursLabel(serverNewsHours)}시
                          {formatNewsHoursLabel(serverNewsHours) !==
                          formatNewsHoursLabel(scheduledNewsHours)
                            ? " — 화면과 다릅니다. 홈 화면 앱에서 아래 ‘설정 저장’을 눌러야 09·11·14시 등도 발송됩니다."
                            : " (cron이 이 시간에만 보냅니다)"}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  {/* 2. Keyword input and list */}
                  <div>
                    <h3 className="font-semibold text-gray-800 mb-1">알림 키워드 관리 (복수 등록 가능)</h3>
                    <p className="text-xs text-gray-500 mb-3">
                      💡 <b>단일 입력</b>: <code className="bg-gray-100 px-1 py-0.5 rounded text-blue-600">영화</code>, <code className="bg-gray-100 px-1 py-0.5 rounded text-blue-600">친구</code> (각 단어 등장 시 알림)<br/>
                      💡 <b>동시 포함(AND) 입력</b>: <code className="bg-gray-100 px-1 py-0.5 rounded text-blue-600">영화+액션</code> (두 단어가 모두 들어간 기사만 알림)
                    </p>
                    
                    {/* Input area */}
                    <form onSubmit={handleAddOrEditKeyword} className="flex gap-2 mb-4">
                      <input
                        type="text"
                        value={keywordInput}
                        onChange={(e) => setKeywordInput(e.target.value)}
                        placeholder="알림받을 단어를 입력하세요 (예: 영화, 친구, 영화+액션)"
                        className="flex-1 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm text-gray-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                      />
                      <button
                        type="submit"
                        className="px-5 py-2.5 rounded-xl bg-blue-600 text-white font-semibold text-sm hover:bg-blue-700 transition cursor-pointer"
                      >
                        {editingIndex !== null ? "수정" : "추가"}
                      </button>
                      {editingIndex !== null && (
                        <button
                          type="button"
                          onClick={cancelEditing}
                          className="px-4 py-2.5 rounded-xl bg-gray-100 text-gray-600 font-semibold text-sm hover:bg-gray-200 transition cursor-pointer"
                        >
                          취소
                        </button>
                      )}
                    </form>

                    {/* Saved Keyword List */}
                    {alertKeywords.length > 0 ? (
                      <div className="flex flex-wrap gap-2 mb-6">
                        {alertKeywords.map((word, idx) => (
                          <div
                            key={idx}
                            className="flex items-center gap-1.5 bg-blue-50 text-blue-700 px-3.5 py-1.5 rounded-full text-sm font-semibold border border-blue-100"
                          >
                            <span>{word}</span>
                            <button
                              type="button"
                              onClick={() => startEditingKeyword(idx)}
                              className="hover:text-blue-900 ml-1 text-xs text-blue-500 font-bold"
                              title="수정"
                            >
                              수정
                            </button>
                            <span className="text-gray-300 font-light">|</span>
                            <button
                              type="button"
                              onClick={() => deleteKeyword(idx)}
                              className="hover:text-red-600 text-xs text-blue-500 font-bold"
                              title="삭제"
                            >
                              삭제
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-gray-400 text-sm mb-6">등록된 알림 키워드가 없습니다. 단어를 입력하고 추가해주세요.</p>
                    )}

                    {/* 3. Save to localStorage */}
                    <div className="flex justify-end gap-2 border-t border-gray-100 pt-6">
                      <button
                        type="button"
                        onClick={saveKeywordSettings}
                        className="px-6 py-3 rounded-xl bg-gray-900 text-white font-bold text-sm hover:bg-gray-800 transition cursor-pointer"
                      >
                        설정 저장
                      </button>
                    </div>
                    <p className="mt-2 text-right text-[11px] text-gray-400">
                      키워드·토글은 변경 시 자동 저장됩니다. 저장 버튼은 푸시 재연결이 필요할 때 사용하세요.
                    </p>

                    <div id="received-alerts" className="mt-8 border-t border-gray-100 pt-6 scroll-mt-32">
                      <div className="mb-4 flex items-start justify-between gap-3">
                        <div>
                          <h3 className="font-semibold text-gray-800 flex items-center gap-1.5">
                            <span>🔔</span>
                            <span>받은 알림</span>
                          </h3>
                          <p className="text-xs text-gray-500 mt-0.5">
                            키워드 알림과 정기 알림이 도착하면 이 기기에 최근 30건을 남깁니다. 종류별로 묶어 최신 순으로 보여줍니다.
                          </p>
                        </div>
                        {receivedAlerts.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              if (!window.confirm(`받은 알림 ${receivedAlerts.length}건을 모두 삭제할까요?`)) return;
                              clearReceivedAlerts()
                                .then(setReceivedAlerts)
                                .catch((error) => console.error("받은 알림 전체 삭제 실패:", error));
                            }}
                            className="shrink-0 text-red-500 hover:text-red-700 font-bold text-xs whitespace-nowrap px-3 py-1.5 rounded-lg border border-red-200 hover:bg-red-50"
                          >
                            전체 삭제
                          </button>
                        ) : null}
                      </div>
                      {receivedAlerts.length > 0 ? (
                        <div className="space-y-6 mb-6">
                          {groupReceivedAlerts(receivedAlerts).map((group) => (
                            <section key={group.kind}>
                              <h4 className="mb-2 text-xs font-bold text-gray-500">
                                {group.label} <span className="text-gray-400">({group.items.length})</span>
                              </h4>
                              <div className="space-y-3">
                                {group.items.map((alert) => (
                                  <div
                                    key={alert.id}
                                    id={`received-alert-${alert.id}`}
                                    className={`rounded-2xl border bg-white p-4 scroll-mt-32 transition-shadow ${
                                      highlightedAlertId === alert.id
                                        ? "border-rose-400 ring-4 ring-rose-200"
                                        : "border-gray-200"
                                    }`}
                                  >
                                    <div className="flex items-start justify-between gap-3">
                                      <div className="min-w-0">
                                        <span className="block text-[11px] text-gray-400 mb-1">
                                          {new Date(alert.receivedAt).toLocaleString("ko-KR")}
                                        </span>
                                        <h5 className="font-bold text-gray-800 text-sm">
                                          {titleWithSource(alert.title, alert.source)}
                                        </h5>
                                        {alert.articles && alert.articles.length > 0 ? (
                                          <ol className="mt-2 space-y-1 text-xs text-gray-600 leading-relaxed">
                                            {alert.articles.map((article, index) => (
                                              <li key={`${alert.id}-${index}`}>
                                                {index + 1}.{" "}
                                                {/^https?:\/\//i.test(article.link) ? (
                                                  <a
                                                    href={article.link}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="hover:underline hover:text-blue-600"
                                                  >
                                                    {titleWithSource(article.title, article.source)}
                                                  </a>
                                                ) : (
                                                  titleWithSource(article.title, article.source)
                                                )}
                                                {alert.kind === "news" ? renderVerifierButton(article, "ml-1 mt-1") : null}
                                              </li>
                                            ))}
                                          </ol>
                                        ) : (
                                          <pre className="mt-2 whitespace-pre-wrap font-sans text-xs text-gray-600 leading-relaxed line-clamp-4">
                                            {alert.body}
                                          </pre>
                                        )}
                                        {alert.url && /^https?:\/\//i.test(alert.url) ? (
                                          <a
                                            href={alert.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="mt-3 inline-block rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700"
                                          >
                                            기사 원문 보기
                                          </a>
                                        ) : null}
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          deleteReceivedAlert(alert.id)
                                            .then(setReceivedAlerts)
                                            .catch((error) => console.error("받은 알림 삭제 실패:", error));
                                        }}
                                        className="text-red-500 hover:text-red-700 font-bold text-xs whitespace-nowrap px-2 py-1 rounded hover:bg-red-50"
                                      >
                                        삭제
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </section>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-gray-400 py-4 text-center mb-6">
                          아직 저장된 받은 알림이 없습니다.
                        </p>
                      )}
                    </div>

                    {/* 3. Recent Scheduled Alert Recording & Management (1 item per prev slot) */}
                    <div id="recent-scheduled-alerts" className="mt-8 border-t border-gray-100 pt-6 scroll-mt-32">
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
                        <div>
                          <h3 className="font-semibold text-gray-800 flex items-center gap-1.5">
                            <span>📥</span>
                            <span>최근 정기 알림 기록</span>
                          </h3>
                          <p className="text-xs text-gray-500 mt-0.5">
                            직전 시간대에 전달된 뉴스 5선 및 주가지수 알림을 확인하고 보관하거나 삭제할 수 있습니다.
                          </p>
                        </div>
                        {showDebugTools ? (
                        <button
                          type="button"
                          onClick={() => {
                            const sampleNewsTitle = `📰 [정기 뉴스 알림] ${new Date().getHours()}시 최신 뉴스 5선`;
                            const sampleStockTitle = `📊 [${new Date().getHours()}시 증시 알림] KOSPI · KOSDAQ 현황`;
                            const kospiCard = koreanMarketCards.find(c => c.label.toUpperCase() === "KOSPI");
                            const kosdaqCard = koreanMarketCards.find(c => c.label.toUpperCase() === "KOSDAQ");
                            const sampleStockContent = [
                              `· KOSPI: ${kospiCard?.value || "2,750.12"} (${kospiCard?.change || "+0.45%"})`,
                              `· KOSDAQ: ${kosdaqCard?.value || "890.30"} (${kosdaqCard?.change || "+0.12%"})`,
                            ].join("\n");

                            triggerScheduledNewsRecord(sampleNewsTitle, breakingNews.length > 0 ? breakingNews : [
                              { title: "샘플 속보 기사 1: 경제 지표 호조세 지속", link: "https://example.com", pubDate: new Date().toISOString(), description: "경제지표 설명", source: "연합뉴스" },
                              { title: "샘플 속보 기사 2: 글로벌 증시 반등 흐름", link: "https://example.com", pubDate: new Date().toISOString(), description: "증시 설명", source: "SBS" },
                            ]);
                            triggerScheduledStockRecord(sampleStockTitle, sampleStockContent);

                            alert("가상 정기 알림 1회가 로컬 기록으로 저장되었습니다.");
                          }}
                          className="px-3.5 py-1.5 rounded-xl bg-amber-50 text-amber-700 hover:bg-amber-100 border border-amber-200 text-xs font-bold transition cursor-pointer whitespace-nowrap"
                        >
                          ⚡ 테스트 알림 즉시 기록 생성
                        </button>
                        ) : null}
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
                        {/* News Card */}
                        <div className="rounded-2xl border border-blue-100 bg-blue-50/50 p-4 flex flex-col justify-between">
                          <div>
                            <div className="flex items-center justify-between mb-2">
                              <span className="text-xs font-bold text-blue-700 bg-blue-100 px-2.5 py-0.5 rounded-full">
                                직전 정기 뉴스 알림
                              </span>
                              {recentScheduledNews && (
                                <span className="text-[11px] text-gray-400">
                                  {new Date(recentScheduledNews.timestamp).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}
                                </span>
                              )}
                            </div>

                            {recentScheduledNews ? (
                              <div>
                                <h4 className="font-bold text-gray-800 text-sm mb-2">{recentScheduledNews.timeTitle}</h4>
                                <ul className="space-y-1.5 text-xs text-gray-700">
                                  {recentScheduledNews.articles.map((art, idx) => (
                                    <li key={idx} className="flex items-start gap-1">
                                      <span className="text-blue-500 font-bold">{idx + 1}.</span>
                                      <span className="min-w-0">
                                        <a href={art.link} target="_blank" rel="noopener noreferrer" className="line-clamp-1 hover:underline">
                                          {art.title}
                                        </a>
                                        {renderVerifierButton(art, "mt-1")}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            ) : (
                              <p className="text-xs text-gray-400 py-4 text-center">아직 기록된 직전 정기 뉴스 알림이 없습니다.</p>
                            )}
                          </div>

                          {recentScheduledNews && (
                            <div className="flex gap-2 mt-4 pt-3 border-t border-blue-100/60">
                              <button
                                type="button"
                                onClick={saveRecentScheduledNewsToPersistent}
                                className="flex-1 py-1.5 rounded-xl bg-blue-600 text-white font-semibold text-xs hover:bg-blue-700 transition cursor-pointer"
                              >
                                📌 보관함에 저장
                              </button>
                              <button
                                type="button"
                                onClick={deleteRecentScheduledNews}
                                className="px-3 py-1.5 rounded-xl bg-gray-200 text-gray-700 font-semibold text-xs hover:bg-gray-300 transition cursor-pointer"
                              >
                                🗑️ 삭제
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Stock Card */}
                        <div className="rounded-2xl border border-emerald-100 bg-emerald-50/50 p-4 flex flex-col justify-between">
                          <div>
                            <div className="flex items-center justify-between mb-2">
                              <span className="text-xs font-bold text-emerald-700 bg-emerald-100 px-2.5 py-0.5 rounded-full">
                                직전 정기 주가지수 알림
                              </span>
                              {recentScheduledStock && (
                                <span className="text-[11px] text-gray-400">
                                  {new Date(recentScheduledStock.timestamp).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}
                                </span>
                              )}
                            </div>

                            {recentScheduledStock ? (
                              <div>
                                <h4 className="font-bold text-gray-800 text-sm mb-2">{recentScheduledStock.timeTitle}</h4>
                                <pre className="whitespace-pre-wrap font-sans text-xs text-gray-700 leading-relaxed bg-white/70 p-2.5 rounded-xl border border-emerald-100/50">
                                  {recentScheduledStock.content}
                                </pre>
                              </div>
                            ) : (
                              <p className="text-xs text-gray-400 py-4 text-center">아직 기록된 직전 정기 주가지수 알림이 없습니다.</p>
                            )}
                          </div>

                          {recentScheduledStock && (
                            <div className="flex gap-2 mt-4 pt-3 border-t border-emerald-100/60">
                              <button
                                type="button"
                                onClick={saveRecentScheduledStockToPersistent}
                                className="flex-1 py-1.5 rounded-xl bg-emerald-600 text-white font-semibold text-xs hover:bg-emerald-700 transition cursor-pointer"
                              >
                                📌 보관함에 저장
                              </button>
                              <button
                                type="button"
                                onClick={deleteRecentScheduledStock}
                                className="px-3 py-1.5 rounded-xl bg-gray-200 text-gray-700 font-semibold text-xs hover:bg-gray-300 transition cursor-pointer"
                              >
                                🗑️ 삭제
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Persistent Saved Scheduled Alerts */}
                      {(savedScheduledNews.length > 0 || savedScheduledStock.length > 0) && (
                        <div className="mt-6 bg-gray-50 rounded-2xl p-4 border border-gray-100">
                          <h4 className="font-bold text-gray-800 text-xs mb-3 flex items-center gap-1">
                            <span>📁</span>
                            <span>보관함에 저장된 정기 알림 기록 목록</span>
                          </h4>

                          <div className="space-y-3">
                            {savedScheduledNews.map((item) => (
                              <div key={item.id} className="bg-white p-3 rounded-xl border border-gray-200 text-xs flex justify-between items-start gap-2">
                                <div>
                                  <span className="font-bold text-blue-600">{item.timeTitle}</span>
                                  <span className="text-[10px] text-gray-400 ml-2">
                                    {new Date(item.timestamp).toLocaleString("ko-KR")}
                                  </span>
                                  <ul className="mt-1 space-y-0.5 text-gray-600">
                                    {item.articles.map((art, idx) => (
                                      <li key={idx} className="line-clamp-1">• {art.title}</li>
                                    ))}
                                  </ul>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => deleteSavedScheduledNews(item.id)}
                                  className="text-red-500 hover:text-red-700 font-bold text-xs whitespace-nowrap px-2 py-1 rounded hover:bg-red-50"
                                >
                                  삭제
                                </button>
                              </div>
                            ))}

                            {savedScheduledStock.map((item) => (
                              <div key={item.id} className="bg-white p-3 rounded-xl border border-gray-200 text-xs flex justify-between items-start gap-2">
                                <div>
                                  <span className="font-bold text-emerald-600">{item.timeTitle}</span>
                                  <span className="text-[10px] text-gray-400 ml-2">
                                    {new Date(item.timestamp).toLocaleString("ko-KR")}
                                  </span>
                                  <pre className="mt-1 whitespace-pre-wrap font-sans text-gray-600">{item.content}</pre>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => deleteSavedScheduledStock(item.id)}
                                  className="text-red-500 hover:text-red-700 font-bold text-xs whitespace-nowrap px-2 py-1 rounded hover:bg-red-50"
                                >
                                  삭제
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        <section id="economy-dashboard" className="mb-12 scroll-mt-32">
          <div className="flex items-start justify-between gap-4 mb-5">
            <div>
              <div className="flex items-center gap-3">
                <span className="text-3xl">📊</span>
                <h2 className="text-3xl font-bold text-gray-800">
                  경제 현황판
                </h2>
              </div>
              <p className="text-sm text-gray-500 mt-2">
                경제 지표는 제공 시점에 따라 실제 수치와 차이가 있을 수
                있습니다.
              </p>
              <p className="text-xs text-gray-400 mt-1">
                {marketFetchedAt
                  ? `업데이트: ${new Date(marketFetchedAt).toLocaleString("ko-KR")}`
                  : marketError || "KOSPI · KOSDAQ · USD/KRW 우선 연동 준비 중"}
              </p>
             </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="rounded-3xl border border-slate-200/70 bg-white/60 p-5 shadow-sm">
              <h3 className="mb-4 flex items-center gap-2 text-lg font-extrabold text-gray-800">🇰🇷 한국 증시</h3>
              <div className="space-y-3">
                {koreanMarketCards.map((item) => (
                  <article
                    key={item.label}
                    className="grid grid-cols-[1fr_96px] gap-4 rounded-2xl border border-slate-100 bg-white p-4 shadow-md"
                  >
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wide text-gray-500">{item.label}</p>
                      <p className="mt-1 text-2xl font-extrabold tracking-tight text-gray-900">{item.value}</p>
                      <p className={`mt-1 text-sm ${
                        item.changeTone === "down"
                          ? "text-blue-500"
                          : item.changeTone === "up"
                            ? "text-red-500"
                            : "text-gray-500"
                      }`}>
                        {item.change}
                      </p>
                    </div>
                    <MiniTrend tone={item.changeTone} />
                  </article>
                ))}
              </div>
            </div>

            <div className="rounded-3xl border border-slate-200/70 bg-white/60 p-5 shadow-sm">
              <h3 className="mb-4 flex items-center gap-2 text-lg font-extrabold text-gray-800">🇺🇸 미국 증시</h3>
              <div className="space-y-3">
                {usMarketCards.map((item) => (
                  <article
                    key={item.label}
                    className="grid grid-cols-[1fr_96px] gap-4 rounded-2xl border border-slate-100 bg-white p-4 shadow-md"
                  >
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wide text-gray-500">{item.label}</p>
                      <p className="mt-1 text-2xl font-extrabold tracking-tight text-gray-900">{item.value}</p>
                      <p className={`mt-1 text-sm ${
                        item.changeTone === "down"
                          ? "text-blue-500"
                          : item.changeTone === "up"
                            ? "text-red-500"
                            : "text-gray-500"
                      }`}>
                        {item.change}
                      </p>
                    </div>
                    <MiniTrend tone={item.changeTone} />
                  </article>
                ))}
              </div>
            </div>

            <div className="rounded-3xl border border-slate-200/70 bg-white/60 p-5 shadow-sm">
              <h3 className="mb-4 flex items-center gap-2 text-lg font-extrabold text-gray-800">💱 환율 / 금리</h3>
              <div className="space-y-3">
                <article className="grid grid-cols-[1fr_96px] gap-4 rounded-2xl border border-slate-100 bg-white p-4 shadow-md">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wide text-gray-500">{fxRateCard.label}</p>
                    <p className="mt-1 text-2xl font-extrabold tracking-tight text-gray-900">{fxRateCard.value}</p>
                    <p className={`mt-1 text-sm ${
                      fxRateCard.changeTone === "down"
                        ? "text-blue-500"
                        : fxRateCard.changeTone === "up"
                          ? "text-red-500"
                          : "text-gray-500"
                    }`}>
                      {fxRateCard.change}
                    </p>
                  </div>
                  <MiniTrend tone={fxRateCard.changeTone} />
                </article>

                {rateCards.map((item) => (
                  <article
                    key={item.label}
                    className="grid grid-cols-[1fr_96px] gap-4 rounded-2xl border border-slate-100 bg-white p-4 shadow-md"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold uppercase tracking-wide text-gray-500">{item.label}</p>
                        {item.policyId && policyEditId !== item.policyId ? (
                          <button
                            type="button"
                            onClick={() => startPolicyEdit(item)}
                            className="text-xs font-semibold text-blue-600 hover:text-blue-800"
                          >
                            수정
                          </button>
                        ) : null}
                      </div>
                      {item.policyId && policyEditId === item.policyId ? (
                        <form
                          className="mt-2 space-y-2"
                          onSubmit={(event) => {
                            event.preventDefault();
                            void savePolicyRate();
                          }}
                        >
                          <input
                            value={policyDraftValue}
                            onChange={(event) => setPolicyDraftValue(event.target.value)}
                            aria-label={`${item.label} 기준값`}
                            className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-900"
                          />
                          <input
                            value={policyDraftReason}
                            onChange={(event) => setPolicyDraftReason(event.target.value)}
                            aria-label={`${item.label} 수정 사유`}
                            placeholder="수정 사유"
                            className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-800"
                          />
                          {policyEditError ? (
                            <p className="text-xs text-red-600">{policyEditError}</p>
                          ) : null}
                          <div className="flex gap-2">
                            <button
                              type="submit"
                              disabled={policySaving}
                              className="rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
                            >
                              {policySaving ? "저장 중" : "저장"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setPolicyEditId(null)}
                              className="rounded-lg bg-gray-100 px-3 py-1.5 text-xs font-semibold text-gray-700"
                            >
                              취소
                            </button>
                          </div>
                        </form>
                      ) : (
                        <>
                          <p className="mt-1 text-2xl font-extrabold tracking-tight text-gray-900">{item.value}</p>
                          <p className="mt-1 text-sm text-gray-500">{item.change}</p>
                          {item.updatedAt ? (
                            <p className="mt-1 text-xs text-gray-500">
                              {new Date(item.updatedAt).toLocaleString("ko-KR")} 수정
                              {item.reason ? ` · ${item.reason}` : ""}
                            </p>
                          ) : null}
                        </>
                      )}
                    </div>
                    <MiniTrend tone={item.changeTone} />
                  </article>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section id="top-issues" className="mb-12 scroll-mt-32">
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-3">
              <span className="text-3xl">⭐</span>
              <div>
                <h2 className="text-3xl font-bold text-gray-800">
                  오늘의 핵심 이슈 TOP 3
                </h2>
                <p className="text-sm text-gray-500 mt-1">
                  나머지 핵심 이슈는 상단 전체보기에서 확인합니다.
                </p>
              </div>
            </div>
          </div>

          {topIssues.length > 0 ? (
            <div className="bg-white rounded-2xl shadow-md overflow-hidden">
              {topIssues.slice(0, 3).map((issue, index) => (
                <article
                  key={`${issue.link}-top3-${index}`}
                  className="border-b border-gray-100 p-4 last:border-b-0"
                >
                  <div className="flex gap-4">
                    <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-blue-50 text-sm font-bold text-blue-700">
                      {index + 1}
                    </div>
                    <div className="min-w-0 flex-1">
                      {renderArticleMeta(issue)}
                      {renderLinkedArticleTitle(issue)}
                      {renderIssueGroupBadge(issue)}
                      {issue.relatedSources.length > 1 && (
                        <p className="text-xs text-gray-400 mt-1">
                          관련 출처: {issue.relatedSources.join(" · ")}
                        </p>
                      )}
                      {renderArticleActions(issue)}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="bg-white rounded-xl shadow-md p-8 text-center">
              <p className="text-gray-500">오늘의 핵심 이슈를 불러오는 중...</p>
            </div>
          )}
        </section>

        <section id="breaking-news" className="mb-12 scroll-mt-32">
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-3">
              <span className="text-3xl">🚨</span>
              <div>
                <h2 className="text-3xl font-bold text-gray-800">주요 속보</h2>
                <p className="text-sm text-gray-500 mt-1">
                  여러 매체가 함께 다룬 국내 속보를 우선 표시합니다.
                  {breakingUpdatedLabel ? ` ${breakingUpdatedLabel} 갱신.` : " 5분마다 자동 갱신됩니다."}
                </p>
                {breakingError && featuredBreaking.length > 0 && (
                  <p className="text-sm text-amber-700 mt-1">{breakingError}</p>
                )}
              </div>
            </div>
            <Link
              href="/breaking"
              className="text-blue-600 hover:text-blue-800 font-semibold flex items-center gap-1"
            >
              더보기 →
            </Link>
          </div>

          {renderNewsList(
            featuredBreaking.length > 0 ? featuredBreaking : breakingNews,
            breakingEmptyMessage,
            8,
          )}
        </section>

        <section id="economy-news" className="mb-12 scroll-mt-32">
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-3">
              <span className="text-3xl">💰</span>
              <div>
                <h2 className="text-3xl font-bold text-gray-800">경제 뉴스</h2>
                <p className="text-sm text-gray-500 mt-1">
                  {ECONOMY_TOPICS.map(
                    (topic) =>
                      `${topic} ${economicNews.filter((article) => article.topic === topic).length}건`,
                  ).join(" · ")}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsEconomyNewsExpanded((current) => !current)}
              className="inline-flex items-center gap-1 border-0 bg-transparent p-0 text-sm font-semibold text-blue-600 shadow-none outline-none transition hover:text-blue-800 focus:outline-none focus:ring-0"
            >
              {isEconomyNewsExpanded ? "접기 ↑" : "더보기 →"}
            </button>
          </div>

          {renderNewsList(
            isEconomyNewsExpanded ? economicNews : previewEconomyNews(economicNews, 6),
            "최근 36시간 안에 해당 경제 기사가 없습니다.",
            isEconomyNewsExpanded ? 36 : 6,
          )}
        </section>

        <section id="community-reactions" className="mb-12 scroll-mt-32">
          <div className="flex items-start justify-between gap-4 mb-6">
            <div>
              <div className="flex items-center gap-3 mb-2">
                <span className="text-3xl">💬</span>
                <h2 className="text-3xl font-bold text-gray-800">
                  커뮤니티 반응
                </h2>
              </div>
              <p className="text-sm text-gray-600">
                커뮤니티 게시글은 이용자 의견이며, 사실 확인이 필요합니다.
              </p>
            </div>

            <Link
              href="/community"
              className="text-blue-600 hover:text-blue-800 font-semibold flex items-center gap-1 whitespace-nowrap pt-2"
            >
              더보기 →
            </Link>
          </div>

          {communityLoading ? (
            <div className="bg-white rounded-xl shadow-md p-8 text-center">
              <p className="text-gray-500">커뮤니티 반응을 불러오는 중...</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
              {renderCommunityGroup(
                "클리앙 모두의 광장 5개",
                clienForumIssues,
                "클리앙 모두의 광장 게시글을 불러오지 못했습니다.",
              )}
              {renderCommunityGroup(
                "클리앙 알뜰구매 5개",
                clienDealIssues,
                "클리앙 알뜰구매 게시글을 불러오지 못했습니다.",
              )}
              {renderCommunityGroup(
                "뽐뿌 자유게시판 5개",
                ppomppuFreeIssues,
                "뽐뿌 자유게시판 게시글을 불러오지 못했습니다.",
              )}
              {renderCommunityGroup(
                "아이폰 오늘만무료 App 5개",
                iphoneFreeAppIssues,
                "아이폰 오늘만무료 App 정보를 불러오지 못했습니다.",
              )}
            </div>
          )}
        </section>

        <section id="cartoon-section" className="mb-12 scroll-mt-32">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-3">
              <span className="text-3xl">🎨</span>
              <div>
                <h2 className="text-3xl font-bold text-gray-800">
                  오늘의 시사만평
                </h2>
                <p className="text-sm text-gray-500 mt-1">
                  1시간마다 자동 갱신됩니다.
                </p>
              </div>
            </div>
            <Link
              href="/cartoons"
              className="text-blue-600 hover:text-blue-800 font-semibold flex items-center gap-1"
            >
              더보기 →
            </Link>
          </div>

          {cartoons.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {cartoons.slice(0, 3).map((cartoon, index) => (
                <a
                  key={index}
                  href={cartoon.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="bg-white rounded-xl shadow-md hover:shadow-xl transition-all duration-300 overflow-hidden group"
                >
                  <div className="relative w-full h-64 overflow-hidden bg-gray-100">
                    <Image
                      src={cartoon.imageUrl}
                      alt={cartoon.title}
                      fill
                      className="object-contain group-hover:scale-105 transition-transform duration-300"
                      unoptimized
                    />
                  </div>

                  <div className="p-4">
                    <div className="flex items-center gap-2 mb-2">
                      <span
                        className={`text-xs font-semibold ${getSourceColor(cartoon.source)}`}
                      >
                        {getSourceEmoji(cartoon.source)} {cartoon.source}
                      </span>
                      {getOptionalDate(cartoon.pubDate) && (
                        <span className="text-gray-400 text-xs">
                          발행일: {getOptionalDate(cartoon.pubDate)}
                        </span>
                      )}
                    </div>
                    <h3 className="font-semibold text-gray-800 group-hover:text-blue-600 line-clamp-2">
                      {cartoon.title}
                    </h3>
                  </div>
                </a>
              ))}
            </div>
          ) : (
            <div className="bg-white rounded-xl shadow-md p-8 text-center">
              <p className="text-gray-500">오늘의 시사만평을 불러오는 중...</p>
            </div>
          )}
        </section>

        <button
          type="button"
          onClick={scrollToTop}
          className="fixed bottom-6 right-6 z-50 rounded-full bg-gray-900 px-4 py-3 text-sm font-bold text-white shadow-lg hover:bg-blue-700"
          title="화면 맨 위로 이동"
        >
          맨 위로 ↑
        </button>
      </main>
    </div>
  );
}