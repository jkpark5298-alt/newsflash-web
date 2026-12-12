'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import Image from 'next/image';

const INTERNATIONAL_REFRESH_MS = 10 * 60 * 1000;

interface Article {
  title: string;
  link: string;
  pubDate: string;
  description: string;
  source: string;
  imageUrl?: string;
}

type TranslationResult = {
  titleKo: string;
  summaryKo: string;
  notice?: string;
};

type TranslationState = {
  loading?: boolean;
  error?: string;
  result?: TranslationResult;
};

export default function InternationalPage() {
  const [articles, setArticles] = useState<Article[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sourceStats, setSourceStats] = useState<{ [key: string]: number }>({});
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedSource, setSelectedSource] = useState('전체');
  const [selectedLanguage, setSelectedLanguage] = useState<'전체' | '한글 기사' | '영문 기사'>('전체');
  const [translations, setTranslations] = useState<Record<string, TranslationState>>({});

  async function fetchNews(isManualRefresh = false) {
    try {
      if (isManualRefresh) {
        setRefreshing(true);
      } else if (articles.length === 0) {
        setLoading(true);
      }

      console.log('🌍 국제 뉴스 로딩 시작...');

      const response = await fetch('/api/international', {
        cache: 'no-store'
      });

      const data = await response.json();

      console.log('📊 받은 데이터:', {
        총개수: data.articles?.length || 0,
        출처별: data.sourceStats,
        에러: data.error,
        경고: data.errors
      });

      if (data.articles && data.articles.length > 0) {
        setArticles(data.articles);
        setSourceStats(data.sourceStats || {});
        setLastUpdated(data.lastUpdated || new Date().toISOString());
        setError(null);
      } else if (data.error) {
        setError(data.error);
      } else {
        setError('국제 뉴스를 불러올 수 없습니다.');
      }
    } catch (err) {
      console.error('❌ 국제 뉴스 로딩 에러:', err);
      setError(err instanceof Error ? err.message : '알 수 없는 오류가 발생했습니다.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    fetchNews();

    const interval = setInterval(() => {
      fetchNews();
    }, INTERNATIONAL_REFRESH_MS);

    return () => clearInterval(interval);
  }, []);

  const getSourceEmoji = (source: string) => {
    switch (source) {
      case 'BBC News':
        return '🇬🇧';
      case 'New York Times':
        return '🇺🇸';
      case 'Al Jazeera':
        return '🌍';
      case 'The Guardian':
        return '🇬🇧';
      case 'Washington Post':
        return '🇺🇸';
      case '연합뉴스':
        return '📰';
      case '동아일보':
        return '📰';
      case '조선일보':
        return '📰';
      case '한겨레':
        return '📰';
      case '경향신문':
        return '📰';
      case '연합뉴스TV':
        return '📺';
      case 'MBC':
        return '📺';
      default:
        return '🌐';
    }
  };

  const getSourceColor = (source: string) => {
    switch (source) {
      case 'BBC News':
        return 'text-red-600';
      case 'New York Times':
        return 'text-blue-700';
      case 'Al Jazeera':
        return 'text-green-600';
      case 'The Guardian':
        return 'text-blue-500';
      case 'Washington Post':
        return 'text-slate-700';
      case '연합뉴스':
        return 'text-green-700';
      case '동아일보':
        return 'text-blue-600';
      case '조선일보':
        return 'text-indigo-600';
      case '한겨레':
        return 'text-teal-600';
      case '경향신문':
        return 'text-purple-600';
      case '연합뉴스TV':
        return 'text-green-700';
      case 'MBC':
        return 'text-blue-600';
      default:
        return 'text-gray-600';
    }
  };

  const getFormattedUpdateTime = () => {
    if (!lastUpdated) {
      return '';
    }

    const date = new Date(lastUpdated);

    if (Number.isNaN(date.getTime())) {
      return '';
    }

    return date.toLocaleTimeString('ko-KR', {
      hour: '2-digit',
      minute: '2-digit'
    });
  };


  const isKoreanText = (text: string) => /[가-힣]/.test(text);

  const sourceOptions = useMemo(() => {
    return ['전체', ...Array.from(new Set(articles.map((article) => article.source))).sort()];
  }, [articles]);

  const filteredArticles = useMemo(() => {
    const keyword = searchTerm.trim().toLowerCase();

    return articles.filter((article) => {
      const articleText = `${article.title} ${article.description} ${article.source}`.toLowerCase();
      const matchesKeyword = !keyword || articleText.includes(keyword);
      const matchesSource = selectedSource === '전체' || article.source === selectedSource;
      const hasKorean = isKoreanText(`${article.title} ${article.description}`);
      const matchesLanguage =
        selectedLanguage === '전체' ||
        (selectedLanguage === '한글 기사' && hasKorean) ||
        (selectedLanguage === '영문 기사' && !hasKorean);

      return matchesKeyword && matchesSource && matchesLanguage;
    });
  }, [articles, searchTerm, selectedSource, selectedLanguage]);

  const resetFilters = () => {
    setSearchTerm('');
    setSelectedSource('전체');
    setSelectedLanguage('전체');
  };

  const getTranslationKey = (article: Article) => article.link || article.title;

  const requestArticleTranslation = async (article: Article) => {
    const key = getTranslationKey(article);

    setTranslations((current) => ({
      ...current,
      [key]: { loading: true },
    }));

    try {
      const response = await fetch('/api/translate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: article.title,
          description: article.description,
          source: article.source,
        }),
      });

      if (!response.ok) {
        throw new Error('번역 요청에 실패했습니다.');
      }

      const data = await response.json();

      setTranslations((current) => ({
        ...current,
        [key]: {
          loading: false,
          result: {
            titleKo: data.titleKo || '번역 제목을 불러오지 못했습니다.',
            summaryKo: data.summaryKo || '번역 요약을 불러오지 못했습니다.',
            notice: data.notice,
          },
        },
      }));
    } catch (err) {
      setTranslations((current) => ({
        ...current,
        [key]: {
          loading: false,
          error: err instanceof Error ? err.message : '번역을 불러오지 못했습니다.',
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

  const Header = () => (
    <header className="bg-white shadow-md sticky top-0 z-50">
      <div className="max-w-6xl mx-auto px-4 py-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link href="/" className="text-2xl hover:opacity-70 transition-opacity">
              ←
            </Link>
            <span className="text-3xl">🌍</span>
            <div>
              <h1 className="text-3xl font-bold text-gray-800">국제 뉴스</h1>
              <p className="text-gray-600 mt-1">
                전 세계 주요 뉴스 · {articles.length}개 기사 · 10분마다 자동 갱신
                {getFormattedUpdateTime() && ` · 마지막 업데이트 ${getFormattedUpdateTime()}`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => fetchNews(true)}
            disabled={refreshing}
            className="px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 text-sm font-semibold whitespace-nowrap"
          >
            {refreshing ? '갱신 중...' : '즉시 갱신'}
          </button>
        </div>

        {Object.keys(sourceStats).length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {Object.entries(sourceStats).map(([source, count]) => (
              <span key={source} className="text-xs px-2 py-1 bg-gray-100 rounded-full text-gray-700">
                {getSourceEmoji(source)} {source}: {count}개
              </span>
            ))}
          </div>
        )}

        {error && articles.length > 0 && (
          <div className="mt-3 rounded-lg bg-red-50 border border-red-100 px-4 py-2 text-sm text-red-600">
            {error}
          </div>
        )}
      </div>
    </header>
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-50">
        <Header />

        <div className="flex items-center justify-center min-h-[60vh]">
          <div className="text-center">
            <div className="animate-spin rounded-full h-16 w-16 border-b-2 border-blue-600 mx-auto mb-4"></div>
            <p className="text-gray-600">국제 뉴스를 불러오는 중...</p>
          </div>
        </div>
      </div>
    );
  }

  if (error && articles.length === 0) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-50">
        <Header />

        <div className="flex items-center justify-center min-h-[60vh]">
          <div className="text-center">
            <p className="text-red-600 text-xl mb-4">⚠️ {error}</p>
            <button
              onClick={() => fetchNews(true)}
              className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
            >
              즉시 갱신
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-50">
      <Header />

      <main className="max-w-6xl mx-auto px-4 py-8">
        <section className="mb-6 rounded-2xl bg-white p-5 shadow-md">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="flex-1">
              <label className="mb-2 block text-sm font-semibold text-gray-700">
                기사 조회
              </label>
              <input
                type="search"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder="제목·요약·출처 검색"
                className="w-full rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:w-[520px]">
              <div>
                <label className="mb-2 block text-xs font-semibold text-gray-500">
                  출처
                </label>
                <select
                  value={selectedSource}
                  onChange={(event) => setSelectedSource(event.target.value)}
                  className="w-full rounded-xl border border-gray-200 px-3 py-3 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                >
                  {sourceOptions.map((source) => (
                    <option key={source} value={source}>
                      {source}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-2 block text-xs font-semibold text-gray-500">
                  언어
                </label>
                <select
                  value={selectedLanguage}
                  onChange={(event) =>
                    setSelectedLanguage(event.target.value as '전체' | '한글 기사' | '영문 기사')
                  }
                  className="w-full rounded-xl border border-gray-200 px-3 py-3 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                >
                  <option value="전체">전체</option>
                  <option value="한글 기사">한글 기사</option>
                  <option value="영문 기사">영문 기사</option>
                </select>
              </div>

              <button
                type="button"
                onClick={resetFilters}
                className="rounded-xl bg-gray-900 px-4 py-3 text-sm font-semibold text-white hover:bg-gray-800 sm:self-end"
              >
                초기화
              </button>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-gray-500">
            <span className="rounded-full bg-blue-50 px-3 py-1 font-semibold text-blue-700">
              조회 결과 {filteredArticles.length}건
            </span>
            <span>전체 {articles.length}건 중 조건에 맞는 기사입니다.</span>
          </div>
        </section>

        {filteredArticles.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredArticles.map((article, index) => {
              const hasKorean = isKoreanText(`${article.title} ${article.description}`);

              return (
              <article
                key={`${article.source}-${article.link}-${index}`}
                className="bg-white rounded-xl shadow-md hover:shadow-xl transition-all duration-300 overflow-hidden group"
              >
                {article.imageUrl && (
                  <div className="relative w-full h-48 overflow-hidden bg-gray-100">
                    <Image
                      src={article.imageUrl}
                      alt={article.title}
                      fill
                      className="object-cover group-hover:scale-105 transition-transform duration-300"
                      unoptimized
                      loading={index < 6 ? 'eager' : 'lazy'}
                    />
                  </div>
                )}

                <div className="p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <span className={`text-xs font-semibold ${getSourceColor(article.source)}`}>
                      {getSourceEmoji(article.source)} {article.source}
                    </span>
                    <span className="text-gray-400 text-xs">
                      {new Date(article.pubDate).toLocaleDateString('ko-KR', {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit'
                      })}
                    </span>
                  </div>
                  <a
                    href={article.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block font-semibold text-gray-800 group-hover:text-blue-600 line-clamp-2 mb-2"
                  >
                    {article.title}
                  </a>
                  <p className="text-sm text-gray-600 line-clamp-3">{article.description}</p>

                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    {!hasKorean && (
                      <button
                        type="button"
                        onClick={() => requestArticleTranslation(article)}
                        disabled={translations[getTranslationKey(article)]?.loading}
                        className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-60"
                      >
                        {translations[getTranslationKey(article)]?.loading ? '번역 중...' : '번역하기'}
                      </button>
                    )}

                    <a
                      href={`https://www.google.com/search?q=${encodeURIComponent(article.title)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-200"
                    >
                      제목 검색
                    </a>
                  </div>

                  {renderTranslationPanel(article)}
                </div>
              </article>
              );
            })}
          </div>
        ) : (
          <div className="bg-white rounded-xl shadow-md p-8 text-center">
            <p className="text-gray-500">조회 조건에 맞는 국제 뉴스가 없습니다.</p>
            <button
              type="button"
              onClick={resetFilters}
              className="mt-4 rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              조회 조건 초기화
            </button>
          </div>
        )}
      </main>
    </div>
  );
}