import type { OssHomeData } from './server/ossStore';
import { buildOssOverview, deriveOssTypes, projectUpdate, projectUpdateSummary, typeLabel } from './ossOverview';
import { resolveProjectArt, resolveProjectGallery } from './ossArt';
import { buildOssInsights, buildOssToday, newsIsoDate } from './ossInsights';

export type TerminalLang = 'zh' | 'en';

/** 公开页/搜索接口共用的客户端最小数据集（不含长文，避免重复渲染）。 */
export function buildTerminalClientData(data: OssHomeData, lang: TerminalLang): Record<string, unknown> {
  const overview = buildOssOverview(data.projects, lang);
  const insights = buildOssInsights(data.projects, data.starWeeks, Date.now(), lang);
  const today = buildOssToday(data.projects, data.news, Date.now());
  return {
    projects: data.projects.map((p) => {
      const types = deriveOssTypes(p);
      return {
        repoDescription: p.repoDescription, slug: p.slug, order: p.order, name: p.name, desc: p.desc, headline: p.headline, lead: p.lead, view: p.view, autoAdvice: p.autoAdvice,
        repo: p.repo, tags: p.tags, env: p.env, types, typeLabels: types.map((key) => typeLabel(key, lang)),
        category: p.category || 'other',
        art: resolveProjectArt(p), gallery: resolveProjectGallery(p).filter((art) => art.caption !== "GitHub 仓库预览图")
          .map(art => lang === 'en' ? { ...art, caption: 'Project screenshot' } : art),
        repoUrl: p.repoUrl, docsUrl: p.docsUrl || '',
        action: p.action, needs: p.needs, cloud: !!p.cloud, tryUrl: p.tryUrl || '', modelUrl: p.modelUrl || '',
        stars: p.snapshot.stars, starsText: p.starsText, forks: p.snapshot.forks, issues: p.snapshot.issues,
        license: p.snapshot.license, language: p.snapshot.language, langs: p.snapshot.langs, weeks: p.snapshot.weeks,
        commits: p.snapshot.commits, activeWeeks: p.snapshot.weeks.filter((count) => count > 0).length, peak: p.snapshot.peak,
        release: p.snapshot.release, updated: p.snapshot.updated, snapshotDate: p.snapshotDate, source: p.source,
        updateSummary: projectUpdateSummary(p, data.news, lang),
        projectUpdate: projectUpdate(p, data.news, lang),
      };
    }),
    news: data.news.map((n) => ({
      id: n.id, locale: n.locale, kind: n.kind || 'feed', translatedFrom: n.translatedFrom,
      topic: n.topic, year: n.year, date: n.date, isoDate: newsIsoDate(n), source: n.source, title: n.title, url: n.url,
      relatedSlug: n.relatedSlug || '', tags: n.tags || [], brief: n.brief, note: n.note, opinion: n.opinion,
      editorial: !!n.editorial, headline: !!n.headline, badge: n.badge || '', source_kind: n.source_kind,
    })),
    overview,
    insights,
    today,
    source: data.source,
    projectsSource: data.projectsSource,
    newsSource: data.newsSource,
    snapshotDate: data.snapshotDate,
    degraded: data.degraded || '',
    lang,
  };
}

export function serializeTerminalClientData(data: OssHomeData, lang: TerminalLang): string {
  return JSON.stringify(buildTerminalClientData(data, lang)).replace(/</g, '\\u003c');
}
