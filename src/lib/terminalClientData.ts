import type { OssHomeData } from './server/ossStore';

export type TerminalLang = 'zh' | 'en';

/** 公开页/搜索接口共用的客户端最小数据集（不含长文，避免重复渲染）。 */
export function buildTerminalClientData(data: OssHomeData, lang: TerminalLang): Record<string, unknown> {
  return {
    projects: data.projects.map((p) => ({
      slug: p.slug, name: p.name, desc: p.desc, headline: p.headline, lead: p.lead, view: p.view,
      tags: p.tags, env: p.env, art: p.art || '', repoUrl: p.repoUrl, docsUrl: p.docsUrl || '',
      action: p.action, needs: p.needs, cloud: !!p.cloud, tryUrl: p.tryUrl || '', modelUrl: p.modelUrl || '',
      stars: p.snapshot.stars, starsText: p.starsText, forks: p.snapshot.forks, issues: p.snapshot.issues,
      license: p.snapshot.license, langs: p.snapshot.langs, weeks: p.snapshot.weeks,
      commits: p.snapshot.commits, activeWeeks: p.snapshot.activeWeeks, peak: p.snapshot.peak,
      release: p.snapshot.release, updated: p.snapshot.updated, snapshotDate: p.snapshotDate, source: p.source,
    })),
    news: data.news.map((n) => ({
      topic: n.topic, year: n.year, date: n.date, source: n.source, title: n.title, url: n.url,
      relatedSlug: n.relatedSlug || '', brief: n.brief, note: n.note, opinion: n.opinion,
      editorial: !!n.editorial, source_kind: n.source_kind,
    })),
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
